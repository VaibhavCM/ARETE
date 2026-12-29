const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const QuizAttempt = require('../models/QuizAttempt');
const LearningProgress = require('../models/LearningProgress');
const LearningActivity = require('../models/LearningActivity');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const Quiz = require('../models/Quiz');

// Shared optional filters for analytics endpoints:
// ?subjectId=&difficulty=easy|medium|hard&from=YYYY-MM-DD&to=YYYY-MM-DD
const parseFilters = (req) => {
  const filters = {};
  if (req.query.subjectId) filters.subjectId = req.query.subjectId;
  if (['easy', 'medium', 'hard'].includes(req.query.difficulty)) {
    filters.difficulty = req.query.difficulty;
  }
  if (['normal', 'document'].includes(req.query.sourceType)) {
    filters.sourceType = req.query.sourceType;
  }
  const dateFilter = {};
  if (req.query.from) {
    const from = new Date(req.query.from);
    if (!Number.isNaN(from.getTime())) dateFilter.$gte = from;
  }
  if (req.query.to) {
    const to = new Date(req.query.to);
    if (!Number.isNaN(to.getTime())) {
      to.setHours(23, 59, 59, 999);
      dateFilter.$lte = to;
    }
  }
  return { filters, dateFilter };
};

const attemptQueryFor = (userId, req) => {
  const { filters, dateFilter } = parseFilters(req);
  const query = { userId, ...filters };
  if (Object.keys(dateFilter).length > 0) query.completedAt = dateFilter;
  return query;
};

// Shared normal-vs-document performance split. Legacy attempts without a
// sourceType field are grouped with normal quizzes so historical data is
// never dropped. The weighted average keeps mixed legacy buckets correct.
const sourceTypePerformanceFor = async (userId) => {
  const rows = await QuizAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $group: { _id: '$sourceType', attempts: { $sum: 1 }, avg: { $avg: '$percentage' } } },
  ]);
  const normalRows = rows.filter((r) => r._id !== 'document');
  const docRow = rows.find((r) => r._id === 'document');
  const normalAttempts = normalRows.reduce((s, r) => s + (r.attempts || 0), 0);
  const normalWeighted = normalRows.reduce((s, r) => s + (r.avg || 0) * (r.attempts || 0), 0);
  return {
    normal: {
      attempts: normalAttempts,
      averagePercentage: normalAttempts
        ? Math.round((normalWeighted / normalAttempts) * 100) / 100
        : 0,
    },
    document: {
      attempts: docRow?.attempts || 0,
      averagePercentage: docRow ? Math.round((docRow.avg || 0) * 100) / 100 : 0,
    },
  };
};

