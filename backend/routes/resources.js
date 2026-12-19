const express = require('express');
const router = express.Router();
const {
  getResources,
  generateResources,
  completeResource,
} = require('../controllers/resourceController');
const { protect } = require('../middleware/auth');

router.get('/', protect, getResources);
router.post('/generate', protect, generateResources);
router.put('/:id/complete', protect, completeResource);

module.exports = router;
