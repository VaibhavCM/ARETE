const mongoose = require('mongoose');

const learningResourceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    // Optional: null for recommendations about custom (typed) topics,
    // which have no catalog documents. topicName then carries the text.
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
    topicName: {
      type: String,
      trim: true,
      default: '',
      maxlength: 200,
    },
    normalizedTopic: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
      maxlength: 200,
    },
    resourceType: {
      type: String,
      enum: [
        'explanation',
        'summary',
        'solved-example',
        'practice-question',
        'formula',
        'revision-note',
        'related-concept',
        'exercise',
        // URL-based recommendations (search guides / tutorials / videos)
        'search-guide',
        'tutorial',
        'article',
        'video',
        'documentation',
      ],
      required: true,
    },
    // URL-based resource fields. `url` is only ever a real, resolvable
    // link (platform search page or a YouTube API result) — never an
    // invented destination. verificationStatus distinguishes a verified
    // API result from a labelled search suggestion.
    description: { type: String, default: '', maxlength: 1000 },
    source: { type: String, default: '', maxlength: 120 },
    url: { type: String, default: '', maxlength: 2000 },
    thumbnail: { type: String, default: '', maxlength: 2000 },
    durationMinutes: { type: Number, default: 0, min: 0 },
    verificationStatus: {
      type: String,
      enum: ['verified', 'search-suggestion', 'ai-generated', 'curated'],
      default: 'ai-generated',
    },
    title: {
      type: String,
      required: [true, 'Resource title is required'],
      trim: true,
    },
    content: {
      type: String,
      required: [true, 'Resource content is required'],
    },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      default: 'medium',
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
    isCompleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

learningResourceSchema.index({ userId: 1, subjectId: 1, topicId: 1 });
learningResourceSchema.index({ resourceType: 1 });
learningResourceSchema.index({ createdAt: -1 });

module.exports = mongoose.model('LearningResource', learningResourceSchema);
