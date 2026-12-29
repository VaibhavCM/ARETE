const asyncHandler = require('express-async-handler');
const crypto = require('crypto');
const localQuizFallback = require('../services/localQuizFallback');
const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const User = require('../models/User');
const LearningProgress = require('../models/LearningProgress');
const LearningActivity = require('../models/LearningActivity');
const aiService = require('../services/aiService');
const { toClientError, NON_RETRYABLE_CATEGORIES } = require('../utils/aiErrors');
const Certificate = require('../models/Certificate');
const certificateService = require('../services/certificateService');
const performanceAnalysisService = require('../services/performanceAnalysisService');
const questionHistoryService = require('../services/questionHistoryService');
const { RECOMMENDATION_CUTOFF_PERCENT } = require('../config/performanceConfig');
const LearningAnalysis = require('../models/LearningAnalysis');
const { validationResult } = require('express-validator');
const { QUIZ_LANGUAGES, normalizeDifficulty, resolveContentLanguage } = require('../utils/validation');
const { cache: quizGenerationCache, buildQuizCacheKey } = require('../services/quizGenerationCache');
const generationMetrics = require('../services/generationMetrics');

// Identical generation requests in flight per user (double-click, browser
// retry). Map key -> { promise, startedAt }. Callers JOIN the existing
// promise instead of receiving 409, so duplicate clicks do not trigger
// extra AI calls. Entries auto-expire as a safety net.
const inFlightGenerations = new Map();
const IN_FLIGHT_TTL_MS = 5 * 60 * 1000;

function cleanupInFlightGenerations() {
  const now = Date.now();
  for (const [key, entry] of inFlightGenerations.entries()) {
    if (!entry || (now - (entry.startedAt || 0)) > IN_FLIGHT_TTL_MS) {
      inFlightGenerations.delete(key);
    }
  }
}

function cloneQuizTemplate(template) {
  return JSON.parse(JSON.stringify(template));
}

function fingerprintText(text) {
  if (!text) return '';
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 20);
}

