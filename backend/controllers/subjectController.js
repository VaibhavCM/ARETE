const asyncHandler = require('express-async-handler');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');

// @desc    Get all subjects (predefined catalog), optionally filtered
//          by ?category=. The distinct category list is returned
//          alongside so clients can offer category -> subject -> topic
//          selection without hardcoding the catalog.
// @route   GET /api/subjects
// @access  Private
const getSubjects = asyncHandler(async (req, res) => {
  const query = { status: 'active' };
  if (req.query.category) query.category = String(req.query.category).trim();
  const subjects = await Subject.find(query).sort({ order: 1, name: 1 });

  const categories = [
    ...new Set(
      (await Subject.find({ status: 'active' }).select('category').lean()).map(
        (s) => s.category || 'General'
      )
    ),
  ].sort();

  res.json({
    success: true,
    count: subjects.length,
    categories,
    data: subjects,
  });
});

// @desc    Get single subject
// @route   GET /api/subjects/:id
// @access  Private
const getSubject = asyncHandler(async (req, res) => {
  const subject = await Subject.findById(req.params.id);

  if (!subject) {
    const err = new Error('Subject not found');
    err.statusCode = 404;
    throw err;
  }

  res.json({
    success: true,
    data: subject,
  });
});

// @desc    Get topics for a subject
// @route   GET /api/subjects/:id/topics
// @access  Private
const getSubjectTopics = asyncHandler(async (req, res) => {
  const subject = await Subject.findById(req.params.id);

  if (!subject) {
    const err = new Error('Subject not found');
    err.statusCode = 404;
    throw err;
  }

  const topicQuery = { subjectId: req.params.id, status: 'active' };
  if (req.query.search) {
    // Escape user input before using it in a regex.
    const escaped = String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    topicQuery.name = { $regex: escaped, $options: 'i' };
  }

  const topics = await Topic.find(topicQuery).sort({ order: 1, name: 1 });

  res.json({
    success: true,
    subject: { _id: subject._id, name: subject.name },
    count: topics.length,
    data: topics,
  });
});

// @desc    Create subject (Admin)
// @route   POST /api/subjects
// @access  Private/Admin
const createSubject = asyncHandler(async (req, res) => {
  const { name, description, category, icon, color } = req.body;

  const subject = await Subject.create({
    name,
    description,
    category,
    icon,
    color,
  });

  res.status(201).json({
    success: true,
    data: subject,
  });
});

// @desc    Update subject (Admin)
// @route   PUT /api/subjects/:id
// @access  Private/Admin
const updateSubject = asyncHandler(async (req, res) => {
  const subject = await Subject.findById(req.params.id);

  if (!subject) {
    const err = new Error('Subject not found');
    err.statusCode = 404;
    throw err;
  }

  const updatedSubject = await Subject.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  });

  res.json({
    success: true,
    data: updatedSubject,
  });
});

// @desc    Delete subject (Admin)
// @route   DELETE /api/subjects/:id
// @access  Private/Admin
const deleteSubject = asyncHandler(async (req, res) => {
  const subject = await Subject.findById(req.params.id);

  if (!subject) {
    const err = new Error('Subject not found');
    err.statusCode = 404;
    throw err;
  }

  // Prevent orphaned records: a subject with generated quizzes or
  // attempts cannot be deleted.
  const Quiz = require('../models/Quiz');
  const QuizAttempt = require('../models/QuizAttempt');
  const [quizCount, attemptCount] = await Promise.all([
    Quiz.countDocuments({ subjectId: subject._id }),
    QuizAttempt.countDocuments({ subjectId: subject._id }),
  ]);
  if (quizCount > 0 || attemptCount > 0) {
    const err = new Error(
      'Subject cannot be deleted because it already has quizzes or attempts'
    );
    err.statusCode = 409;
    throw err;
  }

  // No referencing records remain: safe to remove its topics too.
  await Topic.deleteMany({ subjectId: subject._id });
  await Subject.findByIdAndDelete(req.params.id);

  res.json({
    success: true,
    message: 'Subject removed',
  });
});

module.exports = {
  getSubjects,
  getSubject,
  getSubjectTopics,
  createSubject,
  updateSubject,
  deleteSubject,
};
