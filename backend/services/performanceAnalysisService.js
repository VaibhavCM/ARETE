// Personalized performance analysis for a completed quiz attempt.
//
// Pipeline (all backend-computed from stored, server-graded evidence —
// never from client-supplied scores):
//   1. Topic/subtopic/difficulty breakdowns from the attempt's stored
//      answers + evaluationResults (marks-based, evaluated-only).
//   2. Rule-based classification (config/performanceConfig.js):
//      strong >= 80, moderate >= 60, weak < 60 — but only with enough
//      evaluated evidence, otherwise "insufficient-data".
//   3. History-aware pattern detection: repeated mistakes per concept
//      across attempts, difficulty-level weakness, per-topic improvement
//      or decline vs the previous attempt on that topic, score trend.
//   4. Resource + YouTube recommendations per weak/moderate topic
//      (resourceRecommendationService / youtubeService), persisted
//      LearningResource rows, and dashboard Recommendation cards.
//   5. A deterministic, evidence-sized study plan (task completion is
//      preserved across regenerations by stable taskId).
//   6. Population K-Means assignment (clusteringService) when — and only
//      when — the learner population and this learner's history are
//      sufficient. Cold-start learners get rule-based analysis with an
//      explicit "insufficient-data" cluster status, never fake clusters.
//
// Exactly one LearningAnalysis per attempt (unique quizAttemptId):
// regeneration upserts. Any failure here must never fail quiz submission
// or result display — callers wrap this in try/catch.

const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const LearningAnalysis = require('../models/LearningAnalysis');
const PerformanceCluster = require('../models/PerformanceCluster');
const Recommendation = require('../models/Recommendation');
const config = require('../config/performanceConfig');
const clusteringService = require('./clusteringService');
const resourceService = require('./resourceRecommendationService');
const youtubeService = require('./youtubeService');
const { normalizeTopic } = require('./certificateService');

const CLUSTER_MODEL_KEY = 'population-v1';
const CLUSTER_SEED = 42;
let lastFailedClusterBuildAt = 0;

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function exactAccuracy(obtained, maximum) {
  const max = Number(maximum);
  if (!Number.isFinite(max) || max <= 0) return 0;
  return round1((Number(obtained) / max) * 100);
}

function evalByQuestionId(attempt) {
  const map = new Map();
  (attempt.evaluationResults || []).forEach((ev) => {
    if (ev && ev.questionId) map.set(String(ev.questionId), ev);
  });
  return map;
}

function isUnanswered(answer) {
  return answer.selectedAnswer === null || answer.selectedAnswer === undefined || String(answer.selectedAnswer).trim() === '';
}

// Previous finalized attempts (excluding current) that cover a topic,
// most-recent-first, with the marks-based accuracy for that topic.
function previousTopicStats(previousAttempts, normalizedTarget) {
  let count = 0;
  let latestAccuracy = null;
  for (let i = previousAttempts.length - 1; i >= 0; i -= 1) {
    const att = previousAttempts[i];
    const bucket = (att.topicResults || []).find((t) => normalizeTopic(t.topic) === normalizedTarget);
    if (!bucket) continue;
    count += 1;
    if (latestAccuracy === null) {
      latestAccuracy =
        Number(bucket.evaluatedMaximumMarks) > 0
          ? exactAccuracy(bucket.obtainedMarks, bucket.evaluatedMaximumMarks)
          : round1(bucket.accuracy || 0);
    }
  }
  return { count, latestAccuracy };
}