// @desc    Generate quiz
// @route   POST /api/quizzes/generate
// @access  Private
const generateQuiz = asyncHandler(async (req, res) => {
  const validationErrors = validationResult(req);
  if (!validationErrors.isEmpty()) {
    const err = new Error(validationErrors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const {
    subjectId: rawSubjectId,
    subjectName: rawSubjectName,
    topicIds = [],
    customTopics: rawCustomTopics = [],
    customTopic = '',
    topicDescription = '',
    additionalInstructions = '',
    quizType = 'practice',
    questionTypePreference = 'mixed',
    difficulty: rawDifficulty = 'easy',
    language: rawLanguage = 'en',
    numberOfQuestions = 10,
    sourceType = 'ai',
    documentId = null,
  } = req.body;

  // Canonical difficulty/language (validation already normalizes and
  // whitelists; normalize defensively so certificate identity and stored
  // records never depend on caller casing or on the learner-facing labels
  // Beginner/Intermediate/Advanced).
  const difficulty = normalizeDifficulty(rawDifficulty) || 'easy';
  const language = QUIZ_LANGUAGES.includes(String(rawLanguage).toLowerCase())
    ? String(rawLanguage).toLowerCase()
    : 'en';

  const subjectId = rawSubjectId ? String(rawSubjectId).trim() : '';
  const customSubjectName = String(rawSubjectName || '').trim().slice(0, 80);

  // Optional custom-topic description / learning objectives: exact-topic
  // context for the AI prompt, stored on the quiz for provenance.
  const topicDescriptionText = String(topicDescription || '').trim().slice(0, 500);
  const instructionsText = String(additionalInstructions || '').trim().slice(0, 500);
  const combinedAdditionalInstructions = [
    topicDescriptionText ? `Topic description / learning objectives: ${topicDescriptionText}` : '',
    instructionsText,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1000);

  // Get topic names from existing (database) topics
  let topicNames = [];
  if (topicIds && topicIds.length > 0) {
    const topics = await Topic.find({ _id: { $in: topicIds } });
    topicNames = topics.map((t) => t.name);
  }

  // Custom topics typed by the student: trim, drop empties, and remove
  // case-insensitive duplicates (against each other and existing topics).
  // They are stored on the quiz as generation context only — permanent
  // Topic documents are created exclusively by admins. A custom topic
  // NEVER needs to exist in the predefined catalog and is never replaced
  // by a similar predefined topic.
  const rawCustomTopicList = [
    ...(Array.isArray(rawCustomTopics) ? rawCustomTopics : rawCustomTopics ? [rawCustomTopics] : []),
    ...(customTopic ? [customTopic] : []),
  ];
  const customTopics = [];
  const seenTopicKeys = new Set(topicNames.map((t) => t.toLowerCase()));
  for (const raw of rawCustomTopicList) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenTopicKeys.has(key)) continue;
    seenTopicKeys.add(key);
    customTopics.push(trimmed);
  }
  topicNames = [...topicNames, ...customTopics];

  // Resolve the subject flexibly: an existing database subject (subjectId),
  // OR a student-typed custom subject name, OR a custom-topic-only request
  // ("Create Quiz with Custom Topic" with just a topic + optional
  // description). Custom subjects/topics are used as AI generation context
  // and stored on the quiz — no Subject/Topic document is created for them,
  // and the exact custom topic name is preserved (it, not the generic
  // subject context, is the certificate/analysis topic identity).
  let subject = null;
  let subjectName = '';
  if (subjectId) {
    subject = await Subject.findById(subjectId);
    if (!subject) {
      const err = new Error('Subject not found');
      err.statusCode = 404;
      throw err;
    }
    subjectName = subject.name;
  } else if (customSubjectName.length >= 2) {
    subjectName = customSubjectName;
  } else if (customTopics.length > 0) {
    subjectName = 'Custom Topics';
  } else if (topicNames.length > 0) {
    subjectName = 'General';
  } else {
    const err = new Error('Please select or type a subject');
    err.statusCode = 400;
    throw err;
  }

  // The catalog includes an "Other Topics / Custom Topic" placeholder entry.
  // It is a signpost, not a real quiz topic - never send it to the LLM.
  const isPlaceholderTopicName = (name) => {
    const n = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return !n || n === 'custom topic' || n === 'other topics' || n === 'other topic' || n === 'custom';
  };
  const realCustomTopics = customTopics.filter((t) => !isPlaceholderTopicName(t));
  if (topicNames.length > 0 && topicNames.every(isPlaceholderTopicName)) {
    if (realCustomTopics.length > 0) {
      topicNames = [...realCustomTopics];
    } else {
      const err = new Error('Please enter your actual topic name (for example: Indian Constitution, Photosynthesis, Operating Systems) using Custom Topic mode. "Other Topics" is a category, not a quiz topic.');
      err.statusCode = 400;
      throw err;
    }
  }
  // If a real custom topic was provided, prefer it over a generic placeholder
  // subject label so the LLM and logs see the real topic.
  if (realCustomTopics.length > 0 && (subjectName === 'Other Topics' || subjectName === 'Custom Topics' || subjectName === 'General')) {
    if (!subjectId) subjectName = realCustomTopics[0];
  } else if (subjectName === 'Other Topics' && topicNames.length > 0 && !topicNames.every(isPlaceholderTopicName)) {
    // Real topic selected under the "Other Topics" catalog subject - use the
    // actual topic name for generation context/logs, keep catalog subjectId.
    subjectName = topicNames[0];
  }

  let sourceContent = null;

  // If document-based, extract content
  if (sourceType === 'document' && documentId) {
    const Document = require('../models/Document');
    const document = await Document.findOne({
      _id: documentId,
      userId: req.user.id,
    });

    if (!document) {
      const err = new Error('Document not found');
      err.statusCode = 404;
      throw err;
    }

    if (document.processingStatus !== 'completed') {
      const err = new Error('Document is still being processed or processing failed');
      err.statusCode = 400;
      throw err;
    }

    if (!document.extractedText || document.extractedText.length < 100) {
      const err = new Error('Document does not have sufficient content for quiz generation');
      err.statusCode = 400;
      throw err;
    }

    // Topic-grounded RAG retrieval: select the document chunks most relevant
    // to the requested topic(s) instead of dumping the whole document. This
    // keeps the prompt focused and reduces unrelated/off-topic generation.
    const documentService = require('../services/documentService');
    const topicQuery = [
      ...topicNames,
      topicDescriptionText,
      subjectName,
      instructionsText,
    ].filter(Boolean).join(' ');
    const retrieved = documentService.retrieveRelevantChunksWithSources(
      document.extractedText,
      topicQuery || subjectName || 'document',
      { chunkSize: 3000, maxChunks: 6, maxChars: 14000 }
    );
    sourceContent = String(retrieved.content || '').trim();

    // If retrieval yielded nothing usable, fall back to a bounded prefix of the
    // extracted text (better than failing on a document that does have content).
    if (sourceContent.length < 100) {
      sourceContent = String(document.extractedText || '').slice(0, 14000).trim();
    }
    if (sourceContent.length < 100) {
      const err = new Error('Document does not have sufficient relevant content for quiz generation on this topic');
      err.statusCode = 400;
      throw err;
    }
  }

  // Recent questions so the AI avoids repeating them. Document quizzes are
  // scoped per document; standalone quizzes per subject. Loaded from the
  // persistent question-history collection merged with legacy Quiz rows
  // (fingerprints deduped, newest first).
  const avoidQuestions = await questionHistoryService.loadAvoidQuestions({
    userId: req.user.id,
    documentId: sourceType === 'document' ? documentId : null,
    subjectId: sourceType === 'document' ? null : subjectId,
    subjectName,
  });

  // Duplicate-generation guard (see inFlightGenerations above).
  cleanupInFlightGenerations();
  const generationKey = [
    req.user.id,
    subjectName,
    topicNames.join('|'),
    difficulty,
    language,
    topicDescriptionText,
    numberOfQuestions,
    questionTypePreference || 'mixed',
    sourceType || 'ai',
    documentId || '',
  ].join('::');
  const genStartedAt = Date.now();
  const requestId = `qg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const cacheKey = buildQuizCacheKey({
    subjectName,
    topicNames,
    difficulty,
    numberOfQuestions,
    questionTypePreference,
    language,
    sourceType,
    documentId: sourceType === 'document' ? documentId : null,
    sourceFingerprint: sourceType === 'document' ? fingerprintText(sourceContent) : '',
  });

  const runGeneration = async () => {
    // Cache lookup (reusable template only; per-user Quiz is created below).
    const cachedTemplate = quizGenerationCache.get(cacheKey);
    if (cachedTemplate) {
      const cachedQuestions = Array.isArray(cachedTemplate.questions) ? cachedTemplate.questions : [];
      const avoidSet = new Set((avoidQuestions || []).map((q) => String(typeof q === 'string' ? q : (q && q.question) || '').trim().toLowerCase()).filter(Boolean));
      const overlap = cachedQuestions.filter((q) => avoidSet.has(String(q?.question || '').trim().toLowerCase())).length;
      // Reuse only when content is still fresh for this learner.
      if (cachedQuestions.length > 0 && overlap < Math.max(1, Math.ceil(cachedQuestions.length * 0.6))) {
        return { quizResult: cloneQuizTemplate(cachedTemplate), usingDemo: cachedTemplate?.aiMetadata?.provider === localQuizFallback.PROVIDER, cacheHit: true };
      }
      // Stale for this learner (too much overlap) - fall through to regenerate.
    }

    // Generate quiz using AI with automatic failover (primary -> secondary
    // provider). If every configured provider fails ? or none is configured ?
    // the LOCAL fallback generates a valid, clearly-labelled quiz instead of
    // failing the request. Local quizzes are never presented as AI-generated.
    let quizResult;
    let usingDemo = false;
    try {
      quizResult = await aiService.generateQuiz({
        subject: subjectName,
        topics: topicNames.length > 0 ? topicNames : [subjectName],
        difficulty,
        numberOfQuestions,
        sourceContent,
        additionalInstructions: combinedAdditionalInstructions,
        topicDescription: topicDescriptionText,
        avoidQuestions,
        language,
        questionTypePreference: ['mixed', 'mcq-only', 'true-false', 'written-only', 'numerical', 'programming'].includes(questionTypePreference)
          ? questionTypePreference
          : 'mixed',
      });
    } catch (aiError) {
      // A learner-refused unsuitable topic is a 400, never papered over with
      // local questions (they would not be about the topic at all).
      if (aiError.aiCategory === 'unsuitable_topic') {
        throw toClientError(aiError, true);
      }
      // Document-grounded quizzes must come from the learner's document. A
      // generic local bank would not be about that PDF, so fail with a clear
      // retryable error instead of silently substituting unrelated questions.
      if (sourceType === 'document') {
        console.warn(
          `[AI] requestId=${requestId} document-grounded quiz generation unavailable (${aiError.aiCategory || 'unknown'}); failing without generic fallback`
        );
        throw toClientError(aiError, aiService.isConfigured());
      }
      // All providers failed (or none configured): return a clear, controlled error.
      // Do not silently substitute generic/local questions as AI-generated content.
      console.warn(
        `[AI] requestId=${requestId} all providers unavailable for quiz generation (${aiError.aiCategory || 'unknown'}); no AI quiz generated`
      );
      throw toClientError(aiError, aiService.isConfigured());
    }
    if (quizResult.aiMetadata?.provider === localQuizFallback.PROVIDER) usingDemo = true;

    // Cache only reusable, validated templates (no user-specific state).
    // Document quizzes are keyed by document fingerprint + user context in key.
    const cacheTtlMs = sourceType === 'document'
      ? (parseInt(process.env.QUIZ_DOCUMENT_CACHE_TTL_SECONDS, 10) || 10 * 60) * 1000
      : (parseInt(process.env.QUIZ_CACHE_TTL_SECONDS, 10) || 15 * 60) * 1000;
    quizGenerationCache.set(cacheKey, {
      questions: quizResult.questions,
      aiMetadata: quizResult.aiMetadata || {},
    }, cacheTtlMs);

    return { quizResult, usingDemo, cacheHit: false };
  };

  let generationPayload;
  let joined = false;
  generationMetrics.recordGenerationStart();
  const existing = inFlightGenerations.get(generationKey);
  if (existing && (Date.now() - (existing.startedAt || 0)) <= IN_FLIGHT_TTL_MS) {
    joined = true;
    try {
      generationPayload = await existing.promise;
    } catch (err) {
      inFlightGenerations.delete(generationKey);
      generationMetrics.recordGenerationFailure({ latencyMs: Date.now() - genStartedAt, joined });
      throw err;
    }
  } else {
    const promise = runGeneration()
      .finally(() => {
        // Release after settlement so a later distinct request can regenerate.
        const current = inFlightGenerations.get(generationKey);
        if (current && current.promise === promise) inFlightGenerations.delete(generationKey);
      });
    inFlightGenerations.set(generationKey, { promise, startedAt: Date.now() });
    try {
      generationPayload = await promise;
    } catch (err) {
      generationMetrics.recordGenerationFailure({ latencyMs: Date.now() - genStartedAt, joined: false });
      throw err;
    }
  }

  const { quizResult, usingDemo, cacheHit } = generationPayload;
  const generationTimeMs = Date.now() - genStartedAt;

  // Create quiz in database
  const quiz = await Quiz.create({
    userId: req.user.id,
    subjectId: subjectId || null,
    subjectName,
    topicIds,
    topicNames,
    customTopics,
    topicDescription: topicDescriptionText,
    quizType: quizType === 'level-completion' ? 'level-completion' : 'practice',
    questionOrigin: sourceType === 'document' ? 'document' : 'ai',
    aiProvider: quizResult.aiMetadata?.provider || '',
    aiModel: quizResult.aiMetadata?.model || '',
    generationStatus: 'ready',
    sourceType,
    documentId: sourceType === 'document' ? documentId : null,
    difficulty,
    language,
    numberOfQuestions,
    questions: quizResult.questions,
    aiMetadata: {
      provider: quizResult.aiMetadata.provider,
      model: quizResult.aiMetadata.model,
      generationTimeMs,
      cacheHit,
    },
  });

  // Record these questions so the next generation (same topic/document)
  // excludes them instead of repeating the same set.
  try {
    await questionHistoryService.recordQuestions({ userId: req.user.id, quiz, questions: quiz.questions });
  } catch (historyError) {
    console.warn('Could not record question history:', historyError.message);
  }

  // Log activity (non-blocking: must not delay quiz response)
  LearningActivity.create({
    userId: req.user.id,
    activityType: 'quiz_generated',
    subjectId: subjectId || null,
    topicIds,
    quizId: quiz._id,
    metadata: { difficulty, numberOfQuestions, sourceType, subjectName, cacheHit, generationTimeMs },
  }).catch((e) => console.warn('LearningActivity log failed:', e.message));

  generationMetrics.recordGenerationSuccess({
    latencyMs: generationTimeMs,
    cacheHit,
    provider: quizResult.aiMetadata?.provider || '',
    joined,
  });

  console.info(`[perf] quiz.generate requestId=${requestId} user=${req.user.id} subject=${subjectName} topics="${topicNames.join(', ')}" q=${quiz.questions.length} source=${sourceType} cacheHit=${cacheHit} joined=${joined} provider=${quizResult.aiMetadata?.provider || ''} ms=${generationTimeMs}`);

  res.status(201).json({
    success: true,
    data: {
      quizId: quiz._id,
      usingDemo,
      // Explicit source so the UI can label local quizzes honestly.
      generationSource: quizResult.aiMetadata?.provider || '',
      generationNote: quizResult.aiMetadata?.note || '',
      generationTimeMs,
      cacheHit,
      providerUsed: quizResult.aiMetadata?.provider || '',
      joinedExistingRequest: joined,
      subject: { _id: subjectId || null, name: subjectName },
      subjectName,
      topics: topicNames,
      customTopics,
      topicDescription: topicDescriptionText,
      creationMode: customTopics.length > 0 && (!topicIds || topicIds.length === 0) ? 'custom' : 'predefined',
      quizType: quiz.quizType,
      difficulty,
      language,
      numberOfQuestions: quiz.questions.length,
      questions: quiz.questions.map((q) => ({
        _id: q._id,
        question: q.question,
        options: q.options,
        questionType: q.questionType,
        maximumMarks: q.maximumMarks,
        unit: q.unit || '',
        starterCode: q.starterCode || '',
        topic: q.topic,
        difficulty: q.difficulty,
      })),
    },
  });
});

// @desc    Start a quiz attempt (marks the quiz as begun for the owner;
//          questions are returned without answers so they cannot be
//          inspected before submission)
// @route   POST /api/quizzes/:id/start
// @access  Private
const startQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id,
    userId: req.user.id,
  }).select('-questions.correctAnswer -questions.explanation -questions.evaluationRubric').lean();

  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }

  if (quiz.isActive === false) {
    const err = new Error('This quiz is no longer available');
    err.statusCode = 400;
    throw err;
  }

  // Retakes are allowed: an existing attempt never blocks starting the quiz
  // again. Certificate duplicate prevention is enforced separately on
  // learner + topic + difficulty, never on the quiz id.

  res.json({
    success: true,
    data: {
      quizId: quiz._id,
      subjectName: quiz.subjectName || '',
      topics: quiz.topicNames || [],
      customTopics: quiz.customTopics || [],
      topicDescription: quiz.topicDescription || '',
      language: quiz.language || 'en',
      difficulty: quiz.difficulty,
      quizType: quiz.quizType,
      numberOfQuestions: quiz.questions.length,
      questions: quiz.questions,
      startedAt: new Date(),
    },
  });
});

// @desc    Get all quizzes for user
// @route   GET /api/quizzes
// @access  Private
const getQuizzes = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;

  const query = { userId: req.user.id };

  if (req.query.subjectId) query.subjectId = req.query.subjectId;
  if (req.query.difficulty) query.difficulty = req.query.difficulty;

  const [quizzes, total] = await Promise.all([
    Quiz.find(query)
      .sort({ createdAt: -1 })
      .skip(startIndex)
      .limit(limit)
      .select('-questions')
      .lean(),
    Quiz.countDocuments(query),
  ]);

  res.json({
    success: true,
    count: quizzes.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: quizzes,
  });
});

// @desc    Get single quiz (without answers)
// @route   GET /api/quizzes/:id
// @access  Private
const getQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id,
    userId: req.user.id,
  }).select('-questions.correctAnswer -questions.explanation -questions.evaluationRubric').lean();

  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }

  res.json({
    success: true,
    data: quiz,
  });
});

const normalizeAnswerText = (value) =>
  String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const curr = [i];
    for (let j = 1; j <= n; j += 1) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = curr;
  }
  return prev[n];
}

function numericValue(value) {
  const match = String(value ?? '').trim().match(/^-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

// One AI rubric evaluation for a written/scenario/code answer. Returns
// the evaluation fields; THROWS on provider failure so callers decide:
// submit-time marks the answer pending (never a guessed score), and the
// background resolver retries it until it is really evaluated.
async function evaluateWrittenWithAi({ question, studentAnswer, subjectNameForPrompt }) {
  const maximumMarks = question.maximumMarks || 5;
  const ev = await aiService.evaluateWrittenAnswers({
    subject: subjectNameForPrompt,
    topic: question.topic,
    question: question.question,
    referenceAnswer: question.correctAnswer,
    studentAnswer,
    difficulty: question.difficulty,
    maximumMarks,
    rubric: question.evaluationRubric || '',
  });
  return {
    marksObtained: ev.marksObtained,
    percentage: ev.percentage,
    correctnessStatus: ev.correctnessStatus,
    feedback: ev.feedback,
    strengths: ev.strengths,
    missingConcepts: ev.missingConcepts,
    improvementSuggestion: ev.improvementSuggestion,
  };
}

// Evidence-gated weak/strong classification shared by the submit-time
// progress update and the background resolver's delta update: a single
// short quiz is not enough data to label a topic weak/strong. Require
// >= 5 evaluated questions or >= 2 attempts before either flag is set.
function setProgressLevel(progress) {
  const hasEvidence = progress.totalQuestions >= 5 || progress.totalAttempts >= 2;
  if (progress.averagePercentage >= 80) {
    progress.currentLevel = 'hard';
    progress.isStrong = hasEvidence;
    progress.isWeak = false;
  } else if (progress.averagePercentage >= 60) {
    progress.currentLevel = 'medium';
    progress.isStrong = false;
    progress.isWeak = false;
  } else {
    progress.currentLevel = 'easy';
    progress.isStrong = false;
    progress.isWeak = hasEvidence;
  }
}

// Marks-based average for a LearningProgress row: written answers earn
// partial marks, so obtained/maximum marks is the true percentage.
// Falls back to the correct-question count ratio for legacy rows that
// predate the marks totals (totalMaximumMarks = 0).
function progressAveragePercentage(progress) {
  if ((progress.totalMaximumMarks || 0) > 0) {
    return Math.round(((progress.totalObtainedMarks || 0) / progress.totalMaximumMarks) * 100);
  }
  return progress.totalQuestions > 0
    ? Math.round((progress.totalCorrect / progress.totalQuestions) * 100)
    : 0;
}

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

/**
 * Marks-based evaluation of every answer (server-side only):
 * - MCQ / true-false: exact match
 * - numerical: tolerance-based (full within 1%, half within 5%)
 * - fill-blank: normalized exact match, else similarity-based partial
 * - written-answer / short-answer / code: AI rubric evaluation;
 *   if the AI is unavailable the answer is preserved as "pending"
 *   instead of being scored arbitrarily.
 */
async function evaluateAnswers(quiz, answerDetails, subjectNameForPrompt) {
  // Deterministic types (MCQ/true-false/numerical/fill-blank) are graded
  // instantly below. Written/scenario/code answers need an AI rubric
  // call each — those run in PARALLEL (bounded concurrency) instead of
  // one-after-another: N written questions previously cost N sequential
  // provider round-trips and dominated submission latency.
  const evaluations = new Array(answerDetails.length);
  const aiTasks = []; // { index, ans, question, base }

  for (let idx = 0; idx < answerDetails.length; idx += 1) {
    const ans = answerDetails[idx];
    const question = quiz.questions.find((q) => q._id.toString() === ans.questionId.toString());
    const qType = question.questionType || 'mcq';
    const maximumMarks = question.maximumMarks || 5;
    const studentAnswer = ans.selectedAnswer ?? '';
    const base = {
      questionId: ans.questionId,
      questionType: qType,
      studentAnswer: String(studentAnswer),
      maximumMarks,
    };

    if (qType === 'mcq' || qType === 'true-false') {
      const ok = studentAnswer === question.correctAnswer;
      evaluations[idx] = {
        ...base,
        marksObtained: ok ? maximumMarks : 0,
        percentage: ok ? 100 : 0,
        correctnessStatus: ok ? 'correct' : 'incorrect',
        feedback: '',
        strengths: [],
        missingConcepts: [],
        improvementSuggestion: '',
      };
      continue;
    }

    if (qType === 'numerical') {
      const expected = numericValue(question.correctAnswer);
      const given = numericValue(studentAnswer);
      let marks = 0;
      let status = 'incorrect';
      if (Number.isFinite(expected) && Number.isFinite(given)) {
        const diff = Math.abs(given - expected);
        if (diff <= Math.max(0.01, Math.abs(expected) * 0.01)) {
          marks = maximumMarks;
          status = 'correct';
        } else if (diff <= Math.max(0.05, Math.abs(expected) * 0.05)) {
          marks = Math.round(maximumMarks * 0.5 * 10) / 10;
          status = 'partially_correct';
        }
      }
      evaluations[idx] = {
        ...base,
        marksObtained: marks,
        percentage: Math.round((marks / maximumMarks) * 100),
        correctnessStatus: status,
        feedback: '',
        strengths: [],
        missingConcepts: [],
        improvementSuggestion: '',
      };
      continue;
    }

    if (qType === 'fill-blank') {
      const expected = normalizeAnswerText(question.correctAnswer);
      const given = normalizeAnswerText(studentAnswer);
      let marks = 0;
      let status = 'incorrect';
      if (given && given === expected) {
        marks = maximumMarks;
        status = 'correct';
      } else if (expected && given) {
        const similarity = 1 - levenshtein(expected, given) / Math.max(expected.length, given.length);
        if (similarity >= 0.8) {
          marks = Math.round(maximumMarks * 0.5 * 10) / 10;
          status = 'partially_correct';
        }
      }
      evaluations[idx] = {
        ...base,
        marksObtained: marks,
        percentage: Math.round((marks / maximumMarks) * 100),
        correctnessStatus: status,
        feedback: '',
        strengths: [],
        missingConcepts: [],
        improvementSuggestion: '',
      };
      continue;
    }

    // written-answer, short-answer, scenario, code (AI rubric evaluation)
    if (!String(studentAnswer).trim()) {
      evaluations[idx] = {
        ...base,
        marksObtained: 0,
        percentage: 0,
        correctnessStatus: 'incorrect',
        feedback: 'No answer provided.',
        strengths: [],
        missingConcepts: [question.topic],
        improvementSuggestion: 'Review this topic and try the question again.',
      };
      continue;
    }

    // Defer to the parallel AI phase below (results placed by index).
    aiTasks.push({ index: idx, studentAnswer: String(studentAnswer), question, maximumMarks, base });
  }

  // (Shared with the background pending resolver below.)
  // Parallel AI rubric evaluation with bounded concurrency (3 in flight):
  // written quizzes no longer pay one full provider round-trip per question
  // sequentially. Provider limits are respected; order is preserved via
  // the preallocated evaluations[] slots.
  const AI_CONCURRENCY = 3;
  let cursor = 0;
  const runAiWorker = async () => {
    while (cursor < aiTasks.length) {
      const task = aiTasks[cursor];
      cursor += 1;
      const { index, studentAnswer, question, maximumMarks, base } = task;
      try {
        const ev = await evaluateWrittenWithAi({
          question,
          studentAnswer,
          subjectNameForPrompt,
        });
        evaluations[index] = { ...base, ...ev };
      } catch (evalError) {
        console.warn('Written-answer AI evaluation unavailable, marking pending:', evalError.message);
        evaluations[index] = {
          ...base,
          marksObtained: 0,
          percentage: 0,
          correctnessStatus: 'pending',
          feedback: 'Pending AI evaluation. Your answer has been saved and will be evaluated shortly.',
          strengths: [],
          missingConcepts: [],
          improvementSuggestion: '',
        };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(AI_CONCURRENCY, aiTasks.length) }, () => runAiWorker())
  );

  return evaluations;
}

function summarizeEvaluations(answerDetails, evaluations) {
  const totalQuestions = answerDetails.length;
  const totalMarks = evaluations.reduce((s, e) => s + e.maximumMarks, 0);
  // Overall percentage is computed over EVALUATED marks only. While
  // written answers are still pending (provisional), their maximum
  // marks stay out of BOTH numerator and denominator — a pending answer
  // must never drag the percentage down as if it scored zero. Once
  // every answer is evaluated, evaluatedMaximumMarks === totalMarks and
  // the percentage covers MCQ + written/scenario/code marks alike.
  const evaluatedMaximumMarks = evaluations
    .filter((e) => e.correctnessStatus !== 'pending')
    .reduce((s, e) => s + e.maximumMarks, 0);
  const obtainedMarks = Math.round(
    evaluations
      .filter((e) => e.correctnessStatus !== 'pending')
      .reduce((s, e) => s + e.marksObtained, 0) * 10
  ) / 10;
  const correctCount = evaluations.filter((e) => e.correctnessStatus === 'correct').length;
  const partialCount = evaluations.filter((e) => e.correctnessStatus === 'partially_correct').length;
  const incorrectCount = evaluations.filter((e) => e.correctnessStatus === 'incorrect').length;
  const pendingCount = evaluations.filter((e) => e.correctnessStatus === 'pending').length;
  const percentage =
    evaluatedMaximumMarks > 0 ? Math.round((obtainedMarks / evaluatedMaximumMarks) * 100) : 0;

  const topicMap = {};
  answerDetails.forEach((ans, i) => {
    const ev = evaluations[i];
    if (!topicMap[ans.topic]) {
      topicMap[ans.topic] = {
        totalQuestions: 0,
        evaluatedQuestions: 0,
        correctAnswers: 0,
        partialAnswers: 0,
        incorrectAnswers: 0,
        pendingAnswers: 0,
        obtainedMarks: 0,
        evaluatedMaximumMarks: 0,
        maximumMarks: 0,
      };
    }
    const bucket = topicMap[ans.topic];
    bucket.totalQuestions += 1;
    bucket.maximumMarks += ev.maximumMarks;
    if (ev.correctnessStatus === 'pending') {
      // Pending (AI evaluation unavailable): the answer is preserved but
      // NOT yet graded. It must not count as incorrect and must not drag
      // topic accuracy down — excluded from evaluated totals entirely.
      bucket.pendingAnswers += 1;
      return;
    }
    bucket.evaluatedQuestions += 1;
    bucket.evaluatedMaximumMarks += ev.maximumMarks;
    bucket.obtainedMarks += ev.marksObtained;
    if (ev.correctnessStatus === 'correct') bucket.correctAnswers += 1;
    else if (ev.correctnessStatus === 'partially_correct') bucket.partialAnswers += 1;
    else bucket.incorrectAnswers += 1;
  });

  const topicResults = Object.entries(topicMap).map(([topic, data]) => ({
    topic,
    totalQuestions: data.totalQuestions,
    evaluatedQuestions: data.evaluatedQuestions,
    correctAnswers: data.correctAnswers,
    partialAnswers: data.partialAnswers,
    // True incorrect count (excludes pending and partially-correct).
    incorrectAnswers: data.incorrectAnswers,
    pendingAnswers: data.pendingAnswers,
    accuracy:
      data.evaluatedMaximumMarks > 0
        ? Math.round((data.obtainedMarks / data.evaluatedMaximumMarks) * 100)
        : data.evaluatedQuestions > 0
          ? Math.round((data.correctAnswers / data.evaluatedQuestions) * 100)
          : 0,
    obtainedMarks: Math.round(data.obtainedMarks * 10) / 10,
    evaluatedMaximumMarks: data.evaluatedMaximumMarks,
    maximumMarks: data.maximumMarks,
  }));

  const typeMap = {};
  evaluations.forEach((ev) => {
    if (!typeMap[ev.questionType]) {
      typeMap[ev.questionType] = {
        questionType: ev.questionType,
        totalQuestions: 0,
        correctCount: 0,
        partialCount: 0,
        incorrectCount: 0,
        pendingCount: 0,
        obtainedMarks: 0,
        maximumMarks: 0,
        evaluatedMaximumMarks: 0,
      };
    }
    const bucket = typeMap[ev.questionType];
    bucket.totalQuestions += 1;
    if (ev.correctnessStatus === 'correct') bucket.correctCount += 1;
    else if (ev.correctnessStatus === 'partially_correct') bucket.partialCount += 1;
    else if (ev.correctnessStatus === 'pending') bucket.pendingCount += 1;
    else bucket.incorrectCount += 1;
    if (ev.correctnessStatus !== 'pending') {
      bucket.obtainedMarks += ev.marksObtained;
      bucket.evaluatedMaximumMarks += ev.maximumMarks;
    }
    bucket.maximumMarks += ev.maximumMarks;
  });

  const questionTypePerformance = Object.values(typeMap).map((b) => ({
    ...b,
    obtainedMarks: Math.round(b.obtainedMarks * 10) / 10,
    // Per-type percentage over evaluated marks only (same rule as the
    // overall percentage): pending written answers are excluded, not
    // scored as zero. Identical to the total-based value once finalized.
    percentage:
      b.evaluatedMaximumMarks > 0
        ? Math.round((b.obtainedMarks / b.evaluatedMaximumMarks) * 100)
        : 0,
  }));

  return {
    totalQuestions,
    totalMarks,
    evaluatedMaximumMarks,
    obtainedMarks,
    correctCount,
    partialCount,
    incorrectCount,
    pendingCount,
    percentage,
    evaluationStatus: pendingCount > 0 ? 'provisional' : 'finalized',
    topicResults,
    questionTypePerformance,
  };
}

// Deterministic performance analysis from already-graded data (pure
// function, no provider call). Used as the attempt's analysis at save
// time so submission never waits on the AI provider; the AI call later
// enriches this in the background when available. Bands: 0-40
// foundational/easy, 41-60 easy + selected medium, 61-80 medium,
// 81-100 hard. Never jumps straight to hard after a first attempt.
function buildDeterministicAnalysis({ percentage, answerDetails, topicLabel, isFirstAttemptForSubject }) {
  const weakConcepts = percentage <= 60 ? [topicLabel] : [];
  const strongConcepts = percentage >= 80 ? [topicLabel] : [];
  let recommendedNextDifficulty =
    percentage >= 80 ? 'hard' : percentage >= 61 ? 'medium' : 'easy';
  if (isFirstAttemptForSubject && recommendedNextDifficulty === 'hard') {
    recommendedNextDifficulty = 'medium';
  }
  return {
    performanceSummary:
      percentage >= 80
        ? 'Excellent performance! You have a strong understanding of this topic.'
        : percentage >= 61
          ? 'Good progress. Keep practicing to master this topic.'
          : 'This topic needs more attention. Consider reviewing the fundamentals.',
    strongConcepts,
    weakConcepts,
    incorrectAnswerAnalysis: answerDetails
      .filter((a) => !a.isCorrect)
      .map((a) => ({
        question: a.questionText,
        studentAnswer: a.selectedAnswer,
        correctAnswer: a.correctAnswer,
        misconception: 'Not enough evidence from this single answer to identify a specific misconception',
        correction: `The correct answer is ${a.correctAnswer}.`,
      })),
    suggestedStudyMaterials: weakConcepts.length > 0 ? [`Review ${weakConcepts.join(', ')} fundamentals`] : [],
    recommendedNextDifficulty,
    practiceActivities: [
      percentage <= 40
        ? `Take an Easy quiz on ${topicLabel} and review worked examples`
        : percentage <= 60
          ? `Take another Easy quiz on ${topicLabel}, then try selected Medium questions`
          : percentage < 80
            ? `Take a Medium quiz on ${topicLabel}`
            : `Take a Hard quiz on ${topicLabel}`,
    ],
    improvementPlan:
      percentage <= 40
        ? `Focus on understanding the basic concepts of ${topicLabel} with step-by-step examples before attempting harder questions.`
        : percentage <= 60
          ? `Revisit the mistakes from this quiz, then practice ${topicLabel} again at Easy level before mixing in Medium questions.`
          : percentage < 80
            ? `Continue practicing ${topicLabel} at Medium difficulty to build mastery.`
            : `You're doing well! Try Hard difficulty questions to further challenge yourself.`,
  };
}

