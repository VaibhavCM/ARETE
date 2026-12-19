const express = require('express');
const router = express.Router();
const {
  getDashboardOverview,
  getDashboardActivity,
  getDashboardProgress,
  getDashboardRecommendations,
} = require('../controllers/dashboardController');
const { protect } = require('../middleware/auth');

router.get('/overview', protect, getDashboardOverview);
router.get('/activity', protect, getDashboardActivity);
router.get('/progress', protect, getDashboardProgress);
router.get('/recommendations', protect, getDashboardRecommendations);

module.exports = router;