function buildTopicWise(attempt, previousAttempts) {
  const evalMap = evalByQuestionId(attempt);
  const answers = attempt.answers || [];

  // Per-question evidence grouped by topic (and subtopic when present).
  const byTopic = new Map();
  answers.forEach((ans, idx) => {
    const topic = String(ans.topic || 'General');
    const key = normalizeTopic(topic) || topic.toLowerCase();
    if (!byTopic.has(key)) {
      byTopic.set(key, { topic, evaluated: 0, correct: 0, incorrect: 0, unanswered: 0, partial: 0, pending: 0, concepts: new Set(), subtopics: new Map() });
    }
    const bucket = byTopic.get(key);
    const ev = evalMap.get(String(ans.questionId)) || (attempt.evaluationResults || [])[idx];
    const status = ev ? ev.correctnessStatus : ans.isCorrect ? 'correct' : 'incorrect';
    if (status === 'pending') bucket.pending += 1;
    else {
      bucket.evaluated += 1;
      if (status === 'correct') bucket.correct += 1;
      else if (status === 'partially_correct') bucket.partial += 1;
      else bucket.incorrect += 1;
    }
    if (isUnanswered(ans)) bucket.unanswered += 1;

    const wrong = status === 'incorrect' || status === 'pending';
    const subtopic = String(ans.subtopic || '').trim();
    if (subtopic) {
      if (!bucket.subtopics.has(subtopic)) {
        bucket.subtopics.set(subtopic, { subtopic, evaluated: 0, incorrect: 0, obtained: 0, maximum: 0 });
      }
      const sb = bucket.subtopics.get(subtopic);
      if (status !== 'pending') {
        sb.evaluated += 1;
        sb.obtained += Number(ev?.marksObtained) || 0;
        sb.maximum += Number(ev?.maximumMarks) || 0;
        if (status === 'incorrect') sb.incorrect += 1;
      }
    }
    if (wrong) {
      if (subtopic) bucket.concepts.add(subtopic);
      ((ev && ev.missingConcepts) || []).forEach((c) => {
        const clean = String(c || '').trim();
        if (clean) bucket.concepts.add(clean);
      });
    }
  });

  // Marks-based topic results are authoritative for accuracy/counts when
  // present; fall back to answer-derived counts for legacy attempts.
  const stored = new Map(
    (attempt.topicResults || []).map((t) => [normalizeTopic(t.topic), t])
  );

  const topics = [];
  const seen = new Set();
  const pushTopic = (normalized, displayTopic) => {
    if (seen.has(normalized)) return;
    seen.add(normalized);
    const evBucket = byTopic.get(normalized) || {};
    const storedBucket = stored.get(normalized);
    const evaluatedQuestions =
      storedBucket && Number(storedBucket.evaluatedMaximumMarks) > 0
        ? Number(storedBucket.evaluatedQuestions || 0)
        : Number(evBucket.evaluated || 0);
    const accuracy = storedBucket && Number(storedBucket.evaluatedMaximumMarks) > 0
      ? exactAccuracy(storedBucket.obtainedMarks, storedBucket.evaluatedMaximumMarks)
      : storedBucket
        ? round1(storedBucket.accuracy || 0)
        : evaluatedQuestions > 0
          ? round1(((evBucket.correct || 0) / evaluatedQuestions) * 100)
          : 0;

    const prev = previousTopicStats(previousAttempts, normalized);
    const cumulativeAttempts = prev.count + 1;
    const classification = config.classifyTopic(accuracy, evaluatedQuestions, cumulativeAttempts);

    const subtopics = [...(evBucket.subtopics ? evBucket.subtopics.values() : [])].map((sb) => ({
      subtopic: sb.subtopic,
      accuracy: sb.maximum > 0 ? exactAccuracy(sb.obtained, sb.maximum) : 0,
      evaluatedQuestions: sb.evaluated,
      incorrectAnswers: sb.incorrect,
    }));

    topics.push({
      topic: displayTopic,
      normalizedTopic: normalized,
      accuracy,
      classification,
      evaluatedQuestions,
      totalQuestions: Number(storedBucket?.totalQuestions || answers.filter((a) => normalizeTopic(a.topic) === normalized).length || 0),
      correctAnswers: Number(storedBucket?.correctAnswers ?? evBucket.correct ?? 0),
      incorrectAnswers: Number(storedBucket?.incorrectAnswers ?? evBucket.incorrect ?? 0),
      unansweredAnswers: Number(evBucket.unanswered || 0),
      partialAnswers: Number(storedBucket?.partialAnswers ?? evBucket.partial ?? 0),
      pendingAnswers: Number(storedBucket?.pendingAnswers ?? evBucket.pending ?? 0),
      obtainedMarks: Number(storedBucket?.obtainedMarks || 0),
      evaluatedMaximumMarks: Number(storedBucket?.evaluatedMaximumMarks || 0),
      conceptsToRevise: [...(evBucket.concepts || [])].slice(0, 8),
      subtopics,
      previousAccuracy: prev.latestAccuracy,
      previousAttemptCount: prev.count,
      accuracyDelta: prev.latestAccuracy === null ? null : round1(accuracy - prev.latestAccuracy),
      // filled by enrichment below
      whyImprovementNeeded: '',
      suggestedDurationMinutes: 0,
      practiceActivity: '',
      recommendedResources: [],
      recommendedVideos: [],
      learningSequence: [],
    });
  };

  (attempt.topicResults || []).forEach((t) => pushTopic(normalizeTopic(t.topic), String(t.topic)));
  answers.forEach((a) => pushTopic(normalizeTopic(a.topic), String(a.topic || 'General')));

  return topics;
}