// @desc    Get performance overview
// @route   GET /api/performance/overview
// @access  Private
const getPerformanceOverview = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  // Aggregation in MongoDB instead of loading every attempt document
  // (with its answers/evaluation payloads) into memory. Identical
  // definitions: totals are sums, average is the mean per-attempt %.
  const [agg] = await QuizAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    {
      $group: {
        _id: null,
        totalQuizzes: { $sum: 1 },
        totalQuestionsAttempted: { $sum: '$totalQuestions' },
        totalCorrect: { $sum: '$correctAnswers' },
        totalIncorrect: { $sum: '$incorrectAnswers' },
        avgPercentage: { $avg: '$percentage' },
        allTopicNames: { $push: '$topicNames' },
      },
    },
  ]);

  const totalQuizzes = agg?.totalQuizzes || 0;
  const totalQuestionsAttempted = agg?.totalQuestionsAttempted || 0;
  const totalCorrect = agg?.totalCorrect || 0;
  const totalIncorrect = agg?.totalIncorrect || 0;
  const averagePercentage =
    totalQuizzes > 0 ? Math.round((agg.avgPercentage || 0) * 100) / 100 : 0;

  // Unique topics covered (flattened topic-name strings only)
  const uniqueTopics = new Set();
  (agg?.allTopicNames || []).forEach((names) => {
    (names || []).forEach((t) => uniqueTopics.add(t));
  });

  // Independent reads: run in parallel to reduce overview latency.
  const [activities, recentAttempts, sourceTypePerformance] = await Promise.all([
    LearningActivity.find({ userId }).sort({ date: -1 }).limit(50).select('date').lean(),
    QuizAttempt.find({ userId })
      .select('subjectId topicNames difficulty score totalQuestions percentage sourceType completedAt')
      .sort({ completedAt: -1 })
      .limit(5)
      .lean(),
    sourceTypePerformanceFor(userId),
  ]);

  // Count distinct days with activity; multiple activities on the same
  // day must count once (the previous index-based logic broke early).
  const activityDays = new Set(
    activities.map((a) => {
      const d = new Date(a.date);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    })
  );

  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  while (activityDays.has(cursor.getTime())) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  res.json({
    success: true,
    data: {
      totalQuizzes,
      totalQuestionsAttempted,
      totalCorrect,
      totalIncorrect,
      averagePercentage,
      uniqueTopicsCovered: uniqueTopics.size,
      learningStreak: streak,
      sourceTypePerformance,
      recentAttempts: recentAttempts.map((a) => ({
        _id: a._id,
        subject: a.subjectId,
        topics: a.topicNames,
        difficulty: a.difficulty,
        score: a.score,
        totalQuestions: a.totalQuestions,
        percentage: a.percentage,
        sourceType: a.sourceType || 'normal',
        completedAt: a.completedAt,
      })),
    },
  });
});

// @desc    Get subject-wise performance
// @route   GET /api/performance/subjects
// @access  Private
const getSubjectPerformance = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const attempts = await QuizAttempt.find(attemptQueryFor(userId, req))
    .select('subjectId subjectName totalQuestions correctAnswers percentage obtainedMarks evaluatedMaximumMarks totalMarks pendingCount')
    .lean();

  const subjectMap = {};

  attempts.forEach((a) => {
    // Attempts on custom (typed) subjects have no subjectId.
    const subjId = a.subjectId ? a.subjectId.toString() : `custom:${a.subjectName || 'General'}`;
    if (!subjectMap[subjId]) {
      subjectMap[subjId] = {
        subjectId: subjId,
        subjectName: a.subjectName || '',
        totalAttempts: 0,
        totalQuestions: 0,
        totalCorrect: 0,
        percentages: [],
        obtainedMarks: 0,
        evaluatedMaximumMarks: 0,
      };
    }
    subjectMap[subjId].totalAttempts++;
    subjectMap[subjId].totalQuestions += a.totalQuestions;
    subjectMap[subjId].totalCorrect += a.correctAnswers;
    subjectMap[subjId].percentages.push(a.percentage);
    // Marks-based accumulation over EVALUATED marks only (written
    // partial marks count; pending maximums are excluded). Legacy
    // finalized attempts without evaluatedMaximumMarks fall back to
    // totalMarks; count-based fallback applies when no marks exist.
    const denom =
      (a.evaluatedMaximumMarks || 0) > 0
        ? a.evaluatedMaximumMarks
        : (a.pendingCount || 0) > 0
          ? 0
          : a.totalMarks || 0;
    subjectMap[subjId].obtainedMarks += a.obtainedMarks || 0;
    subjectMap[subjId].evaluatedMaximumMarks += denom;
  });

  // Batch lookup subjects (avoids N+1 queries).
  const subjectIds = Object.keys(subjectMap).filter((id) => /^[0-9a-fA-F]{24}$/.test(id));
  const subjects = subjectIds.length
    ? await Subject.find({ _id: { $in: subjectIds } }).select('name color icon').lean()
    : [];
  const subjectById = new Map(subjects.map((s) => [s._id.toString(), s]));

  const result = Object.entries(subjectMap).map(([subjId, data]) => {
    const subject = subjectById.get(subjId) || null;
    const averagePercentage =
      data.evaluatedMaximumMarks > 0
        ? Math.round((data.obtainedMarks / data.evaluatedMaximumMarks) * 100)
        : data.totalQuestions > 0
          ? Math.round((data.totalCorrect / data.totalQuestions) * 100)
          : 0;

    return {
      subjectId: subjId,
      subjectName: subject ? subject.name : data.subjectName || 'Unknown',
      subjectColor: subject ? subject.color : '#6366f1',
      subjectIcon: subject ? subject.icon : '📚',
      totalAttempts: data.totalAttempts,
      totalQuestions: data.totalQuestions,
      totalCorrect: data.totalCorrect,
      averagePercentage,
    };
  });

  result.sort((a, b) => b.averagePercentage - a.averagePercentage);

  res.json({
    success: true,
    data: result,
  });
});

