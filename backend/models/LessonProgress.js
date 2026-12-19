const mongoose = require('mongoose');

const lessonProgressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: [true, 'Course ID is required'],
    },
    lessonId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CourseLesson',
      required: [true, 'Lesson ID is required'],
    },
    lastWatchedPosition: {
      type: Number, // in seconds
      default: 0,
      min: [0, 'Position must be at least 0'],
    },
    duration: {
      type: Number, // in seconds
      required: [true, 'Video duration is required'],
      min: [1, 'Duration must be at least 1 second'],
    },
    watchedPercentage: {
      type: Number,
      min: [0, 'Percentage must be at least 0'],
      max: [100, 'Percentage cannot be more than 100'],
      default: 0,
    },
    completed: {
      type: Boolean,
      default: false,
    },
    completedAt: {
      type: Date,
    },
    // Throttling: track how many times progress was updated
    updateCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// Ensure one progress record per (user, course, lesson)
lessonProgressSchema.index({ userId: 1, courseId: 1, lessonId: 1 }, { unique: true });

module.exports = mongoose.model('LessonProgress', lessonProgressSchema);