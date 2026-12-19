const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema(
  {
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    questionText: {
      type: String,
      required: true,
    },
    selectedAnswer: {
      type: String,
      default: null,
    },
    correctAnswer: {
      type: String,
      required: true,
    },
    isCorrect: {
      type: Boolean,
      default: false,
    },
    topic: {
      type: String,
      required: true,
    },
    // Copied from the question at submission time ('' when the question
    // carried no subtopic metadata) for subtopic-level analysis.
    subtopic: {
      type: String,
      default: '',
      trim: true,
      maxlength: 120,
    },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      required: true,
    },
    timeSpentSeconds: {
      type: Number,
      default: 0,
    },
  },
  { _id: true }
);

const topicResultSchema = new mongoose.Schema(
  {
    topic: {
      type: String,
      required: true,
    },
    totalQuestions: {
      type: Number,
      required: true,
    },
    correctAnswers: {
      type: Number,
      required: true,
    },
    incorrectAnswers: {
      type: Number,
      required: true,
    },
    accuracy: {
      type: Number,
      required: true,
    },
    obtainedMarks: { type: Number, default: 0 },
    maximumMarks: { type: Number, default: 0 },
    // Evaluated-only breakdown (pending AI evaluations excluded):
    evaluatedQuestions: { type: Number, default: 0 },
    partialAnswers: { type: Number, default: 0 },
    pendingAnswers: { type: Number, default: 0 },
    evaluatedMaximumMarks: { type: Number, default: 0 },
  },
  { _id: false }
);

const quizAttemptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      required: [true, 'Quiz ID is required'],
    },
    // Optional for attempts on custom (typed) subjects; subjectName then
    // carries the student's subject text.
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      default: null,
    },
    subjectName: {
      type: String,
      trim: true,
      default: '',
      maxlength: 80,
    },
    topicIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Topic',
      default: [],
    },
    topicNames: {
      type: [String],
      default: [],
    },
    customTopics: {
      type: [String],
      default: [],
    },
    // Normalized (trim + collapse whitespace + lowercase) topic identity
    // for every topic in this attempt — the same normalization the
    // certificate uniqueness rule uses, stored so eligibility/history
    // never depend on re-deriving it from display names.
    normalizedTopics: {
      type: [String],
      default: [],
    },
    // Pass/fail against the certificate threshold: true only for a
    // finalized attempt scoring more than 80% (recomputed when pending
    // written answers finish evaluating).
    passed: {
      type: Boolean,
      default: false,
    },
    // Last certificate-issuance failure, if any. Lets the Result page show
    // a genuine server error and retry via POST /api/certificates/issue.
    certificateIssueError: {
      type: String,
      default: '',
      maxlength: 300,
    },
    // 'mixed' is a valid QUIZ-level difficulty (per-question levels stay
    // easy/medium/hard). Attempts must accept it or a mixed quiz can never
    // be submitted (validation rejected the whole submission).
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard', 'mixed'],
      required: true,
    },
    // Owning document for document-grounded attempts, copied from the quiz
    // at submission time so per-document performance survives even if the
    // document (or the quiz's documentId link) is later removed. Null for
    // normal AI/manual quizzes — document and normal performance stay
    // strictly separate.
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
    },
    sourceType: {
      type: String,
      enum: ['ai', 'document', 'manual', 'weak-topic'],
      default: 'ai',
    },
    answers: {
      type: [answerSchema],
      required: [true, 'Answers are required'],
    },
    topicResults: {
      type: [topicResultSchema],
      default: [],
    },
    score: {
      type: Number,
      required: true,
      min: 0,
    },
    // Marks-based evaluation (newer attempts). Legacy attempts may not
    // have evaluationResults; deterministic fields below are derived from
    // them when present.
    totalMarks: { type: Number, default: 0, min: 0 },
    // Denominator actually used for `percentage`: marks of EVALUATED
    // questions only. While an attempt is provisional (written answers
    // awaiting AI evaluation) this excludes pending maximum marks, so a
    // pending answer never drags the percentage down as a guessed zero.
    // Equals totalMarks once finalized. Legacy attempts default to 0
    // (their percentage was computed over totalMarks).
    evaluatedMaximumMarks: { type: Number, default: 0, min: 0 },
    obtainedMarks: { type: Number, default: 0, min: 0 },
    correctCount: { type: Number, default: 0, min: 0 },
    partialCount: { type: Number, default: 0, min: 0 },
    incorrectCount: { type: Number, default: 0, min: 0 },
    pendingCount: { type: Number, default: 0, min: 0 },
    evaluationStatus: {
      type: String,
      enum: ['finalized', 'provisional'],
      default: 'finalized',
    },
    evaluationResults: {
      type: [
        {
          questionId: { type: mongoose.Schema.Types.ObjectId },
          questionType: { type: String, default: 'mcq' },
          studentAnswer: { type: String, default: '' },
          marksObtained: { type: Number, default: 0 },
          maximumMarks: { type: Number, default: 5 },
          percentage: { type: Number, default: 0 },
          correctnessStatus: {
            type: String,
            enum: ['correct', 'partially_correct', 'incorrect', 'pending'],
            default: 'incorrect',
          },
          feedback: { type: String, default: '' },
          strengths: { type: [String], default: [] },
          missingConcepts: { type: [String], default: [] },
          improvementSuggestion: { type: String, default: '' },
        },
      ],
      default: [],
    },
    questionTypePerformance: {
      type: [
        {
          questionType: { type: String },
          totalQuestions: { type: Number, default: 0 },
          correctCount: { type: Number, default: 0 },
          partialCount: { type: Number, default: 0 },
          incorrectCount: { type: Number, default: 0 },
          pendingCount: { type: Number, default: 0 },
          obtainedMarks: { type: Number, default: 0 },
          maximumMarks: { type: Number, default: 0 },
          // Marks of evaluated questions of this type only — the
          // percentage denominator while any answer is still pending.
          evaluatedMaximumMarks: { type: Number, default: 0 },
          percentage: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    totalQuestions: {
      type: Number,
      required: true,
    },
    correctAnswers: {
      type: Number,
      required: true,
    },
    incorrectAnswers: {
      type: Number,
      required: true,
    },
    percentage: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    timeTaken: {
      type: Number,
      required: true,
      default: 0,
    },
    completedAt: {
      type: Date,
      default: Date.now,
    },
    aiAnalysis: {
      performanceSummary: String,
      strongConcepts: [String],
      weakConcepts: [String],
      incorrectAnswerAnalysis: [Object],
      suggestedStudyMaterials: [String],
      recommendedNextDifficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
      },
      practiceActivities: [String],
      improvementPlan: String,
    },
  },
  { timestamps: true }
);

// Retakes are allowed: the same quiz may be completed more than once and
// every attempt is kept. Certificate uniqueness is enforced separately on
// learner + topic + difficulty, never on quiz id.
quizAttemptSchema.index({ userId: 1, quizId: 1 });
quizAttemptSchema.index({ userId: 1, completedAt: -1 });
// Analytics queries always filter by user first; composites serve the
// subject/difficulty breakdowns without extra scans.
quizAttemptSchema.index({ userId: 1, subjectId: 1, completedAt: -1 });
quizAttemptSchema.index({ userId: 1, difficulty: 1, completedAt: -1 });
quizAttemptSchema.index({ userId: 1, documentId: 1, completedAt: -1 });
quizAttemptSchema.index({ subjectId: 1 });
quizAttemptSchema.index({ difficulty: 1 });
quizAttemptSchema.index({ percentage: 1 });
quizAttemptSchema.index({ completedAt: 1 });

module.exports = mongoose.model('QuizAttempt', quizAttemptSchema);
