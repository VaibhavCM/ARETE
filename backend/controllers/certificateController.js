const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const asyncHandler = require('express-async-handler');
const Certificate = require('../models/Certificate');
const CertificateEmail = require('../models/CertificateEmail');
const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const User = require('../models/User');
const CertificateSetting = require('../models/CertificateSetting');
const certificateService = require('../services/certificateService');

const isId = (value) => mongoose.Types.ObjectId.isValid(value);

async function findCertificateForUser(id, userId, { allowAdmin = false } = {}) {
  const conditions = [{ certificateId: id }, { verificationCode: id }];
  if (isId(id)) conditions.push({ _id: id });

  const query = { $or: conditions };
  if (!allowAdmin) query.userId = userId;

  return Certificate.findOne(query);
}

const publicSettings = (settings) => ({
  easyPassPercent: settings.easyPassPercent,
  mediumPassPercent: settings.mediumPassPercent,
  hardPassPercent: settings.hardPassPercent,
  issuerName: settings.issuerName,
});

// @desc    List current user's certificates + passing criteria + progress
// @route   GET /api/certificates
// @access  Private
const getMyCertificates = asyncHandler(async (req, res) => {
  const [certificates, settings] = await Promise.all([
    Certificate.find({ userId: req.user.id }).sort({ issuedAt: -1 }).populate('subjectId', 'name'),
    certificateService.getCertificateSettings(),
  ]);
  const eligibilityPercent = certificateService.getConfiguredPassPercent(settings);

  res.json({
    success: true,
    count: certificates.length,
    data: {
      certificates,
      // Eligibility rule: score greater than or equal to configured cutoff.
      eligibilityPercent,
      // Admin-configured values (kept for display/back-compat).
      passingPercents: {
        easy: settings.easyPassPercent,
        medium: settings.mediumPassPercent,
        hard: settings.hardPassPercent,
      },
      issuerName: settings.issuerName,
      progress: { earned: certificates.length, total: certificates.length },
    },
  });
});

// @desc    Get one certificate (owner or admin) with email history
// @route   GET /api/certificates/:id
// @access  Private
const getCertificate = asyncHandler(async (req, res) => {
  const certificate = await findCertificateForUser(req.params.id, req.user.id, {
    allowAdmin: req.user.role === 'admin',
  }).populate('subjectId', 'name');

  if (!certificate) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  const emailHistory = await CertificateEmail.find({ certificate: certificate._id })
    .sort({ sentAt: -1 })
    .limit(20)
    .select('recipientEmail deliveryStatus deliveryType sentAt errorDetails');

  res.json({ success: true, data: { ...certificate.toObject(), emailHistory } });
});

// @desc    Issue certificates for a qualifying attempt (score >= 80%
//          in a topic+difficulty) — also the retry path
//          if issuance failed during submission. Idempotent: re-issuing
//          returns the existing certificates, never duplicates.
// @route   POST /api/certificates/issue
// @access  Private
const issueCertificate = asyncHandler(async (req, res) => {
  const { attemptId } = req.body || {};

  if (!attemptId || !isId(attemptId)) {
    const err = new Error('A valid attemptId is required');
    err.statusCode = 400;
    throw err;
  }

  const attempt = await QuizAttempt.findOne({ _id: attemptId, userId: req.user.id });
  if (!attempt) {
    const err = new Error('Assessment attempt not found');
    err.statusCode = 404;
    throw err;
  }

  if (attempt.evaluationStatus === 'provisional' || (attempt.pendingCount || 0) > 0) {
    const err = new Error(
      'This attempt is still being evaluated. A certificate can be issued once AI evaluation finishes.'
    );
    err.statusCode = 409;
    throw err;
  }

  const quiz = await Quiz.findById(attempt.quizId);
  if (!quiz) {
    const err = new Error('Quiz not found');
    err.statusCode = 404;
    throw err;
  }

  const results = await certificateService.issueCertificatesForAttempt(req.user, quiz, attempt);
  if (results.length === 0) {
    const settings = await certificateService.getCertificateSettings();
    const cutoff = certificateService.getConfiguredPassPercent(settings, attempt.difficulty || quiz.difficulty);
    const err = new Error(
      `You need to score at least ${cutoff}% to earn this certificate. Your score was ${attempt.percentage}%. Keep practicing and try again!`
    );
    err.statusCode = 422;
    throw err;
  }

  await QuizAttempt.updateOne({ _id: attempt._id }, { $set: { certificateIssueError: '' } });

  const createdAny = results.some((r) => !r.alreadyEarned);
  res.status(createdAny ? 201 : 200).json({
    success: true,
    status: createdAny ? 'issued' : 'already_exists',
    alreadyExists: !createdAny,
    certificates: results.map((r) => r.certificate),
    data: results[0].certificate,
  });
});

