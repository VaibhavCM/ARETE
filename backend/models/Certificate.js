const mongoose = require('mongoose');
const { normalizeDifficulty } = require('../utils/validation');

// One entry per explicit "Share Certificate via Email" attempt. Kept
// completely separate from the automatic delivery status below: sharing
// to additional recipients never overwrites emailStatus/emailSentAt.
const sharedRecipientSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    deliveryStatus: { type: String, enum: ['sent', 'failed'], required: true },
    sharedAt: { type: Date, default: Date.now },
    errorDetails: { type: String, default: '', maxlength: 500 },
  },
  { _id: false }
);

// Certificate identity: ONE certificate per learner + normalized topic +
// difficulty level, ever. The unique compound index below is the
// database-level guarantee — concurrent eligible submissions race into
// it and exactly one certificate survives (the loser returns the winner).
const certificateSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    certificateId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    // Mirrors the verification code printed on the certificate. Kept in
    // sync with certificateId at issuance (sparse-unique so legacy rows
    // without the field do not collide).
    verificationCode: {
      type: String,
      default: '',
    },
    // Difficulty of the achievement. `level` below mirrors it for
    // backwards compatibility with older clients/tests.
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
    },
    level: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      required: true,
    },
    // Display topic exactly as presented on the quiz (trimmed), plus its
    // normalized form used for identity: trim + collapse whitespace +
    // lowercase (" Python ", "python" and "PYTHON" are one topic, while
    // "Python" and "Python Data Structures" stay different topics).
    topicName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    normalizedTopic: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      maxlength: 200,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      default: null,
    },
    // Stable catalog Topic id when the achievement came from a predefined
    // topic. Custom/typed topics have no Topic document, so this stays null
    // and the normalizedTopic identity above remains authoritative for them.
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      default: null,
    },
    quizTitleSnapshot: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    assessmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuizAttempt',
      required: true,
    },
    // Exact evaluated percentage of the qualifying attempt (2dp).
    // Eligibility itself is decided on the exact marks ratio (>= 80) in
    // the certificate service, never on this rounded display value.
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    totalQuestions: { type: Number, default: 0, min: 0 },
    correctAnswers: { type: Number, default: 0, min: 0 },
    // Snapshots so the certificate stays truthful even if the learner
    // later renames their account.
    learnerNameSnapshot: { type: String, default: '', maxlength: 120 },
    learnerEmailSnapshot: { type: String, default: '', maxlength: 254 },
    // AUTOMATIC delivery to the learner's registered email only:
    // not_sent -> pending (atomic claim at issuance, prevents duplicate
    // automatic emails) -> sent | failed (retryable via the manual
    // resend endpoint, which never re-issues the certificate). A failed
    // send never deletes or re-issues the certificate. Additional
    // sharing recipients are tracked separately in sharedRecipients and
    // never overwrite this status.
    emailStatus: {
      type: String,
      enum: ['not_sent', 'pending', 'sent', 'failed'],
      default: 'not_sent',
    },
    emailSentAt: { type: Date, default: null },
    // Last automatic/manual delivery error (safe message only — never
    // SMTP credentials or provider payloads).
    emailError: { type: String, default: '', maxlength: 500 },
    sharedRecipients: {
      type: [sharedRecipientSchema],
      default: [],
    },
    pdfStorageReference: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['active', 'revoked'],
      default: 'active',
    },
    issuedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// Keep the identity fields consistent for new writes AND legacy rows
// being re-saved (e.g. PDF regeneration backfills difficulty/topic).
certificateSchema.pre('validate', function (next) {
  // Canonicalize both mirrors: "Beginner"/"EASY" and "easy" are one level.
  const canonical = normalizeDifficulty(this.difficulty || this.level);
  if (canonical) {
    this.difficulty = canonical;
    this.level = canonical;
  } else if (!this.difficulty && this.level) {
    this.difficulty = this.level;
  } else if (!this.level && this.difficulty) {
    this.level = this.difficulty;
  }
  if (this.topicName && !this.normalizedTopic) {
    this.normalizedTopic = this.topicName.trim().replace(/\s+/g, ' ').toLowerCase();
  }
  if (this.certificateId && !this.verificationCode) {
    this.verificationCode = this.certificateId;
  }
  next();
});

// One certificate per learner + normalized topic + difficulty, ever.
// This is authoritative for custom topics (no Topic ObjectId) and for all
// historical records issued before topicId existed.
certificateSchema.index(
  { userId: 1, normalizedTopic: 1, difficulty: 1 },
  { unique: true }
);
// Same rule expressed with the stable catalog Topic ObjectId when available.
// Partial: custom/legacy rows without a topicId must not collide on null.
certificateSchema.index(
  { userId: 1, topicId: 1, difficulty: 1 },
  {
    unique: true,
    name: 'userId_1_topicId_1_difficulty_1',
    // $type excludes legacy/custom rows with topicId: null. ($ne is not
    // allowed in a MongoDB partial index filter.)
    partialFilterExpression: { topicId: { $type: 'objectId' } },
  }
);
certificateSchema.index({ verificationCode: 1 }, { unique: true, sparse: true });
certificateSchema.index({ userId: 1, issuedAt: -1 });

module.exports = mongoose.model('Certificate', certificateSchema);
