// Test environment setup. This file runs before any test file requires the
// application, so these values are already present when dotenv loads .env
// (dotenv never overwrites existing variables).
process.env.NODE_ENV = 'test';
// Isolated test database - never the development/production database.
process.env.MONGO_URI = 'mongodb://localhost:27017/arete_test';
process.env.JWT_SECRET = 'arete-test-secret';
process.env.JWT_EXPIRE = '1d';
process.env.JWT_COOKIE_EXPIRE = '7';
// Force the AI provider to be unconfigured (no real key, no network calls).
// Tests stub aiService.generateQuiz / evaluateWrittenAnswers with
// deterministic fake-AI responses; there is no demo-question fallback.
// Provider-specific env vars are cleared too, because aiService also
// accepts OPENROUTER_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY as fallbacks.
process.env.AI_API_KEY = '';
delete process.env.OPENROUTER_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
// Placeholder email user puts utils/email.js into demo (log-only) mode,
// so password-reset emails do not require real SMTP credentials.
process.env.EMAIL_USER = 'your_email@gmail.com';
// Keep generated certificate PDFs inside an isolated test folder.
process.env.CERTIFICATE_DIR = require('path').join(__dirname, '..', 'uploads', 'certificates-test');
