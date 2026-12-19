const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// Load backend/.env explicitly, BEFORE requiring any module that reads
// environment variables (aiService captures config at construction).
// The default cwd-relative lookup silently misses backend/.env when the
// server is started from the repo root (`node backend/server.js`), which
// surfaces as "AI provider is not configured" despite a valid .env.
const envPath = path.join(__dirname, '.env');
dotenv.config({ path: envPath });

// Validate AI configuration at startup. Logs provider/model/base URL and
// WHICH settings are missing — never the API key value itself.
const aiService = require('./services/aiService');
const aiStatus = aiService.getConfigStatus();
if (aiStatus.configured) {
  console.log(
    `AI provider configured: provider=${aiStatus.provider} model=${aiStatus.model} baseUrl=${aiStatus.baseUrl}`
  );
} else {
  console.warn(
    `AI provider NOT configured (missing/invalid: ${aiStatus.missing.join(', ')}). ` +
      `Quiz generation will return 503 until the AI key below is fixed and the backend is restarted. ` +
      `expectedFile=${envPath} ` +
      `AI_API_KEY length=${aiStatus.keyInfo.length} placeholder=${aiStatus.keyInfo.isPlaceholder} ` +
      `provider=${aiStatus.provider} model=${aiStatus.model} baseUrl=${aiStatus.baseUrl}`
  );
}

