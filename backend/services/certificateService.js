const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const Certificate = require('../models/Certificate');
const CertificateEmail = require('../models/CertificateEmail');
const CertificateSetting = require('../models/CertificateSetting');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const Quiz = require('../models/Quiz');
const { normalizeDifficulty } = require('../utils/validation');
const sendEmail = require('../utils/email');

const LEVELS = ['easy', 'medium', 'hard'];

const CERTIFICATES_DIR =
  process.env.CERTIFICATE_DIR || path.join(__dirname, '../uploads/certificates');

// Authentic founder signature (transparent PNG extracted from the founder's
// own uploaded signature photo). Rendered on every certificate; never
// editable by learners — it is a server-side asset.
const FOUNDER_SIGNATURE_PATH = path.join(__dirname, '../assets/founder-signature.png');
const FOUNDER_NAME = 'Vaibhav C M';
const FOUNDER_DESIGNATION = 'Founder of ARETE';

// Decorative certificate background artwork (ivory paper, triple frame,
// guilloche corners, emblem watermark). Drawn full-page; if the asset is
// ever missing, the renderer falls back to the vector-drawn background.
const CERT_BG_PATH = path.join(__dirname, '../assets/certificate-background.jpg');

function ensureCertificatesDir() {
  if (!fs.existsSync(CERTIFICATES_DIR)) {
    fs.mkdirSync(CERTIFICATES_DIR, { recursive: true });
  }
}

async function getCertificateSettings() {
  let settings = await CertificateSetting.findOne({ key: 'default' });
  if (!settings) {
    settings = await CertificateSetting.create({ key: 'default' });
  }
  return settings;
}

function requiredPercentForLevel(settings, level) {
  if (level === 'easy') return settings.easyPassPercent;
  if (level === 'medium') return settings.mediumPassPercent;
  return settings.hardPassPercent;
}

function makeCertificateId() {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `ARETE-${rand}`;
}

// --- Eligibility: 80% or higher ------------------------------------------
// The threshold is applied to the EXACT marks ratio
// (obtainedMarks / evaluatedMaximumMarks): a score qualifies when it is
// >= CERTIFICATE_PASS_PERCENT (default 80). Exactly 80% (4/5, 8/10, 4.8/6)
// qualifies. A tiny epsilon (1e-9) absorbs binary-float representation noise
// around an exactly-equal ratio (real quiz scores differ by whole marks, so
// no genuinely below-cutoff score can fall within this band).
// Single source of truth lives in config/performanceConfig.js so the
// certificate rule and the recommendation thresholds stay configurable
// in one place (env CERTIFICATE_PASS_PERCENT, default 80, >= qualifies).
const { CERTIFICATE_PASS_PERCENT } = require('../config/performanceConfig');

function getConfiguredPassPercent(settings, difficulty) {
  // Prefer the admin-configured cutoff for the specific difficulty when
  // one is known. Fall back to the strictest configured level for generic
  // displays, then the env default (80).
  const forLevel =
    difficulty && settings
      ? Number(settings[`${difficulty}PassPercent`])
      : NaN;
  if (Number.isFinite(forLevel) && forLevel >= 0 && forLevel <= 100) return forLevel;
  const candidates = [settings?.easyPassPercent, settings?.mediumPassPercent, settings?.hardPassPercent]
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v >= 0 && v <= 100);
  if (candidates.length > 0) return Math.min(...candidates);
  const n = Number(CERTIFICATE_PASS_PERCENT);
  return Number.isFinite(n) ? n : 80;
}

function isCertificateEligible(obtainedMarks, maximumMarks, passPercent = CERTIFICATE_PASS_PERCENT) {
  const obtained = Number(obtainedMarks);
  const maximum = Number(maximumMarks);
  const cutoff = Number(passPercent);
  const effectiveCutoff = Number.isFinite(cutoff) ? cutoff : 80;
  if (!Number.isFinite(obtained) || !Number.isFinite(maximum) || maximum <= 0) return false;
  const pct = (obtained / maximum) * 100;
  // >= cutoff qualifies. Epsilon covers binary float noise at the exact boundary only.
  return pct >= effectiveCutoff || Math.abs(pct - effectiveCutoff) <= 1e-9;
}

// Exact percentage rounded to 2dp for storage/display only. Eligibility
// is decided by isCertificateEligible on the raw marks, never on this.
function exactPercentage(obtainedMarks, maximumMarks) {
  const maximum = Number(maximumMarks);
  if (!Number.isFinite(maximum) || maximum <= 0) return 0;
  return Math.round((Number(obtainedMarks) / maximum) * 10000) / 100;
}

// "90" not "90.00", "85.71" stays "85.71".
function formatScore(score) {
  return String(Math.round((Number(score) || 0) * 100) / 100);
}

