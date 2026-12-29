const asyncHandler = require('express-async-handler');
const quizGenerationCache = require('../services/quizGenerationCache');
const generationMetrics = require('../services/generationMetrics');
const providerManager = require('../services/providerManager');
const aiService = require('../services/aiService');
const User = require('../models/User');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const QuizAttempt = require('../models/QuizAttempt');
const Quiz = require('../models/Quiz');
const Document = require('../models/Document');

// @desc    Get admin dashboard stats
// @route   GET /api/admin/stats
// @access  Private/Admin
const getAdminStats = asyncHandler(async (req, res) => {
  const totalStudents = await User.countDocuments({ role: 'student' });
  const totalAdmins = await User.countDocuments({ role: 'admin' });
  const totalQuizzes = await QuizAttempt.countDocuments();
  const totalDocuments = await Document.countDocuments();
  const totalSubjects = await Subject.countDocuments();
  const totalTopics = await Topic.countDocuments();

  // Recent users
  const recentUsers = await User.find({ role: 'student' })
    .sort({ createdAt: -1 })
    .limit(5)
    .select('-password -resetPasswordToken -resetPasswordExpire -emailVerificationToken -emailVerificationExpire');

  // Top subjects by quiz count
  const subjectStats = await QuizAttempt.aggregate([
    { $group: { _id: '$subjectId', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 10 },
  ]);

  const subjectDetails = await Promise.all(
    subjectStats.map(async (s) => {
      const subject = await Subject.findById(s._id).select('name');
      return { subject: subject ? subject.name : 'Unknown', count: s.count };
    })
  );

  res.json({
    success: true,
    data: {
      totalStudents,
      totalAdmins,
      totalQuizzes,
      totalDocuments,
      totalSubjects,
      totalTopics,
      recentUsers,
      subjectStats: subjectDetails,
    },
  });
});

// @desc    Get all users
// @route   GET /api/admin/users
// @access  Private/Admin
const getAllUsers = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;

  const users = await User.find()
    .select('-password -resetPasswordToken -resetPasswordExpire -emailVerificationToken -emailVerificationExpire')
    .sort({ createdAt: -1 })
    .skip(startIndex)
    .limit(limit);

  const total = await User.countDocuments();

  res.json({
    success: true,
    count: users.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: users,
  });
});

// @desc    Get all subjects (admin)
/// @route   GET /api/admin/subjects
// @access  Private/Admin
const getAdminSubjects = asyncHandler(async (req, res) => {
  const subjects = await Subject.find().sort({ order: 1, name: 1 });

  res.json({
    success: true,
    count: subjects.length,
    data: subjects,
  });
});

// @desc    Get all topics (admin)
/// @route   GET /api/admin/topics
// @access  Private/Admin
const getAdminTopics = asyncHandler(async (req, res) => {
  const topics = await Topic.find().populate('subjectId', 'name').sort({ name: 1 });

  res.json({
    success: true,
    count: topics.length,
    data: topics,
  });
});

// @desc    Update user role (admin)
// @route   PUT /api/admin/users/:id/role
// @access  Private/Admin
const updateUserRole = asyncHandler(async (req, res) => {
  const { role } = req.body;

  if (!['student', 'admin'].includes(role)) {
    const err = new Error('Invalid role');
    err.statusCode = 400;
    throw err;
  }

  const user = await User.findById(req.params.id);

  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  user.role = role;
  await user.save();

  res.json({
    success: true,
    data: { _id: user._id, name: user.name, email: user.email, role: user.role },
  });
});

// @desc    Get all quizzes on the platform (admin)
// @route   GET /api/admin/quizzes
// @access  Private/Admin
const getAdminQuizzes = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;

  const quizzes = await Quiz.find()
    .populate('subjectId', 'name')
    .populate('userId', 'name email')
    .select('-questions')
    .sort({ createdAt: -1 })
    .skip(startIndex)
    .limit(limit);

  const total = await Quiz.countDocuments();

  res.json({
    success: true,
    count: quizzes.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: quizzes,
  });
});

// @desc    Delete any quiz (admin)
// @route   DELETE /api/admin/quizzes/:id
// @access  Private/Admin
const deleteAdminQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);

  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }

  await quiz.deleteOne();

  res.json({
    success: true,
    message: 'Quiz removed',
  });
});

// @desc    AI quiz generation performance/health metrics
// @route   GET /api/admin/ai-performance
// @access  Admin
const getAIPerformance = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      ...generationMetrics.snapshot(quizGenerationCache.cache.snapshot()),
      aiConfig: {
        configured: aiService.isConfigured(),
        provider: process.env.AI_PRIMARY_PROVIDER || process.env.AI_PROVIDER || 'openai',
        model: process.env.AI_MODEL || '',
        baseUrlConfigured: Boolean(process.env.AI_BASE_URL),
        timeoutMs: aiService.timeout,
        maxRetries: aiService.maxRetries,
      },
      providerStatus: providerManager.getStatus(),
    },
  });
});

module.exports = {
  getAdminStats,
  getAIPerformance,
  getAllUsers,
  getAdminSubjects,
  getAdminTopics,
  getAdminQuizzes,
  deleteAdminQuiz,
  updateUserRole,
};