// @desc    Get topic-wise performance
// @route   GET /api/performance/topics
// @access  Private
const getTopicPerformance = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  // Projection only: topic analytics never need full answer payloads.
  const attempts = await QuizAttempt.find(attemptQueryFor(userId, req))
    .select('topicResults')
    .lean();

  const topicMap = {};

  attempts.forEach((a) => {
    a.topicResults.forEach((tr) => {
      if (!topicMap[tr.topic]) {
        topicMap[tr.topic] = {
          topic: tr.topic,
          totalAttempts: 0,
          totalQuestions: 0,
          totalCorrect: 0,
          accuracies: [],
          obtainedMarks: 0,
          evaluatedMaximumMarks: 0,
          evaluatedQuestions: 0,
        };
      }
      topicMap[tr.topic].totalAttempts++;
      topicMap[tr.topic].totalQuestions += tr.totalQuestions;
      topicMap[tr.topic].totalCorrect += tr.correctAnswers;
      topicMap[tr.topic].accuracies.push(tr.accuracy);
      // Marks-based, evaluated-only sums: written partial marks count
      // toward the topic average; pending answers are excluded from
      // both marks and the evidence count. Legacy buckets fall back to
      // total-minus-pending / maximumMarks when the evaluated fields
      // are absent (0).
      const evaluatedQ =
        (tr.evaluatedQuestions || 0) > 0
          ? tr.evaluatedQuestions
          : Math.max(0, (tr.totalQuestions || 0) - (tr.pendingAnswers || 0));
      const evaluatedMax =
        (tr.evaluatedMaximumMarks || 0) > 0
          ? tr.evaluatedMaximumMarks
          : (tr.pendingAnswers || 0) > 0
            ? 0
            : tr.maximumMarks || 0;
      topicMap[tr.topic].evaluatedQuestions += evaluatedQ;
      topicMap[tr.topic].obtainedMarks += tr.obtainedMarks || 0;
      topicMap[tr.topic].evaluatedMaximumMarks += evaluatedMax;
    });
  });

  const result = Object.entries(topicMap).map(([topicName, data]) => {
    const averagePercentage =
      data.evaluatedMaximumMarks > 0
        ? Math.round((data.obtainedMarks / data.evaluatedMaximumMarks) * 100)
        : data.totalQuestions > 0
          ? Math.round((data.totalCorrect / data.totalQuestions) * 100)
          : 0;

    // Same evidence rule as LearningProgress flags: not enough EVALUATED
    // data yet means neither weak nor strong.
    const hasEvidence = data.evaluatedQuestions >= 5 || data.totalAttempts >= 2;

    return {
      topic: topicName,
      totalAttempts: data.totalAttempts,
      totalQuestions: data.totalQuestions,
      totalCorrect: data.totalCorrect,
      obtainedMarks: Math.round(data.obtainedMarks * 10) / 10,
      evaluatedMaximumMarks: data.evaluatedMaximumMarks,
      averagePercentage,
      isWeak: hasEvidence && averagePercentage < 50,
      isStrong: hasEvidence && averagePercentage >= 75,
    };
  });

  result.sort((a, b) => a.averagePercentage - b.averagePercentage);

  res.json({
    success: true,
    data: result,
  });
});

