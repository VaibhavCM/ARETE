const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const LearningProgress = require('../models/LearningProgress');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const Recommendation = require('../models/Recommendation');
const LearningActivity = require('../models/LearningActivity');
const Certificate = require('../models/Certificate');
const { CERTIFICATE_PASS_PERCENT, RECOMMENDATION_CUTOFF_PERCENT } = require('../config/performanceConfig');
const certificateService = require('../services/certificateService');

// @desc    Get dashboard overview
// @route   GET /api/dashboard/overview
// @access  Private
const getDashboardOverview = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  // Scalars via MongoDB aggregation (identical definitions to the old
  // in-memory reduces, without loading every attempt document).
  const certSettings = await certificateService.getCertificateSettings();
  const cutoffPercent = certificateService.getConfiguredPassPercent(certSettings);

  const [agg] = await QuizAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    // Exact-marks qualification against configured cutoff (strictly > cutoff).
    // Falls back to rounded percentage for legacy attempts without marks totals.
    {
      $addFields: {
        certificateQualified: {
          $cond: [
            { $gt: ['$evaluatedMaximumMarks', 0] },
            {
              $gt: [
                {
                  $subtract: [
                    { $multiply: ['$obtainedMarks', 100] },
                    { $multiply: ['$evaluatedMaximumMarks', cutoffPercent] },
                  ],
                },
                0.000001,
              ],
            },
            { $gt: ['$percentage', cutoffPercent] },
          ],
        },
      },
    },
    {
      $group: {
        _id: null,
        totalQuizzes: { $sum: 1 },
        totalQuestionsAttempted: { $sum: '$totalQuestions' },
        totalCorrect: { $sum: '$correctAnswers' },
        totalIncorrect: { $sum: '$incorrectAnswers' },
        avgPercentage: { $avg: '$percentage' },
        highestPercentage: { $max: '$percentage' },
        lowestPercentage: { $min: '$percentage' },
        // Certificate-threshold outcomes on FINALIZED attempts only:
        // provisional attempts (written answers still awaiting AI
        // evaluation) count as neither qualified nor failed.
        qualifiedAssessments: {
          $sum: {
            $cond: [
              { $and: ['$certificateQualified', { $ne: ['$evaluationStatus', 'provisional'] }] },
              1,
              0,
            ],
          },
        },
        failedAssessments: {
          $sum: {
            $cond: [
              { $and: [{ $not: '$certificateQualified' }, { $ne: ['$evaluationStatus', 'provisional'] }] },
              1,
              0,
            ],
          },
        },
        allTopicNames: { $push: '$topicNames' },
      },
    },
  ]);

  const totalQuizzes = agg?.totalQuizzes || 0;
  const totalQuestionsAttempted = agg?.totalQuestionsAttempted || 0;
  const totalCorrect = agg?.totalCorrect || 0;
  const totalIncorrect = agg?.totalIncorrect || 0;
  const averagePercentage =
    totalQuizzes > 0 ? Math.round((agg.avgPercentage || 0) * 100) / 100 : 0;
  const highestPercentage = totalQuizzes > 0 ? agg.highestPercentage || 0 : 0;
  const lowestPercentage = totalQuizzes > 0 ? agg.lowestPercentage || 0 : 0;

  const uniqueTopics = new Set();
  (agg?.allTopicNames || []).forEach((names) => {
    (names || []).forEach((t) => uniqueTopics.add(t));
  });

  // Generated vs attempted/completed must stay distinct: a Quiz exists
  // as soon as generation succeeds; a QuizAttempt only on submission.
  const [totalQuizzesGenerated, totalCertificatesEarned, totalTopicsAvailable] = await Promise.all([
    Quiz.countDocuments({ userId }),
    Certificate.countDocuments({ userId, status: 'active' }),
    Topic.countDocuments({ isActive: { $ne: false } }),
  ]);

  // Independent reads in parallel (dashboard overview should not wait serially).
  const [trackedProgress, activities, weakProgress, strongProgress, recentAttemptDocs, sourceAgg] = await Promise.all([
    LearningProgress.find({ userId }).select('averagePercentage isStrong isWeak').lean(),
    LearningActivity.find({ userId }).sort({ date: -1 }).limit(50).select('date').lean(),
    LearningProgress.find({ userId, isWeak: true }).sort({ averagePercentage: 1 }).limit(5).lean(),
    LearningProgress.find({ userId, isStrong: true }).sort({ averagePercentage: -1 }).limit(5).lean(),
    QuizAttempt.find({ userId })
      .select('subjectId topicNames normalizedTopics passed difficulty score totalQuestions percentage evaluationStatus sourceType completedAt')
      .sort({ completedAt: -1 })
      .limit(5)
      .lean(),
    QuizAttempt.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId) } },
      { $group: { _id: '$sourceType', attempts: { $sum: 1 }, avg: { $avg: '$percentage' } } },
    ]),
  ]);

  // Overall progress is derived from real per-topic records: the share
  // of tracked topics whose average score is at mastery level (>= 60%).
  const masteredTopics = trackedProgress.filter((p) => (p.averagePercentage || 0) >= 60).length;
  const topicsCompleted = trackedProgress.filter((p) => (p.averagePercentage || 0) >= 80).length;
  const overallProgress =
    trackedProgress.length > 0
      ? Math.round((masteredTopics / trackedProgress.length) * 10000) / 100
      : 0;

  // Real learning streak: consecutive days (ending today) with recorded activity.
  const activityDays = new Set(
    activities.map((a) => {
      const d = new Date(a.date);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    })
  );
  let learningStreak = 0;
  const streakCursor = new Date();
  streakCursor.setHours(0, 0, 0, 0);
  while (activityDays.has(streakCursor.getTime())) {
    learningStreak++;
    streakCursor.setDate(streakCursor.getDate() - 1);
  }

  const recentAttempts = recentAttemptDocs.map((a) => ({
    _id: a._id,
    subjects: a.subjectId,
    topics: a.topicNames,
    normalizedTopics: a.normalizedTopics || [],
    passed: Boolean(a.passed),
    evaluationStatus: a.evaluationStatus || 'finalized',
    difficulty: a.difficulty,
    score: a.score,
    totalQuestions: a.totalQuestions,
    percentage: a.percentage,
    completedAt: a.completedAt,
  }));

  // Separate normal vs document quiz performance.
  const normalRows = sourceAgg.filter((r) => r._id !== 'document');
  const docRow = sourceAgg.find((r) => r._id === 'document');
  const normalAttempts = normalRows.reduce((s, r) => s + (r.attempts || 0), 0);
  const normalWeighted = normalRows.reduce((s, r) => s + ((r.avg || 0) * (r.attempts || 0)), 0);
  const sourceTypePerformance = {
    normal: { attempts: normalAttempts, averagePercentage: normalAttempts ? Math.round((normalWeighted / normalAttempts) * 100) / 100 : 0 },
    document: { attempts: docRow?.attempts || 0, averagePercentage: docRow ? Math.round((docRow.avg || 0) * 100) / 100 : 0 },
  };

  res.json({
    success: true,
    data: {
      totalQuizzes,
      totalQuizzesGenerated,
      totalQuizzesAttempted: totalQuizzes,
      totalQuizzesCompleted: totalQuizzes,
      qualifiedAssessments: agg?.qualifiedAssessments || 0,
      failedAssessments: agg?.failedAssessments || 0,
      recommendationCutoffPercent: cutoffPercent,
      totalCertificatesEarned,
      totalCorrect,
      totalIncorrect,
      highestPercentage,
      lowestPercentage,
      totalQuestionsAttempted,
      totalTopicsCovered: uniqueTopics.size,
      totalTopicsAvailable,
      topicsCompleted,
      averagePercentage,
      overallProgress,
      masteredTopics,
      trackedTopics: trackedProgress.length,
      sourceTypePerformance,
      weakTopics: weakProgress.map((p) => ({
        topicName: p.topicName,
        averagePercentage: p.averagePercentage,
      })),
      strongTopics: strongProgress.map((p) => ({
        topicName: p.topicName,
        averagePercentage: p.averagePercentage,
      })),
      learningStreak,
      recentAttempts: recentAttempts.map((a) => ({ ...a, sourceType: a.sourceType || 'normal' })),
    },
  });
});