// --- Background resolution of pending written answers -------------------
// When the AI rubric call fails at submit time, the answer is stored as
// "pending" (never a guessed score) and the attempt stays provisional.
// This resolver retries those answers until each one is REALLY evaluated
// by the AI and counted in the overall percentage, topic results,
// LearningProgress marks totals, and (for level-completion quizzes)
// certificate issuance. Promptly-failing providers waste nothing:
// permanent/unconfigured errors stop the rounds immediately and the
// attempt honestly stays provisional until a later result fetch
// re-triggers the resolver.
const PENDING_RESOLUTION_INITIAL_DELAY_MS = 1500;
const PENDING_RESOLUTION_ROUND_DELAYS_MS = [3000, 8000];
const pendingResolutionInFlight = new Set();

function schedulePendingResolution(attemptId) {
  const key = String(attemptId || '');
  if (!key || pendingResolutionInFlight.has(key)) return;
  pendingResolutionInFlight.add(key);
  setTimeout(() => {
    resolvePendingAnswers(attemptId)
      .catch((err) => console.warn('Pending written-answer resolution failed:', err.message))
      .finally(() => pendingResolutionInFlight.delete(key));
  }, PENDING_RESOLUTION_INITIAL_DELAY_MS);
}

// Evaluated-only counters from a STORED topicResult bucket. Newer
// buckets carry evaluatedQuestions/evaluatedMaximumMarks explicitly;
// legacy buckets (defaults applied on hydration) fall back to
// total-minus-pending / maximumMarks for finalized topics.
function storedEvaluatedQuestions(tr) {
  if ((tr.evaluatedQuestions || 0) > 0) return tr.evaluatedQuestions;
  return Math.max(0, (tr.totalQuestions || 0) - (tr.pendingAnswers || 0));
}
function storedEvaluatedMaximumMarks(tr) {
  if ((tr.evaluatedMaximumMarks || 0) > 0) return tr.evaluatedMaximumMarks;
  return (tr.pendingAnswers || 0) > 0 ? 0 : tr.maximumMarks || 0;
}