// Evidence requirement shared by weak/strong classification: a topic is
// only labelled from enough evaluated data (>= 5 evaluated questions or
// >= 2 attempts). A single short quiz never brands a topic weak/strong.
const hasEvidenceClause = {
  $or: [{ totalQuestions: { $gte: 5 } }, { totalAttempts: { $gte: 2 } }],
};

// @desc    Get weak topics
// @route   GET /api/performance/weak-topics
// @access  Private
const getWeakTopics = asyncHandler(async (req, res) => {
  const progress = await LearningProgress.find({
    userId: req.user.id,
    $and: [
      { $or: [{ isWeak: true }, { averagePercentage: { $lt: 50 } }] },
      hasEvidenceClause,
    ],
  }).sort({ averagePercentage: 1 });

  res.json({
    success: true,
    count: progress.length,
    data: progress.map((p) => ({
      topicId: p.topicId,
      topicName: p.topicName,
      subjectId: p.subjectId,
      subjectName: p.subjectName || '',
      isCustom: !p.topicId,
      averagePercentage: p.averagePercentage,
      totalAttempts: p.totalAttempts,
      currentLevel: p.currentLevel,
      lastPracticedAt: p.lastPracticedAt,
    })),
  });
});

// @desc    Get strong topics
// @route   GET /api/performance/strong-topics
// @access  Private
const getStrongTopics = asyncHandler(async (req, res) => {
  const progress = await LearningProgress.find({
    userId: req.user.id,
    $and: [
      { $or: [{ isStrong: true }, { averagePercentage: { $gte: 75 } }] },
      hasEvidenceClause,
    ],
  }).sort({ averagePercentage: -1 });

  res.json({
    success: true,
    count: progress.length,
    data: progress.map((p) => ({
      topicId: p.topicId,
      topicName: p.topicName,
      subjectId: p.subjectId,
      subjectName: p.subjectName || '',
      isCustom: !p.topicId,
      averagePercentage: p.averagePercentage,
      totalAttempts: p.totalAttempts,
      currentLevel: p.currentLevel,
      lastPracticedAt: p.lastPracticedAt,
    })),
  });
});

// @desc    Get quiz history
// @route   GET /api/performance/history
// @access  Private
const getQuizHistory = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;

  const query = attemptQueryFor(req.user.id, req);

  const [attempts, total] = await Promise.all([
    QuizAttempt.find(query).sort({ completedAt: -1 }).skip(startIndex).limit(limit).lean(),
    QuizAttempt.countDocuments(query),
  ]);

  res.json({
    success: true,
    count: attempts.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: attempts.map((a) => ({
      _id: a._id,
      subjectId: a.subjectId,
      topics: a.topicNames,
      difficulty: a.difficulty,
      score: a.score,
      totalQuestions: a.totalQuestions,
      correctAnswers: a.correctAnswers,
      incorrectAnswers: a.incorrectAnswers,
      percentage: a.percentage,
      timeTaken: a.timeTaken,
      sourceType: a.sourceType,
      completedAt: a.completedAt,
      aiAnalysis: a.aiAnalysis,
    })),
  });
});