// @desc    Check whether the learner already earned the certificate for
//          one topic+difficulty (read-only; issuance happens on submit or
//          via POST /issue). Topic and difficulty are normalized exactly
//          as at issuance, so " PYTHON "/"Easy" find the "python"/easy cert.
// @route   GET /api/certificates/eligibility?topic=&difficulty=
// @access  Private (own record only)
const getCertificateEligibility = asyncHandler(async (req, res) => {
  const topicName = String(req.query.topic || '').trim().replace(/\s+/g, ' ');
  const { normalizeDifficulty } = require('../utils/validation');
  const difficulty = normalizeDifficulty(req.query.difficulty) || '';

  if (!topicName || topicName.length > 200) {
    const err = new Error('A topic is required to check certificate eligibility');
    err.statusCode = 400;
    throw err;
  }
  if (!certificateService.LEVELS.includes(difficulty)) {
    const err = new Error('Difficulty must be one of: easy, medium, hard');
    err.statusCode = 400;
    throw err;
  }

  const normalizedTopic = certificateService.normalizeTopic(topicName);
  const certificate = await Certificate.findOne({
    userId: req.user.id,
    normalizedTopic,
    difficulty,
  }).select('certificateId verificationCode topicName normalizedTopic difficulty level score issuedAt status');

  const settings = await certificateService.getCertificateSettings();
  const eligibilityPercent = certificateService.getConfiguredPassPercent(settings, difficulty);
  res.json({
    success: true,
    data: {
      topicName,
      normalizedTopic,
      difficulty,
      eligibilityPercent,
      alreadyEarned: Boolean(certificate),
      certificate: certificate || null,
    },
  });
});

// @desc    Download the certificate PDF (owner or admin)
// @route   GET /api/certificates/:id/download
// @access  Private
const downloadCertificate = asyncHandler(async (req, res) => {
  const certificate = await findCertificateForUser(req.params.id, req.user.id, {
    allowAdmin: req.user.role === 'admin',
  });

  if (!certificate) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  const resolvePdfPath = async () => {
    if (certificate.pdfStorageReference) {
      const existing = path.join(__dirname, '..', certificate.pdfStorageReference);
      if (fs.existsSync(existing)) return existing;
    }
    // Regenerate a missing PDF from the stored record.
    const user = await User.findById(certificate.userId);
    const settings = await certificateService.getCertificateSettings();
    const filePath = await certificateService.generateCertificatePdf(certificate, user, settings);
    certificate.pdfStorageReference = path.relative(path.join(__dirname, '..'), filePath);
    await certificate.save();
    return filePath;
  };

  const filePath = await resolvePdfPath();
  res.download(filePath, certificateService.certificatePdfFileName(certificate));
});

