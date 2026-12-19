const express = require('express');
const router = express.Router();
const { generateVisualAid } = require('../controllers/aiController');
const { protect } = require('../middleware/auth');

router.post('/visual-aid', protect, generateVisualAid);

module.exports = router;