// @desc    Filterable trend series for charts (score trend, monthly
//          averages, difficulty comparison, weekly learning activity)
// @route   GET /api/performance/trends
// @access  Private
const getPerformanceTrends = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { dateFilter } = parseFilters(req);
  const activityQuery = { userId };
  if (Object.keys(dateFilter).length > 0) {
    activityQuery.date = dateFilter;
  } else {
    const start = new Date();
    start.setDate(start.getDate() - 83);
    start.setHours(0, 0, 0, 0);
    activityQuery.date = { $gte: start };
  }

  const [attempts, activities] = await Promise.all([
    QuizAttempt.find(attemptQueryFor(userId, req))
      .select('completedAt percentage difficulty topicNames sourceType')
      .sort({ completedAt: 1 })
      .lean(),
    LearningActivity.find(activityQuery).sort({ date: 1 }).select('date').lean(),
  ]);

  const scoreTrend = attempts.map((a) => ({
    date: a.completedAt,
    percentage: a.percentage,
    topic: (a.topicNames || []).join(', ') || 'General',
    difficulty: a.difficulty,
  }));

  const monthMap = {};
  attempts.forEach((a) => {
    const d = new Date(a.completedAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!monthMap[key]) monthMap[key] = { month: key, percentages: [], attempts: 0 };
    monthMap[key].percentages.push(a.percentage);
    monthMap[key].attempts += 1;
  });
  const monthlyTrend = Object.values(monthMap)
    .sort((x, y) => x.month.localeCompare(y.month))
    .map((m) => ({
      month: m.month,
      attempts: m.attempts,
      averagePercentage:
        Math.round((m.percentages.reduce((s, p) => s + p, 0) / m.percentages.length) * 100) / 100,
    }));

  const difficultyComparison = {};
  for (const level of ['easy', 'medium', 'hard']) {
    const group = attempts.filter((a) => a.difficulty === level);
    difficultyComparison[level] = {
      attempts: group.length,
      averagePercentage:
        group.length > 0
          ? Math.round((group.reduce((s, a) => s + a.percentage, 0) / group.length) * 100) / 100
          : 0,
    };
  }

  // Weekly learning activity (activities already fetched in parallel above).
  const weekMap = {};
  activities.forEach((act) => {
    const d = new Date(act.date);
    const monday = new Date(d);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const key = monday.toISOString().slice(0, 10);
    weekMap[key] = (weekMap[key] || 0) + 1;
  });
  const weeklyActivity = Object.entries(weekMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, count]) => ({ weekStart, activities: count }));

  // Keep the normal/document split in sync with the overview endpoint, but
  // derived from the already-filtered attempts so the active subject /
  // difficulty / date filters are honored. Legacy attempts without a
  // sourceType are grouped with normal quizzes.
  const normalPct = attempts
    .filter((a) => a.sourceType !== 'document')
    .map((a) => a.percentage || 0);
  const docPct = attempts
    .filter((a) => a.sourceType === 'document')
    .map((a) => a.percentage || 0);
  const averageOf = (values) =>
    values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100 : 0;
  const sourceTypePerformance = {
    normal: { attempts: normalPct.length, averagePercentage: averageOf(normalPct) },
    document: { attempts: docPct.length, averagePercentage: averageOf(docPct) },
  };

  res.json({
    success: true,
    data: {
      scoreTrend,
      monthlyTrend,
      difficultyComparison,
      weeklyActivity,
      totalAttempts: attempts.length,
      sourceTypePerformance,
    },
  });
});

// @desc    Build the pre-filled quiz-generator payload for practicing a
//          topic ("Practice This Topic"). Works for catalog topics
//          (ids) and custom topics (names) alike.
// @route   POST /api/performance/practice
// @access  Private
const getPracticePayload = asyncHandler(async (req, res) => {
  const {
    topicId = null,
    topicName = '',
    topic,
    subjectId = null,
    subjectName = '',
    difficulty = 'easy',
  } = req.body || {};

  const resolvedTopic = String(topicName || topic || '').trim().slice(0, 80);
  if (!topicId && !resolvedTopic && !subjectId && !String(subjectName || '').trim()) {
    const err = new Error('Provide a topicId or a topic/subject name to practice');
    err.statusCode = 400;
    throw err;
  }

  res.json({
    success: true,
    data: {
      subjectId: subjectId || null,
      subjectName: String(subjectName || '').trim().slice(0, 80),
      topicIds: topicId ? [topicId] : [],
      customTopics: !topicId && resolvedTopic ? [resolvedTopic] : [],
      topic: resolvedTopic,
      difficulty: ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'easy',
      quizType: 'practice',
      // Ready-to-use deep link into the quiz generator form.
      quizUrl: uriForPractice({ subjectId, subjectName, topicId, topic: resolvedTopic, difficulty }),
    },
  });
});

