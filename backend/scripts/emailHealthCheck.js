const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const nodemailer = require('nodemailer');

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

(async () => {
  const cfg = resolveSmtpConfig();
  const configured = Boolean(cfg.user && cfg.user !== 'your_email@gmail.com');
  const report = {
    configured,
    provider: cfg.host ? 'smtp' : (cfg.service || 'gmail-service-fallback'),
    hostConfigured: Boolean(cfg.host),
    port: cfg.port,
    secure: cfg.port === 465,
    userConfigured: Boolean(cfg.user),
    passConfigured: Boolean(cfg.pass),
    fromConfigured: Boolean(cfg.from),
    serviceConfigured: Boolean(cfg.service),
  };
  if (!configured) {
    console.log(JSON.stringify({ ok: false, reason: 'not_configured', ...report }, null, 2));
    process.exit(0);
  }
  const auth = { user: cfg.user, pass: cfg.pass };
  const timeouts = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };
  const transporter = cfg.host
    ? nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: cfg.port === 465, auth, ...timeouts })
    : nodemailer.createTransport({ service: cfg.service || 'gmail', auth, ...timeouts });
  try {
    await transporter.verify();
    console.log(JSON.stringify({ ok: true, verified: true, ...report }, null, 2));
  } catch (err) {
    const msg = String(err && err.message || err);
    const code = err && err.code;
    let category = 'unknown';
    if (code === 'EAUTH' || /auth|invalid login|535|534/.test(msg.toLowerCase())) category = 'auth_failed';
    else if (code === 'ESOCKET' || code === 'ECONNECTION' || code === 'ETIMEDOUT' || /timeout|connect|ENOTFOUND|ECONNREFUSED/i.test(msg)) category = 'connectivity_failed';
    else if (/certificate|self signed/i.test(msg)) category = 'tls_error';
    console.log(JSON.stringify({ ok: false, verified: false, category, code: code || null, message: msg.slice(0, 300), ...report }, null, 2));
    process.exitCode = 1;
  }
})();
