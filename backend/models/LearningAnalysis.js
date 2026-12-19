const mongoose = require('mongoose');

// Per-attempt personalized performance analysis. Exactly ONE document per
// quiz attempt (unique quizAttemptId): regeneration after pending written
// answers finalize upserts the same record instead of duplicating it.
//
// This complements (not replaces) QuizAttempt.aiAnalysis, LearningProgress
// (cumulative per-topic aggregates) and Recommendation (dashboard cards):
// LearningAnalysis is the detailed, evidence-based breakdown for a single
// attempt — topic/subtopic/difficulty performance, detected patterns,
// resource + video recommendations, the generated study plan (with task
// completion state), and the learner's population-cluster assignment when
// K-Means data is sufficient.
const topicPerformanceSchema = new mongoose.Schema(
  {
    topic: { type: String, required: true },
    normalizedTopic: { type: String, default: '' },
    accuracy: { type: Number, default: 0 },
    classification: {
      type: String,
      enum: ['strong', 'moderate', 'weak', 'insufficient-data'],
      default: 'insufficient-data',
    },
    evaluatedQuestions: { type: Number, default: 0 },
    totalQuestions: { type: Number, default: 0 },
    correctAnswers: { type: Number, default: 0 },
    incorrectAnswers: { type: Number, default: 0 },
    unansweredAnswers: { type: Number, default: 0 },
    partialAnswers: { type: Number, default: 0 },
    pendingAnswers: { type: Number, default: 0 },
    obtainedMarks: { type: Number, default: 0 },
    evaluatedMaximumMarks: { type: Number, default: 0 },
    // Concepts the learner got wrong (subtopic metadata when the question
    // carried it, plus AI missingConcepts for written answers).
    conceptsToRevise: { type: [String], default: [] },
    subtopics: [
      {
        subtopic: { type: String, default: '' },
        accuracy: { type: Number, default: 0 },
        evaluatedQuestions: { type: Number, default: 0 },
        incorrectAnswers: { type: Number, default: 0 },
        _id: false,
      },
    ],
    previousAccuracy: { type: Number, default: null },
    previousAttemptCount: { type: Number, default: 0 },
    accuracyDelta: { type: Number, default: null },
    whyImprovementNeeded: { type: String, default: '' },
    suggestedDurationMinutes: { type: Number, default: 0 },
    practiceActivity: { type: String, default: '' },
    recommendedResources: { type: [mongoose.Schema.Types.Mixed], default: [] },
    recommendedVideos: { type: [mongoose.Schema.Types.Mixed], default: [] },
    videoSource: { type: String, default: null },
    videoNotice: { type: String, default: '' },
    learningSequence: { type: [String], default: [] },
  },
  { _id: false }
);

const patternSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        'repeated-mistake',
        'difficulty-weakness',
        'topic-improved',
        'topic-declined',
        'new-weak-topic',
        'strong-topic',
        'performance-trend',
        'unanswered-pattern',
      ],
      required: true,
    },
    topic: { type: String, default: '' },
    concept: { type: String, default: '' },
    difficulty: { type: String, default: '' },
    message: { type: String, required: true },
    evidenceCount: { type: Number, default: 0 },
    previousAccuracy: { type: Number, default: null },
    currentAccuracy: { type: Number, default: null },
  },
  { _id: false }
);

const planTaskSchema = new mongoose.Schema(
  {
    taskId: { type: String, required: true },
    type: {
      type: String,
      enum: ['read', 'video', 'practice', 'quiz', 'review'],
      default: 'read',
    },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    topic: { type: String, default: '' },
    url: { type: String, default: '' },
    resourceType: { type: String, default: '' },
    estimatedMinutes: { type: Number, default: 0 },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
  },
  { _id: false }
);

const planDaySchema = new mongoose.Schema(
  {
    day: { type: Number, required: true },
    title: { type: String, default: '' },
    estimatedMinutes: { type: Number, default: 0 },
    tasks: { type: [planTaskSchema], default: [] },
  },
  { _id: false }
);

const learningAnalysisSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    quizAttemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuizAttempt',
      required: true,
      unique: true,
    },
    quizId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quiz', default: null },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
    subjectName: { type: String, default: '', trim: true, maxlength: 80 },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      default: 'easy',
    },
    // Snapshot of the attempt this analysis was derived from (backend-
    // computed; never trusted from the client).
    overallPerformance: {
      percentage: { type: Number, default: 0 },
      correctAnswers: { type: Number, default: 0 },
      incorrectAnswers: { type: Number, default: 0 },
      unansweredAnswers: { type: Number, default: 0 },
      partialAnswers: { type: Number, default: 0 },
      pendingAnswers: { type: Number, default: 0 },
      totalQuestions: { type: Number, default: 0 },
      obtainedMarks: { type: Number, default: 0 },
      evaluatedMaximumMarks: { type: Number, default: 0 },
      timeTakenSeconds: { type: Number, default: 0 },
      passed: { type: Boolean, default: false },
      evaluationStatus: { type: String, default: 'finalized' },
    },
    performanceSummary: { type: String, default: '' },
    topicWisePerformance: { type: [topicPerformanceSchema], default: [] },
    difficultyWisePerformance: [
      {
        difficulty: { type: String, default: '' },
        accuracy: { type: Number, default: 0 },
        evaluatedQuestions: { type: Number, default: 0 },
        correctAnswers: { type: Number, default: 0 },
        incorrectAnswers: { type: Number, default: 0 },
        _id: false,
      },
    ],
    strongTopics: { type: [String], default: [] },
    moderateTopics: { type: [String], default: [] },
    weakTopics: { type: [String], default: [] },
    insufficientDataTopics: { type: [String], default: [] },
    identifiedPatterns: { type: [patternSchema], default: [] },
    // History context used for improvement/trend comparisons.
    historyContext: {
      totalPreviousAttempts: { type: Number, default: 0 },
      previousAveragePercentage: { type: Number, default: null },
      scoreTrend: [
        {
          attemptId: { type: mongoose.Schema.Types.ObjectId, default: null },
          percentage: { type: Number, default: 0 },
          completedAt: { type: Date, default: null },
          _id: false,
        },
      ],
      trendDirection: {
        type: String,
        enum: ['improving', 'stable', 'declining', 'insufficient-data'],
        default: 'insufficient-data',
      },
      trendDeltaPercent: { type: Number, default: null },
    },
    // Population K-Means assignment when sufficient data exists; null
    // cluster fields + status 'insufficient-data' for cold-start learners.
    clusterInfo: {
      status: {
        type: String,
        enum: ['assigned', 'insufficient-data', 'unavailable'],
        default: 'insufficient-data',
      },
      clusterId: { type: String, default: null },
      clusterLabel: { type: String, default: null },
      populationSize: { type: Number, default: 0 },
      modelComputedAt: { type: Date, default: null },
      note: { type: String, default: '' },
    },
    recommendations: { type: [mongoose.Schema.Types.Mixed], default: [] },
    generatedStudyPlan: {
      planId: { type: String, default: '' },
      generatedForTopics: { type: [String], default: [] },
      totalEstimatedMinutes: { type: Number, default: 0 },
      days: { type: [planDaySchema], default: [] },
    },
    generatedBy: {
      type: String,
      enum: ['rule-based', 'ai-enriched'],
      default: 'rule-based',
    },
  },
  { timestamps: true }
);

learningAnalysisSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('LearningAnalysis', learningAnalysisSchema);