// @desc    Get dashboard activity
// @route   GET /api/dashboard/activity
// @access  Private
const getDashboardActivity = asyncHandler(async (req, res) => {
  const activities = await LearningActivity.find({ userId: req.user.id })
    .sort({ date: -1 })
    .limit(20);

  res.json({
    success: true,
    data: activities.map((a) => ({
      _id: a._id,
      activityType: a.activityType,
      subjectId: a.subjectId,
      topicId: a.topicId,
      metadata: a.metadata,
      date: a.date,
    })),
  });
});

// @desc    Get dashboard progress (for charts)
// @route   GET /api/dashboard/progress
// @access  Private
const getDashboardProgress = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  // Projection only: charts need scalars, never answer payloads.
  const attempts = await QuizAttempt.find({ userId })
    .select('subjectId subjectName percentage difficulty topicNames completedAt')
    .sort({ completedAt: 1 })
    .lean();

  // Subject-wise progress
  const subjectMap = attempts.reduce((map, a) => {
      const id = a.subjectId ? a.subjectId.toString() : `custom:${a.subjectName || 'General'}`;
      if (!map[id]) map[id] = { subjectId: id, customName: a.subjectName || '', percentages: [], attempts: 0 };
      map[id].percentages.push(a.percentage);
      map[id].attempts++;
      return map;
    }, {});

  const subjectIds = Object.keys(subjectMap).filter((id) => /^[0-9a-fA-F]{24}$/.test(id));
  const subjectDocs = subjectIds.length
    ? await Subject.find({ _id: { $in: subjectIds } }).select('name color icon').lean()
    : [];
  const subjectById = new Map(subjectDocs.map((doc) => [doc._id.toString(), doc]));
  const subjectProgress = Object.values(subjectMap).map((entry) => {
    const subject = subjectById.get(entry.subjectId) || null;
    const avg = Math.round(
      entry.percentages.reduce((sum, p) => sum + p, 0) / entry.percentages.length
    );
    return {
      subjectId: entry.subjectId,
      subjectName: subject ? subject.name : entry.customName || 'Unknown',
      color: subject ? subject.color : '#6366f1',
      icon: subject ? subject.icon : '📚',
      averagePercentage: avg,
      attempts: entry.attempts,
    };
  });

  // Topic-wise progress
  const topicProgress = await LearningProgress.find({ userId }).sort({ averagePercentage: -1 });

  // Score trend (last 10 attempts)
  const scoreTrend = attempts.slice(-10).map((a) => ({
    date: a.completedAt,
    percentage: a.percentage,
    topic: a.topicNames.join(', ') || 'General',
  }));

  // Difficulty distribution
  const difficultyDistribution = {
    easy: attempts.filter((a) => a.difficulty === 'easy').length,
    medium: attempts.filter((a) => a.difficulty === 'medium').length,
    hard: attempts.filter((a) => a.difficulty === 'hard').length,
  };

  res.json({
    success: true,
    data: {
      subjectProgress,
      topicProgress: topicProgress.map((p) => ({
        topicName: p.topicName,
        averagePercentage: p.averagePercentage,
        totalAttempts: p.totalAttempts,
        isWeak: p.isWeak,
        isStrong: p.isStrong,
        currentLevel: p.currentLevel,
      })),
      scoreTrend,
      difficultyDistribution,
    },
  });
});

// @desc    Get pending recommendations
// @route   GET /api/dashboard/recommendations
// @access  Private
const getDashboardRecommendations = asyncHandler(async (req, res) => {
  const recommendations = await Recommendation.find({
    userId: req.user.id,
    status: 'pending',
  }).sort({ priority: 1, createdAt: -1 }).limit(10);

  res.json({
    success: true,
    data: recommendations.map((r) => ({
      _id: r._id,
      topicName: r.topicName,
      recommendationType: r.recommendationType,
      title: r.title,
      explanation: r.explanation,
      suggestedActions: r.suggestedActions,
      suggestedQuizDifficulty: r.suggestedQuizDifficulty,
      priority: r.priority,
    })),
  });
});

module.exports = {
  getDashboardOverview,
  getDashboardActivity,
  getDashboardProgress,
  getDashboardRecommendations,
};