// Apply ONLY the newly-evaluated deltas to LearningProgress rows (the
// submit-time update already counted the attempt and every previously
// evaluated answer). Marks-based averages via progressAveragePercentage.
async function applyProgressDeltas({ attempt, oldTopicResults, newTopicResults }) {
  const oldByTopic = new Map((oldTopicResults || []).map((t) => [t.topic, t]));

  for (const nt of newTopicResults) {
    const ot = oldByTopic.get(nt.topic);
    const dEvaluated = nt.evaluatedQuestions - (ot ? storedEvaluatedQuestions(ot) : 0);
    const dCorrect = nt.correctAnswers - (ot ? ot.correctAnswers || 0 : 0);
    const dIncorrect = nt.incorrectAnswers - (ot ? ot.incorrectAnswers || 0 : 0);
    const dObtained = round1((nt.obtainedMarks || 0) - (ot ? ot.obtainedMarks || 0 : 0));
    const dMax = round1(
      (nt.evaluatedMaximumMarks || 0) - (ot ? storedEvaluatedMaximumMarks(ot) : 0)
    );
    if (dEvaluated <= 0 && dObtained === 0 && dMax === 0) continue;

    let progress = await LearningProgress.findOne({
      userId: attempt.userId,
      subjectName: attempt.subjectName || '',
      topicName: nt.topic,
    });
    if (!progress) {
      // Defensive: submit-time always creates the row, but never lose
      // evaluated marks if it is somehow missing.
      progress = new LearningProgress({
        userId: attempt.userId,
        subjectId: attempt.subjectId || null,
        subjectName: attempt.subjectName || '',
        topicId: null,
        topicName: nt.topic,
        totalAttempts: 1,
      });
    }

    progress.totalQuestions = Math.max(0, progress.totalQuestions + dEvaluated);
    progress.totalCorrect = Math.max(0, progress.totalCorrect + dCorrect);
    progress.totalIncorrect = Math.max(0, progress.totalIncorrect + dIncorrect);
    progress.totalObtainedMarks = round1((progress.totalObtainedMarks || 0) + dObtained);
    progress.totalMaximumMarks = round1((progress.totalMaximumMarks || 0) + dMax);
    progress.averageScore = progressAveragePercentage(progress);
    progress.averagePercentage = progress.averageScore;
    if (dEvaluated > 0) {
      progress.bestScore = Math.max(progress.bestScore || 0, nt.accuracy);
      progress.worstScore = Math.min(progress.worstScore ?? 100, nt.accuracy);
    }
    setProgressLevel(progress);
    await progress.save();
  }
}

