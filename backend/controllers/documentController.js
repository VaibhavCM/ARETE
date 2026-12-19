const asyncHandler = require('express-async-handler');
const Document = require('../models/Document');
const LearningActivity = require('../models/LearningActivity');
const Subject = require('../models/Subject');
const Quiz = require('../models/Quiz');
const documentService = require('../services/documentService');
const aiService = require('../services/aiService');
const { uploadSingle } = require('../middleware/upload');
const { resolveContentLanguage } = require('../utils/validation');
const questionHistoryService = require('../services/questionHistoryService');

// Derived readiness, kept separate from the stored processingStatus:
// a document is only "ready" when text extraction completed AND the AI
// analysis completed. Extracted-but-not-analysed documents are honestly
// labelled "extracted" so the UI never presents copyright-page text or an
// empty summary as finished document information.
function readinessOf(document) {
  if (!document) return 'pending';
  if (document.processingStatus === 'failed') return 'failed';
  if (document.processingStatus === 'processing') return 'processing';
  if (document.processingStatus === 'completed') {
    return document.analysisStatus === 'completed' ? 'ready' : 'extracted';
  }
  return 'pending';
}

function withReadiness(document) {
  const obj = document && document.toObject ? document.toObject() : { ...(document || {}) };
  obj.readiness = readinessOf(obj);
  return obj;
}

// @desc    Upload document
// @route   POST /api/documents/upload
// @access  Private
const uploadDocument = asyncHandler(async (req, res) => {
  // Multer middleware handles file upload - file is in req.file
  if (!req.file) {
    const err = new Error('No file uploaded');
    err.statusCode = 400;
    throw err;
  }

  const file = req.file;
  let fileType;

  if (file.mimetype === 'application/pdf') {
    fileType = 'pdf';
  } else if (
    file.mimetype ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    fileType = 'docx';
  } else if (file.mimetype.startsWith('image/')) {
    fileType = 'image';
  } else {
    const err = new Error('Unsupported file type');
    err.statusCode = 400;
    throw err;
  }

  const document = await Document.create({
    userId: req.user.id,
    filename: file.filename,
    originalName: file.originalname,
    fileType,
    mimeType: file.mimetype,
    storagePath: file.path,
    fileSize: file.size,
    processingStatus: 'pending',
  });

  // Log activity
  await LearningActivity.create({
    userId: req.user.id,
    activityType: 'document_uploaded',
    documentId: document._id,
    metadata: { filename: file.originalname, fileType, fileSize: file.size },
  });

  res.status(201).json({
    success: true,
    data: {
      _id: document._id,
      filename: document.originalName,
      originalName: document.originalName,
      fileType: document.fileType,
      mimeType: document.mimeType,
      fileSize: document.fileSize,
      processingStatus: document.processingStatus,
      analysisStatus: document.analysisStatus,
      readiness: 'pending',
      topics: document.topics,
      summary: document.summary,
      mainSubject: document.mainSubject,
      chapters: document.chapters,
      concepts: document.concepts,
      processingError: document.processingError,
      createdAt: document.createdAt,
    },
  });
});

// @desc    Get all documents for user
// @route   GET /api/documents
// @access  Private
const getDocuments = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const startIndex = (page - 1) * limit;

  const query = { userId: req.user.id };
  if (req.query.fileType) query.fileType = req.query.fileType;
  if (req.query.processingStatus) query.processingStatus = req.query.processingStatus;

  const documents = await Document.find(query)
    .sort({ createdAt: -1 })
    .skip(startIndex)
    .limit(limit)
    .select('-extractedText');

  const total = await Document.countDocuments(query);

  res.json({
    success: true,
    count: documents.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: documents.map(withReadiness),
  });
});

// @desc    Get single document
// @route   GET /api/documents/:id
// @access  Private
const getDocument = asyncHandler(async (req, res) => {
  const document = await Document.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!document) {
    const err = new Error('Document not found');
    err.statusCode = 404;
    throw err;
  }

  res.json({
    success: true,
    data: withReadiness(document),
  });
});

