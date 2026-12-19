const nodemailer = require('nodemailer');

// SMTP configuration is read from environment variables only — never
// hardcoded here and never exposed to the frontend. Both the standard
// SMTP_* names and the historical EMAIL_* names are accepted:
//   SMTP_HOST / EMAIL_HOST, SMTP_PORT / EMAIL_PORT,
//   SMTP_USER / EMAIL_USER, SMTP_PASS / EMAIL_PASSWORD / EMAIL_PASS,
//   SMTP_FROM / EMAIL_FROM  (falls back to the account user)
const DEMO_USER_PLACEHOLDER = 'your_email@gmail.com';

function resolveSmtpConfig() {
  return {
    host: String(process.env.SMTP_HOST || process.env.EMAIL_HOST || '').trim(),
    port: parseInt(process.env.SMTP_PORT || process.env.EMAIL_PORT, 10) || 587,
    user: String(process.env.SMTP_USER || process.env.EMAIL_USER || '').trim(),
    pass: process.env.SMTP_PASS || process.env.EMAIL_PASSWORD || process.env.EMAIL_PASS || '',
    from: String(process.env.SMTP_FROM || process.env.EMAIL_FROM || '').trim(),
    service: String(process.env.SMTP_SERVICE || process.env.EMAIL_SERVICE || '').trim(),
  };
}

const isEmailConfigured = () => {
  const { user } = resolveSmtpConfig();
  return Boolean(user && user !== DEMO_USER_PLACEHOLDER);
};

const sendEmail = async ({ email, subject, message, attachments }) => {
  // Development demo mode: without real SMTP credentials, log the email
  // instead of sending it. Never do this in production — and never log
  // message bodies (which may contain OTPs) there. Callers check the
  // returned `demo` flag and must NOT report delivery as successful.
  if (!isEmailConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'Email service is not configured. Set SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS (or EMAIL_HOST/EMAIL_PORT/EMAIL_USER/EMAIL_PASSWORD) in the server environment.'
      );
    }
    console.log('[EMAIL NOT CONFIGURED] Would send email:');
    console.log('To:', email);
    console.log('Subject:', subject);
    console.log('Message:', message);
    return { success: true, demo: true, messageId: 'demo-email-id' };
  }

  const config = resolveSmtpConfig();
  const auth = { user: config.user, pass: config.pass };

  // Prefer an explicit SMTP host when configured; fall back to a named
  // provider service (e.g. gmail) for backwards compatibility.
  // Explicit timeouts make unreachable/misconfigured SMTP fail in seconds
  // instead of hanging for minutes.
  const timeouts = {
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  };
  const transporter = config.host
    ? nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        auth,
        ...timeouts,
      })
    : nodemailer.createTransport({
        service: config.service || 'gmail',
        auth,
        ...timeouts,
      });

  const mailOptions = {
    from: `"ARETE" <${config.from || config.user}>`,
    to: email,
    subject,
    html: message,
    ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
  };

  const info = await transporter.sendMail(mailOptions);
  console.log('Email sent: %s', info.messageId);
  return info;
};

sendEmail.isEmailConfigured = isEmailConfigured;

module.exports = sendEmail;
