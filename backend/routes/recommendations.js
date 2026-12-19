const express = require('express');
const router = express.Router();
const {
  getRecommendations,
  generateRecommendations,
  updateRecommendation,
  getLatestAnalysis,
  getLearningPlan,
  completePlanTask,
  getVideos,
  getResourcesForTopic,
} = require('../controllers/recommendationController');
const { protect } = require('../middleware/auth');

router.get('/', protect, getRecommendations);
router.post('/generate', protect, generateRecommendations);
// Specific segments first (personalized plan / videos / resources),
// then the generic recommendation status update by id.
router.get('/latest-analysis', protect, getLatestAnalysis);
router.get('/learning-plan', protect, getLearningPlan);
router.put('/learning-plan/:analysisId/tasks/:taskId', protect, completePlanTask);
router.get('/videos', protect, getVideos);
router.get('/resources', protect, getResourcesForTopic);
router.put('/:id', protect, updateRecommendation);

module.exports = router;
