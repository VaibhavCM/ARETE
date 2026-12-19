const mongoose = require('mongoose');

// Persistent record of every question ever served to a learner, used to
// prevent repeats across generations. One row per question per quiz
// generation (the same question served again in a later quiz gets its own
// row with that quiz's id; anti-repetition dedupes by fingerprint when
// loading). Scoped by user + document/topic so a Python quiz never blocks
// a document quiz and vice versa.
const questionHistorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      default: null,
      index: true,
    },
    // Normalized question text (lowercase, punctuation stripped) — the
    // canonical form similarity checks run against.
    questionText: {
      type: String,
      required: true,
      maxlength: 500,
    },
    // Stable fingerprint of the normalized text (see
    // utils/questionSimilarity.questionFingerprint).
    fingerprint: {
      type: String,
      required: true,
      index: true,
    },
    topicName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 160,
    },
    subjectName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 160,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
      index: true,
    },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard', 'mixed'],
      default: 'easy',
    },
  },
  { timestamps: true }
);

questionHistorySchema.index({ userId: 1, documentId: 1, createdAt: -1 });
questionHistorySchema.index({ userId: 1, subjectName: 1, createdAt: -1 });
questionHistorySchema.index({ userId: 1, fingerprint: 1 });

module.exports = mongoose.model('QuestionHistory', questionHistorySchema);