// @desc    Process document (extract text, AI summary)
// @route   POST /api/documents/:id/process
// @access  Private
const processDocument = asyncHandler(async (req, res) => {
  const document = await Document.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!document) {
    const err = new Error('Document not found');
    err.statusCode = 404;
    throw err;
  }

  document.processingStatus = 'processing';
  document.analysisStatus = document.analysisStatus === 'completed' ? 'completed' : 'pending';
  await document.save();

  const language = resolveContentLanguage(req.body?.language, req.user?.preferredLanguage);
  const runProcessing = async () => {
    const result = await documentService.processDocument(document, aiService, language);
    document.extractedText = result.extractedText;
    document.textLength = result.textLength;
    document.pageCount = result.pageCount || 0;
    document.chunkCount = result.chunkCount || 0;
    document.processingStatus = result.processingStatus;
    document.processingError = result.processingError;
    document.analysisStatus = result.analysisStatus || 'not_started';
    document.topics = result.topics || [];
    document.summary = result.summary || '';
    document.mainSubject = result.mainSubject || '';
    document.chapters = result.chapters || [];
    document.concepts = result.concepts || [];
    document.keyPoints = result.keyPoints || [];
    document.learningObjectives = result.learningObjectives || [];
    document.difficultyAssessment = result.difficultyAssessment || '';
    document.lastAccessedAt = new Date();
    await document.save();
    await LearningActivity.create({
      userId: req.user.id,
      activityType: 'document_processed',
      documentId: document._id,
      metadata: { processingStatus: result.processingStatus, topics: result.topics },
    }).catch(() => {});
    return result;
  };

  // Opt-in async mode: large PDFs process in the background (202 +
  // status "processing") so the request never blocks the server or times
  // out client-side; the UI polls document status. Default (no flag)
  // remains synchronous for compatibility.
  if (req.body?.async === true) {
    runProcessing().catch(async (error) => {
      console.error('Background document processing failed:', error.message);
      try {
        document.processingStatus = 'failed';
        document.processingError = error.message;
        await document.save();
      } catch (_) { /* document may be gone */ }
    });
    return res.status(202).json({
      success: true,
      data: { _id: document._id, processingStatus: 'processing', analysisStatus: document.analysisStatus, readiness: 'processing' },
    });
  }

  try {
    await runProcessing();
    res.json({
      success: true,
      data: {
        _id: document._id,
        processingStatus: document.processingStatus,
        analysisStatus: document.analysisStatus,
        readiness: readinessOf(document),
        textLength: document.textLength,
        pageCount: document.pageCount,
        chunkCount: document.chunkCount,
        topics: document.topics,
        summary: document.summary,
        mainSubject: document.mainSubject,
        chapters: document.chapters,
        concepts: document.concepts,
        keyPoints: document.keyPoints,
        learningObjectives: document.learningObjectives,
        difficultyAssessment: document.difficultyAssessment,
        processingError: document.processingError,
      },
    });
  } catch (error) {
    document.processingStatus = 'failed';
    document.processingError = error.message;
    await document.save();

    const err = new Error(`Document processing failed: ${error.message}`);
    err.statusCode = 500;
    throw err;
  }
});

