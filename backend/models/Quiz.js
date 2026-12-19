const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: [true, 'Question text is required'],
      trim: true,
    },
    options: {
      type: [String],
      default: [],
      validate: {
        validator: function (arr) {
          // MCQs need exactly 4 options; true/false needs True/False;
          // free-text types (fill-blank, short-answer, numerical) have none.
          if (this.questionType === 'true-false') return Array.isArray(arr) && arr.length === 2;
          if (this.questionType && this.questionType !== 'mcq') return Array.isArray(arr);
          return Array.isArray(arr) && arr.length === 4;
        },
        message: 'Invalid number of options for this question type',
      },
    },
    correctAnswer: {
      type: String,
      required: [true, 'Correct answer is required'],
    },
    explanation: {
      type: String,
      default: '',
    },
    questionType: {
      type: String,
      enum: ['mcq', 'true-false', 'fill-blank', 'short-answer', 'numerical', 'written-answer', 'scenario', 'code'],
      default: 'mcq',
    },
    maximumMarks: {
      type: Number,
      default: 5,
      min: 1,
      max: 20,
    },
    unit: {
      type: String,
      default: '',
      maxlength: 20,
    },
    starterCode: {
      type: String,
      default: '',
      maxlength: 4000,
    },
    evaluationRubric: {
      type: String,
      default: '',
      maxlength: 1000,
    },
    topic: {
      type: String,
      required: [true, 'Topic is required'],
    },
    // Optional fine-grained concept within the topic (e.g. "Centroid
    // update" within "K-Means Clustering"). Populated by the AI service
    // when available; empty for legacy/manual questions. Used for
    // subtopic-level weakness detection — never guessed.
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
    aiGenerated: {
      type: Boolean,
      default: false,
    },
    // Document-grounded provenance (document quizzes only): the source
    // page/chunk the question was grounded in, assigned server-side by
    // token-overlap against the retrieved chunks. Null for normal quizzes.
    sourcePage: {
      type: Number,
      default: null,
      min: 1,
    },
    sourceChunkIndex: {
      type: Number,
      default: null,
      min: 0,
    },
  },
  { _id: true }
);

const quizSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    // Optional: present only when the student picked an existing subject.
    // Custom (typed) subjects are stored in subjectName instead.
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
    // Topics typed by the student that do not exist as permanent Topic
    // documents. Stored with the quiz for provenance and analytics;
    // creating permanent topics remains an explicit admin operation.
    customTopics: {
      type: [String],
      default: [],
    },
    // Optional short description / learning objectives supplied with a
    // custom topic. Sent to the AI as exact-topic context and stored with
    // the quiz; the exact custom topic name is always preserved as-is.
    topicDescription: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
    },
    sourceType: {
      type: String,
      enum: ['ai', 'document', 'manual', 'weak-topic'],
      default: 'ai',
      required: true,
    },
    // Both practice and level-completion quizzes can qualify a student
    // for a topic certificate (score more than 80%, one per learner +
    // normalized topic + difficulty — see certificateService).
    quizType: {
      type: String,
      enum: ['practice', 'level-completion'],
      default: 'practice',
    },
    // Provenance of the questions: generated live by the configured AI
    // provider, derived from an uploaded document, or legacy/manual data
    // created before AI generation existed. Never misrepresented.
    questionOrigin: {
      type: String,
      enum: ['ai', 'document', 'legacy'],
      default: 'ai',
    },
    aiProvider: { type: String, default: '' },
    aiModel: { type: String, default: '' },
    generationStatus: {
      type: String,
      enum: ['ready', 'failed'],
      default: 'ready',
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
    },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard', 'mixed'],
      required: true,
    },
    // Language the questions were generated in (ISO code, validated
    // against QUIZ_LANGUAGES in utils/validation).
    language: {
      type: String,
      default: 'en',
      maxlength: 5,
    },
    numberOfQuestions: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
    },
    questions: {
      type: [questionSchema],
      required: [true, 'Questions are required'],
    },
    aiMetadata: {
      provider: String,
      model: String,
      generationTimeMs: Number,
      prompt: String,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

quizSchema.index({ userId: 1, createdAt: -1 });
quizSchema.index({ subjectId: 1 });
quizSchema.index({ difficulty: 1 });
quizSchema.index({ sourceType: 1 });

module.exports = mongoose.model('Quiz', quizSchema);
