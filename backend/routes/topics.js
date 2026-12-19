const express = require('express');
const router = express.Router();
const {
  searchTopics,
  getTopic,
  createTopic,
  updateTopic,
  deleteTopic,
} = require('../controllers/topicController');
const { protect, authorize } = require('../middleware/auth');

// Must be registered before /:id so "search" is not treated as an id.
router.get('/search', protect, searchTopics);
router.get('/:id', protect, getTopic);
router.post('/', protect, authorize('admin'), createTopic);
router.put('/:id', protect, authorize('admin'), updateTopic);
router.delete('/:id', protect, authorize('admin'), deleteTopic);

module.exports = router;