function uriForPractice({ subjectId, subjectName, topicId, topic, difficulty }) {
  const params = new URLSearchParams();
  if (subjectId) params.set('subjectId', subjectId);
  if (subjectName) params.set('subjectName', subjectName);
  if (topicId) params.set('topicId', topicId);
  if (topic) params.set('topics', topic);
  if (difficulty) params.set('difficulty', difficulty);
  const qs = params.toString();
  return qs ? `/quiz?${qs}` : '/quiz';
}

// @desc    Get the personalized performance analysis for one of the
//          learner's own attempts (404 for other learners' attempts —
//          ownership is enforced by scoping every query to req.user).
// @route   GET /api/performance/analysis/:attemptId
// @access  Private (own data only)
const performanceAnalysisService = require('../services/performanceAnalysisService');
const { normalizeTopic } = require('../services/certificateService');

const getAttemptAnalysis = asyncHandler(async (req, res) => {
  const attempt = await QuizAttempt.findOne({ _id: req.params.attemptId, userId: req.user.id }).select('_id');
  if (!attempt) {
    const err = new Error('Quiz attempt not found');
    err.statusCode = 404;
    throw err;
  }
  const analysis = await performanceAnalysisService.findAnalysisForUser(req.user.id, req.params.attemptId);
  if (!analysis) {
    const err = new Error('No performance analysis has been generated for this attempt yet');
    err.statusCode = 404;
    err.code = 'ANALYSIS_NOT_FOUND';
    throw err;
  }
  res.json({ success: true, data: analysis });
});

// @desc    Generate (or regenerate) the analysis for one of the learner's
//          own attempts. Idempotent: exactly one LearningAnalysis exists
//          per attempt; study-plan task completion is preserved.
// @route   POST /api/performance/analysis/:attemptId/generate
// @access  Private (own data only)
const generateAttemptAnalysis = asyncHandler(async (req, res) => {
  const attempt = await QuizAttempt.findOne({ _id: req.params.attemptId, userId: req.user.id });
  if (!attempt) {
    const err = new Error('Quiz attempt not found');
    err.statusCode = 404;
    throw err;
  }
  const quiz = await Quiz.findById(attempt.quizId);
  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }
  const analysis = await performanceAnalysisService.analyzeAttempt(req.user, quiz, attempt);
  res.json({ success: true, data: analysis });
});