// --- First-run key setup (developer convenience, interactive terminals only) ---
// Editing .env in an editor is the most common failure point (unsaved tab,
// wrong file copy). So when the server is started interactively with
// `npm run dev` and no valid AI key is configured, prompt for the key right
// in this terminal (masked input), apply it immediately, and persist it to
// backend/.env so future starts need no prompt. Skipped entirely in tests,
// CI, and non-interactive shells; set ARETE_NO_KEY_PROMPT=1 to disable.
function promptMasked(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    let buffer = '';
    let done = false;
    const cleanup = () => {
      try {
        process.stdin.setRawMode(false);
      } catch (_) {
        /* non-TTY stdin */
      }
      process.stdin.removeListener('data', onData);
      process.stdin.pause();
    };
    const finish = () => {
      if (done) return;
      done = true;
      cleanup();
      process.stdout.write('\n');
      resolve(buffer);
    };
    const onData = (chunk) => {
      const text = chunk.toString('utf8');
      const newlineIndex = text.search(/[\r\n]/);
      const part = newlineIndex >= 0 ? text.slice(0, newlineIndex) : text;
      for (const ch of part) {
        if (ch === '\x03') {
          cleanup();
          process.stdout.write('\n');
          process.exit(130);
        } else if (ch === '\x7f' || ch === '\b') {
          if (buffer.length) {
            buffer = buffer.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else if (ch >= ' ') {
          buffer += ch;
          process.stdout.write('*');
        }
      }
      if (newlineIndex >= 0) finish();
    };
    try {
      process.stdin.setRawMode(true);
    } catch (_) {
      /* ignore */
    }
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

function persistApiKeyToEnvFile(key) {
  try {
    const content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const line = `AI_API_KEY=${key}`;
    const updated = /^AI_API_KEY=.*$/m.test(content)
      ? content.replace(/^AI_API_KEY=.*$/m, line)
      : `${content === '' || content.endsWith('\n') ? '' : '\n'}${line}\n`;
    fs.writeFileSync(envPath, updated);
    return true;
  } catch (err) {
    console.warn(`Could not write AI key to ${envPath}: ${err.message}`);
    return false;
  }
}

async function ensureApiKeyForDev() {
  if (process.env.NODE_ENV === 'test' || process.env.CI || process.env.ARETE_NO_KEY_PROMPT === '1') return;
  if (aiService.isConfigured()) return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;

  console.log('\nNo valid AI API key found yet — quiz generation is disabled until one is provided.');
  console.log('Create a free key at https://openrouter.ai/keys (Create Key), copy it, then paste it below.');
  console.log('Press Enter on an empty line to skip (server still starts; generation stays disabled).');
  const entered = await promptMasked('Paste your OpenRouter API key: ');
  let key = entered.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/^Bearer\s+/i, '').replace(/\s+/g, '');

  if (!key) {
    console.log('No key entered — continuing without AI. Quiz generation will return 503.');
    return;
  }
  if (/your[_-].*here|placeholder|changeme/i.test(key)) {
    console.log('That looks like the placeholder text, not a real key. Continuing without AI.');
    return;
  }

  process.env.AI_API_KEY = key;
  aiService.apiKey = key;
  const saved = persistApiKeyToEnvFile(key);
  if (aiService.isConfigured()) {
    console.log(
      saved
        ? `AI key saved to ${envPath} (length=${key.length}). AI provider is now configured — quiz generation will work, and future starts need no prompt.`
        : `AI key accepted for this session (length=${key.length}); could not write ${envPath}, so you will be asked again next start.`
    );
  } else {
    console.log('Entered key still does not look valid. Continuing without AI.');
  }
}

const connectDB = require('./config/db');
const errorHandler = require('./middleware/error');
const authRoutes = require('./routes/auth');
const subjectRoutes = require('./routes/subjects');
const topicRoutes = require('./routes/topics');
const quizRoutes = require('./routes/quizzes');
const documentRoutes = require('./routes/documents');
const performanceRoutes = require('./routes/performance');
const dashboardRoutes = require('./routes/dashboard');
const recommendationRoutes = require('./routes/recommendations');
const resourceRoutes = require('./routes/resources');
const historyRoutes = require('./routes/history');
const chatRoutes = require('./routes/chat');
const adminRoutes = require('./routes/admin');
const contactRoutes = require('./routes/contact');
const aiRoutes = require('./routes/ai');
const certificateRoutes = require('./routes/certificates');

const app = express();

// Connect to MongoDB
connectDB();

// Trust proxy (for rate limiting behind reverse proxy)
app.set('trust proxy', 1);

// Rate limiting (bounds configurable via env; effectively disabled in tests
// so the automated suite is not throttled)
const isTestEnv = process.env.NODE_ENV === 'test';
const rateLimitWindowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000;

const limiter = rateLimit({
  windowMs: rateLimitWindowMs,
  // Demo/classroom-safe default: 1000 WRITE requests per window per IP.
  // The previous default of 100 counted EVERY request (page loads fire
  // many GETs), so normal use exhausted it within minutes and the whole
  // API returned 429 — permanent fix below via `skip`.
  max: isTestEnv ? 1000000 : parseInt(process.env.RATE_LIMIT_MAX, 10) || 1000,
  message: { success: false, error: 'Too many requests from this IP, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  // Health checks and read-only GETs are never throttled: they are cheap,
  // authenticated (for protected data), and the dashboard/subjects/topics
  // pages depend on bursts of them. Abuse protection targets writes
  // (AI generation, submissions, mutations), which still count.
  skip: (req) => req.path === '/api/health' || req.method === 'GET',
});

const authLimiter = rateLimit({
  windowMs: rateLimitWindowMs,
  max: isTestEnv ? 1000000 : parseInt(process.env.AUTH_RATE_LIMIT_MAX, 10) || 20,
  message: { success: false, error: 'Too many authentication attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Security middleware
app.use(helmet());
app.use(compression());
app.use(cookieParser());
app.use(mongoSanitize());

// CORS configuration — MUST be registered before the rate limiter.
// Previously the limiter ran first, so when it tripped its 429 response
// carried no Access-Control-Allow-Origin header; the browser blocked the
// response entirely and the frontend reported a fake "Cannot reach the
// server" network error instead of the real 429. With CORS first, even
// limited/error responses carry CORS headers and remain readable.
const allowedOrigins = [
  process.env.CLIENT_URL || 'http://localhost:5173',
  'http://localhost:5173',
  'http://localhost:3000',
  // Same dev servers via 127.0.0.1 are a different Origin to the browser;
  // without these entries every API call is CORS-blocked (frontend shows
  // only a generic "cannot connect" style failure).
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    const err = new Error('Not allowed by CORS');
    err.statusCode = 403;
    callback(err);
  },
  credentials: true,
}));

// Rate limiting (after CORS — see note above; health/GETs skipped inside)
app.use(limiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check: reports backend liveness AND database connectivity
// (and AI configuration presence — never secrets). Lets the frontend and
// operators distinguish "backend down" from "backend up, DB/AI problem".
app.get('/api/health', async (req, res) => {
  let database = 'unknown';
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState === 1) {
      // Lightweight ping: proves the connection actually answers, not
      // merely that a socket once opened.
      await mongoose.connection.db.admin().ping();
      database = 'connected';
    } else {
      database = 'disconnected';
    }
  } catch (_) {
    database = 'disconnected';
  }

  const payload = {
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'ARETE Backend',
    database,
    aiConfigured: aiService.isConfigured(),
  };
  // 200 when the process is alive; degraded (still 200 so probes do not
  // flap) but honestly labelled so callers can see DB/AI detail.
  res.json(payload);
});

// Routes
// Profile photos only. Uploaded documents and certificate PDFs stored in
// the parent uploads folder are deliberately NOT served statically.
const { AVATARS_DIR } = require('./middleware/upload');
app.use('/uploads/avatars', express.static(AVATARS_DIR, {
  maxAge: '7d',
  // Avatars are public profile images meant to be embedded everywhere.
  // - Access-Control-Allow-Origin lets the frontend photo editor load the
  //   current photo into a canvas (CORS mode) without tainting it.
  // - Cross-Origin-Resource-Policy overrides Helmet's default
  //   "same-origin", which otherwise BLOCKS plain <img> avatar loads
  //   whenever the frontend origin differs from the API origin
  //   (e.g. Vite dev server :5173 vs API :5000) with
  //   ERR_BLOCKED_BY_RESPONSE.NotSameOrigin.
  setHeaders: (res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  },
}));

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/topics', topicRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/performance', performanceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/recommendations', recommendationRoutes);
app.use('/api/resources', resourceRoutes);
app.use('/api/learning/history', historyRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/certificates', certificateRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Route not found' });
});

// Global error handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

let server = null;

if (require.main === module) {
  (async () => {
    // Interactive first-run key prompt (no-op in tests/CI/non-TTY).
    await ensureApiKeyForDev();
    server = app.listen(PORT, () => {
      console.log(`ARETE Backend running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
    });
  })().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error(`Unhandled Rejection: ${err.message}`);
  if (server) {
    server.close(() => process.exit(1));
  }
});

// Graceful shutdown on termination signals
const gracefulShutdown = (signal) => {
  console.log(`${signal} received. Shutting down gracefully...`);
  if (server) {
    server.close(() => process.exit(0));
  } else {
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = app;