async function resolvePendingAnswers(attemptId) {
  let lastAttempt = null;
  let working = null; // plain evaluations, accumulated across rounds
  let changed = false;

  for (let round = 0; round <= PENDING_RESOLUTION_ROUND_DELAYS_MS.length; round += 1) {
    const attempt = working ? lastAttempt : await QuizAttempt.findById(attemptId);
    if (!attempt) return null;
    lastAttempt = attempt;
    if ((attempt.pendingCount || 0) <= 0 && !working) return attempt;

    if (!working) {
      working = attempt.evaluationResults.map((e) => (e.toObject ? e.toObject() : { ...e }));
    }
    const pendingIndexes = working
      .map((e, i) => (e.correctnessStatus === 'pending' ? i : -1))
      .filter((i) => i >= 0);
    if (pendingIndexes.length === 0) break;

    const quiz = await Quiz.findById(attempt.quizId);
    if (!quiz) {
      console.warn(`Pending resolution skipped: quiz ${attempt.quizId} not found for attempt ${attemptId}`);
      return attempt;
    }
    const questionsById = new Map(quiz.questions.map((q) => [q._id.toString(), q]));

    let permanentFailure = false;
    let cursor = 0;
    const runWorker = async () => {
      while (cursor < pendingIndexes.length) {
        const idx = pendingIndexes[cursor];
        cursor += 1;
        const ev = working[idx];
        const question = questionsById.get(String(ev.questionId));
        if (!question) continue; // cannot evaluate without the question; stays pending
        const studentAnswer = String(ev.studentAnswer ?? '');
        if (!studentAnswer.trim()) {
          working[idx] = {
            ...ev,
            marksObtained: 0,
            percentage: 0,
            correctnessStatus: 'incorrect',
            feedback: 'No answer provided.',
            strengths: [],
            missingConcepts: [question.topic],
            improvementSuggestion: 'Review this topic and try the question again.',
          };
          changed = true;
          continue;
        }
        try {
          const evaluated = await evaluateWrittenWithAi({
            question,
            studentAnswer,
            subjectNameForPrompt: attempt.subjectName || quiz.subjectName || '',
          });
          working[idx] = { ...ev, ...evaluated };
          changed = true;
        } catch (err) {
          if (
            err.aiCategory === 'not_configured' ||
            NON_RETRYABLE_CATEGORIES.has(err.aiCategory)
          ) {
            permanentFailure = true;
          }
          console.warn(
            `Background written-answer evaluation still unavailable (attempt ${attemptId}): ${err.message}`
          );
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(3, pendingIndexes.length) }, () => runWorker())
    );

    const stillPending = working.filter((e) => e.correctnessStatus === 'pending').length;
    if (stillPending === 0 || permanentFailure) break;
    if (round < PENDING_RESOLUTION_ROUND_DELAYS_MS.length) {
      await new Promise((resolve) =>
        setTimeout(resolve, PENDING_RESOLUTION_ROUND_DELAYS_MS[round])
      );
    }
  }

  if (!changed || !lastAttempt) return lastAttempt;

  // Recompute the summary over ALL answers (MCQ + now-evaluated written)
  // so the overall percentage counts every mark, exactly as a fully
  // evaluated submission would.
  const plainAnswers = lastAttempt.answers.map((a) => (a.toObject ? a.toObject() : { ...a }));
  const summary = summarizeEvaluations(plainAnswers, working);
  const updatedAnswers = plainAnswers.map((a, i) => ({
    ...a,
    isCorrect: working[i].correctnessStatus === 'correct',
  }));
  const deterministicAnalysis = buildDeterministicAnalysis({
    percentage: summary.percentage,
    answerDetails: updatedAnswers,
    topicLabel: (lastAttempt.topicNames || []).join(', ') || 'General',
    isFirstAttemptForSubject: false,
  });

  // Atomic finalize: only applies if nobody else changed pendingCount.
  const updated = await QuizAttempt.findOneAndUpdate(
    { _id: attemptId, pendingCount: lastAttempt.pendingCount || 0 },
    {
      $set: {
        evaluationResults: working,
        answers: updatedAnswers,
        topicResults: summary.topicResults,
        score: summary.correctCount,
        correctAnswers: summary.correctCount,
        incorrectAnswers: summary.incorrectCount,
        correctCount: summary.correctCount,
        partialCount: summary.partialCount,
        incorrectCount: summary.incorrectCount,
        pendingCount: summary.pendingCount,
        evaluationStatus: summary.evaluationStatus,
        passed: summary.pendingCount === 0 && certificateService.isCertificateEligible(summary.obtainedMarks, summary.evaluatedMaximumMarks),
        normalizedTopics: (lastAttempt.normalizedTopics && lastAttempt.normalizedTopics.length > 0)
          ? lastAttempt.normalizedTopics
          : [...new Set(summary.topicResults.map((t) => certificateService.normalizeTopic(t.topic)).filter(Boolean))],
        percentage: summary.percentage,
        totalMarks: summary.totalMarks,
        evaluatedMaximumMarks: summary.evaluatedMaximumMarks,
        obtainedMarks: summary.obtainedMarks,
        questionTypePerformance: summary.questionTypePerformance,
        aiAnalysis: deterministicAnalysis,
      },
    },
    { new: true }
  );
  if (!updated) {
    // A concurrent update won the race; the stored attempt is fresh and
    // a later result fetch will re-trigger resolution if still pending.
    return QuizAttempt.findById(attemptId);
  }

  await applyProgressDeltas({
    attempt: lastAttempt,
    oldTopicResults: lastAttempt.topicResults,
    newTopicResults: summary.topicResults,
  });

  // Certificate re-check AFTER finalization: issuance is skipped while
  // provisional, so a topic scored >= 80% earns its
  // certificate here (idempotent per learner+topic+difficulty inside
  // the service; enforced by a unique compound index).
  if (summary.pendingCount === 0) {
    try {
      const quiz = await Quiz.findById(updated.quizId);
      if (quiz) {
        const user = await User.findById(updated.userId);
        if (user) {
          await certificateService.issueCertificatesForAttempt(user, quiz, updated);
        }
      }
    } catch (certError) {
      console.error('Certificate issuance after background evaluation failed:', certError.message);
      await QuizAttempt.updateOne(
        { _id: updated._id },
        { $set: { certificateIssueError: 'Certificate issuance is pending. You can retry from this result page.' } }
      );
    }

    // Regenerate the performance analysis now that every answer is
    // evaluated (upserts the same LearningAnalysis; study-plan task
    // completion is preserved by taskId).
    try {
      const quizForAnalysis = await Quiz.findById(updated.quizId);
      const userForAnalysis = await User.findById(updated.userId);
      if (quizForAnalysis && userForAnalysis) {
        await performanceAnalysisService.analyzeAttempt(userForAnalysis, quizForAnalysis, updated);
      }
    } catch (analysisErr) {
      console.error('Performance analysis regeneration after background evaluation failed:', analysisErr.message);
    }
  }

  return updated;
}

