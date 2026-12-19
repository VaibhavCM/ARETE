const express = require('express');
const router = express.Router();
const {
  getSubjects,
  getSubject,
  getSubjectTopics,
  createSubject,
  updateSubject,
  deleteSubject,
} = require('../controllers/subjectController');
const { protect, authorize } = require('../middleware/auth');

// Public/authenticated routes
router.get('/', protect, getSubjects);
router.get('/:id', protect, getSubject);
router.get('/:id/topics', protect, getSubjectTopics);

// Admin routes
router.post('/', protect, authorize('admin'), createSubject);
router.put('/:id', protect, authorize('admin'), updateSubject);
router.delete('/:id', protect, authorize('admin'), deleteSubject);

module.exports = router;
