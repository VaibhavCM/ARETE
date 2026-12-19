const asyncHandler = require('express-async-handler');
const QuizAttempt = require('../models/QuizAttempt');

// @desc    Get learning history
// @route   GET /api/learning/history
// @access  Private
const getLearningHistory = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;

  const query = { userId: req.user.id };
  if (req.query.subjectId) query.subjectId = req.query.subjectId;
  if (req.query.difficulty) query.difficulty = req.query.difficulty;
  if (req.query.topic) query.topicNames = req.query.topic;

  const attempts = await QuizAttempt.find(query)
    .sort({ completedAt: -1 })
    .skip(startIndex)
    .limit(limit);

  const total = await QuizAttempt.countDocuments(query);

  res.json({
    success: true,
    count: attempts.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: attempts.map((a) => ({
      _id: a._id,
      subjectId: a.subjectId,
      topics: a.topicNames,
      difficulty: a.difficulty,
      score: a.score,
      totalQuestions: a.totalQuestions,
      correctAnswers: a.correctAnswers,
      incorrectAnswers: a.incorrectAnswers,
      percentage: a.percentage,
      timeTaken: a.timeTaken,
      sourceType: a.sourceType,
      completedAt: a.completedAt,
      aiAnalysis: a.aiAnalysis,
    })),
  });
});

// @desc    Get detailed result for a specific attempt
// @route   GET /api/learning/history/:attemptId
// @access  Private
const getAttemptDetail = asyncHandler(async (req, res) => {
  const attempt = await QuizAttempt.findOne({
    _id: req.params.attemptId,
    userId: req.user.id,
  });

  if (!attempt) {
    const err = new Error('Attempt not found');
    err.statusCode = 404;
    throw err;
  }

  const Quiz = require('../models/Quiz');
  const quiz = await Quiz.findById(attempt.quizId).select('questions');

  res.json({
    success: true,
    data: {
      attempt,
      questions: quiz
        ? quiz.questions.map((q) => ({
            _id: q._id,
            question: q.question,
            options: q.options,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            topic: q.topic,
            difficulty: q.difficulty,
          }))
        : [],
      userAnswers: attempt.answers,
    },
  });
});

module.exports = {
  getLearningHistory,
  getAttemptDetail,
};
