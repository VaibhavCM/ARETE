const express = require('express');
const router = express.Router();
const {
  uploadDocument,
  getDocuments,
  getDocument,
  processDocument,
  generateQuizFromDocument,
  askDocument,
  deleteDocument,
} = require('../controllers/documentController');
const { protect } = require('../middleware/auth');
const { uploadSingle } = require('../middleware/upload');

router.post('/upload', protect, uploadSingle('file'), uploadDocument);
router.get('/', protect, getDocuments);
router.get('/:id', protect, getDocument);
router.post('/:id/process', protect, processDocument);
router.post('/:id/generate-quiz', protect, generateQuizFromDocument);
router.post('/:id/ask', protect, askDocument);
router.delete('/:id', protect, deleteDocument);

module.exports = router;
