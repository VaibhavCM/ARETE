const mongoose = require('mongoose');

const learningActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    activityType: {
      type: String,
      enum: [
        'quiz_generated',
        'quiz_attempted',
        'quiz_completed',
        'document_uploaded',
        'document_processed',
        'document_asked',
        'resource_viewed',
        'recommendation_viewed',
        'topic_studied',
        'login',
        'ai_assistant_query',
      ],
      required: true,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      default: null,
    },
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      default: null,
    },
    attemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuizAttempt',
      default: null,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    date: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

learningActivitySchema.index({ userId: 1, date: -1 });
learningActivitySchema.index({ userId: 1, activityType: 1 });
learningActivitySchema.index({ date: 1 });

module.exports = mongoose.model('LearningActivity', learningActivitySchema);