// @desc    Generate quiz from document
// @route   POST /api/documents/:id/generate-quiz
// @access  Private
const generateQuizFromDocument = asyncHandler(async (req, res) => {
  const {
    difficulty = 'easy',
    numberOfQuestions = 10,
    topics = [],
    additionalInstructions = '',
    questionTypePreference = 'mixed',
    chapter = '',
    section = '',
  } = req.body || {};

  if (!['easy', 'medium', 'hard', 'mixed'].includes(difficulty)) {
    const err = new Error('Difficulty must be easy, medium, hard, or mixed');
    err.statusCode = 400;
    throw err;
  }
  const questionCount = Number(numberOfQuestions);
  if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > 50) {
    const err = new Error('Number of questions must be between 1 and 50');
    err.statusCode = 400;
    throw err;
  }
  const requestedTopics = (Array.isArray(topics) ? topics : [])
    .map((t) => String(t).trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 10);
  const chapterText = String(chapter || '').trim().slice(0, 160);
  const sectionText = String(section || '').trim().slice(0, 160);
  const instructionsText = String(additionalInstructions || '').trim().slice(0, 500);
  const allowedQuestionTypes = ['mixed', 'mcq-only', 'true-false', 'fill-blank', 'written-only', 'numerical', 'programming'];
  const safeQuestionTypePreference = allowedQuestionTypes.includes(questionTypePreference)
    ? questionTypePreference
    : 'mixed';

  const document = await Document.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!document) {
    const err = new Error('Document not found');
    err.statusCode = 404;
    throw err;
  }

  if (document.processingStatus !== 'completed') {
    const err = new Error('Document must be processed before generating a quiz');
    err.statusCode = 400;
    throw err;
  }

  // Document quizzes must be grounded in the actual extracted text. Never
  // substitute generic/AI-free questions for real document content: if the
  // document does not contain enough extractable text, fail clearly instead.
  if (!document.extractedText || String(document.extractedText).trim().length < 100) {
    const err = new Error('This document does not contain enough readable text to generate a quiz. Try a clearer document with selectable text.');
    err.statusCode = 422;
    err.code = 'INSUFFICIENT_DOCUMENT_TEXT';
    throw err;
  }

  // Find or create a subject for document-based quizzes
  let subject = await Subject.findOne({ name: 'Document-Based Learning' });
  if (!subject) {
    subject = await Subject.create({
      name: 'Document-Based Learning',
      description: 'Quizzes generated from uploaded documents',
      category: 'Documents',
    });
  }

  // Previous questions generated from THIS document (dedicated history
  // merged with legacy Quiz rows), so a fresh quiz tests different
  // concepts instead of repeating the same questions.
  const avoidQuestions = await questionHistoryService.loadAvoidQuestions({
    userId: req.user.id,
    documentId: document._id,
  });

  // Generate quiz strictly from the document's extracted content using the
  // AI service with provider failover. Unlike standalone topic quizzes,
  // document quizzes must NOT fall back to a generic local question bank:
  // those questions would not be about the learner's document. On failure
  // we return a precise, actionable error and create no quiz at all.
  let quizResult;
  try {
    quizResult = await documentService.generateQuizFromDocument(
      document,
      {
        subject: subject.name,
        difficulty,
        numberOfQuestions: questionCount,
        topics: requestedTopics,
        additionalInstructions: instructionsText,
        questionTypePreference: safeQuestionTypePreference,
        language: resolveContentLanguage(req.body?.language, req.user?.preferredLanguage),
        avoidQuestions,
        chapter: chapterText,
        section: sectionText,
      },
      aiService
    );
  } catch (aiError) {
    const { toClientError } = require('../utils/aiErrors');
    if (aiError.aiCategory === 'unsuitable_topic') {
      throw toClientError(aiError, true);
    }
    if (aiError.code === 'INSUFFICIENT_DOCUMENT_TEXT' || /sufficient content|does not contain enough/i.test(aiError.message || '')) {
      const err = new Error(aiError.message && aiError.code === 'INSUFFICIENT_DOCUMENT_TEXT'
        ? aiError.message
        : 'This document does not contain enough readable text to generate a quiz.');
      err.statusCode = 422;
      err.code = 'INSUFFICIENT_DOCUMENT_TEXT';
      throw err;
    }
    // AI unavailable: no grounded questions can be produced. Fail cleanly
    // without leaking provider internals or fabricating document content.
    console.warn(
      `[AI] document quiz generation unavailable (${aiError.aiCategory || 'unknown'}); failing without fallback`
    );
    throw toClientError(aiError, aiService.isConfigured());
  }
  const usingDemo = false;

  // Per-question difficulty must stay within easy/medium/hard even for a
  // mixed-level quiz (the quiz-level difficulty records "mixed").
  const normalizedQuestions = (quizResult.questions || []).map((q, index) => ({
    ...q,
    difficulty: ['easy', 'medium', 'hard'].includes(q.difficulty)
      ? q.difficulty
      : difficulty === 'mixed'
        ? ['easy', 'medium', 'hard'][index % 3]
        : 'easy',
  }));

  // Create quiz in database
  const quiz = await Quiz.create({
    userId: req.user.id,
    subjectId: subject._id,
    subjectName: subject.name,
    topicIds: [],
    topicNames: requestedTopics.length > 0
      ? requestedTopics
      : [chapterText, sectionText].filter(Boolean).length > 0
        ? [chapterText, sectionText].filter(Boolean)
        : [document.originalName],
    customTopics: requestedTopics,
    questionOrigin: 'document',
    aiProvider: quizResult.aiMetadata?.provider || '',
    aiModel: quizResult.aiMetadata?.model || '',
    generationStatus: 'ready',
    sourceType: 'document',
    documentId: document._id,
    difficulty,
    numberOfQuestions: questionCount,
    questions: normalizedQuestions,
    aiMetadata: {
      provider: quizResult.aiMetadata.provider,
      model: quizResult.aiMetadata.model,
    },
  });

  // Record these questions in the anti-repetition history for this
  // document so the next generation excludes them.
  try {
    await questionHistoryService.recordQuestions({ userId: req.user.id, quiz, questions: quiz.questions });
  } catch (historyError) {
    console.warn('Could not record document question history:', historyError.message);
  }

  // Log activity
  await LearningActivity.create({
    userId: req.user.id,
    activityType: 'quiz_generated',
    subjectId: subject._id,
    documentId: document._id,
    quizId: quiz._id,
    metadata: { difficulty, numberOfQuestions, sourceType: 'document' },
  });

  res.status(201).json({
    success: true,
    data: {
      quizId: quiz._id,
      usingDemo,
      generationSource: quizResult.aiMetadata?.provider || '',
      generationNote: quizResult.aiMetadata?.note || '',
      subject: { _id: subject._id, name: subject.name },
      topics: requestedTopics.length > 0
        ? requestedTopics
        : [chapterText, sectionText].filter(Boolean).length > 0
          ? [chapterText, sectionText].filter(Boolean)
          : [document.originalName],
      difficulty,
      numberOfQuestions: quiz.questions.length,
      questions: quiz.questions.map((q) => ({
        _id: q._id,
        question: q.question,
        options: q.options,
        questionType: q.questionType,
        maximumMarks: q.maximumMarks,
        unit: q.unit || '',
        starterCode: q.starterCode || '',
        topic: q.topic,
        difficulty: q.difficulty,
      })),
    },
  });
});

