const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Chat = require('../models/Chat');
const aiService = require('../services/aiService');
const { resolveContentLanguage } = require('../utils/validation');
const { toClientError } = require('../utils/aiErrors');
const documentService = require('../services/documentService');

// @desc    Get all chats for user
// @route   GET /api/chat
// @access  Private
const getChats = asyncHandler(async (req, res) => {
  const chats = await Chat.find({ userId: req.user.id, isArchived: false })
    .sort({ updatedAt: -1 })
    .select('-messages');

  res.json({
    success: true,
    count: chats.length,
    data: chats,
  });
});

// @desc    Get single chat with messages
// @route   GET /api/chat/:id
// @access  Private
const getChat = asyncHandler(async (req, res) => {
  const chat = await Chat.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!chat) {
    const err = new Error('Chat not found');
    err.statusCode = 404;
    throw err;
  }

  res.json({
    success: true,
    data: chat,
  });
});

// @desc    Send message and get AI response
// @route   POST /api/chat/:id/message
// @access  Private
const sendMessage = asyncHandler(async (req, res) => {
  const { subjectId, topicId } = req.body;
  const message = String(req.body?.message || '').trim();
  // A document attached to the conversation at creation is honoured when
  // the caller does not pass one explicitly with this message.
  const documentId = req.body?.documentId || null;

  if (!message) {
    const err = new Error('Message is required');
    err.statusCode = 400;
    throw err;
  }
  if (message.length > 5000) {
    const err = new Error('Message is too long. Please shorten it and try again');
    err.statusCode = 400;
    throw err;
  }

  // The frontend sends 'new' as the chat id when no chat exists yet.
  // Any real id must belong to the requesting user (prevents accessing
  // or appending to another user's chat).
  const chatId = req.params.id;
  let chat = null;

  if (!chatId || chatId === 'new') {
    chat = await Chat.create({
      userId: req.user.id,
      title: message.substring(0, 50),
      subjectId: subjectId || null,
      topicId: topicId || null,
      documentId: documentId || null,
      messages: [],
    });
  } else {
    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      const err = new Error('Chat not found');
      err.statusCode = 404;
      throw err;
    }

    chat = await Chat.findOne({ _id: chatId, userId: req.user.id });

    if (!chat) {
      const err = new Error('Chat not found');
      err.statusCode = 404;
      throw err;
    }
  }

  // Prior turns (before this message) become the follow-up context, so
  // "explain that with an example" works across turns.
  const history = chat.messages.slice(-10).map((m) => ({ role: m.role, content: m.content }));

  // Add user message
  chat.messages.push({
    role: 'user',
    content: message,
    timestamp: new Date(),
  });

  // Build context from document if available: the document attached to
  // this message, or the one attached to the conversation at creation.
  // Only the chunks relevant to this question are sent (never the whole
  // book), and only documents owned by the requester are ever read.
  let documentContent = '';
  const effectiveDocumentId = documentId || chat.documentId || null;
  if (effectiveDocumentId) {
    const Document = require('../models/Document');
    const doc = await Document.findOne({ _id: effectiveDocumentId, userId: req.user.id });
    if (doc && doc.extractedText) {
      documentContent = documentService.retrieveRelevantChunks(doc.extractedText, message);
    }
  }

  // Get subject/topic names for context (stored conversation context wins
  // when the caller does not repeat it with every message).
  let subjectName = '';
  let topicName = '';
  const effectiveSubjectId = subjectId || chat.subjectId || null;
  const effectiveTopicId = topicId || chat.topicId || null;
  if (effectiveSubjectId) {
    const Subject = require('../models/Subject');
    const subj = await Subject.findById(effectiveSubjectId);
    if (subj) subjectName = subj.name;
  }
  if (effectiveTopicId) {
    const Topic = require('../models/Topic');
    const top = await Topic.findById(effectiveTopicId);
    if (top) topicName = top.name;
  }

  // Get AI response. On provider failure the learner's message is kept
  // (saved below via the error path) but NO fake assistant reply is
  // fabricated or stored: the mapped, client-safe error (429 with
  // Retry-After, 503 not configured, ...) propagates so the UI shows the
  // real reason instead of a generic apology saved as if it were an
  // answer.
  let aiResponse = '';
  try {
    const result = await aiService.answerAcademicQuestion({
      question: message,
      context: subjectName && topicName ? `${subjectName} - ${topicName}` : '',
      documentContent,
      subject: subjectName,
      topic: topicName,
      language: resolveContentLanguage(req.body.language, req.user?.preferredLanguage),
      history,
    });
    aiResponse = String((result && result.answer) || '').trim();
    if (!aiResponse) {
      const emptyErr = new Error('AI provider returned an empty response');
      emptyErr.aiCategory = 'empty_response';
      throw emptyErr;
    }
  } catch (error) {
    console.warn('AI assistant unavailable:', error.aiCategory || 'unknown', error.message);
    chat.updatedAt = new Date();
    await chat.save().catch((saveErr) => console.warn('Could not save user chat message:', saveErr.message));
    throw toClientError(error, aiService.isConfigured());
  }

  // Add assistant response
  chat.messages.push({
    role: 'assistant',
    content: aiResponse,
    timestamp: new Date(),
  });

  chat.updatedAt = new Date();
  await chat.save();

  res.json({
    success: true,
    data: {
      chatId: chat._id,
      response: aiResponse,
      messages: chat.messages,
    },
  });
});

// @desc    Create new chat
// @route   POST /api/chat
// @access  Private
const createChat = asyncHandler(async (req, res) => {
  const { title, subjectId, topicId, documentId } = req.body;

  const chat = await Chat.create({
    userId: req.user.id,
    title: title || 'New Conversation',
    subjectId: subjectId || null,
    topicId: topicId || null,
    documentId: documentId || null,
    messages: [],
  });

  res.status(201).json({
    success: true,
    data: chat,
  });
});

// @desc    Update chat (rename/pin)
// @route   PATCH /api/chat/:id
// @access  Private
const updateChat = asyncHandler(async (req, res) => {
  const chat = await Chat.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!chat) {
    const err = new Error('Chat not found');
    err.statusCode = 404;
    throw err;
  }

  const { title, isPinned, isArchived } = req.body || {};
  if (typeof title === 'string') {
    const trimmed = title.trim();
    if (!trimmed) {
      const err = new Error('Title is required');
      err.statusCode = 400;
      throw err;
    }
    chat.title = trimmed.slice(0, 100);
  }
  if (typeof isPinned === 'boolean') chat.isPinned = isPinned;
  if (typeof isArchived === 'boolean') chat.isArchived = isArchived;

  await chat.save();

  res.json({
    success: true,
    data: chat,
  });
});

// @desc    Delete chat
// @route   DELETE /api/chat/:id
// @access  Private
const deleteChat = asyncHandler(async (req, res) => {
  const chat = await Chat.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!chat) {
    const err = new Error('Chat not found');
    err.statusCode = 404;
    throw err;
  }

  await chat.deleteOne();

  res.json({
    success: true,
    message: 'Chat deleted',
  });
});

module.exports = {
  getChats,
  getChat,
  sendMessage,
  createChat,
  updateChat,
  deleteChat,
};