// @desc    Submit quiz attempt
// @route   POST /api/quizzes/:id/submit
// @access  Private
const submitQuiz = asyncHandler(async (req, res) => {
  const submitStartedAt = Date.now();
  const { answers, timeTaken } = req.body;

  if (!answers || !Array.isArray(answers)) {
    const err = new Error('Answers are required');
    err.statusCode = 400;
    throw err;
  }

  const quiz = await Quiz.findById(req.params.id);

  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }

  if (quiz.userId.toString() !== req.user.id) {
    const err = new Error('Not authorized to access this quiz');
    err.statusCode = 403;
    throw err;
  }

  if (quiz.isActive === false) {
    const err = new Error('This quiz is no longer available');
    err.statusCode = 400;
    throw err;
  }

  // Retakes are allowed. Every valid submission creates a new attempt and
  // preserves history; certificate de-duplication is a separate backend rule
  // keyed by learner + topic + difficulty, never by quiz id.

  // Validate submitted answers against this quiz's questions. Scores are
  // always calculated server-side; client-sent scores are never trusted.
  const questionsById = new Map(quiz.questions.map((q) => [q._id.toString(), q]));
  const seenQuestionIds = new Set();
  for (const answer of answers) {
    if (!answer || typeof answer !== 'object' || !answer.questionId) {
      const err = new Error('Each answer must include a questionId');
      err.statusCode = 400;
      throw err;
    }
    const question = questionsById.get(String(answer.questionId));
    if (!question) {
      const err = new Error(`Invalid questionId: ${answer.questionId}`);
      err.statusCode = 400;
      throw err;
    }
    if (seenQuestionIds.has(String(answer.questionId))) {
      const err = new Error('Duplicate answer for the same question');
      err.statusCode = 400;
      throw err;
    }
    seenQuestionIds.add(String(answer.questionId));

    const selected = answer.selectedAnswer;
    if (selected !== null && selected !== undefined) {
      if (typeof selected !== 'string') {
        const err = new Error('Selected answer must be text');
        err.statusCode = 400;
        throw err;
      }
      // Option-list questions (MCQ, true/false) must match an option.
      // Free-text questions (fill-blank, short-answer, numerical) accept
      // any text and are graded case-insensitively below.
      if (question.options && question.options.length > 0 && !question.options.includes(selected)) {
        const err = new Error('Selected answer is not one of the question options');
        err.statusCode = 400;
        throw err;
      }
    }
    if (
      answer.timeSpentSeconds !== undefined &&
      (typeof answer.timeSpentSeconds !== 'number' ||
        !Number.isFinite(answer.timeSpentSeconds) ||
        answer.timeSpentSeconds < 0)
    ) {
      const err = new Error('timeSpentSeconds must be a non-negative number');
      err.statusCode = 400;
      throw err;
    }
  }

  if (
    timeTaken !== undefined &&
    (typeof timeTaken !== 'number' || !Number.isFinite(timeTaken) || timeTaken < 0)
  ) {
    const err = new Error('timeTaken must be a non-negative number');
    err.statusCode = 400;
    throw err;
  }

  // Build answer details, then grade everything server-side with marks.
  const answerDetails = quiz.questions.map((question) => {
    const userAnswer = answers.find((a) => String(a.questionId) === question._id.toString());
    return {
      questionId: question._id,
      questionText: question.question,
      selectedAnswer: userAnswer ? userAnswer.selectedAnswer : null,
      correctAnswer: question.correctAnswer,
      isCorrect: false, // replaced by marks-based evaluation below
      topic: question.topic,
      subtopic: question.subtopic || '',
      difficulty: question.difficulty,
      timeSpentSeconds: userAnswer ? userAnswer.timeSpentSeconds || 0 : 0,
    };
  });

  const evaluationResults = await evaluateAnswers(quiz, answerDetails, quiz.subjectName || '');
  evaluationResults.forEach((ev, i) => {
    answerDetails[i].isCorrect = ev.correctnessStatus === 'correct';
  });
  const summary = summarizeEvaluations(answerDetails, evaluationResults);
  const { totalQuestions, percentage } = summary;
  const correctAnswers = summary.correctCount;
  const incorrectAnswers = summary.incorrectCount;
  const topicResults = summary.topicResults;

  // Deterministic analysis is computed NOW from graded data and saved
  // with the attempt, so the response never waits on the AI provider
  // (previously an awaited evaluatePerformance call added up to ~45s+).
  // The AI enrichment runs in the background after the response.
  const priorSubjectAttempts = await QuizAttempt.countDocuments({
    userId: req.user.id,
    subjectId: quiz.subjectId,
  });
  const deterministicAnalysis = buildDeterministicAnalysis({
    percentage,
    answerDetails,
    topicLabel: quiz.topicNames.join(', ') || 'General',
    isFirstAttemptForSubject: priorSubjectAttempts === 0,
  });

  // Create quiz attempt
  const attempt = await QuizAttempt.create({
    userId: req.user.id,
    quizId: quiz._id,
    subjectId: quiz.subjectId,
    subjectName: quiz.subjectName || '',
    topicIds: quiz.topicIds,
    topicNames: quiz.topicNames,
    customTopics: quiz.customTopics || [],
    normalizedTopics: [
      ...new Set(topicResults.map((t) => certificateService.normalizeTopic(t.topic)).filter(Boolean)),
    ],
    passed: summary.pendingCount === 0 && certificateService.isCertificateEligible(summary.obtainedMarks, summary.evaluatedMaximumMarks),
    difficulty: quiz.difficulty,
    // Copy the document link onto the attempt so document performance is
    // tracked independently even if the quiz/document link later changes.
    documentId: quiz.documentId || null,
    sourceType: quiz.sourceType,
    answers: answerDetails,
    topicResults,
    score: correctAnswers,
    totalQuestions,
    correctAnswers,
    incorrectAnswers,
    percentage,
    totalMarks: summary.totalMarks,
    evaluatedMaximumMarks: summary.evaluatedMaximumMarks,
    obtainedMarks: summary.obtainedMarks,
    correctCount: summary.correctCount,
    partialCount: summary.partialCount,
    incorrectCount: summary.incorrectCount,
    pendingCount: summary.pendingCount,
    evaluationStatus: summary.evaluationStatus,
    evaluationResults,
    questionTypePerformance: summary.questionTypePerformance,
    timeTaken: timeTaken || 0,
    completedAt: new Date(),
    aiAnalysis: deterministicAnalysis,
  });

  // Log activity (non-blocking: telemetry must not slow the result response)
  LearningActivity.create({
    userId: req.user.id,
    activityType: 'quiz_completed',
    subjectId: quiz.subjectId,
    topicIds: quiz.topicIds,
    quizId: quiz._id,
    attemptId: attempt._id,
    metadata: { score: correctAnswers, percentage, difficulty: quiz.difficulty, timeTaken },
  }).catch((e) => console.warn('LearningActivity log failed:', e.message));

  // Update learning progress for each topic. Keyed by subject/topic NAMES
  // so custom (typed) subjects and topics — which have no database
  // records — are tracked exactly like catalog topics.
  //
  // Batched + parallel: ONE query for existing progress rows and ONE for
  // topic documents (previously a findOne per topic plus a per-topic
  // Topic lookup — classic N+1), then all saves run concurrently.
  // Only EVALUATED questions feed the aggregates: pending AI evaluations
  // are preserved on the attempt but never counted as correct/incorrect.
  const subjectNameForProgress = quiz.subjectName || '';
  const topicNameList = topicResults.map((t) => t.topic);
  const [existingProgressRows, topicDocs] = await Promise.all([
    LearningProgress.find({
      userId: req.user.id,
      subjectName: subjectNameForProgress,
      topicName: { $in: topicNameList },
    }),
    quiz.subjectId
      ? Topic.find({ subjectId: quiz.subjectId, name: { $in: topicNameList } }).select('name')
      : Promise.resolve([]),
  ]);
  const progressByTopic = new Map(existingProgressRows.map((p) => [p.topicName, p]));
  const topicIdByName = new Map(topicDocs.map((t) => [t.name, t._id]));

  await Promise.all(
    topicResults.map(async (topicResult) => {
      const topicId = topicIdByName.get(topicResult.topic) || null;
      let progress = progressByTopic.get(topicResult.topic);
      if (!progress) {
        progress = new LearningProgress({
          userId: req.user.id,
          subjectId: quiz.subjectId || null,
          subjectName: subjectNameForProgress,
          topicId,
          topicName: topicResult.topic,
        });
      } else if (!progress.topicId && topicId) {
        progress.topicId = topicId;
      }

      const evaluatedCount =
        topicResult.evaluatedQuestions !== undefined
          ? topicResult.evaluatedQuestions
          : topicResult.totalQuestions;

      const applyProgress = (doc) => {
        doc.totalAttempts += 1;
        doc.totalQuestions += evaluatedCount;
        doc.totalCorrect += topicResult.correctAnswers;
        doc.totalIncorrect += topicResult.incorrectAnswers;
        // Marks-based totals: written answers earn partial marks, so the
        // topic average must be obtained/maximum MARKS (evaluated only),
        // not just correct-question counts. Count-based fallback inside
        // progressAveragePercentage covers legacy rows with no marks yet.
        doc.totalObtainedMarks = round1(
          (doc.totalObtainedMarks || 0) + (topicResult.obtainedMarks || 0)
        );
        doc.totalMaximumMarks = round1(
          (doc.totalMaximumMarks || 0) + (topicResult.evaluatedMaximumMarks || 0)
        );
        doc.averageScore = progressAveragePercentage(doc);
        doc.averagePercentage = doc.averageScore;
        doc.lastPracticedAt = new Date();
        if (evaluatedCount > 0) {
          doc.bestScore = Math.max(doc.bestScore, topicResult.accuracy);
          doc.worstScore = Math.min(doc.worstScore, topicResult.accuracy);
        }

        setProgressLevel(doc);

        // Calculate improvement
        if (doc.totalAttempts > 1 && evaluatedCount > 0) {
          doc.improvementPercentage = Math.round(
            ((topicResult.accuracy - doc.worstScore) / 100) * 100
          );
        }
      };

      applyProgress(progress);
      try {
        await progress.save();
      } catch (saveError) {
        // Concurrent submissions for the same topic can race to create
        // the progress row (unique {userId, subjectName, topicName}):
        // the loser refetches the winner's row and re-applies its own
        // increments instead of failing the submission with a 409.
        if (saveError.code !== 11000) throw saveError;
        const fresh = await LearningProgress.findOne({
          userId: req.user.id,
          subjectName: subjectNameForProgress,
          topicName: topicResult.topic,
        });
        if (!fresh) throw saveError;
        applyProgress(fresh);
        await fresh.save();
      }
    })
  );

  // Return the verified deterministic result immediately. Certificate
  // issuance and deeper AI analysis run in the background so submission
  // is not blocked by PDF/email/AI work. The Result page fetches the
  // authoritative attempt/result and can lazily load/generate analysis.
  const certificateSettingsForResponse = await certificateService.getCertificateSettings();
  const certificateEligibilityPercent = certificateService.getConfiguredPassPercent(
    certificateSettingsForResponse,
    quiz.difficulty
  );
  const provisionalCertificateStatus = summary.pendingCount > 0 ? 'pending' : 'not_eligible';

  console.info(`[perf] quiz.submit user=${req.user.id} quiz=${quiz._id} q=${totalQuestions} pending=${summary.pendingCount} ms=${Date.now() - submitStartedAt}`);

  res.json({
    success: true,
    data: {
      attemptId: attempt._id,
      score: correctAnswers,
      totalQuestions,
      correctAnswers,
      incorrectAnswers,
      percentage,
      obtainedMarks: summary.obtainedMarks,
      totalMarks: summary.totalMarks,
      pendingCount: summary.pendingCount,
      evaluationStatus: summary.evaluationStatus,
      normalizedTopics: attempt.normalizedTopics || [],
      passed: Boolean(attempt.passed),
      recommendationCutoffPercent: RECOMMENDATION_CUTOFF_PERCENT,
      belowCutoff: summary.pendingCount === 0 && percentage < RECOMMENDATION_CUTOFF_PERCENT,
      documentId: attempt.documentId || null,
      sourceType: attempt.sourceType,
      topicResults,
      aiAnalysis: attempt.aiAnalysis,
      completedAt: attempt.completedAt,
      certificate: null,
      certificates: [],
      certificateStatus: provisionalCertificateStatus,
      certificateEligibilityPercent,
      certificateError: null,
      analysis: null,
      analysisError: null,
    },
  });

  // Written answers the AI could not evaluate yet are retried in the
  // background (bounded rounds/backoff) until they are really evaluated
  // and counted in overall performance.
  if (summary.pendingCount > 0) {
    schedulePendingResolution(attempt._id);
  }

  // Background post-submit work (certificate + AI enrichment + analysis).
  // Runs after response to keep submission fast; failures are logged and
  // the Result page can retry/generate lazily.
  setImmediate(() => {
    (async () => {
      try {
        const certResults = await certificateService.issueCertificatesForAttempt(req.user, quiz, attempt);
        if (!certResults || certResults.length === 0) {
          await QuizAttempt.updateOne({ _id: attempt._id }, { $set: { certificateIssueError: '' } });
        }
      } catch (certErr) {
        console.error('Background certificate issuance failed:', certErr?.message || certErr);
        await QuizAttempt.updateOne(
          { _id: attempt._id },
          { $set: { certificateIssueError: 'Your certificate could not be generated yet. You can retry from this result page.' } }
        ).catch(() => {});
      }

      try {
        await performanceAnalysisService.analyzeAttempt(req.user, quiz, attempt);
      } catch (analysisErr) {
        console.warn('Background performance analysis unavailable:', analysisErr?.message || analysisErr);
      }
    })().catch((e) => console.warn('Post-submit background task failed:', e?.message || e));

    (async () => {
      try {
        if (!aiService.isConfigured()) return;
        const previousAttempts = await QuizAttempt.find({
          userId: req.user.id,
          subjectId: quiz.subjectId,
        }).sort({ completedAt: -1 }).limit(5).lean();
        const subjectDoc = quiz.subjectId ? await Subject.findById(quiz.subjectId).select('name').lean() : null;
        const aiAnalysis = await aiService.evaluatePerformance({
          subject: subjectDoc ? subjectDoc.name : quiz.subjectName || 'Unknown',
          topic: quiz.topicNames.join(', ') || 'General',
          score: correctAnswers,
          percentage,
          difficulty: quiz.difficulty,
          language: resolveContentLanguage(quiz.language, req.user?.preferredLanguage),
          answers: answerDetails,
          previousAttempts: previousAttempts.map((a) => ({
            score: a.score,
            percentage: a.percentage,
            difficulty: a.difficulty,
            completedAt: a.completedAt,
          })),
        });
        if (aiAnalysis) {
          await QuizAttempt.updateOne(
            { _id: attempt._id },
            {
              aiAnalysis: {
                performanceSummary: aiAnalysis.performanceSummary || '',
                strongConcepts: aiAnalysis.strongConcepts || [],
                weakConcepts: aiAnalysis.weakConcepts || [],
                incorrectAnswerAnalysis: aiAnalysis.incorrectAnswerAnalysis || [],
                suggestedStudyMaterials: aiAnalysis.suggestedStudyMaterials || [],
                recommendedNextDifficulty: aiAnalysis.recommendedNextDifficulty || 'easy',
                practiceActivities: aiAnalysis.practiceActivities || [],
                improvementPlan: aiAnalysis.improvementPlan || '',
              },
            }
          );
        }
      } catch (aiError) {
        console.warn(
          'Background AI analysis enrichment unavailable (deterministic analysis kept):',
          aiError.message
        );
      }
    })().catch((e) => console.warn('Background AI enrichment task failed:', e?.message || e));
  });
});

