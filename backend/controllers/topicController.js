const asyncHandler = require('express-async-handler');
const Topic = require('../models/Topic');

// @desc    Search topics by name (optionally within a subject)
// @route   GET /api/topics/search?q=&subjectId=
// @access  Private
const searchTopics = asyncHandler(async (req, res) => {
  const query = { status: 'active' };
  if (req.query.q) {
    const escaped = String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.name = { $regex: escaped, $options: 'i' };
  }
  if (req.query.subjectId) query.subjectId = req.query.subjectId;

  const topics = await Topic.find(query)
    .populate('subjectId', 'name')
    .sort({ name: 1 })
    .limit(20);

  res.json({ success: true, count: topics.length, data: topics });
});

// @desc    Get single topic
// @route   GET /api/topics/:id
// @access  Private
const getTopic = asyncHandler(async (req, res) => {
  const topic = await Topic.findById(req.params.id);

  if (!topic) {
    const err = new Error('Topic not found');
    err.statusCode = 404;
    throw err;
  }

  res.json({
    success: true,
    data: topic,
  });
});

// @desc    Create topic (Admin)
// @route   POST /api/topics
// @access  Private/Admin
const createTopic = asyncHandler(async (req, res) => {
  const { subjectId, name, description, icon } = req.body;

  const topic = await Topic.create({
    subjectId,
    name,
    description,
    icon,
  });

  res.status(201).json({
    success: true,
    data: topic,
  });
});

// @desc    Update topic (Admin)
// @route   PUT /api/topics/:id
// @access  Private/Admin
const updateTopic = asyncHandler(async (req, res) => {
  const topic = await Topic.findById(req.params.id);

  if (!topic) {
    const err = new Error('Topic not found');
    err.statusCode = 404;
    throw err;
  }

  const updatedTopic = await Topic.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  });

  res.json({
    success: true,
    data: updatedTopic,
  });
});

// @desc    Delete topic (Admin)
// @route   DELETE /api/topics/:id
// @access  Private/Admin
const deleteTopic = asyncHandler(async (req, res) => {
  const topic = await Topic.findById(req.params.id);

  if (!topic) {
    const err = new Error('Topic not found');
    err.statusCode = 404;
    throw err;
  }

  // Prevent orphaned references from quizzes generated with this topic.
  const Quiz = require('../models/Quiz');
  const referencingQuizzes = await Quiz.countDocuments({ topicIds: topic._id });
  if (referencingQuizzes > 0) {
    const err = new Error('Topic cannot be deleted because quizzes already reference it');
    err.statusCode = 409;
    throw err;
  }

  await Topic.findByIdAndDelete(req.params.id);

  res.json({
    success: true,
    message: 'Topic removed',
  });
});

module.exports = {
  searchTopics,
  getTopic,
  createTopic,
  updateTopic,
  deleteTopic,
};
