const express = require('express');
const router = express.Router();
const {
  getChats,
  getChat,
  sendMessage,
  createChat,
  updateChat,
  deleteChat,
} = require('../controllers/chatController');
const { protect } = require('../middleware/auth');

router.get('/', protect, getChats);
router.get('/:id', protect, getChat);
router.post('/', protect, createChat);
router.post('/:id/message', protect, sendMessage);
router.patch('/:id', protect, updateChat);
router.delete('/:id', protect, deleteChat);

module.exports = router;
