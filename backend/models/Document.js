const mongoose = require('mongoose');

const documentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    filename: {
      type: String,
      required: [true, 'Filename is required'],
      trim: true,
    },
    originalName: {
      type: String,
      required: true,
    },
    fileType: {
      type: String,
      enum: ['pdf', 'docx', 'image'],
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    storagePath: {
      type: String,
      required: true,
    },
    fileSize: {
      type: Number,
      required: true,
    },
    extractedText: {
      type: String,
      default: '',
    },
    textLength: {
      type: Number,
      default: 0,
    },
    // Page count reported by the PDF extractor (0 for DOCX/images and for
    // documents processed before this field existed).
    pageCount: {
      type: Number,
      default: 0,
    },
    // Number of retrievable chunks built from the extracted text; used for
    // source references (page/chunk) in document Q&A and quizzes.
    chunkCount: {
      type: Number,
      default: 0,
    },
    processingStatus: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
    },
    // Analysis is a separate step from raw text extraction: a document can
    // have extracted text ("completed") while AI analysis was unavailable
    // ("unavailable") — it must not claim to be fully analysed/ready then.
    analysisStatus: {
      type: String,
      enum: ['not_started', 'pending', 'completed', 'unavailable'],
      default: 'not_started',
    },
    processingError: {
      type: String,
      default: '',
    },
    topics: {
      type: [String],
      default: [],
    },
    summary: {
      type: String,
      default: '',
    },
    mainSubject: {
      type: String,
      default: '',
    },
    chapters: {
      type: [String],
      default: [],
    },
    keyPoints: {
      type: [String],
      default: [],
    },
    learningObjectives: {
      type: [String],
      default: [],
    },
    difficultyAssessment: {
      type: String,
      default: '',
    },
    concepts: {
      type: [String],
      default: [],
    },
    lastAccessedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

documentSchema.index({ userId: 1, createdAt: -1 });
documentSchema.index({ processingStatus: 1 });
documentSchema.index({ fileType: 1 });

module.exports = mongoose.model('Document', documentSchema);