// @desc    Get quiz result
// @route   GET /api/quizzes/:id/result
// @access  Private
const getQuizResult = asyncHandler(async (req, res) => {
  // :id may be the attempt id (used by the Result page) or the quiz id
  // (REST-style callers). Accept both; ownership is enforced either way.
  let attempt = null;
  if (/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
    attempt = await QuizAttempt.findOne({ _id: req.params.id, userId: req.user.id });
    if (!attempt) {
      attempt = await QuizAttempt.findOne({ quizId: req.params.id, userId: req.user.id });
    }
  }

  if (!attempt) {
    const err = new Error('Quiz attempt not found');
    err.statusCode = 404;
    throw err;
  }

  // Lazy re-trigger: a still-provisional attempt (e.g. the provider was
  // down earlier, or the server restarted) resumes background evaluation
  // whenever its result is viewed. The in-flight guard prevents doubles.
  if ((attempt.pendingCount || 0) > 0) {
    schedulePendingResolution(attempt._id);
  }

  const quiz = await Quiz.findById(attempt.quizId)
    .select('questions topicNames difficulty subjectName subjectId sourceType');

  // A mixed quiz earns per-question-level certificates, so never look them
  // up with the literal "mixed" level. Use the levels actually present in
  // the submitted answers; normal quizzes use their canonical level.
  const attemptDifficulties = [
    ...new Set([
      ...(attempt.answers || []).map((a) => normalizeDifficulty(a.difficulty)),
      normalizeDifficulty(attempt.difficulty),
    ].filter((value) => value && value !== 'mixed')),
  ];
  if (attemptDifficulties.length === 0) attemptDifficulties.push('easy');

  const certificateSelect =
    'certificateId verificationCode topicName normalizedTopic topicId subjectId difficulty level score issuedAt status emailStatus assessmentId learnerNameSnapshot';
  const topics = (attempt.topicResults || []).map((t) =>
    String(t.topic || '').trim().replace(/\s+/g, ' ').toLowerCase()
  ).filter(Boolean);

  // Certificate earned by THIS attempt, or (for a repeat qualifying
  // attempt) the pre-existing certificate for the same topic+difficulty
  // so the result screen can say "already earned" with working actions.
  let certificate = await Certificate.findOne({ assessmentId: attempt._id })
    .select(certificateSelect)
    .populate('subjectId', 'name');
  let certificateAlreadyEarned = false;
  if (!certificate && topics.length > 0) {
    certificate = await Certificate.findOne({
      userId: attempt.userId,
      difficulty: { $in: attemptDifficulties },
      normalizedTopic: { $in: topics },
    })
      .sort({ issuedAt: 1 })
      .select(certificateSelect)
      .populate('subjectId', 'name');
    certificateAlreadyEarned = Boolean(certificate);
  }
  const certificateData = certificate
    ? { ...certificate.toObject(), alreadyEarned: certificateAlreadyEarned }
    : null;

  // All certificates covering this attempt's topics at its difficulty
  // (a multi-topic quiz can earn several at once).
  let certificatesData = certificateData ? [certificateData] : [];
  if (topics.length > 0) {
    const all = await Certificate.find({
      userId: attempt.userId,
      difficulty: { $in: attemptDifficulties },
      normalizedTopic: { $in: topics },
    })
      .sort({ issuedAt: 1 })
      .select(certificateSelect)
      .populate('subjectId', 'name');
    const byId = new Map(certificatesData.map((c) => [String(c._id), c]));
    for (const doc of all) {
      const key = String(doc._id);
      if (!byId.has(key)) {
        byId.set(key, {
          ...doc.toObject(),
          alreadyEarned: String(doc.assessmentId) !== String(attempt._id),
        });
      }
    }
    certificatesData = [...byId.values()];
  }

  const certificateSettings = await certificateService.getCertificateSettings();
  const certificateEligibilityPercent = certificateService.getConfiguredPassPercent(
    certificateSettings,
    attempt.difficulty
  );
  const certificateStatus = certificatesData.length > 0
    ? certificatesData.some((item) => !item.alreadyEarned)
      ? 'issued'
      : 'already_earned'
    : (attempt.pendingCount || 0) > 0 || attempt.evaluationStatus === 'provisional'
      ? 'pending'
      : attempt.certificateIssueError
        ? 'server_failure'
        : 'not_eligible';
  const subjectLabel = quiz?.subjectName || attempt.subjectName || '';
  const topicLabel = (quiz?.topicNames || attempt.topicNames || []).join(', ');

  const analysis = await performanceAnalysisService.findAnalysisForUser(attempt.userId, attempt._id);

  res.json({
    success: true,
    data: {
      analysis: analysis || null,
      quizTitle: [subjectLabel, topicLabel].filter(Boolean).join(' · '),
      subject: subjectLabel,
      topic: topicLabel,
      difficulty: attempt.difficulty,
      studentName: req.user.name || '',
      certificateEligibilityPercent,
      certificateStatus,
      certificateIssueError: attempt.certificateIssueError || '',
      attempt: {
        _id: attempt._id,
        score: attempt.score,
        totalQuestions: attempt.totalQuestions,
        correctAnswers: attempt.correctAnswers,
        incorrectAnswers: attempt.incorrectAnswers,
        percentage: attempt.percentage,
        totalMarks: attempt.totalMarks || 0,
        evaluatedMaximumMarks: attempt.evaluatedMaximumMarks || 0,
        obtainedMarks: attempt.obtainedMarks || 0,
        correctCount: attempt.correctCount || 0,
        partialCount: attempt.partialCount || 0,
        incorrectCount: attempt.incorrectCount || 0,
        pendingCount: attempt.pendingCount || 0,
        evaluationStatus: attempt.evaluationStatus || 'finalized',
        evaluationResults: attempt.evaluationResults || [],
        questionTypePerformance: attempt.questionTypePerformance || [],
        subjectName: attempt.subjectName || '',
        customTopics: attempt.customTopics || [],
        normalizedTopics: attempt.normalizedTopics || [],
        passed: Boolean(attempt.passed),
        recommendationCutoffPercent: RECOMMENDATION_CUTOFF_PERCENT,
        belowCutoff:
          (attempt.pendingCount || 0) === 0 &&
          (attempt.evaluationStatus || 'finalized') !== 'provisional' &&
          attempt.percentage < RECOMMENDATION_CUTOFF_PERCENT,
        documentId: attempt.documentId || null,
        sourceType: attempt.sourceType || 'ai',
        timeTaken: attempt.timeTaken,
        difficulty: attempt.difficulty,
        completedAt: attempt.completedAt,
        topicResults: attempt.topicResults,
      },
      questions: quiz ? quiz.questions.map((q) => ({
        _id: q._id,
        question: q.question,
        options: q.options,
        questionType: q.questionType,
        maximumMarks: q.maximumMarks,
        unit: q.unit || '',
        starterCode: q.starterCode || '',
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        topic: q.topic,
        difficulty: q.difficulty,
        sourcePage: q.sourcePage ?? null,
        sourceChunkIndex: q.sourceChunkIndex ?? null,
      })) : [],
      userAnswers: attempt.answers,
      aiAnalysis: attempt.aiAnalysis,
      certificate: certificateData,
      certificates: certificatesData,
    },
  });
});