// Topic identity normalization: trim, collapse internal whitespace,
// lowercase. Does NOT merge distinct concepts ("python" vs
// "python data structures", "java" vs "javascript" stay separate).
function normalizeTopic(topicName) {
  return String(topicName || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Resolve stable Topic ObjectIds for a quiz/attempt. Custom topics have no
// Topic document; those legitimately fall back to the normalizedTopic key.
async function resolveCertificateTopicIds(quiz, attempt) {
  const ids = [];
  const seen = new Set();
  for (const value of [...(quiz?.topicIds || []), ...(attempt?.topicIds || [])]) {
    const id = String(value || '');
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  if (ids.length === 0) return new Map();

  const topics = await Topic.find({ _id: { $in: ids } }).select('name subjectId');
  const byNormalizedName = new Map();
  for (const topic of topics) {
    const key = normalizeTopic(topic.name);
    if (!key) continue;
    const current = byNormalizedName.get(key);
    // Prefer the catalog topic belonging to the quiz's subject when a name
    // exists in more than one subject.
    if (
      !current ||
      (quiz?.subjectId &&
        String(topic.subjectId) === String(quiz.subjectId) &&
        String(current.subjectId) !== String(quiz.subjectId))
    ) {
      byNormalizedName.set(key, { _id: topic._id, subjectId: topic.subjectId });
    }
  }
  const resolved = new Map();
  for (const [key, value] of byNormalizedName) resolved.set(key, value._id);
  return resolved;
}

function sanitizeFileNamePart(value, maxLength) {
  return String(value || '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength)
    .replace(/_+$/g, '');
}

// Meaningful, filesystem-safe PDF filename:
// ARETE_Certificate_<LearnerName>_<Topic>.pdf (fallbacks keep it valid).
function certificatePdfFileName(certificate) {
  const learner = sanitizeFileNamePart(certificate.learnerNameSnapshot, 30);
  const topic = sanitizeFileNamePart(certificate.topicName, 40);
  if (learner && topic) return `ARETE_Certificate_${learner}_${topic}.pdf`;
  if (topic) return `ARETE_Certificate_${topic}.pdf`;
  if (learner) return `ARETE_Certificate_${learner}.pdf`;
  return `${certificate.certificateId}.pdf`;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function difficultyDisplayLabel(certificate) {
  const difficulty = String(certificate.difficulty || certificate.level || 'easy').toLowerCase();
  return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

function verificationUrl(certificateId) {
  const base = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  return `${base}/verify-certificate/${certificateId}`;
}

/**
 * Render the certificate PDF (landscape A4) to `filePath`.
 * Resolves when the file is fully written.
 */
async function renderCertificatePdf({ certificate, user, subjectName, issuerName }, filePath) {
  ensureCertificatesDir();
  const qrPng = await QRCode.toBuffer(verificationUrl(certificate.certificateId), {
    type: 'png',
    width: 220,
    margin: 1,
  });

  const issuedDate = new Date(certificate.issuedAt || Date.now()).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const hasSignature = fs.existsSync(FOUNDER_SIGNATURE_PATH);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: 24, bottom: 24, left: 24, right: 24 },
      info: { Title: `ARETE Certificate ${certificate.certificateId}`, Author: issuerName },
    });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const navy = '#1b2a4a';
    const gold = '#b08a2e';
    const goldDark = '#8a6d1f';
    const ink = '#1e293b';
    const muted = '#52627a';
    const faint = '#64748b';
    const centerX = pageWidth / 2;

    // Gold diamonds at the outer-frame corners (used by header divider too)
    const diamond = (cx, cy) => {
      doc.save();
      doc.translate(cx, cy);
      doc.rotate(Math.PI / 4);
      doc.fillColor(gold).rect(-5, -5, 10, 10).fill();
      doc.restore();
    };

    let hasBackground = fs.existsSync(CERT_BG_PATH);
    if (hasBackground) {
      // Full-page decorative background artwork (aspect matches A4 exactly)
      try {
        doc.image(CERT_BG_PATH, 0, 0, { width: pageWidth, height: pageHeight });
      } catch (e) {
        hasBackground = false;
      }
    }
    if (!hasBackground) {
      // Fallback: vector-drawn ivory background, watermark and frame
      doc.fillColor('#fdfaf3').rect(0, 0, pageWidth, pageHeight).fill();

      doc.save();
      doc.translate(centerX, pageHeight / 2);
      doc.rotate(-28);
      doc.font('Helvetica-Bold').fontSize(118).fillColor(navy);
      try { doc.fillOpacity(0.045); } catch (e) { /* older pdfkit */ }
      doc.text('ARETE', -420, -46, { width: 840, align: 'center' });
      try { doc.fillOpacity(1); } catch (e) { /* older pdfkit */ }
      doc.restore();

      doc.strokeColor(navy).lineWidth(2.6).rect(24, 24, pageWidth - 48, pageHeight - 48).stroke();
      doc.strokeColor(gold).lineWidth(1.1).rect(33, 33, pageWidth - 66, pageHeight - 66).stroke();
      doc.strokeColor('#d6c186').lineWidth(0.6).rect(39, 39, pageWidth - 78, pageHeight - 78).stroke();

      diamond(24, 24); diamond(pageWidth - 24, 24);
      diamond(24, pageHeight - 24); diamond(pageWidth - 24, pageHeight - 24);
    }

    // Small knowledge-book illustration (top-right corner, subtle and professional)
    (() => {
      const bx = pageWidth - 118;
      const by = 54;
      const w = 52;
      const h = 32;
      const mid = bx + w / 2;
      doc.save();
      // soft halo
      try { doc.fillOpacity(0.06); } catch (e) { /* older pdfkit */ }
      doc.fillColor(gold).circle(mid, by + h / 2 + 2, 28).fill();
      try { doc.fillOpacity(1); } catch (e) { /* older pdfkit */ }

      // left page
      doc.fillColor('#fbf6ea').strokeColor(gold).lineWidth(0.9);
      doc.moveTo(mid, by + 5)
        .quadraticCurveTo(mid - w * 0.25, by, bx, by + 4)
        .lineTo(bx, by + h)
        .quadraticCurveTo(mid - w * 0.25, by + h - 4, mid, by + h - 2)
        .closePath().fillAndStroke();
      // right page
      doc.moveTo(mid, by + 5)
        .quadraticCurveTo(mid + w * 0.25, by, bx + w, by + 4)
        .lineTo(bx + w, by + h)
        .quadraticCurveTo(mid + w * 0.25, by + h - 4, mid, by + h - 2)
        .closePath().fillAndStroke();
      // spine
      doc.strokeColor(goldDark).lineWidth(1.1)
        .moveTo(mid, by + 3).lineTo(mid, by + h).stroke();

      // page lines
      doc.strokeColor('#d8cba8').lineWidth(0.5);
      [0.3, 0.48, 0.66, 0.84].forEach((t) => {
        const yy = by + 9 + t * (h - 15);
        doc.moveTo(mid - 17, yy).lineTo(mid - 5, yy + 1).stroke();
        doc.moveTo(mid + 5, yy + 1).lineTo(mid + 17, yy).stroke();
      });

      // small sparkle accent (knowledge)
      const sx = bx + w - 2;
      const sy = by - 1;
      doc.fillColor(gold);
      doc.moveTo(sx, sy - 4.5).lineTo(sx + 1.1, sy - 1.1).lineTo(sx + 4.5, sy)
        .lineTo(sx + 1.1, sy + 1.1).lineTo(sx, sy + 4.5)
        .lineTo(sx - 1.1, sy + 1.1).lineTo(sx - 4.5, sy)
        .lineTo(sx - 1.1, sy - 1.1).closePath().fill();
      doc.fillColor(goldDark).circle(sx - 9, sy + 5, 1.1).fill();
      doc.restore();
    })();

    let y = 66;

    // Brand wordmark + tagline
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(26)
      .text('ARETE', 0, y, { align: 'center', width: pageWidth, characterSpacing: 10 });
    y += 34;
    doc.fillColor(goldDark).font('Helvetica').fontSize(10.5)
      .text('AI-POWERED ADAPTIVE LEARNING PLATFORM', 0, y, { align: 'center', width: pageWidth, characterSpacing: 3 });
    y += 22;

    // Gold divider with center diamond
    doc.strokeColor(gold).lineWidth(1.2)
      .moveTo(centerX - 120, y).lineTo(centerX - 16, y)
      .moveTo(centerX + 16, y).lineTo(centerX + 120, y)
      .stroke();
    diamond(centerX, y);
    y += 18;

    // Heading
    doc.fillColor(navy).font('Times-Bold').fontSize(34)
      .text('CERTIFICATE OF ACHIEVEMENT', 0, y, { align: 'center', width: pageWidth, characterSpacing: 1 });
    y += 54;

    doc.font('Times-Italic').fontSize(15).fillColor(muted)
      .text('This certificate is proudly presented to', 0, y, { align: 'center', width: pageWidth });
    y += 30;

    // Learner name (shrinks for long names instead of overflowing)
    const learnerName = (certificate.learnerNameSnapshot || (user && user.name) || 'Student').trim();
    const nameSize = learnerName.length > 38 ? 19 : learnerName.length > 26 ? 25 : learnerName.length > 16 ? 31 : 36;
    doc.font('Times-Bold').fontSize(nameSize).fillColor(navy)
      .text(learnerName, 130, y, { align: 'center', width: pageWidth - 260 });
    y += nameSize + 14;

    // Gold rule under the name
    const ruleWidth = 340;
    doc.strokeColor(gold).lineWidth(1.6)
      .moveTo(centerX - ruleWidth / 2, y)
      .lineTo(centerX + ruleWidth / 2, y)
      .stroke();
    y += 20;

    // Achievement statement with the actual topic + difficulty. Wording is
    // assessement-accurate: it describes completing an assessment/topic,
    // never a course the learner did not take.
    const difficulty = certificate.difficulty || certificate.level || 'easy';
    const difficultyLabel = `${difficulty.charAt(0).toUpperCase()}${difficulty.slice(1)}`;
    const topicLabel = (certificate.topicName || subjectName || '').trim();
    const statement = topicLabel
      ? `In recognition of successfully completing ${topicLabel} at the ${difficultyLabel} level and demonstrating outstanding proficiency through the ARETE learning platform.`
      : `In recognition of successfully completing the ${difficultyLabel} Level Assessment and demonstrating outstanding proficiency through the ARETE learning platform.`;
    const stmtWidth = 580;
    doc.font('Helvetica').fontSize(13.5).fillColor(ink);
    const stmtHeight = doc.heightOfString(statement, { width: stmtWidth, lineGap: 5 });
    doc.text(statement, centerX - stmtWidth / 2, y, { align: 'center', width: stmtWidth, lineGap: 5 });
    y += stmtHeight + 18;

    // Final score in a navy pill
    const scoreText = `Final Score: ${formatScore(certificate.score)}%`;
    doc.font('Helvetica-Bold').fontSize(16);
    const pillW = doc.widthOfString(scoreText) + 48;
    const pillH = 32;
    const pillX = centerX - pillW / 2;
    doc.fillColor(navy).roundedRect(pillX, y, pillW, pillH, 16).fill();
    doc.fillColor('#ffffff')
      .text(scoreText, pillX, y + 8, { width: pillW, align: 'center' });
    const scoreBottom = y + pillH;
    y = scoreBottom;

    // --- Footer: ID/date (left) | founder signature (center) | QR (right) ---
    const ruleY = pageHeight - 98; // signature baseline rule

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(goldDark)
      .text('CERTIFICATE ID', 66, ruleY - 34, { width: 210, characterSpacing: 1.5 });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(navy)
      .text(certificate.certificateId, 66, ruleY - 20, { width: 210 });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(goldDark)
      .text('DATE OF COMPLETION', 66, ruleY + 6, { width: 210, characterSpacing: 1.5 });
    doc.font('Helvetica').fontSize(11.5).fillColor(ink)
      .text(issuedDate, 66, ruleY + 20, { width: 210 });

    // Founder signature block (authentic signature image, aspect preserved).
    // Sized dynamically: medium (up to 172pt wide), shrinking further if a
    // long statement leaves less room, so it is always fully visible and
    // can never collide with the statement/score above.
    if (hasSignature) {
      try {
        const maxSigH = Math.max(40, ruleY - 9 - (scoreBottom + 12));
        const sigW = Math.min(172, maxSigH * (804 / 332));
        const sigH = sigW * (332 / 804);
        doc.image(FOUNDER_SIGNATURE_PATH, centerX - sigW / 2, ruleY - 9 - sigH, { width: sigW });
      } catch (e) {
        doc.font('Times-Italic').fontSize(22).fillColor(navy)
          .text(FOUNDER_NAME, centerX - 110, ruleY - 40, { width: 220, align: 'center' });
      }
    } else {
      doc.font('Times-Italic').fontSize(22).fillColor(navy)
        .text(FOUNDER_NAME, centerX - 110, ruleY - 40, { width: 220, align: 'center' });
    }
    doc.strokeColor('#94a3b8').lineWidth(1)
      .moveTo(centerX - 95, ruleY).lineTo(centerX + 95, ruleY)
      .stroke();
    doc.font('Helvetica-Bold').fontSize(15).fillColor(navy)
      .text(FOUNDER_NAME, centerX - 110, ruleY + 6, { width: 220, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(goldDark)
      .text(FOUNDER_DESIGNATION, centerX - 140, ruleY + 27, { width: 280, align: 'center', characterSpacing: 1 });

    // Verification QR
    const qrSize = 62;
    const qrX = pageWidth - 66 - qrSize;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(goldDark)
      .text('VERIFICATION', qrX - 24, ruleY - 34, { width: qrSize + 48, align: 'center', characterSpacing: 1 });
    doc.image(qrPng, qrX, ruleY - 20, { width: qrSize, height: qrSize });
    doc.font('Helvetica').fontSize(8.5).fillColor(faint)
      .text('Scan to verify', qrX, ruleY + 46, { width: qrSize, align: 'center' });

    doc.end();
  });
}

async function generateCertificatePdf(certificate, user, settings) {
  ensureCertificatesDir();
  let subjectName = '';
  if (certificate.subjectId) {
    const subject = await Subject.findById(certificate.subjectId).select('name');
    subjectName = subject ? subject.name : '';
  }
  const fileName = `${certificate.certificateId}.pdf`;
  const filePath = path.join(CERTIFICATES_DIR, fileName);
  await renderCertificatePdf(
    { certificate, user, subjectName, issuerName: settings.issuerName },
    filePath
  );
  return filePath;
}

// --- Certificate email delivery -------------------------------------------
// One delivery path shared by (a) the automatic send at issuance,
// (b) the owner-confirmed manual resend/retry endpoint, and (c) explicit
// sharing to additional recipients. Delivery attempts are always
// recorded (CertificateEmail, tagged by deliveryType). Only automatic /
// manual deliveries update the certificate's automatic emailStatus;
// sharing never touches it. A failed send never deletes or re-issues
// the certificate. The helper never throws for delivery problems —
// callers decide how to surface the outcome.

const CERTIFICATE_EMAIL_SUBJECT = 'Congratulations! Your ARETE Achievement Certificate is Ready';

function certificateLearnerName(certificate, user) {
  return (certificate.learnerNameSnapshot || (user && user.name) || 'Student').trim();
}

function emailShell(innerHtml) {
  return `
  <div style="margin:0;padding:0;background:#f1f5f9;">
    <div style="max-width:600px;margin:0 auto;padding:32px 24px;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-top:4px solid #4338ca;border-radius:8px;padding:32px 28px;">
        ${innerHtml}
      </div>
      <p style="text-align:center;font-size:12px;color:#94a3b8;margin-top:16px;">ARETE Learning Platform</p>
    </div>
  </div>`;
}

function buildCertificateEmailMessage(certificate, user, subjectName = '') {
  const name = escapeHtml(certificateLearnerName(certificate, user));
  const verificationLink = verificationUrl(certificate.certificateId);
  const difficultyLabel = escapeHtml(difficultyDisplayLabel(certificate));
  const topicLabel = escapeHtml((certificate.topicName || '').trim() || 'N/A');
  const subjectLabel = escapeHtml(subjectName || 'N/A');
  const issuedDate = new Date(certificate.issuedAt || Date.now()).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  return emailShell(`
        <p style="font-size:16px;margin:0 0 12px;">Dear ${name},</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">Congratulations!</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">You have successfully completed your quiz on <strong>ARETE (Learn · Analyse · Achieve)</strong>.</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">You have achieved the required score and qualified for your achievement certificate.</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 16px;margin:0 0 14px;">
          <p style="font-size:14px;line-height:1.8;margin:0;">
            <strong>Certificate Details:</strong><br/>
            Student Name: ${name}<br/>
            Quiz Title: ${escapeHtml((certificate.quizTitleSnapshot || certificate.topicName || 'ARETE Quiz').trim())}<br/>
            Subject: ${subjectLabel}<br/>
            Topic: ${topicLabel}<br/>
            Difficulty: ${difficultyLabel}<br/>
            Score: ${Number(certificate.correctAnswers || 0)}/${Number(certificate.totalQuestions || 0)}<br/>
            Percentage: ${formatScore(certificate.score)}%<br/>
            Certificate ID: ${escapeHtml(certificate.certificateId)}<br/>
            Issue Date: ${escapeHtml(issuedDate)}
          </p>
        </div>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">Your certificate is attached to this email as a PDF.</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">You can also view and download your certificate anytime from the My Certificates section of your ARETE dashboard.</p>
        <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Verify this certificate anytime at: <a href="${escapeHtml(verificationLink)}">${escapeHtml(verificationLink)}</a></p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 4px;">Keep learning, keep improving, and keep achieving!</p>
        <p style="font-size:15px;line-height:1.6;margin:16px 0 0;">Regards,<br/><strong>Team ARETE</strong><br/>Learn · Analyse · Achieve</p>
  `);
}

function buildShareCertificateEmailSubject(certificate, user) {
  return `${certificateLearnerName(certificate, user)} has shared an ARETE Learning Certificate with you`;
}

function buildShareCertificateEmailMessage(certificate, user) {
  const name = escapeHtml(certificateLearnerName(certificate, user));
  const topicLabel = escapeHtml((certificate.topicName || '').trim() || 'an ARETE assessment');
  const difficultyLabel = escapeHtml(difficultyDisplayLabel(certificate));
  return emailShell(`
        <p style="font-size:16px;margin:0 0 12px;">Hello,</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;"><strong>${name}</strong> has shared an ARETE learning achievement certificate with you.</p>
        <p style="font-size:15px;line-height:1.7;margin:0 0 12px;">
          Topic: <strong>${topicLabel}</strong><br/>
          Difficulty: <strong>${difficultyLabel}</strong><br/>
          Score: <strong>${formatScore(certificate.score)}%</strong><br/>
          Certificate ID: <strong>${escapeHtml(certificate.certificateId)}</strong>
        </p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 12px;">Please find the certificate attached as a PDF.</p>
        <p style="font-size:15px;line-height:1.6;margin:16px 0 0;">Regards,<br/><strong>ARETE Learning Platform</strong></p>
  `);
}

async function deliverCertificateEmail({
  certificate,
  user,
  recipientEmail,
  deliveryType = 'manual',
  subject,
  message,
  updateCertificateEmailStatus = true,
  sendImpl = sendEmail,
}) {
  const recipient = String(recipientEmail || '').trim().toLowerCase();
  const result = {
    deliveryStatus: 'failed',
    deliveryType,
    notConfigured: false,
    errorDetails: '',
    record: null,
  };

  const recordAttempt = async (deliveryStatus, errorDetails = '') => {
    try {
      result.record = await CertificateEmail.create({
        userId: certificate.userId,
        certificate: certificate._id,
        recipientEmail: recipient,
        deliveryStatus,
        deliveryType,
        errorDetails: String(errorDetails).slice(0, 500),
      });
    } catch (recordError) {
      console.error('Failed to record certificate email attempt:', recordError.message);
    }
    return result.record;
  };

  // Only automatic/manual deliveries may move the automatic emailStatus;
  // sharing uses updateCertificateEmailStatus=false and leaves it (and
  // emailSentAt) exactly as they were.
  const markEmailStatus = async (status, errorDetails = '') => {
    if (!updateCertificateEmailStatus) return;
    try {
      certificate.emailStatus = status;
      certificate.emailError = status === 'sent' ? '' : String(errorDetails).slice(0, 500);
      if (status === 'sent') certificate.emailSentAt = new Date();
      await certificate.save();
    } catch (statusError) {
      console.error('Failed to persist certificate email status:', statusError.message);
    }
  };

  try {
    // Ensure the actual generated PDF exists (regenerate the same
    // certificate's file only if it was lost; never a new certificate).
    let filePath = certificate.pdfStorageReference
      ? path.join(__dirname, '..', certificate.pdfStorageReference)
      : '';
    if (!filePath || !fs.existsSync(filePath)) {
      const settings = await getCertificateSettings();
      filePath = await generateCertificatePdf(certificate, user, settings);
      certificate.pdfStorageReference = path.relative(path.join(__dirname, '..'), filePath);
      await certificate.save();
    }

    let subjectName = '';
    if (!message && certificate.subjectId) {
      try {
        const subj = await Subject.findById(certificate.subjectId).select('name');
        subjectName = subj ? subj.name : '';
      } catch (_) {
        subjectName = '';
      }
    }

    const delivery = await sendImpl({
      email: recipient,
      subject: subject || CERTIFICATE_EMAIL_SUBJECT,
      message: message || buildCertificateEmailMessage(certificate, user, subjectName),
      attachments: [{ filename: certificatePdfFileName(certificate), path: filePath }],
    });

    if (delivery && delivery.demo) {
      // No real SMTP configured: nothing was actually delivered.
      result.notConfigured = true;
      result.errorDetails = 'Email service is not configured on the server';
      await recordAttempt('failed', result.errorDetails);
      await markEmailStatus('failed', result.errorDetails);
      return result;
    }
  } catch (error) {
    result.errorDetails = error.message;
    await recordAttempt('failed', error.message);
    await markEmailStatus('failed', error.message);
    return result;
  }

  result.deliveryStatus = 'sent';
  await recordAttempt('sent');
  await markEmailStatus('sent');
  return result;
}

// Automatic send at issuance: emails the PDF to the learner's REGISTERED
// account address exactly once (only for newly created certificates —
// repeat qualifying attempts return the existing certificate without
// resending). Duplicate safety is layered:
//   1. issuance only calls this for the attempt that WON the unique
//      learner+topic+difficulty index (concurrent losers never call it);
//   2. an atomic status claim (not_sent -> pending) below means even a
//      duplicated call cannot send twice — the loser sees no claim.
// The recipient always comes from the server-side user record/snapshot,
// never from the client. Never throws: email is a follow-up service and
// must not fail a saved result or certificate. Status only becomes
// 'sent' after the provider accepts the message; failures land in
// 'failed' and stay retryable via the manual resend endpoint.
async function attemptAutomaticCertificateEmail(certificate, user) {
  const recipient = String(certificate.learnerEmailSnapshot || (user && user.email) || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(recipient)) return null;
  try {
    const claimed = await Certificate.findOneAndUpdate(
      { _id: certificate._id, emailStatus: 'not_sent' },
      { $set: { emailStatus: 'pending', emailError: '' } },
      { new: true }
    );
    if (!claimed) return null; // already claimed/sent — never send twice
    certificate.emailStatus = 'pending';
    certificate.emailError = '';
    return await deliverCertificateEmail({
      certificate,
      user,
      recipientEmail: recipient,
      deliveryType: 'automatic',
    });
  } catch (err) {
    console.error('Automatic certificate email failed:', err.message);
    return null;
  }
}

// Explicit sharing: sends the SAME already-generated PDF to additional
// recipients chosen by the learner. Separate from automatic delivery —
// records deliveryType='share', appends to sharedRecipients history,
// and never touches emailStatus/emailSentAt/emailError. Recipients are
// validated by the controller; this helper only delivers + records.
async function shareCertificateByEmail({ certificate, user, recipients, sendImpl }) {
  const sent = [];
  const failed = [];
  let notConfigured = false;

  for (const recipientEmail of recipients) {
    const outcome = await deliverCertificateEmail({
      certificate,
      user,
      recipientEmail,
      deliveryType: 'share',
      subject: buildShareCertificateEmailSubject(certificate, user),
      message: buildShareCertificateEmailMessage(certificate, user),
      updateCertificateEmailStatus: false,
      sendImpl,
    });

    if (outcome.deliveryStatus === 'sent') {
      sent.push({
        recipientEmail,
        sentAt: outcome.record ? outcome.record.sentAt : new Date(),
      });
    } else {
      failed.push({
        recipientEmail,
        error: outcome.errorDetails || 'Email could not be sent',
      });
      if (outcome.notConfigured) notConfigured = true;
    }

    try {
      await Certificate.updateOne(
        { _id: certificate._id },
        {
          $push: {
            sharedRecipients: {
              email: recipientEmail,
              deliveryStatus: outcome.deliveryStatus,
              sharedAt: outcome.record ? outcome.record.sentAt : new Date(),
              errorDetails: String(outcome.errorDetails || '').slice(0, 500),
            },
          },
        }
      );
    } catch (historyError) {
      console.error('Failed to record certificate share history:', historyError.message);
    }
  }

  try {
    const refreshed = await Certificate.findById(certificate._id).select('sharedRecipients');
    if (refreshed) certificate.sharedRecipients = refreshed.sharedRecipients;
  } catch (_) {
    // History is best-effort; delivery outcomes above are authoritative.
  }

  return { sent, failed, notConfigured };
}

/**
 * Issue (or fetch the existing) certificates for ALL topics in a
 * completed attempt whose exact evaluated percentage is >= 80% (or the configured cutoff).
 * Applies to every quiz type (practice and
 * level-completion alike) — eligibility is purely score-based.
 *
 * Identity is learner + normalized topic + difficulty, enforced by a
 * unique compound index, so repeated/concurrent qualifying attempts
 * return the original certificate instead of creating duplicates.
 *
 * Returns [{ certificate, alreadyEarned }] — empty when no topic in the
 * attempt scores >= the cutoff. Never issues from a provisional attempt
 * (the background written-answer resolver re-checks after finalization).
 * Newly issued certificates are automatically emailed (PDF attached) to
 * the learner via the existing Nodemailer service, with the delivery
 * status recorded on the certificate; already-earned certificates are
 * returned without resending.
 */
async function issueCertificatesForAttempt(user, quiz, attempt) {
  if (!user || !quiz || !attempt) return [];

  // Never issue from a provisional score: written answers still awaiting
  // AI evaluation mean the percentage may change.
  if (attempt.evaluationStatus === 'provisional' || (attempt.pendingCount || 0) > 0) return [];

  const attemptDifficulty = attempt.difficulty || quiz.difficulty || 'easy';

  // Mixed-level attempts: certificates are per difficulty level, so
  // eligibility is evaluated per (topic, question-difficulty) from the
  // stored answers + evaluation marks — a mixed quiz can earn the level
  // its hard questions actually reached, never a "mixed" certificate the
  // schema rightly rejects.
  let preComputedBuckets = null;
  if (attemptDifficulty === 'mixed' && Array.isArray(attempt.answers) && attempt.answers.length > 0) {
    const evalById = new Map(
      (attempt.evaluationResults || []).filter((e) => e && e.questionId).map((e) => [String(e.questionId), e])
    );
    const grouped = new Map();
    for (const ans of attempt.answers) {
      const level = ['easy', 'medium', 'hard'].includes(ans.difficulty) ? ans.difficulty : 'easy';
      const topic = String(ans.topic || '').trim();
      if (!topic) continue;
      const key = `${level}::${topic.toLowerCase()}`;
      if (!grouped.has(key)) {
        grouped.set(key, { topic, difficulty: level, obtainedMarks: 0, evaluatedMaximumMarks: 0, maximumMarks: 0, evaluatedQuestions: 0, correctAnswers: 0, totalQuestions: 0 });
      }
      const bucket = grouped.get(key);
      bucket.totalQuestions += 1;
      const ev = evalById.get(String(ans.questionId));
      const maximum = Number(ev?.maximumMarks) || 0;
      bucket.maximumMarks += maximum;
      if (ev && ev.correctnessStatus !== 'pending') {
        bucket.obtainedMarks += Number(ev.marksObtained) || 0;
        bucket.evaluatedMaximumMarks += maximum;
        bucket.evaluatedQuestions += 1;
        if (ev.correctnessStatus === 'correct') bucket.correctAnswers += 1;
      }
    }
    const mixedBuckets = [...grouped.values()].filter((b) => b.evaluatedMaximumMarks > 0);
    if (mixedBuckets.length > 0) preComputedBuckets = mixedBuckets;
  }

  const difficulty = attemptDifficulty === 'mixed' ? 'easy' : attemptDifficulty;

  // Per-topic buckets from the stored marks-based topic results. Fall
  // back to the overall attempt marks for legacy attempts without
  // topicResults (single-topic certificate from the overall ratio).
  let buckets = preComputedBuckets || (attempt.topicResults || []).filter((t) => t && t.topic);
  if (buckets.length === 0) {
    const fallbackTopic =
      (quiz.topicNames && quiz.topicNames[0]) || (attempt.topicNames && attempt.topicNames[0]) || 'General';
    buckets = [
      {
        topic: fallbackTopic,
        obtainedMarks: attempt.obtainedMarks ?? null,
        evaluatedMaximumMarks: attempt.evaluatedMaximumMarks ?? null,
        maximumMarks: attempt.totalMarks || 0,
        evaluatedQuestions: attempt.totalQuestions || 0,
        correctAnswers: attempt.correctAnswers || 0,
      },
    ];
  }

  const settings = await getCertificateSettings();
  const topicIdByNormalizedTopic = await resolveCertificateTopicIds(quiz, attempt);
  const results = [];

  for (const bucket of buckets) {
    // Per-bucket difficulty (mixed attempts carry easy/medium/hard per
    // topic); everything else uses the attempt-level difficulty.
    const bucketDifficulty =
      normalizeDifficulty(bucket.difficulty) || normalizeDifficulty(difficulty) || difficulty;
    const passPercent = getConfiguredPassPercent(settings, bucketDifficulty);
    const obtainedMarks =
      bucket.obtainedMarks !== undefined && bucket.obtainedMarks !== null
        ? Number(bucket.obtainedMarks)
        : null;
    const maximumMarks =
      bucket.evaluatedMaximumMarks !== undefined && bucket.evaluatedMaximumMarks !== null
        ? Number(bucket.evaluatedMaximumMarks)
        : Number(bucket.maximumMarks || 0);
    if (obtainedMarks === null || !isCertificateEligible(obtainedMarks, maximumMarks, passPercent)) {
      continue;
    }

    const topicName = String(bucket.topic).trim().replace(/\s+/g, ' ');
    const normalizedTopic = normalizeTopic(topicName);
    if (!normalizedTopic) continue;

    const topicId = topicIdByNormalizedTopic.get(normalizedTopic) || null;
    const identityQueries = [{ userId: user._id, normalizedTopic, difficulty: bucketDifficulty }];
    if (topicId) {
      identityQueries.push({ userId: user._id, topicId, difficulty: bucketDifficulty });
    }
    const identity = { $or: identityQueries };
    const existing = await Certificate.findOne(identity);
    if (existing) {
      results.push({ certificate: existing, alreadyEarned: true });
      continue;
    }

    const certificateId = makeCertificateId();
    const certificate = new Certificate({
      userId: user._id,
      certificateId,
      verificationCode: certificateId,
      difficulty: bucketDifficulty,
      level: bucketDifficulty,
      topicName,
      normalizedTopic,
      subjectId: quiz.subjectId || attempt.subjectId || null,
      topicId,
      quizId: quiz._id,
      quizTitleSnapshot: (quiz.title || topicName || 'ARETE Quiz').trim().slice(0, 200),
      assessmentId: attempt._id,
      score: exactPercentage(obtainedMarks, maximumMarks),
      totalQuestions: bucket.evaluatedQuestions ?? bucket.totalQuestions ?? 0,
      correctAnswers: bucket.correctAnswers ?? 0,
      learnerNameSnapshot: user.name || '',
      learnerEmailSnapshot: user.email || '',
      emailStatus: 'not_sent',
      status: 'active',
    });

    // Render the PDF first; only persist the record once the file exists.
    const filePath = await generateCertificatePdf(certificate, user, settings);
    certificate.pdfStorageReference = path.relative(path.join(__dirname, '..'), filePath);

    try {
      await certificate.save();
      // Automatic email (existing Nodemailer service): sent once at
      // issuance and its outcome recorded on the certificate. Failures
      // here never undo the saved certificate/result.
      await attemptAutomaticCertificateEmail(certificate, user);
      results.push({ certificate, alreadyEarned: false });
    } catch (err) {
      // Lost a race with a concurrent issuance: the unique compound
      // index kept us consistent — return the winner, never a duplicate.
      if (err.code === 11000) {
        try { fs.unlinkSync(filePath); } catch (e) { /* already gone */ }
        const winner = await Certificate.findOne(identity);
        if (winner) results.push({ certificate: winner, alreadyEarned: true });
        continue;
      }
      throw err;
    }
  }

  return results;
}

/**
 * Backwards-compatible single-certificate wrapper: returns the first
 * issued/existing certificate for the attempt, or null when no topic
 * in the attempt scores >= the configured cutoff.
 */
async function issueCertificateForAttempt(user, quiz, attempt) {
  const results = await issueCertificatesForAttempt(user, quiz, attempt);
  return results.length ? results[0].certificate : null;
}

/**
 * Safe, idempotent index migration. Never deletes certificates: it only
 * backfills the NEW topicId field where unambiguous, verifies that no
 * duplicate keys exist, and then creates the unique indexes. If legacy
 * duplicates are ever found, the index is skipped with a warning instead
 * of destroying historical records.
 */
async function ensureCertificateIndexes() {
  // Backfill canonical identity fields on existing rows first.
  await Certificate.updateMany({}, [
    { $set: { difficulty: { $ifNull: ['$difficulty', '$level'] } } },
    { $set: { level: { $ifNull: ['$level', '$difficulty'] } } },
    { $set: { verificationCode: { $ifNull: ['$verificationCode', '$certificateId'] } } },
    {
      $set: {
        normalizedTopic: {
          $ifNull: [
            '$normalizedTopic',
            {
              $let: {
                vars: { name: { $trim: { input: { $ifNull: ['$topicName', ''] } } } },
                in: { $toLower: { $replaceAll: { input: '$$name', find: '  ', replacement: ' ' } } },
              },
            },
          ],
        },
      },
    },
  ]);

  // Backfill topicId only from an unambiguous catalog topic on the source
  // quiz. Existing values are never overwritten and conflicts are skipped.
  const legacy = await Certificate.find({ topicId: { $in: [null, undefined] } })
    .select('quizId normalizedTopic difficulty subjectId userId')
    .lean();
  const quizIds = [...new Set(legacy.map((c) => String(c.quizId || '')).filter(Boolean))];
  const quizzes = quizIds.length
    ? await Quiz.find({ _id: { $in: quizIds } }).select('topicIds subjectId').lean()
    : [];
  const quizById = new Map(quizzes.map((q) => [String(q._id), q]));
  const topicIds = [
    ...new Set(quizzes.flatMap((q) => (q.topicIds || []).map(String))),
  ];
  const topics = topicIds.length
    ? await Topic.find({ _id: { $in: topicIds } }).select('name subjectId').lean()
    : [];
  const topicIdByName = new Map();
  for (const topic of topics) {
    const key = normalizeTopic(topic.name);
    if (key && !topicIdByName.has(key)) topicIdByName.set(key, topic._id);
  }

  for (const cert of legacy) {
    if (!cert.normalizedTopic) continue;
    const quiz = quizById.get(String(cert.quizId || ''));
    const candidateIds = (quiz?.topicIds || [])
      .map(String)
      .filter((id) => {
        const topic = topics.find((t) => String(t._id) === id);
        return topic && normalizeTopic(topic.name) === cert.normalizedTopic;
      });
    const preferred = candidateIds.filter((id) => {
      const topic = topics.find((t) => String(t._id) === id);
      return cert.subjectId && topic && String(topic.subjectId) === String(cert.subjectId);
    });
    const chosen = (preferred.length === 1 ? preferred : candidateIds)[0];
    if (!chosen) continue;
    const conflict = await Certificate.findOne({
      userId: cert.userId,
      topicId: chosen,
      difficulty: cert.difficulty,
      _id: { $ne: cert._id },
    }).select('_id');
    if (conflict) continue;
    await Certificate.collection.updateOne({ _id: cert._id }, { $set: { topicId: chosen } });
  }

  const duplicateGroups = async (match, groupKey) =>
    Certificate.collection
      .aggregate([
        { $match: match },
        {
          $group: {
            _id: groupKey,
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
        { $limit: 1 },
      ])
      .toArray();

  const nameDuplicates = await duplicateGroups(
    { normalizedTopic: { $exists: true, $ne: '' }, difficulty: { $exists: true } },
    { userId: '$userId', normalizedTopic: '$normalizedTopic', difficulty: '$difficulty' }
  );
  if (nameDuplicates.length === 0) {
    await Certificate.collection.createIndex(
      { userId: 1, normalizedTopic: 1, difficulty: 1 },
      { unique: true, name: 'userId_1_normalizedTopic_1_difficulty_1' }
    );
  } else {
    console.warn('Certificate index skipped: legacy duplicate user/topic/difficulty records found');
  }

  const topicIdDuplicates = await duplicateGroups(
    { topicId: { $exists: true, $ne: null } },
    { userId: '$userId', topicId: '$topicId', difficulty: '$difficulty' }
  );
  if (topicIdDuplicates.length === 0) {
    await Certificate.collection.createIndex(
      { userId: 1, topicId: 1, difficulty: 1 },
      {
        unique: true,
        name: 'userId_1_topicId_1_difficulty_1',
        partialFilterExpression: { topicId: { $type: 'objectId' } },
      }
    );
  } else {
    console.warn('Certificate topicId index skipped: duplicate user/topicId/difficulty records found');
  }

  // Old one-per-level index would wrongly block a second topic at the same
  // level. Dropping an INDEX never removes certificate data.
  const indexes = await Certificate.collection.indexes();
  const stale = indexes.find(
    (i) => Object.keys(i.key || {}).join(',') === 'userId,level' && Object.keys(i.key || {}).length === 2
  );
  if (stale) await Certificate.collection.dropIndex(stale.name);
}

module.exports = {
  LEVELS,
  CERTIFICATES_DIR,
  CERTIFICATE_PASS_PERCENT,
  getConfiguredPassPercent,
  getCertificateSettings,
  requiredPercentForLevel,
  verificationUrl,
  generateCertificatePdf,
  certificatePdfFileName,
  normalizeTopic,
  isCertificateEligible,
  CERTIFICATE_EMAIL_SUBJECT,
  buildCertificateEmailMessage,
  buildShareCertificateEmailSubject,
  buildShareCertificateEmailMessage,
  deliverCertificateEmail,
  attemptAutomaticCertificateEmail,
  shareCertificateByEmail,
  exactPercentage,
  formatScore,
  resolveCertificateTopicIds,
  ensureCertificateIndexes,
  issueCertificatesForAttempt,
  issueCertificateForAttempt,
};
