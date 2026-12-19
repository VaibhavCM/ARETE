const asyncHandler = require('express-async-handler');
const LearningResource = require('../models/LearningResource');
const { resolveContentLanguage } = require('../utils/validation');

// @desc    Get all resources for user
// @route   GET /api/resources
// @access  Private
const getResources = asyncHandler(async (req, res) => {
  const { subjectId, topicId, resourceType } = req.query;
  const query = { userId: req.user.id };
  if (subjectId) query.subjectId = subjectId;
  if (topicId) query.topicId = topicId;
  if (resourceType) query.resourceType = resourceType;

  const resources = await LearningResource.find(query)
    .sort({ createdAt: -1 });

  res.json({
    success: true,
    count: resources.length,
    data: resources,
  });
});

// @desc    Generate resources based on weak topic performance
// @route   POST /api/resources/generate
// @access  Private
const generateResources = asyncHandler(async (req, res) => {
  const { subjectId, topicId, weakConcepts = [], difficulty = 'easy', language } = req.body;

  if (!subjectId || !topicId) {
    const err = new Error('Subject ID and Topic ID are required');
    err.statusCode = 400;
    throw err;
  }

  const aiService = require('../services/aiService');
  const Topic = require('../models/Topic');
  const Subject = require('../models/Subject');

  const subject = await Subject.findById(subjectId);
  const topic = await Topic.findById(topicId);

  if (!subject || !topic) {
    const err = new Error('Subject or topic not found');
    err.statusCode = 404;
    throw err;
  }

  let aiResult = { resources: [] };
  let aiGenerated = true;

  try {
    aiResult = await aiService.generateLearningResources({
      subject: subject.name,
      topic: topic.name,
      weakConcepts,
      difficulty,
      language: resolveContentLanguage(language, req.user?.preferredLanguage),
    });
  } catch (aiError) {
    // Fallback resources when AI unavailable (labeled aiGenerated: false below)
    aiGenerated = false;
    aiResult = {
      resources: [
        {
          title: `${topic.name} - Concept Overview`,
          resourceType: 'explanation',
          content: `Study the fundamentals of ${topic.name} in ${subject.name}. Focus on understanding core concepts before moving to practice problems.`,
          difficulty: 'easy',
        },
        {
          title: `${topic.name} - Solved Examples`,
          resourceType: 'solved-example',
          content: `Work through step-by-step examples for ${topic.name}. Start with simple problems and gradually increase complexity.`,
          difficulty: 'easy',
        },
        {
          title: `${topic.name} - Practice Exercises`,
          resourceType: 'exercise',
          content: `Complete practice exercises for ${topic.name}. Aim for 80%+ accuracy before moving to the next difficulty level.`,
          difficulty: 'medium',
        },
      ],
    };
  }

  const resources = await Promise.all(
    aiResult.resources.map((r) =>
      LearningResource.create({
        userId: req.user.id,
        subjectId,
        topicId,
        resourceType: r.resourceType || 'explanation',
        title: r.title || 'Learning Resource',
        content: r.content || '',
        difficulty: r.difficulty || difficulty,
        aiGenerated,
      })
    )
  );

  res.status(201).json({
    success: true,
    count: resources.length,
    data: resources,
  });
});

// @desc    Mark resource as completed
// @route   PUT /api/resources/:id/complete
// @access  Private
const completeResource = asyncHandler(async (req, res) => {
  const resource = await LearningResource.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!resource) {
    const err = new Error('Resource not found');
    err.statusCode = 404;
    throw err;
  }

  resource.isCompleted = true;
  await resource.save();

  res.json({
    success: true,
    data: resource,
  });
});

module.exports = {
  getResources,
  generateResources,
  completeResource,
};