function buildDifficultyWise(attempt) {
  const evalMap = evalByQuestionId(attempt);
  const map = new Map();
  (attempt.answers || []).forEach((ans, idx) => {
    const level = ['easy', 'medium', 'hard'].includes(ans.difficulty) ? ans.difficulty : (attempt.difficulty || 'easy');
    if (!map.has(level)) map.set(level, { difficulty: level, evaluated: 0, correct: 0, incorrect: 0, obtained: 0, maximum: 0 });
    const bucket = map.get(level);
    const ev = evalMap.get(String(ans.questionId)) || (attempt.evaluationResults || [])[idx];
    const status = ev ? ev.correctnessStatus : ans.isCorrect ? 'correct' : 'incorrect';
    if (status === 'pending') return;
    bucket.evaluated += 1;
    bucket.obtained += Number(ev?.marksObtained) || 0;
    bucket.maximum += Number(ev?.maximumMarks) || 0;
    if (status === 'correct') bucket.correct += 1;
    else if (status === 'incorrect') bucket.incorrect += 1;
  });
  return [...map.values()].map((b) => ({
    difficulty: b.difficulty,
    accuracy: b.maximum > 0 ? exactAccuracy(b.obtained, b.maximum) : b.evaluated > 0 ? round1((b.correct / b.evaluated) * 100) : 0,
    evaluatedQuestions: b.evaluated,
    correctAnswers: b.correct,
    incorrectAnswers: b.incorrect,
  }));
}
function detectPatterns({ attempt, topicWise, difficultyWise, previousAttempts }) {
  const patterns = [];

  // Repeated mistakes: same (topic, concept/subtopic) answered incorrectly
  // in at least two DISTINCT attempts (current included).
  const wrongByConcept = new Map();
  const allAttempts = [...previousAttempts, attempt];
  allAttempts.forEach((att) => {
    const evalMap = evalByQuestionId(att);
    const seenInAttempt = new Set();
    (att.answers || []).forEach((ans, idx) => {
      const ev = evalMap.get(String(ans.questionId)) || (att.evaluationResults || [])[idx];
      const status = ev ? ev.correctnessStatus : ans.isCorrect ? 'correct' : 'incorrect';
      if (status !== 'incorrect') return;
      const concepts = new Set();
      if (String(ans.subtopic || '').trim()) concepts.add(String(ans.subtopic).trim());
      ((ev && ev.missingConcepts) || []).forEach((c) => { if (String(c || '').trim()) concepts.add(String(c).trim()); });
      if (concepts.size === 0) concepts.add(String(ans.topic || 'General'));
      concepts.forEach((concept) => {
        const key = `${normalizeTopic(ans.topic)}::${concept.toLowerCase()}`;
        if (!wrongByConcept.has(key)) wrongByConcept.set(key, { topic: String(ans.topic || 'General'), concept, attempts: new Set(), count: 0 });
        const entry = wrongByConcept.get(key);
        entry.count += 1;
        entry.attempts.add(String(att._id));
      });
    });
  });
  [...wrongByConcept.values()]
    .filter((e) => e.attempts.size >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .forEach((e) => {
      patterns.push({
        type: 'repeated-mistake',
        topic: e.topic,
        concept: e.concept,
        message: `You have answered "${e.concept}" (${e.topic}) incorrectly across ${e.attempts.size} attempts (${e.count} questions). This concept needs focused revision.`,
        evidenceCount: e.count,
      });
    });

  // Difficulty-level weakness within this attempt (enough evidence only).
  difficultyWise.forEach((d) => {
    if (d.evaluatedQuestions >= 3 && d.accuracy < config.TOPIC_MODERATE_PERCENT) {
      patterns.push({
        type: 'difficulty-weakness',
        difficulty: d.difficulty,
        message: `Your accuracy at ${d.difficulty} difficulty was ${d.accuracy}% in this quiz — build up through easier practice on the same topics first.`,
        evidenceCount: d.evaluatedQuestions,
        currentAccuracy: d.accuracy,
      });
    }
  });

  // Per-topic change vs the previous attempt on that topic.
  topicWise.forEach((t) => {
    if (t.previousAccuracy === null || t.accuracyDelta === null) {
      if (t.classification === 'weak') {
        patterns.push({
          type: 'new-weak-topic',
          topic: t.topic,
          message: `New weak area identified: ${t.topic} at ${t.accuracy}% accuracy in this quiz.`,
          evidenceCount: t.evaluatedQuestions,
          currentAccuracy: t.accuracy,
        });
      }
      return;
    }
    if (t.accuracyDelta >= 10) {
      patterns.push({
        type: 'topic-improved',
        topic: t.topic,
        message: `Your ${t.topic} performance improved from ${t.previousAccuracy}% to ${t.accuracy}%. Keep practising to strengthen your understanding.`,
        evidenceCount: t.evaluatedQuestions,
        previousAccuracy: t.previousAccuracy,
        currentAccuracy: t.accuracy,
      });
    } else if (t.accuracyDelta <= -10) {
      patterns.push({
        type: 'topic-declined',
        topic: t.topic,
        message: `Your ${t.topic} performance changed from ${t.previousAccuracy}% previously to ${t.accuracy}% in this quiz — worth revisiting.`,
        evidenceCount: t.evaluatedQuestions,
        previousAccuracy: t.previousAccuracy,
        currentAccuracy: t.accuracy,
      });
    }
  });

  topicWise
    .filter((t) => t.classification === 'strong')
    .slice(0, 4)
    .forEach((t) => {
      patterns.push({
        type: 'strong-topic',
        topic: t.topic,
        message: `${t.topic} is a strength at ${t.accuracy}% accuracy — ready for harder material when you are.`,
        evidenceCount: t.evaluatedQuestions,
        currentAccuracy: t.accuracy,
      });
    });

  const unanswered = (attempt.answers || []).filter(isUnanswered).length;
  if (unanswered >= 2) {
    patterns.push({
      type: 'unanswered-pattern',
      message: `You left ${unanswered} questions unanswered in this quiz. Allow more time per question or practise under a timer to build pace.`,
      evidenceCount: unanswered,
    });
  }

  return patterns;
}

function historyContextFor(attempt, previousAttempts) {
  const all = [...previousAttempts, attempt].filter((a) => a.evaluationStatus !== 'provisional');
  const previous = previousAttempts.filter((a) => a.evaluationStatus !== 'provisional');
  const prevAvg = previous.length
    ? round1(previous.reduce((s, a) => s + (Number(a.percentage) || 0), 0) / previous.length)
    : null;

  let trendDirection = 'insufficient-data';
  let trendDelta = null;
  if (all.length >= 3) {
    const mid = Math.floor(all.length / 2);
    const first = all.slice(0, mid);
    const second = all.slice(mid);
    const avg = (list) => list.reduce((s, a) => s + (Number(a.percentage) || 0), 0) / list.length;
    trendDelta = round1(avg(second) - avg(first));
    trendDirection = trendDelta >= 5 ? 'improving' : trendDelta <= -5 ? 'declining' : 'stable';
  }

  return {
    trendDirection,
    trendDeltaPercent: trendDelta,
    previousAveragePercentage: prevAvg,
    totalPreviousAttempts: previous.length,
    scoreTrend: all.slice(-10).map((a) => ({
      attemptId: a._id,
      percentage: Number(a.percentage) || 0,
      completedAt: a.completedAt || null,
    })),
  };
}

function whyFor(topicEntry) {
  const { topic, accuracy, classification, incorrectAnswers, conceptsToRevise } = topicEntry;
  const conceptText = conceptsToRevise.length
    ? `, especially ${conceptsToRevise.slice(0, 3).join(', ')}`
    : '';
  if (classification === 'weak') {
    return `${topic} needs improvement: ${accuracy}% accuracy with ${incorrectAnswers} incorrect answer${incorrectAnswers === 1 ? '' : 's'}${conceptText}. Revisit the fundamentals of this topic before attempting harder questions.`;
  }
  if (classification === 'moderate') {
    return `${topic} is developing: ${accuracy}% accuracy with ${incorrectAnswers} incorrect answer${incorrectAnswers === 1 ? '' : 's'}${conceptText}. Targeted practice should consolidate this topic.`;
  }
  if (classification === 'insufficient-data') {
    return `${topic} has too few evaluated questions in this quiz (${topicEntry.evaluatedQuestions}) to classify reliably yet — accuracy was ${accuracy}%. Keep practising to build a clearer picture.`;
  }
  return '';
}

async function enrichTopics(topicWise, { subjectName, attemptDifficulty }) {
  const enriched = [];
  for (const t of topicWise) {
    const entry = { ...t };
    const needsWork = entry.classification === 'weak' || entry.classification === 'moderate';
    const earlySignal = entry.classification === 'insufficient-data' && entry.accuracy < config.TOPIC_MODERATE_PERCENT;
    if (needsWork || earlySignal) {
      const classificationForResources = needsWork ? entry.classification : 'weak';
      entry.recommendedResources = resourceService.buildSearchResources({
        topic: entry.topic,
        subject: subjectName,
        classification: classificationForResources,
        concepts: entry.conceptsToRevise,
        accuracy: entry.accuracy,
      });
      const videoResult = await youtubeService.getYouTubeRecommendations({
        topic: entry.topic,
        subject: subjectName,
        difficulty: attemptDifficulty,
        concepts: entry.conceptsToRevise,
      });
      entry.recommendedVideos = videoResult.videos;
      entry.videoSource = videoResult.source;
      if (videoResult.message) entry.videoNotice = videoResult.message;
      entry.learningSequence = resourceService.learningSequenceForTopic({
        topic: entry.topic,
        concepts: entry.conceptsToRevise,
        classification: classificationForResources,
      });
      entry.whyImprovementNeeded = whyFor(entry);
      entry.practiceActivity = `Take a short ${attemptDifficulty} practice quiz focused on ${entry.topic}${entry.conceptsToRevise.length ? ` (${entry.conceptsToRevise.slice(0, 2).join(', ')})` : ''}, then review the explanations for every miss.`;
      entry.suggestedDurationMinutes = entry.recommendedResources.reduce(
        (sum, r) => sum + (Number(r.durationMinutes) || 20),
        0
      ) + 20;
    } else if (entry.classification === 'strong') {
      entry.practiceActivity = `Stretch ${entry.topic} with harder ${attemptDifficulty === 'hard' ? 'advanced' : 'next-level'} questions to keep it sharp.`;
    }
    enriched.push(entry);
  }
  return enriched;
}

function slugify(text) {
  return String(text || 'topic').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'topic';
}

function buildStudyPlan(topicWise, { attemptId, evaluationStatus }) {
  const ordered = topicWise
    .filter((t) => ['weak', 'moderate'].includes(t.classification) || (t.classification === 'insufficient-data' && t.accuracy < config.TOPIC_MODERATE_PERCENT))
    .slice()
    .sort((a, b) => {
      const rank = (c) => (c === 'weak' ? 0 : c === 'moderate' ? 1 : 2);
      return rank(a.classification) - rank(b.classification) || a.accuracy - b.accuracy;
    });

  const days = [];
  let taskCounter = 0;
  const makeTask = (type, title, extras = {}) => {
    taskCounter += 1;
    return {
      taskId: `task-${taskCounter}-${slugify(title)}`,
      type,
      title,
      description: extras.description || '',
      topic: extras.topic || '',
      url: extras.url || '',
      resourceType: extras.resourceType || '',
      estimatedMinutes: extras.estimatedMinutes || 15,
      completed: false,
      completedAt: null,
    };
  };

  if (ordered.length === 0) {
    const strong = topicWise.filter((t) => t.classification === 'strong');
    days.push({
      day: 1,
      title: strong.length ? `Reinforce your strengths: ${strong[0].topic}` : 'Review and continue learning',
      estimatedMinutes: 30,
      tasks: [
        makeTask('review', 'Review your answers and explanations from this quiz', { estimatedMinutes: 15 }),
        makeTask('practice', 'Try a harder-difficulty quiz to stretch your strengths', { estimatedMinutes: 15 }),
      ],
    });
    return {
      planId: `plan-${attemptId}`,
      generatedForTopics: strong.map((t) => t.topic),
      totalEstimatedMinutes: 30,
      days,
      note: 'No weak topics were identified in this quiz, so the plan focuses on consolidation.',
    };
  }

  let dayNumber = 0;
  for (const t of ordered) {
    if (dayNumber >= 7) break;
    const isWeak = t.classification === 'weak';
    dayNumber += 1;
    const learnTasks = [];
    const firstResource = t.recommendedResources[0];
    if (firstResource) {
      learnTasks.push(makeTask('read', `Read: ${firstResource.title}`, {
        description: firstResource.description,
        topic: t.topic,
        url: firstResource.url,
        resourceType: firstResource.resourceType,
        estimatedMinutes: firstResource.durationMinutes || 20,
      }));
    }
    const firstVideo = t.recommendedVideos[0];
    if (firstVideo) {
      learnTasks.push(makeTask('video', firstVideo.kind === 'search-suggestion' ? `Watch a video: ${firstVideo.title}` : `Watch: ${firstVideo.title}`, {
        description: firstVideo.description,
        topic: t.topic,
        url: firstVideo.url,
        resourceType: 'video',
        estimatedMinutes: 15,
      }));
    }
    if (firstResource && t.recommendedResources[1]) {
      const second = t.recommendedResources[1];
      learnTasks.push(makeTask('read', `Work through: ${second.title}`, {
        topic: t.topic,
        url: second.url,
        resourceType: second.resourceType,
        estimatedMinutes: second.durationMinutes || 20,
      }));
    }
    days.push({
      day: dayNumber,
      title: `${isWeak ? 'Build foundations' : 'Strengthen'}: ${t.topic}`,
      estimatedMinutes: learnTasks.reduce((s, x) => s + x.estimatedMinutes, 0),
      tasks: learnTasks,
    });

    if (isWeak && dayNumber < 7) {
      dayNumber += 1;
      days.push({
        day: dayNumber,
        title: `Practise: ${t.topic}`,
        estimatedMinutes: 40,
        tasks: [
          makeTask('practice', `Solve practice problems on ${t.topic}`, {
            description: t.practiceActivity,
            topic: t.topic,
            url: (t.recommendedResources[2] || {}).url || '',
            resourceType: 'exercise',
            estimatedMinutes: 25,
          }),
          makeTask('quiz', `Take a short follow-up quiz on ${t.topic}`, {
            topic: t.topic,
            estimatedMinutes: 15,
          }),
        ],
      });
    }
  }

  if (dayNumber < 7) {
    dayNumber += 1;
    days.push({
      day: dayNumber,
      title: 'Review mistakes and reassess',
      estimatedMinutes: 25,
      tasks: [
        makeTask('review', 'Revisit the questions you missed and read their explanations', { estimatedMinutes: 10 }),
        makeTask('quiz', 'Attempt a new assessment on your focus topics', { estimatedMinutes: 15 }),
      ],
    });
  }

  return {
    planId: `plan-${attemptId}`,
    generatedForTopics: ordered.slice(0, 7).map((t) => t.topic),
    totalEstimatedMinutes: days.reduce((s, d) => s + d.estimatedMinutes, 0),
    days,
    note: evaluationStatus === 'provisional' ? 'This plan is based on the evaluated answers so far and will update when AI evaluation finishes.' : '',
  };
}

function restoreTaskCompletion(plan, existingDoc) {
  if (!existingDoc || !existingDoc.generatedStudyPlan) return plan;
  const done = new Map();
  ((existingDoc.generatedStudyPlan.days || [])).forEach((d) => {
    (d.tasks || []).forEach((t) => {
      if (t.completed) done.set(t.taskId, t.completedAt || null);
    });
  });
  if (done.size === 0) return plan;
  plan.days.forEach((d) => {
    d.tasks.forEach((t) => {
      if (done.has(t.taskId)) {
        t.completed = true;
        t.completedAt = done.get(t.taskId);
      }
    });
  });
  return plan;
}
async function rebuildClusterModelIfNeeded() {
  const existing = await PerformanceCluster.findOne({ modelKey: CLUSTER_MODEL_KEY }).lean();
  const ttlMs = config.CLUSTER_MODEL_TTL_HOURS * 60 * 60 * 1000;
  if (existing && existing.computedAt && Date.now() - new Date(existing.computedAt).getTime() < ttlMs) {
    return existing;
  }
  if (Date.now() - lastFailedClusterBuildAt < 60 * 60 * 1000) return existing || null;

  try {
    const attempts = await QuizAttempt.find({ evaluationStatus: 'finalized' })
      .select('userId percentage difficulty completedAt correctCount correctAnswers incorrectCount incorrectAnswers evaluationStatus')
      .lean();
    const generatedCounts = await Quiz.aggregate([{ $group: { _id: '$userId', count: { $sum: 1 } } }]);
    const generatedByUser = new Map(generatedCounts.map((g) => [String(g._id), g.count]));

    const byUser = new Map();
    attempts.forEach((a) => {
      const key = String(a.userId);
      if (!byUser.has(key)) byUser.set(key, []);
      byUser.get(key).push(a);
    });

    const entries = [];
    byUser.forEach((userAttempts, userId) => {
      if (userAttempts.length < config.CLUSTER_MIN_ATTEMPTS_PER_LEARNER) return;
      const { features } = clusteringService.extractLearnerFeatures(userAttempts, generatedByUser.get(userId) || userAttempts.length);
      entries.push({ key: userId, features });
    });

    const model = clusteringService.buildClusterModel(entries, {
      seed: CLUSTER_SEED,
      minLearners: config.CLUSTER_MIN_LEARNERS,
    });
    if (!model) {
      lastFailedClusterBuildAt = Date.now();
      return existing || null;
    }

    const doc = {
      modelKey: CLUSTER_MODEL_KEY,
      algorithm: 'k-means',
      version: 1,
      seed: model.seed,
      populationSize: model.populationSize,
      featureNames: model.featureNames,
      featureStats: model.featureStats,
      clusters: model.clusters.map((c) => ({
        clusterId: c.clusterId,
        label: c.label,
        description: c.description,
        centroid: c.centroid,
        learnerCount: c.learnerCount,
      })),
      iterations: model.iterations,
      converged: model.converged,
      computedAt: new Date(),
    };
    await PerformanceCluster.findOneAndUpdate(
      { modelKey: CLUSTER_MODEL_KEY },
      { $set: doc },
      { upsert: true, new: true }
    );
    return doc;
  } catch (err) {
    lastFailedClusterBuildAt = Date.now();
    return existing || null;
  }
}

async function clusterAssignmentFor(userId, learnerAttempts, generatedCount) {
  const insufficient = (note, populationSize = 0, modelComputedAt = null) => ({
    status: 'insufficient-data',
    clusterId: null,
    clusterLabel: null,
    populationSize,
    modelComputedAt,
    note,
  });

  try {
    const finalizedCount = (learnerAttempts || []).filter((a) => a.evaluationStatus !== 'provisional').length;
    if (finalizedCount < 3) {
      return insufficient('Your recommendations are based on your current quiz results and topic evidence. Personalized performance patterns (K-Means) will be available after more quiz history across learners is collected.');
    }
    const model = await rebuildClusterModelIfNeeded();
    if (!model || !model.clusters || model.clusters.length === 0) {
      return insufficient('Not enough learner performance data exists yet for reliable K-Means clustering, so no cluster is claimed. Your recommendations use topic-level evidence from your own quizzes.');
    }
    const { features } = clusteringService.extractLearnerFeatures(learnerAttempts, generatedCount);
    const stats = (model.featureStats || []).map((s) => ({ name: s.name, mean: s.mean, stdDev: s.stdDev, min: s.min, max: s.max }));
    const normalized = clusteringService.normalizeVector(features, stats);
    const idx = clusteringService.assignToNearest(normalized, model.clusters.map((c) => c.centroid));
    if (idx < 0) return insufficient('Cluster assignment was unavailable for this analysis.', model.populationSize, model.computedAt);
    return {
      status: 'assigned',
      clusterId: model.clusters[idx].clusterId,
      clusterLabel: model.clusters[idx].label,
      populationSize: model.populationSize,
      modelComputedAt: model.computedAt,
      note: 'Grouped with learners showing a similar performance pattern (K-Means over accuracy, trend, completion and difficulty features).',
    };
  } catch (err) {
    return {
      status: 'unavailable',
      clusterId: null,
      clusterLabel: null,
      populationSize: 0,
      modelComputedAt: null,
      note: 'Performance-pattern clustering is temporarily unavailable; recommendations below use your own quiz evidence only.',
    };
  }
}

async function syncDashboardRecommendations(userId, enrichedTopics, attempt) {
  for (const t of enrichedTopics) {
    if (t.classification !== 'weak') continue;
    const existing = await Recommendation.findOne({ userId, topicName: t.topic, status: 'pending' }).select('_id');
    if (existing) continue;
    await Recommendation.create({
      userId,
      topicId: null,
      topicName: t.topic,
      subjectId: attempt.subjectId || null,
      subjectName: attempt.subjectName || '',
      recommendationType: 'weak-topic',
      title: `Review ${t.topic}`,
      explanation: t.whyImprovementNeeded,
      suggestedActions: t.learningSequence.slice(0, 4),
      suggestedQuizDifficulty: (attempt.difficulty === 'hard' && t.accuracy >= 40) ? 'medium' : 'easy',
      status: 'pending',
      priority: t.accuracy < 40 ? 1 : 2,
      aiGenerated: false,
      sourceQuizAttemptId: attempt._id,
    }).catch(() => null);
  }
}

async function analyzeAttempt(user, quiz, attempt) {
  if (!attempt || !attempt._id) throw new Error('A saved quiz attempt is required for analysis');
  const userId = user && (user._id || user.id) ? String(user._id || user.id) : String(attempt.userId);
  const subjectName = (quiz && quiz.subjectName) || attempt.subjectName || '';

  const previousAttempts = await QuizAttempt.find({
    userId,
    _id: { $ne: attempt._id },
    evaluationStatus: 'finalized',
  })
    .sort({ completedAt: 1 })
    .limit(50)
    .select('percentage difficulty completedAt topicResults answers evaluationResults correctCount incorrectCount correctAnswers incorrectAnswers obtainedMarks evaluatedMaximumMarks')
    .lean();

  const topicWiseRaw = buildTopicWise(attempt, previousAttempts);
  const difficultyWise = buildDifficultyWise(attempt);
  const topicWise = await enrichTopics(topicWiseRaw, { subjectName, attemptDifficulty: attempt.difficulty || 'easy' });
  const patterns = detectPatterns({ attempt, topicWise, difficultyWise, previousAttempts });
  const history = historyContextFor(attempt, previousAttempts);

  const existingDoc = await LearningAnalysis.findOne({ quizAttemptId: attempt._id }).lean();
  let studyPlan = buildStudyPlan(topicWise, { attemptId: String(attempt._id), evaluationStatus: attempt.evaluationStatus });
  studyPlan = restoreTaskCompletion(studyPlan, existingDoc);

  const generatedCount = await Quiz.countDocuments({ userId }).catch(() => previousAttempts.length + 1);
  const learnerAttempts = [...previousAttempts, attempt];
  const clusterInfo = await clusterAssignmentFor(userId, learnerAttempts, generatedCount);

  const unanswered = (attempt.answers || []).filter(isUnanswered).length;
  const strongest = topicWise.slice().sort((a, b) => b.accuracy - a.accuracy)[0];
  const weakest = topicWise
    .filter((t) => ['weak', 'moderate'].includes(t.classification))
    .sort((a, b) => a.accuracy - b.accuracy)[0];
  const recommendationsCount = topicWise.filter((t) => t.recommendedResources.length > 0).length;

  let performanceSummary = `You scored ${attempt.percentage}% in this ${attempt.difficulty} quiz`;
  if (strongest && strongest.classification === 'strong') performanceSummary += `, with ${strongest.topic} as a clear strength (${strongest.accuracy}%)`;
  if (weakest) {
    performanceSummary += `${strongest && strongest.classification === 'strong' ? ' and' : ' —'} ${weakest.topic} needs attention (${weakest.accuracy}%, ${weakest.incorrectAnswers} incorrect)`;
  }
  performanceSummary += '.';
  if (weakest) {
    performanceSummary += recommendationsCount > 0
      ? ' Personalized resources, videos and a day-by-day study plan have been prepared below.'
      : ' Focused practice on the topics above will strengthen these areas.';
  } else if (!topicWise.some((t) => t.classification === 'strong')) {
    performanceSummary += ' More evaluated questions on these topics will make the classification more reliable.';
  }
  if (history.trendDirection === 'improving') performanceSummary += ' Your recent attempts show an improving trend.';
  if (history.trendDirection === 'declining') performanceSummary += ' Your recent attempts show a declining trend — revisiting earlier material may help.';
  if ((attempt.pendingCount || 0) > 0) performanceSummary += ' Some written answers are still being evaluated, so this analysis covers evaluated answers only and will update when evaluation finishes.';

  const overall = {
    percentage: Number(attempt.percentage) || 0,
    correctAnswers: Number(attempt.correctAnswers ?? attempt.correctCount) || 0,
    incorrectAnswers: Number(attempt.incorrectAnswers ?? attempt.incorrectCount) || 0,
    unansweredAnswers: unanswered,
    partialAnswers: Number(attempt.partialCount) || 0,
    pendingAnswers: Number(attempt.pendingCount) || 0,
    totalQuestions: Number(attempt.totalQuestions) || (attempt.answers || []).length,
    obtainedMarks: Number(attempt.obtainedMarks) || 0,
    evaluatedMaximumMarks: Number(attempt.evaluatedMaximumMarks) || 0,
    timeTakenSeconds: Number(attempt.timeTaken) || 0,
    passed: Boolean(attempt.passed),
    evaluationStatus: attempt.evaluationStatus || 'finalized',
  };

  const focusTopics = topicWise.filter((t) => t.recommendedResources.length > 0);
  const recommendations = focusTopics.map((t) => ({
    topic: t.topic,
    classification: t.classification,
    accuracy: t.accuracy,
    conceptsToRevise: t.conceptsToRevise,
    whyImprovementNeeded: t.whyImprovementNeeded,
    resources: t.recommendedResources,
    videos: t.recommendedVideos,
    videoSource: t.videoSource || null,
    learningSequence: t.learningSequence,
    suggestedDurationMinutes: t.suggestedDurationMinutes,
    practiceActivity: t.practiceActivity,
  }));

  const doc = {
    userId,
    quizAttemptId: attempt._id,
    quizId: attempt.quizId || (quiz && quiz._id) || null,
    subjectId: attempt.subjectId || (quiz && quiz.subjectId) || null,
    subjectName,
    difficulty: ['easy', 'medium', 'hard'].includes(attempt.difficulty) ? attempt.difficulty : 'easy',
    overallPerformance: overall,
    performanceSummary,
    topicWisePerformance: topicWise,
    difficultyWisePerformance: difficultyWise,
    strongTopics: topicWise.filter((t) => t.classification === 'strong').map((t) => t.topic),
    moderateTopics: topicWise.filter((t) => t.classification === 'moderate').map((t) => t.topic),
    weakTopics: topicWise.filter((t) => t.classification === 'weak').map((t) => t.topic),
    insufficientDataTopics: topicWise.filter((t) => t.classification === 'insufficient-data').map((t) => t.topic),
    identifiedPatterns: patterns,
    historyContext: history,
    clusterInfo,
    recommendations,
    generatedStudyPlan: {
      planId: studyPlan.planId,
      generatedForTopics: studyPlan.generatedForTopics,
      totalEstimatedMinutes: studyPlan.totalEstimatedMinutes,
      days: studyPlan.days,
    },
    generatedBy: 'rule-based',
  };

  const saved = existingDoc
    ? await LearningAnalysis.findOneAndUpdate({ quizAttemptId: attempt._id }, { $set: doc }, { new: true })
    : await LearningAnalysis.create(doc);

  // Best-effort side effects: persisted resources + dashboard cards.
  try {
    for (const t of focusTopics) {
      await resourceService.persistResources(userId, t.recommendedResources, {
        subjectId: attempt.subjectId || null,
        sourceQuizAttemptId: attempt._id,
      });
    }
    await syncDashboardRecommendations(userId, topicWise, attempt);
  } catch (err) {
    console.warn('Analysis side effects (resources/recommendations) partially failed:', err.message);
  }

  return saved;
}

async function findAnalysisForUser(userId, attemptId) {
  if (!attemptId) return null;
  return LearningAnalysis.findOne({ quizAttemptId: attemptId, userId }).lean();
}

async function findLatestAnalysis(userId) {
  return LearningAnalysis.findOne({ userId }).sort({ createdAt: -1 }).lean();
}

module.exports = {
  analyzeAttempt,
  findAnalysisForUser,
  findLatestAnalysis,
  // exported for unit tests
  _buildTopicWise: buildTopicWise,
  _detectPatterns: detectPatterns,
  _buildStudyPlan: buildStudyPlan,
  _clusterAssignmentFor: clusterAssignmentFor,
};