// @desc    Topic performance history with actual previous-vs-current
//          comparisons (improvement tracking). Paginated by topic.
// @route   GET /api/performance/topic-history?page=&limit=
// @access  Private (own data only)
const getTopicHistory = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

  const attempts = await QuizAttempt.find({ userId: req.user.id, evaluationStatus: 'finalized' })
    .sort({ completedAt: 1 })
    .select('topicResults difficulty completedAt')
    .lean();

  const byTopic = new Map();
  attempts.forEach((att) => {
    (att.topicResults || []).forEach((tr) => {
      const normalized = normalizeTopic(tr.topic);
      if (!normalized) return;
      if (!byTopic.has(normalized)) byTopic.set(normalized, { topic: tr.topic, series: [] });
      const accuracy =
        Number(tr.evaluatedMaximumMarks) > 0
          ? Math.round((Number(tr.obtainedMarks) / Number(tr.evaluatedMaximumMarks)) * 1000) / 10
          : Math.round((Number(tr.accuracy) || 0) * 10) / 10;
      byTopic.get(normalized).series.push({
        attemptId: att._id,
        accuracy,
        difficulty: att.difficulty,
        evaluatedQuestions: Number(tr.evaluatedQuestions) || Number(tr.totalQuestions) || 0,
        completedAt: att.completedAt,
      });
    });
  });

  const topics = [...byTopic.values()]
    .map((entry) => {
      entry.series = entry.series.map((point, i) => ({
        ...point,
        deltaFromPrevious: i === 0 ? null : Math.round((point.accuracy - entry.series[i - 1].accuracy) * 10) / 10,
      }));
      const latest = entry.series[entry.series.length - 1];
      const previous = entry.series.length > 1 ? entry.series[entry.series.length - 2] : null;
      return {
        topic: entry.topic,
        normalizedTopic: normalizeTopic(entry.topic),
        attemptCount: entry.series.length,
        currentAccuracy: latest ? latest.accuracy : null,
        previousAccuracy: previous ? previous.accuracy : null,
        accuracyDelta: previous && latest ? Math.round((latest.accuracy - previous.accuracy) * 10) / 10 : null,
        lastPracticedAt: latest ? latest.completedAt : null,
        series: entry.series,
      };
    })
    .sort((a, b) => new Date(b.lastPracticedAt || 0) - new Date(a.lastPracticedAt || 0));

  const total = topics.length;
  const paged = topics.slice((page - 1) * limit, page * limit);
  res.json({
    success: true,
    count: paged.length,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    data: paged,
  });
});