// @desc    Email the certificate PDF (owner only, explicit confirmation)
// @route   POST /api/certificates/:id/send-email
// @access  Private
const sendCertificateEmail = asyncHandler(async (req, res) => {
  const { confirm } = req.body || {};

  if (confirm !== true) {
    const err = new Error('Please confirm before sending the certificate email');
    err.statusCode = 400;
    throw err;
  }

  const certificate = await findCertificateForUser(req.params.id, req.user.id);
  if (!certificate) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  // Always use the authenticated learner's registered email from DB (never trust client-supplied email).
  const freshUser = await User.findById(req.user.id).select('email name');
  const recipient = String((freshUser && freshUser.email) || certificate.learnerEmailSnapshot || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(recipient)) {
    const err = new Error('Your account does not have a valid registered email address');
    err.statusCode = 400;
    throw err;
  }

  // Abuse guard: at most 3 automatic/manual sends per certificate per
  // hour (sharing has its own budget in the share endpoint below).
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentSends = await CertificateEmail.countDocuments({
    certificate: certificate._id,
    deliveryType: { $ne: 'share' },
    sentAt: { $gte: hourAgo },
  });
  if (recentSends >= 3) {
    const err = new Error('Too many certificate emails requested. Please wait before trying again.');
    err.statusCode = 429;
    throw err;
  }

  // Shared delivery path (certificateService): ensures the PDF exists,
  // sends via the existing Nodemailer service, records the attempt, and
  // updates emailStatus. Certificate issuance and email delivery remain
  // separate operations: a failed send only flips emailStatus — the
  // certificate record (and its PDF) stay intact and the learner can
  // retry or download anytime. New certificates are also emailed
  // automatically at issuance; this endpoint is the manual resend/retry.
  const outcome = await certificateService.deliverCertificateEmail({
    certificate,
    user: req.user,
    recipientEmail: recipient,
    deliveryType: 'manual',
  });

  if (outcome.deliveryStatus !== 'sent') {
    if (outcome.notConfigured) {
      const err = new Error('Email delivery is not configured on this server yet. Your certificate is saved and can be downloaded anytime.');
      err.statusCode = 503;
      throw err;
    }
    console.error('Certificate email delivery failed:', outcome.errorDetails);
    const err = new Error('Certificate email could not be sent. Please try again later.');
    err.statusCode = 502;
    throw err;
  }

  res.json({
    success: true,
    message: `Certificate sent to ${recipient}`,
    data: {
      deliveryStatus: 'sent',
      emailStatus: 'sent',
      recipientEmail: recipient,
      sentAt: outcome.record ? outcome.record.sentAt : certificate.emailSentAt,
    },
  });
});

// --- Share certificate with additional recipients -------------------------
// Explicit learner action, completely separate from automatic delivery:
// the same already-generated PDF is emailed to 1-5 additional addresses
// chosen by the owner. Sharing never changes the automatic emailStatus,
// never triggers another automatic email, and never re-issues the
// certificate. Abuse-guarded (10 share attempts/hour/certificate).

const MAX_SHARE_RECIPIENTS = 5;
const EMAIL_ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseShareRecipients(body) {
  const raw = body.recipients ?? body.recipientEmails ?? body.recipientEmail ?? body.recipient ?? '';
  const parts = [];
  const pushParts = (value) => {
    if (Array.isArray(value)) value.forEach(pushParts);
    else if (value !== undefined && value !== null) parts.push(...String(value).split(/[\s,;]+/));
  };
  pushParts(raw);

  const seen = new Set();
  const recipients = [];
  for (const part of parts) {
    const email = part.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    recipients.push(email);
  }
  return recipients;
}