// @desc    Delete quiz (user's own)
// @route   DELETE /api/quizzes/:id
// @access  Private
const deleteQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);

  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }

  if (quiz.userId.toString() !== req.user.id) {
    const err = new Error('Not authorized to delete this quiz');
    err.statusCode = 403;
    throw err;
  }

  await quiz.deleteOne();

  res.json({
    success: true,
    message: 'Quiz removed',
  });
});

// @desc    Generate a FRESH practice quiz focused on the learner's weak
//          topics (server-derived from their latest analysis / progress —
//          never trusted from the client). Delegates to generateQuiz so
//          AI validation, anti-repetition (recent questions are avoided),
//          secure answer storage and error handling are identical.
// @route   POST /api/quizzes/practice-weak-topics
// @access  Private (own analysis only)
const practiceWeakTopics = asyncHandler(async (req, res, next) => {
  const body = req.body || {};
  const level = normalizeDifficulty(body.difficulty);
  const requestedCount = parseInt(body.numberOfQuestions, 10);
  const numberOfQuestions = Number.isFinite(requestedCount)
    ? Math.min(20, Math.max(1, requestedCount))
    : 5;
  const { QUIZ_LANGUAGES } = require('../utils/validation');
  const requestedLanguage = String(body.language || 'en').toLowerCase();
  const language = QUIZ_LANGUAGES.includes(requestedLanguage) ? requestedLanguage : 'en';

  let weakTopics = [];
  let subjectName = '';
  let difficulty = level || 'easy';

  const latest = await LearningAnalysis.findOne({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .select('topicWisePerformance weakTopics subjectName difficulty')
    .lean();
  if (latest) {
    subjectName = latest.subjectName || '';
    if (!level) difficulty = ['easy', 'medium', 'hard'].includes(latest.difficulty) ? latest.difficulty : 'easy';
    const ranked = (latest.topicWisePerformance || [])
      .filter((t) => ['weak', 'moderate'].includes(t.classification) || (t.classification === 'insufficient-data' && (t.accuracy || 0) < 60))
      .sort((a, b) => (a.accuracy || 0) - (b.accuracy || 0));
    weakTopics = ranked.map((t) => t.topic).filter(Boolean);
  }

  if (weakTopics.length === 0) {
    const weakProgress = await LearningProgress.find({ userId: req.user.id, isWeak: true })
      .sort({ averagePercentage: 1 })
      .limit(5)
      .select('topicName subjectName currentLevel')
      .lean();
    weakTopics = weakProgress.map((p) => p.topicName).filter(Boolean);
    if (!subjectName) subjectName = (weakProgress.find((p) => p.subjectName) || {}).subjectName || '';
    if (!level && weakProgress[0] && ['easy', 'medium', 'hard'].includes(weakProgress[0].currentLevel)) {
      difficulty = weakProgress[0].currentLevel;
    }
  }

  if (weakTopics.length === 0) {
    const err = new Error('No weak topics have been identified yet. Complete a quiz first, then practice your weak topics here.');
    err.statusCode = 404;
    throw err;
  }

  // Server-built generation payload; generateQuiz re-validates subject,
  // avoids repeating this user's recent questions for the subject, and
  // stores correct answers securely server-side only.
  req.body = {
    subjectName: (subjectName || 'General').slice(0, 80),
    customTopics: weakTopics.slice(0, 5),
    difficulty,
    language,
    numberOfQuestions,
    quizType: 'practice',
    questionTypePreference: 'mixed',
    sourceType: 'weak-topic',
  };
  return generateQuiz(req, res, next);
});

module.exports = {
  practiceWeakTopics,
  generateQuiz,
  startQuiz,
  getQuizzes,
  getQuiz,
  submitQuiz,
  getQuizResult,
  deleteQuiz,
};
