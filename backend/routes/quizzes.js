const express = require('express');
const router = express.Router();
const {
  generateQuiz,
  startQuiz,
  getQuizzes,
  getQuiz,
  submitQuiz,
  getQuizResult,
  deleteQuiz,
  practiceWeakTopics,
} = require('../controllers/quizController');
const { protect } = require('../middleware/auth');
const { generateQuizValidation } = require('../utils/validation');

// AI-generation endpoint. `/generate-ai` is the canonical name; `/generate`
// is kept as an alias for existing clients.
router.post('/generate-ai', protect, generateQuizValidation, generateQuiz);
router.post('/generate', protect, generateQuizValidation, generateQuiz);
// Server-derived weak-topic practice quiz (topics resolved from the
// learner's own analysis server-side; must precede /:id routes).
router.post('/practice-weak-topics', protect, practiceWeakTopics);
router.get('/', protect, getQuizzes);
router.get('/:id', protect, getQuiz);
router.post('/:id/start', protect, startQuiz);
router.post('/:id/submit', protect, submitQuiz);
router.get('/:id/result', protect, getQuizResult);
router.delete('/:id', protect, deleteQuiz);

module.exports = router;