// @desc    Ask the AI about an uploaded document (Learn from PDF mode)
// @route   POST /api/documents/:id/ask
// @access  Private
// Body: { prompt, history?: [{role:'user'|'assistant', text}], language? }
// The AI answers strictly from chunks retrieved from this document and
// must say when the document does not cover the request.
const askDocument = asyncHandler(async (req, res) => {
  const prompt = String(req.body?.prompt || req.body?.question || '').trim();
  if (prompt.length < 3) {
    const err = new Error('Please enter a question or instruction about your document');
    err.statusCode = 400;
    throw err;
  }
  if (prompt.length > 2000) {
    const err = new Error('Question is too long. Please shorten it and try again');
    err.statusCode = 400;
    throw err;
  }

  const history = (Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [])
    .map((m) => ({
      role: m && m.role === 'assistant' ? 'assistant' : 'user',
      text: String((m && (m.text || m.content)) || '').trim().slice(0, 1200),
    }))
    .filter((m) => m.text);

  const document = await Document.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!document) {
    const err = new Error('Document not found');
    err.statusCode = 404;
    throw err;
  }

  if (document.processingStatus !== 'completed') {
    const err = new Error('Document must be processed before asking questions about it. Please process it first');
    err.statusCode = 400;
    throw err;
  }

  if (!document.extractedText || document.extractedText.length < 100) {
    const err = new Error('This document does not have enough readable text to answer questions about it');
    err.statusCode = 400;
    throw err;
  }

  const language = resolveContentLanguage(req.body?.language, req.user?.preferredLanguage);

  let result;
  try {
    result = await documentService.askDocument(document, { prompt, history, language }, aiService);
  } catch (aiError) {
    const { toClientError } = require('../utils/aiErrors');
    if (!aiService.isConfigured()) {
      console.warn('AI provider not configured:', aiError.message);
      throw toClientError(aiError, false);
    }
    console.error('AI document Q&A failed:', aiError.aiCategory || 'unknown', aiError.message);
    throw toClientError(aiError, true);
  }

  await LearningActivity.create({
    userId: req.user.id,
    activityType: 'document_asked',
    documentId: document._id,
    metadata: { prompt: prompt.slice(0, 200), language },
  });

  res.json({
    success: true,
    data: {
      documentId: document._id,
      answer: result.answer,
      language: result.language,
      sources: result.sources || [],
    },
  });
});

// @desc    Delete document
// @route   DELETE /api/documents/:id
// @access  Private
const deleteDocument = asyncHandler(async (req, res) => {
  const document = await Document.findOne({
    _id: req.params.id,
    userId: req.user.id,
  });

  if (!document) {
    const err = new Error('Document not found');
    err.statusCode = 404;
    throw err;
  }

  // Detach quizzes generated from this document so no orphaned
  // documentId references remain (their questions are already stored).
  await Quiz.updateMany({ documentId: document._id }, { $set: { documentId: null } });

  // Delete file from storage
  const fs = require('fs');
  if (fs.existsSync(document.storagePath)) {
    fs.unlinkSync(document.storagePath);
  }

  await document.deleteOne();

  res.json({
    success: true,
    message: 'Document removed',
  });
});

module.exports = {
  uploadDocument,
  getDocuments,
  getDocument,
  processDocument,
  generateQuizFromDocument,
  askDocument,
  deleteDocument,
};
