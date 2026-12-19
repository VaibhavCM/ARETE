const express = require('express');
const router = express.Router();
const {
  getPerformanceOverview,
  getSubjectPerformance,
  getTopicPerformance,
  getWeakTopics,
  getStrongTopics,
  getQuizHistory,
  getPerformanceTrends,
  getPracticePayload,
  getAttemptAnalysis,
  generateAttemptAnalysis,
  getTopicHistory,
  getDocumentPerformanceList,
  getDocumentPerformance,
} = require('../controllers/performanceController');
const { getRecommendations } = require('../controllers/recommendationController');
const { protect } = require('../middleware/auth');

router.get('/overview', protect, getPerformanceOverview);
router.get('/subjects', protect, getSubjectPerformance);
router.get('/topics', protect, getTopicPerformance);
router.get('/weak-topics', protect, getWeakTopics);
router.get('/strong-topics', protect, getStrongTopics);
router.get('/history', protect, getQuizHistory);
router.get('/trends', protect, getPerformanceTrends);
// Alias of GET /api/recommendations, plus the "Practice This Topic" helper
// that returns quiz-generator pre-fill data for any topic (custom included).
router.get('/recommendations', protect, getRecommendations);
router.post('/practice', protect, getPracticePayload);
// Personalized per-attempt analysis (own attempts only) + topic history.
router.get('/analysis/:attemptId', protect, getAttemptAnalysis);
router.post('/analysis/:attemptId/generate', protect, generateAttemptAnalysis);
router.get('/topic-history', protect, getTopicHistory);
// Per-document performance (separate from normal quiz performance).
router.get('/documents', protect, getDocumentPerformanceList);
router.get('/documents/:documentId', protect, getDocumentPerformance);

module.exports = router;
