const mongoose = require('mongoose');

const learningProgressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    // Optional: null for custom (typed) subjects/topics that have no
    // database records. subjectName/topicName always carry the display
    // names so performance tracking works for any topic.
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
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    topicName: {
      type: String,
      required: true,
    },
    totalAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalQuestions: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalCorrect: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalIncorrect: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Marks-based totals so written/scenario/code answers (partial
    // marks out of a per-question maximum) count toward the topic
    // average exactly like MCQ marks — not just correct/total counts.
    // Legacy rows created before these fields existed keep 0 and their
    // averages fall back to the count-based computation.
    totalObtainedMarks: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalMaximumMarks: {
      type: Number,
      default: 0,
      min: 0,
    },
    averageScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    averagePercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    currentLevel: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      default: 'easy',
    },
    lastPracticedAt: {
      type: Date,
    },
    bestScore: {
      type: Number,
      default: 0,
    },
    worstScore: {
      type: Number,
      default: 100,
    },
    improvementPercentage: {
      type: Number,
      default: 0,
    },
    isWeak: {
      type: Boolean,
      default: false,
    },
    isStrong: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Keyed by names (not only DB ids) so custom topics get their own progress
// row instead of colliding on (null, null) ids.
learningProgressSchema.index({ userId: 1, subjectName: 1, topicName: 1 }, { unique: true });
learningProgressSchema.index({ userId: 1, averagePercentage: 1 });
learningProgressSchema.index({ userId: 1, isWeak: 1 });
learningProgressSchema.index({ userId: 1, isStrong: 1 });

module.exports = mongoose.model('LearningProgress', learningProgressSchema);
