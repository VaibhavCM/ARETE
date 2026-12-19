const mongoose = require('mongoose');

const recommendationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    // Optional: null for recommendations about custom (typed) topics.
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    topicName: {
      type: String,
      required: true,
    },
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
    recommendationType: {
      type: String,
      enum: [
        'weak-topic',
        'strong-topic',
        'difficulty-increase',
        'difficulty-decrease',
        'practice-activity',
        'study-material',
        'revision',
      ],
      required: true,
    },
    title: {
      type: String,
      required: [true, 'Recommendation title is required'],
      trim: true,
    },
    explanation: {
      type: String,
      required: [true, 'Explanation is required'],
    },
    suggestedActions: {
      type: [String],
      default: [],
    },
    suggestedQuizDifficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'dismissed'],
      default: 'pending',
      index: true,
    },
    priority: {
      type: Number,
      enum: [1, 2, 3],
      default: 2,
    },
    aiGenerated: {
      type: Boolean,
      default: false,
    },
    sourceQuizAttemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuizAttempt',
      default: null,
    },
  },
  { timestamps: true }
);

recommendationSchema.index({ userId: 1, status: 1 });
recommendationSchema.index({ userId: 1, topicId: 1 });
recommendationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Recommendation', recommendationSchema);