// Per-document performance, strictly separate from normal quiz
// performance. Attempts carry documentId (copied at submission); legacy
// attempts without it are resolved through their quiz's documentId.
// Response per document: totals, correct/incorrect, average + best score,
// per-difficulty breakdown (easy/medium/hard/mixed), per-topic accuracy,
// and the chronological score series for improvement-over-time.
async function documentPerformanceFor(userId, onlyDocumentId = null) {
  const attempts = await QuizAttempt.find({ userId, sourceType: 'document' })
    .select('quizId documentId difficulty percentage correctAnswers incorrectAnswers totalQuestions topicResults completedAt')
    .sort({ completedAt: 1 })
    .lean();

  const quizIds = [...new Set(attempts.filter((a) => !a.documentId && a.quizId).map((a) => String(a.quizId)))];
  const quizDocMap = new Map();
  if (quizIds.length > 0) {
    const quizzes = await Quiz.find({ _id: { $in: quizIds } }).select('_id documentId').lean();
    quizzes.forEach((q) => { if (q.documentId) quizDocMap.set(String(q._id), String(q.documentId)); });
  }

  // Document metadata (name) for owned documents that still exist.
  const docIds = [...new Set(attempts.map((a) => {
    const id = a.documentId ? String(a.documentId) : quizDocMap.get(String(a.quizId));
    return id || null;
  }).filter(Boolean))];
  const docNameMap = new Map();
  if (docIds.length > 0) {
    const Document = require('../models/Document');
    const docs = await Document.find({ _id: { $in: docIds }, userId }).select('_id originalName mainSubject').lean();
    docs.forEach((d) => docNameMap.set(String(d._id), { originalName: d.originalName, mainSubject: d.mainSubject || '' }));
  }

  const byDocument = new Map();
  for (const a of attempts) {
    const docId = a.documentId ? String(a.documentId) : quizDocMap.get(String(a.quizId));
    if (!docId) continue;
    if (onlyDocumentId && docId !== String(onlyDocumentId)) continue;
    if (!byDocument.has(docId)) {
      byDocument.set(docId, {
        documentId: docId,
        documentName: (docNameMap.get(docId) || {}).originalName || null,
        mainSubject: (docNameMap.get(docId) || {}).mainSubject || '',
        totalQuizzes: 0,
        totalQuestions: 0,
        correctAnswers: 0,
        incorrectAnswers: 0,
        percentages: [],
        byDifficulty: {},
        topics: {},
        series: [],
      });
    }
    const bucket = byDocument.get(docId);
    bucket.totalQuizzes += 1;
    bucket.totalQuestions += a.totalQuestions || 0;
    bucket.correctAnswers += a.correctAnswers || 0;
    bucket.incorrectAnswers += a.incorrectAnswers || 0;
    bucket.percentages.push(a.percentage || 0);
    bucket.series.push({ attemptId: a._id, percentage: a.percentage || 0, difficulty: a.difficulty, completedAt: a.completedAt });

    const level = ['easy', 'medium', 'hard', 'mixed'].includes(a.difficulty) ? a.difficulty : 'easy';
    if (!bucket.byDifficulty[level]) bucket.byDifficulty[level] = { attempts: 0, percentages: [], correctAnswers: 0, incorrectAnswers: 0 };
    const dl = bucket.byDifficulty[level];
    dl.attempts += 1;
    dl.percentages.push(a.percentage || 0);
    dl.correctAnswers += a.correctAnswers || 0;
    dl.incorrectAnswers += a.incorrectAnswers || 0;

    (a.topicResults || []).forEach((tr) => {
      const key = String(tr.topic || 'General');
      if (!bucket.topics[key]) bucket.topics[key] = { topic: key, attempts: 0, accuracies: [], correctAnswers: 0, incorrectAnswers: 0 };
      const tb = bucket.topics[key];
      tb.attempts += 1;
      tb.accuracies.push(tr.accuracy || 0);
      tb.correctAnswers += tr.correctAnswers || 0;
      tb.incorrectAnswers += tr.incorrectAnswers || 0;
    });
  }

  const averageOf = (values) => (values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100 : 0);
  return [...byDocument.values()].map((b) => ({
    documentId: b.documentId,
    documentName: b.documentName,
    mainSubject: b.mainSubject,
    totalQuizzes: b.totalQuizzes,
    totalQuestions: b.totalQuestions,
    correctAnswers: b.correctAnswers,
    incorrectAnswers: b.incorrectAnswers,
    averagePercentage: averageOf(b.percentages),
    bestPercentage: b.percentages.length ? Math.max(...b.percentages) : 0,
    byDifficulty: Object.fromEntries(Object.entries(b.byDifficulty).map(([level, d]) => [level, {
      attempts: d.attempts,
      averagePercentage: averageOf(d.percentages),
      bestPercentage: d.percentages.length ? Math.max(...d.percentages) : 0,
      correctAnswers: d.correctAnswers,
      incorrectAnswers: d.incorrectAnswers,
    }])),
    topics: Object.values(b.topics).map((t) => ({
      topic: t.topic,
      attempts: t.attempts,
      correctAnswers: t.correctAnswers,
      incorrectAnswers: t.incorrectAnswers,
      averageAccuracy: averageOf(t.accuracies),
    })).sort((x, y) => x.averageAccuracy - y.averageAccuracy),
    series: b.series,
  }));
}

const getDocumentPerformanceList = asyncHandler(async (req, res) => {
  const documents = await documentPerformanceFor(req.user.id);
  res.json({ success: true, count: documents.length, data: documents });
});

const getDocumentPerformance = asyncHandler(async (req, res) => {
  const documents = await documentPerformanceFor(req.user.id, req.params.documentId);
  if (documents.length === 0) {
    const err = new Error('No document quiz performance found for this document');
    err.statusCode = 404;
    throw err;
  }
  res.json({ success: true, data: documents[0] });
});

module.exports = {
  getAttemptAnalysis,
  generateAttemptAnalysis,
  getTopicHistory,
  getDocumentPerformanceList,
  getDocumentPerformance,
  getPerformanceOverview,
  getSubjectPerformance,
  getTopicPerformance,
  getWeakTopics,
  getStrongTopics,
  getQuizHistory,
  getPerformanceTrends,
  getPracticePayload,
};
