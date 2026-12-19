const express = require('express');
const router = express.Router();
const {
  getLearningHistory,
  getAttemptDetail,
} = require('../controllers/historyController');
const { protect } = require('../middleware/auth');

router.get('/', protect, getLearningHistory);
router.get('/:attemptId', protect, getAttemptDetail);

module.exports = router;