// @route   POST /api/certificates/:id/share-email
// @access  Private (owner only)
const shareCertificateEmail = asyncHandler(async (req, res) => {
  const certificate = await findCertificateForUser(req.params.id, req.user.id);
  if (!certificate) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  const recipients = parseShareRecipients(req.body || {});
  if (recipients.length === 0) {
    const err = new Error('Please enter at least one recipient email address');
    err.statusCode = 400;
    throw err;
  }
  if (recipients.length > MAX_SHARE_RECIPIENTS) {
    const err = new Error(`You can share to at most ${MAX_SHARE_RECIPIENTS} recipients at a time`);
    err.statusCode = 400;
    throw err;
  }
  const invalid = recipients.filter((email) => email.length > 254 || !EMAIL_ADDRESS_RE.test(email));
  if (invalid.length > 0) {
    const err = new Error(`Please enter valid email address(es): ${invalid.slice(0, 5).join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentShares = await CertificateEmail.countDocuments({
    certificate: certificate._id,
    deliveryType: 'share',
    sentAt: { $gte: hourAgo },
  });
  if (recentShares >= 10) {
    const err = new Error('Too many certificate shares requested. Please wait before trying again.');
    err.statusCode = 429;
    throw err;
  }

  const outcome = await certificateService.shareCertificateByEmail({
    certificate,
    user: req.user,
    recipients,
  });

  if (outcome.sent.length === 0) {
    if (outcome.notConfigured) {
      const err = new Error('Email delivery is not configured on this server yet. Your certificate is saved and can be downloaded anytime.');
      err.statusCode = 503;
      throw err;
    }
    console.error('Certificate share delivery failed:', outcome.failed);
    const err = new Error('The certificate could not be shared right now. Please try again later.');
    err.statusCode = 502;
    throw err;
  }

  res.json({
    success: true,
    message:
      outcome.failed.length > 0
        ? `Certificate shared with ${outcome.sent.length} recipient(s); ${outcome.failed.length} could not be reached.`
        : `Certificate shared with ${outcome.sent.length} recipient(s).`,
    data: {
      sent: outcome.sent,
      failed: outcome.failed,
      sharedRecipients: certificate.sharedRecipients || [],
    },
  });
});

// @desc    Public certificate verification (minimal disclosure)
// @route   GET /api/certificates/verify/:certificateId
// @access  Public
const verifyCertificate = asyncHandler(async (req, res) => {
  // Accept either the certificate ID or the verification code (they are
  // seeded identically at issuance). Public response is minimal/safe:
  // no email, no account identifiers, no learning history.
  const code = req.params.certificateId;
  const certificate = await Certificate.findOne({
    $or: [{ certificateId: code }, { verificationCode: code }],
  })
    .populate('userId', 'name')
    .populate('subjectId', 'name');

  if (!certificate || certificate.status !== 'active') {
    const err = new Error('Certificate not found or no longer valid');
    err.statusCode = 404;
    err.valid = false;
    throw err;
  }

  const settings = await certificateService.getCertificateSettings();
  const difficulty = certificate.difficulty || certificate.level;

  res.json({
    success: true,
    valid: true,
    data: {
      certificateId: certificate.certificateId,
      verificationCode: certificate.verificationCode || certificate.certificateId,
      studentName:
        certificate.learnerNameSnapshot ||
        (certificate.userId ? certificate.userId.name : 'Student'),
      topic: certificate.topicName || null,
      topicName: certificate.topicName || null,
      difficulty,
      level: difficulty,
      subject: certificate.subjectId ? certificate.subjectId.name : null,
      score: certificate.score,
      issuedAt: certificate.issuedAt,
      issuer: settings.issuerName,
    },
  });
});

// @desc    Get certificate settings (admin)
// @route   GET /api/admin/certificate-settings
// @access  Private/Admin
const getCertificateSettings = asyncHandler(async (req, res) => {
  const settings = await certificateService.getCertificateSettings();
  res.json({ success: true, data: publicSettings(settings) });
});

// @desc    Update certificate settings (admin)
// @route   PUT /api/admin/certificate-settings
// @access  Private/Admin
const updateCertificateSettings = asyncHandler(async (req, res) => {
  const { easyPassPercent, mediumPassPercent, hardPassPercent, issuerName } = req.body || {};

  const updates = {};
  const percentFields = { easyPassPercent, mediumPassPercent, hardPassPercent };
  for (const [field, value] of Object.entries(percentFields)) {
    if (value !== undefined) {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        const err = new Error(`${field} must be a number between 0 and 100`);
        err.statusCode = 400;
        throw err;
      }
      updates[field] = num;
    }
  }
  if (issuerName !== undefined) {
    const clean = String(issuerName).trim();
    if (!clean || clean.length > 80) {
      const err = new Error('Issuer name must be 1-80 characters');
      err.statusCode = 400;
      throw err;
    }
    updates.issuerName = clean;
  }

  const settings = await CertificateSetting.findOneAndUpdate(
    { key: 'default' },
    { $set: updates },
    { new: true, upsert: true, runValidators: true }
  );

  res.json({ success: true, data: publicSettings(settings) });
});

module.exports = {
  getMyCertificates,
  getCertificate,
  getCertificateEligibility,
  issueCertificate,
  downloadCertificate,
  sendCertificateEmail,
  shareCertificateEmail,
  verifyCertificate,
  getCertificateSettings,
  updateCertificateSettings,
};
