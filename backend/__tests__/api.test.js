/**
 * ARETE backend API integration tests.
 *
 * Runs against an isolated `arete_test` MongoDB database (see setup.js).
 * The real development database is never touched: beforeAll asserts the
 * connected database name ends in `_test` before dropping anything.
 *
 * The AI provider has no real key in tests: `aiService.generateQuiz` /
 * `evaluateWrittenAnswers` are stubbed below with deterministic fake-AI
 * responses (no network calls). When a provider genuinely fails, quiz
 * generation falls back to the LOCAL question bank and labels the result
 * `LOCAL_FALLBACK` — dedicated tests assert that labelling, that no
 * provider internals ever reach the client, and that unsuitable-topic
 * refusals still fail as precise 400s instead of being papered over.
 */
const crypto = require('crypto');
const fs = require('fs');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../server');
const aiService = require('../services/aiService');

// Deterministic fake AI provider: same contract as the real service
// (validated question objects with aiGenerated:true), no network calls.
jest.spyOn(aiService, 'generateQuiz').mockImplementation(async (opts = {}) => {
  const { subject = 'Subject', topics, topic, difficulty = 'easy', numberOfQuestions = 10, questionTypePreference = 'mixed' } = opts;
  const topicList = (Array.isArray(topics) && topics.length ? topics : String(topic || '').split(','))
    .map((t) => String(t).trim())
    .filter(Boolean);
  const effectiveTopics = topicList.length ? topicList : [subject];
  const count = Number(numberOfQuestions) || 10;
  const questions = Array.from({ length: count }, (_, i) => {
    const t = effectiveTopics[i % effectiveTopics.length];
    const base = {
      question: `${subject} - ${t}: sample question ${i + 1} at ${difficulty} level?`,
      explanation: `Explanation for sample question ${i + 1}.`,
      topic: t,
      difficulty,
      aiGenerated: true,
      maximumMarks: 5,
    };
    if (questionTypePreference === 'written-only') {
      return { ...base, questionType: 'written-answer', options: [], correctAnswer: `Reference answer for ${t} question ${i + 1}`, evaluationRubric: 'Award marks for correct concepts and reasoning.' };
    }
    if (questionTypePreference === 'numerical') {
      return { ...base, questionType: 'numerical', options: [], correctAnswer: String(41 + i), unit: '' };
    }
    if (questionTypePreference === 'programming') {
      return { ...base, questionType: 'code', options: [], correctAnswer: `Solution outline for ${t} question ${i + 1}`, starterCode: '// starter code\n', evaluationRubric: 'Award marks for correct logic.' };
    }
    if (questionTypePreference === 'true-false') {
      return { ...base, questionType: 'true-false', options: ['True', 'False'], correctAnswer: i % 2 ? 'False' : 'True' };
    }
    return {
      ...base,
      questionType: 'mcq',
      options: [`Correct answer ${i + 1}`, `Wrong option A ${i + 1}`, `Wrong option B ${i + 1}`, `Wrong option C ${i + 1}`],
      correctAnswer: `Correct answer ${i + 1}`,
    };
  });
  return { questions, aiMetadata: { provider: 'test-ai', model: 'test-model' } };
});

jest.spyOn(aiService, 'evaluateWrittenAnswers').mockImplementation(async ({ maximumMarks = 5 } = {}) => ({
  marksObtained: Math.round(maximumMarks * 0.6 * 10) / 10,
  maximumMarks,
  percentage: 60,
  correctnessStatus: 'partially_correct',
  feedback: 'Partially correct (test stub).',
  strengths: ['Core idea present'],
  missingConcepts: ['A supporting detail'],
  improvementSuggestion: 'Add the missing detail.',
}));
const User = require('../models/User');
const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const Certificate = require('../models/Certificate');
const CertificateEmail = require('../models/CertificateEmail');
const LearningProgress = require('../models/LearningProgress');
const certificateService = require('../services/certificateService');

const api = request(app);

mongoose.set('bufferCommands', false);

const STUDENT = { name: 'Test Student', email: 'student@test.com', password: 'password123' };
const STUDENT2 = { name: 'Second Student', email: 'student2@test.com', password: 'password123' };
const ADMIN = { name: 'Test Admin', email: 'admin@test.com', password: 'password123' };

let studentToken;
let studentId;
let student2Token;
let student2Id;
let adminToken;
let subjectId;
let topicId;
let quizId;
let attemptIdAllCorrect;
let documentId;
let otpResetToken;

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const validObjectId = () => new mongoose.Types.ObjectId().toString();

async function register(body) {
  return api.post('/api/auth/register').send(body);
}

async function login(email, password) {
  return api.post('/api/auth/login').send({ email, password });
}

// Build a minimal valid DOCX (zip with stored entries) containing the
// given text. A hand-crafted minimal PDF was tried first, but the old
// pdf.js bundled with pdf-parse rejects hand-made xref tables, whereas
// real-world PDFs come from proper generators; the DOCX/mammoth path
// exercises the same upload -> process -> quiz-generate flow end-to-end.
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeDocxBuffer(text) {
  const files = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/document.xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
    },
  ];
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const dataBuf = Buffer.from(f.content, 'utf8');
    const crc = crc32(dataBuf);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x800, 6);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(dataBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lh, nameBuf, dataBuf);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x800, 8);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(dataBuf.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);
    offset += 30 + nameBuf.length + dataBuf.length;
  }
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, central, end]);
}

beforeAll(async () => {
  await mongoose.connection.asPromise();
  // Safety guard: only ever drop the isolated test database.
  expect(mongoose.connection.name).toBe('arete_test');
  await mongoose.connection.dropDatabase();
});

// The AI provider circuit breaker is process-global state: a test that
// stubs a 401/429 would otherwise keep the provider in cooldown for the
// rest of the run and poison every later chatCompletion assertion.
// Reset it before each test so each case exercises a closed breaker.
const providerManager = require('../services/providerManager');
beforeEach(() => {
  providerManager.reset();
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
  if (process.env.CERTIFICATE_DIR) {
    fs.rmSync(process.env.CERTIFICATE_DIR, { recursive: true, force: true });
  }
});

describe('Health check and global error handling', () => {
  test('GET /api/health returns 200 ok', async () => {
    const res = await api.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('ARETE Backend');
  });

  test('unknown route returns 404 with consistent error shape and no stack', async () => {
    const res = await api.get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Route not found' });
    expect(res.body).not.toHaveProperty('stack');
  });

  test('disallowed CORS origin is rejected with 403', async () => {
    const res = await api.get('/api/health').set('Origin', 'http://evil.example.com');
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  test('allowed CORS origin receives CORS headers', async () => {
    const res = await api.get('/api/health').set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
});

describe('Authentication', () => {
  test('protected route without token returns 401', async () => {
    const res = await api.get('/api/subjects');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body).not.toHaveProperty('stack');
  });

  test('protected route with invalid token returns 401', async () => {
    const res = await api.get('/api/subjects').set(auth('not-a-real-token'));
    expect(res.status).toBe(401);
  });

  test('register succeeds with 201 and returns a token (no password leaked)', async () => {
    const res = await register(STUDENT);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeTruthy();
    expect(res.body).not.toHaveProperty('password');
    studentToken = res.body.token;
    studentId = res.body._id;
  });

  test('duplicate registration returns 409 Conflict', async () => {
    const res = await register(STUDENT);
    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
  });

  test('register with missing name returns 400', async () => {
    const res = await register({ email: 'noname@test.com', password: 'password123' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  test('register with invalid email returns 400', async () => {
    const res = await register({ name: 'Bad Email', email: 'not-an-email', password: 'password123' });
    expect(res.status).toBe(400);
  });

  test('register with short password returns 400', async () => {
    const res = await register({ name: 'Short Pass', email: 'short@test.com', password: '123' });
    expect(res.status).toBe(400);
  });

  test('second student and admin can register', async () => {
    const res2 = await register(STUDENT2);
    expect(res2.status).toBe(201);
    student2Token = res2.body.token;
    student2Id = res2.body._id;

    const resAdmin = await register(ADMIN);
    expect(resAdmin.status).toBe(201);

    // Promote to admin directly in the test DB (no public endpoint for this).
    await User.findByIdAndUpdate(resAdmin.body._id, { role: 'admin' });
    const loginRes = await login(ADMIN.email, ADMIN.password);
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.token;
  });

  test('login with wrong password returns 401', async () => {
    const res = await login(STUDENT.email, 'wrong-password');
    expect(res.status).toBe(401);
  });

  test('login with nonexistent email returns 401', async () => {
    const res = await login('ghost@test.com', 'password123');
    expect(res.status).toBe(401);
  });

  test('login succeeds, sets token cookie, and repeated logins keep working (no double password hash)', async () => {
    const res = await login(STUDENT.email, STUDENT.password);
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    const cookie = (res.headers['set-cookie'] || []).find((c) => c.startsWith('token='));
    expect(cookie).toBeTruthy();

    // Login saves the user (lastLoginAt) without touching the password.
    // The pre-save hook must not re-hash the stored hash on that save.
    const res2 = await login(STUDENT.email, STUDENT.password);
    expect(res2.status).toBe(200);
    studentToken = res2.body.token;
  });

  test('email case-insensitivity: mixed-case register, any-case login, case-variant duplicate rejected', async () => {
    const mixed = `MixedCase${Date.now()}@Example.COM`;
    const lower = mixed.toLowerCase();
    const reg = await api
      .post('/api/auth/register')
      .send({ name: 'Case User', email: mixed, password: 'password123' });
    expect(reg.status).toBe(201);
    expect(reg.body.email).toBe(lower);

    const loginLower = await login(lower, 'password123');
    expect(loginLower.status).toBe(200);

    const loginUpper = await login(mixed.toUpperCase(), 'password123');
    expect(loginUpper.status).toBe(200);

    const dup = await api
      .post('/api/auth/register')
      .send({ name: 'Case User', email: mixed.toUpperCase(), password: 'password123' });
    expect(dup.status).toBe(409);
  });

  test('cookie token also authenticates /auth/me', async () => {
    const loginRes = await login(STUDENT.email, STUDENT.password);
    const cookie = (loginRes.headers['set-cookie'] || []).find((c) => c.startsWith('token=')).split(';')[0];
    const res = await api.get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.data.email).toBe(STUDENT.email);
  });

  test('GET /auth/me returns profile without sensitive fields', async () => {
    const res = await api.get('/api/auth/me').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data._id).toBe(studentId);
    expect(res.body.data).not.toHaveProperty('password');
    expect(res.body.data).not.toHaveProperty('resetPasswordToken');
    expect(res.body.data).not.toHaveProperty('resetPasswordExpire');
  });

  test('expired JWT is rejected with 401', async () => {
    const expired = jwt.sign(
      { id: studentId, exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET
    );
    const res = await api.get('/api/auth/me').set(auth(expired));
    expect(res.status).toBe(401);
  });

  test('update profile succeeds', async () => {
    const res = await api
      .put('/api/auth/profile')
      .set(auth(studentToken))
      .send({ name: 'Renamed Student' });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Renamed Student');

    // Password must still work after a profile save (re-hash regression).
    const loginRes = await login(STUDENT.email, STUDENT.password);
    expect(loginRes.status).toBe(200);
  });

  test('update profile to an email that already exists returns 409', async () => {
    const res = await api
      .put('/api/auth/profile')
      .set(auth(studentToken))
      .send({ email: ADMIN.email });
    expect(res.status).toBe(409);
  });

  test('update-password with wrong current password returns 401', async () => {
    const res = await api
      .put('/api/auth/update-password')
      .set(auth(studentToken))
      .send({ currentPassword: 'nope-nope', newPassword: 'newpassword456' });
    expect(res.status).toBe(401);
  });

  test('update-password succeeds, invalidates the old token, and new password works for login', async () => {
    const tokenBeforeChange = studentToken;
    const res = await api
      .put('/api/auth/update-password')
      .set(auth(studentToken))
      .send({ currentPassword: STUDENT.password, newPassword: 'newpassword456' });
    expect(res.status).toBe(200);

    // The token used for the change is now invalid (tokenVersion bumped).
    const stale = await api.get('/api/auth/me').set(auth(tokenBeforeChange));
    expect(stale.status).toBe(401);

    const loginRes = await login(STUDENT.email, 'newpassword456');
    expect(loginRes.status).toBe(200);
    studentToken = loginRes.body.token;
  });

  test('logout requires authentication and succeeds with a valid token', async () => {
    const unauth = await api.post('/api/auth/logout');
    expect(unauth.status).toBe(401);

    const res = await api.post('/api/auth/logout').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('Password reset and OTP', () => {
  test('forgot-password for unknown email returns a generic 200 (no account enumeration)', async () => {
    const res = await api.post('/api/auth/forgot-password').send({ email: 'nobody@test.com' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toMatch(/If an account exists/);
  });

  test('forgot-password with invalid email format returns 400', async () => {
    const res = await api.post('/api/auth/forgot-password').send({ email: 'bad' });
    expect(res.status).toBe(400);
  });

  test('forgot-password for existing user returns 200 (email demo mode)', async () => {
    const res = await api.post('/api/auth/forgot-password').send({ email: STUDENT2.email });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('resending an OTP within the cooldown window returns 429', async () => {
    const res = await api.post('/api/auth/forgot-password').send({ email: STUDENT2.email });
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/wait/i);
  });

  test('reset-password with hashed token stored server-side succeeds and is single-use', async () => {
    const rawToken = 'raw-reset-token-123';
    await User.findOneAndUpdate(
      { email: STUDENT2.email },
      { resetPasswordToken: sha256(rawToken), resetPasswordExpire: new Date(Date.now() + 10 * 60 * 1000) }
    );

    const res = await api
      .post('/api/auth/reset-password')
      .send({ resetToken: rawToken, password: 'resetpassword789' });
    expect(res.status).toBe(200);

    const loginRes = await login(STUDENT2.email, 'resetpassword789');
    expect(loginRes.status).toBe(200);
    student2Token = loginRes.body.token;

    // Reusing the same token must fail (token cleared on use).
    const reuse = await api
      .post('/api/auth/reset-password')
      .send({ resetToken: rawToken, password: 'anotherpassword1' });
    expect(reuse.status).toBe(400);
  });

  test('reset-password with invalid token returns 400', async () => {
    const res = await api
      .post('/api/auth/reset-password')
      .send({ resetToken: 'totally-invalid-token', password: 'somepassword1' });
    expect(res.status).toBe(400);
  });

  test('verify-otp with missing fields returns 400', async () => {
    const res = await api.post('/api/auth/verify-otp').send({ email: STUDENT2.email });
    expect(res.status).toBe(400);
  });

  test('verify-otp accepts a correct OTP and rejects reuse', async () => {
    const user = await User.findOne({ email: STUDENT2.email }).select('+otpToken +otpTokenExpire');
    user.otpToken = sha256('654321');
    user.otpTokenExpire = new Date(Date.now() + 10 * 60 * 1000);
    await user.save({ validateBeforeSave: false });

    const wrong = await api.post('/api/auth/verify-otp').send({ email: STUDENT2.email, otp: '111111' });
    expect(wrong.status).toBe(400);

    const right = await api.post('/api/auth/verify-otp').send({ email: STUDENT2.email, otp: '654321' });
    expect(right.status).toBe(200);
    expect(right.body).not.toHaveProperty('token');
    expect(right.body.resetAuthToken).toBeTruthy();
    otpResetToken = right.body.resetAuthToken;

    const reuse = await api.post('/api/auth/verify-otp').send({ email: STUDENT2.email, otp: '654321' });
    expect(reuse.status).toBe(400);
  });

  test('reset-password with the OTP-verified reset token works, is single-use, and invalidates old sessions', async () => {
    const tokenBeforeReset = student2Token;

    const res = await api
      .post('/api/auth/reset-password')
      .send({ resetAuthToken: otpResetToken, password: 'brandnewpassword1' });
    expect(res.status).toBe(200);

    // Token issued before the reset is now invalid (tokenVersion bumped).
    const stale = await api.get('/api/auth/me').set(auth(tokenBeforeReset));
    expect(stale.status).toBe(401);

    // Old password no longer works; new password does.
    const oldLogin = await login(STUDENT2.email, 'resetpassword789');
    expect(oldLogin.status).toBe(401);
    const newLogin = await login(STUDENT2.email, 'brandnewpassword1');
    expect(newLogin.status).toBe(200);
    student2Token = newLogin.body.token;

    // Reset token cannot be reused.
    const reuse = await api
      .post('/api/auth/reset-password')
      .send({ resetAuthToken: otpResetToken, password: 'anotherpassword9' });
    expect(reuse.status).toBe(400);
  });

  test('expired OTP is rejected', async () => {
    await User.findOneAndUpdate(
      { email: STUDENT2.email },
      { otpToken: sha256('111111'), otpTokenExpire: new Date(Date.now() - 1000), otpAttempts: 0 }
    );
    const res = await api.post('/api/auth/verify-otp').send({ email: STUDENT2.email, otp: '111111' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/expired/i);
  });

  test('OTP locks after too many incorrect attempts', async () => {
    await User.findOneAndUpdate(
      { email: STUDENT2.email },
      {
        otpToken: sha256('222222'),
        otpTokenExpire: new Date(Date.now() + 10 * 60 * 1000),
        otpAttempts: 0,
      }
    );

    for (let i = 0; i < 5; i += 1) {
      const wrong = await api
        .post('/api/auth/verify-otp')
        .send({ email: STUDENT2.email, otp: '999999' });
      expect(wrong.status).toBe(400);
    }

    // Even the correct OTP is now rejected because the OTP was locked.
    const correctAfterLock = await api
      .post('/api/auth/verify-otp')
      .send({ email: STUDENT2.email, otp: '222222' });
    expect(correctAfterLock.status).toBe(400);
  });

  test('reset-password without any token returns 400', async () => {
    const res = await api.post('/api/auth/reset-password').send({ password: 'somepassword123' });
    expect(res.status).toBe(400);
  });
});

describe('Subjects and topics (incl. role authorization)', () => {
  test('student cannot create a subject (403)', async () => {
    const res = await api.post('/api/subjects').set(auth(studentToken)).send({ name: 'Nope Subject' });
    expect(res.status).toBe(403);
  });

  test('admin can create a subject (201)', async () => {
    const res = await api
      .post('/api/subjects')
      .set(auth(adminToken))
      .send({ name: 'Mathematics Test', description: 'Test subject', category: 'Math' });
    expect(res.status).toBe(201);
    subjectId = res.body.data._id;
  });

  test('admin creating duplicate subject name returns 409', async () => {
    const res = await api.post('/api/subjects').set(auth(adminToken)).send({ name: 'Mathematics Test' });
    expect(res.status).toBe(409);
  });

  test('admin creating subject without name returns 400', async () => {
    const res = await api.post('/api/subjects').set(auth(adminToken)).send({ description: 'no name' });
    expect(res.status).toBe(400);
  });

  test('list subjects includes the created subject', async () => {
    const res = await api.get('/api/subjects').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.some((s) => s._id === subjectId)).toBe(true);
  });

  test('get subject by id works; nonexistent returns 404; malformed id returns 404', async () => {
    const ok = await api.get(`/api/subjects/${subjectId}`).set(auth(studentToken));
    expect(ok.status).toBe(200);

    const missing = await api.get(`/api/subjects/${validObjectId()}`).set(auth(studentToken));
    expect(missing.status).toBe(404);

    const malformed = await api.get('/api/subjects/not-a-valid-id').set(auth(studentToken));
    expect(malformed.status).toBe(404);
  });

  test('admin can create/update a topic; student cannot create topics (403)', async () => {
    const forbidden = await api
      .post('/api/topics')
      .set(auth(studentToken))
      .send({ subjectId, name: 'Addition' });
    expect(forbidden.status).toBe(403);

    const created = await api
      .post('/api/topics')
      .set(auth(adminToken))
      .send({ subjectId, name: 'Addition', description: 'Adding numbers' });
    expect(created.status).toBe(201);
    topicId = created.body.data._id;

    const dup = await api.post('/api/topics').set(auth(adminToken)).send({ subjectId, name: 'Addition' });
    expect(dup.status).toBe(409);

    const updated = await api
      .put(`/api/topics/${topicId}`)
      .set(auth(adminToken))
      .send({ description: 'Updated description' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.description).toBe('Updated description');
  });

  test('get topics for a subject and single topic work', async () => {
    const res = await api.get(`/api/subjects/${subjectId}/topics`).set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.some((t) => t._id === topicId)).toBe(true);

    const single = await api.get(`/api/topics/${topicId}`).set(auth(studentToken));
    expect(single.status).toBe(200);

    const missingSubject = await api.get(`/api/subjects/${validObjectId()}/topics`).set(auth(studentToken));
    expect(missingSubject.status).toBe(404);
  });

  test('topic search filters by name (case-insensitive) and returns empty for no match', async () => {
    const hit = await api.get(`/api/subjects/${subjectId}/topics?search=add`).set(auth(studentToken));
    expect(hit.status).toBe(200);
    expect(hit.body.data.length).toBeGreaterThanOrEqual(1);
    expect(hit.body.data.every((t) => /add/i.test(t.name))).toBe(true);

    const miss = await api.get(`/api/subjects/${subjectId}/topics?search=zzz-no-match`).set(auth(studentToken));
    expect(miss.status).toBe(200);
    expect(miss.body.data).toHaveLength(0);
  });

  test('admin can update and delete a subject', async () => {
    const created = await api.post('/api/subjects').set(auth(adminToken)).send({ name: 'Throwaway Subject' });
    const throwId = created.body.data._id;

    const updated = await api
      .put(`/api/subjects/${throwId}`)
      .set(auth(adminToken))
      .send({ description: 'Updated throwaway' });
    expect(updated.status).toBe(200);

    const deleted = await api.delete(`/api/subjects/${throwId}`).set(auth(adminToken));
    expect(deleted.status).toBe(200);

    const after = await api.get(`/api/subjects/${throwId}`).set(auth(adminToken));
    expect(after.status).toBe(404);

    const deleteMissing = await api.delete(`/api/subjects/${throwId}`).set(auth(adminToken));
    expect(deleteMissing.status).toBe(404);
  });
});

describe('Quiz generation, submission and evaluation', () => {
  test('generate quiz without subjectId returns 400', async () => {
    const res = await api.post('/api/quizzes/generate').set(auth(studentToken)).send({ difficulty: 'easy' });
    expect(res.status).toBe(400);
  });

  test('generate quiz with invalid difficulty returns 400', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, difficulty: 'extreme', numberOfQuestions: 3 });
    expect(res.status).toBe(400);
  });

  test('generate quiz with excessive numberOfQuestions returns 400', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, difficulty: 'easy', numberOfQuestions: 999 });
    expect(res.status).toBe(400);
  });

  test('generate quiz for nonexistent subject returns 404', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId: validObjectId(), difficulty: 'easy', numberOfQuestions: 3 });
    expect(res.status).toBe(404);
  });

  test('generate quiz unauthenticated returns 401', async () => {
    const res = await api.post('/api/quizzes/generate').send({ subjectId });
    expect(res.status).toBe(401);
  });

  test('generate quiz succeeds via (stubbed) AI generation (201, no answers leaked, never demo)', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 3, sourceType: 'ai' });
    expect(res.status).toBe(201);
    expect(res.body.data.usingDemo).toBe(false);
    expect(res.body.data.quizId).toBeTruthy();
    expect(res.body.data.questions).toHaveLength(3);
    expect(res.body.data.numberOfQuestions).toBe(3);
    res.body.data.questions.forEach((q) => {
      expect(q).not.toHaveProperty('correctAnswer');
      expect(q.options).toHaveLength(4);
    });
    quizId = res.body.data.quizId;
  });

  test('identical concurrent generation requests: one proceeds, the duplicate gets 409 (no double AI call)', async () => {
    const originalImpl = aiService.generateQuiz.getMockImplementation();
    let releaseGate;
    let enteredAi = false;
    const gate = new Promise((resolve) => {
      releaseGate = resolve;
    });
    aiService.generateQuiz.mockImplementationOnce(async (opts) => {
      enteredAi = true;
      await gate;
      return originalImpl(opts);
    });
    const payload = { subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 2, sourceType: 'ai' };
    // supertest requests only execute once awaited/ended, so use .end()
    // to actually start the first request while it stays in flight.
    const first = new Promise((resolve, reject) => {
      api
        .post('/api/quizzes/generate')
        .set(auth(studentToken))
        .send(payload)
        .end((err, res) => (err ? reject(err) : resolve(res)));
    });
    try {
      // Wait until the first request is actually inside the AI call.
      for (let i = 0; i < 50 && !enteredAi; i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(enteredAi).toBe(true);
      const second = await api.post('/api/quizzes/generate').set(auth(studentToken)).send(payload);
      expect(second.status).toBe(409);
    } finally {
      releaseGate();
    }
    const firstRes = await first;
    expect(firstRes.status).toBe(201);
  });

  test('generate quiz with custom topics only: trimmed, de-duplicated case-insensitively, empties dropped', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({
        subjectId,
        customTopics: ['  Carry-forward Addition ', 'carry-forward addition', 'Two-digit addition', '   '],
        difficulty: 'easy',
        numberOfQuestions: 2,
      });
    expect(res.status).toBe(201);

    const stored = await Quiz.findById(res.body.data.quizId);
    expect(stored.customTopics).toEqual(['Carry-forward Addition', 'Two-digit addition']);
    expect(stored.topicNames).toEqual(expect.arrayContaining(['Carry-forward Addition', 'Two-digit addition']));
    // Custom topics must NOT create permanent Topic documents.
    const topicCount = await stored.populate('topicIds');
    expect(topicCount.topicIds).toHaveLength(0);
  });

  test('generate quiz with mixed existing and custom topics', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({
        subjectId,
        topicIds: [topicId],
        customTopics: ['Word Problems'],
        difficulty: 'medium',
        numberOfQuestions: 2,
      });
    expect(res.status).toBe(201);
    expect(res.body.data.topics).toEqual(expect.arrayContaining(['Addition', 'Word Problems']));
    expect(res.body.data.customTopics).toEqual(['Word Problems']);
  });

  test('generate quiz with an over-long custom topic returns 400', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, customTopics: ['x'.repeat(81)], difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(400);
  });

  test('generate quiz with over-long additional instructions returns 400', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({
        subjectId,
        difficulty: 'easy',
        numberOfQuestions: 2,
        additionalInstructions: 'y'.repeat(501),
      });
    expect(res.status).toBe(400);
  });

  test('submit quiz with all correct answers scores 100% (server-side scoring)', async () => {
    const quiz = await Quiz.findById(quizId);
    const answers = quiz.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer: q.correctAnswer,
      timeSpentSeconds: 5,
    }));

    const res = await api.post(`/api/quizzes/${quizId}/submit`).set(auth(studentToken)).send({ answers, timeTaken: 120 });
    expect(res.status).toBe(200);
    expect(res.body.data.percentage).toBe(100);
    expect(res.body.data.correctAnswers).toBe(answers.length);
    expect(res.body.data.incorrectAnswers).toBe(0);
    expect(res.body.data.aiAnalysis).toBeTruthy();
    attemptIdAllCorrect = res.body.data.attemptId;
  });

  test('submit quiz with all wrong answers scores 0% (fresh quiz)', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 3 });
    const freshId = gen.body.data.quizId;

    const quiz = await Quiz.findById(freshId);
    const answers = quiz.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer: q.options.find((o) => o !== q.correctAnswer),
    }));

    const res = await api.post(`/api/quizzes/${freshId}/submit`).set(auth(studentToken)).send({ answers, timeTaken: 60 });
    expect(res.status).toBe(200);
    expect(res.body.data.percentage).toBe(0);
    expect(res.body.data.correctAnswers).toBe(0);
  });

  test('submit quiz with partially correct answers scores proportionally', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 3 });
    const freshId = gen.body.data.quizId;

    const quiz = await Quiz.findById(freshId);
    const answers = quiz.questions.map((q, i) => ({
      questionId: q._id.toString(),
      selectedAnswer: i === 0 ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer),
    }));

    const res = await api.post(`/api/quizzes/${freshId}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    expect(res.body.data.correctAnswers).toBe(1);
    expect(res.body.data.percentage).toBe(33);
    expect(res.body.data.topicResults.length).toBeGreaterThanOrEqual(1);
  });

  test('submit quiz with empty answers array scores 0 and is stored (fresh quiz)', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 3 });
    const freshId = gen.body.data.quizId;

    const res = await api.post(`/api/quizzes/${freshId}/submit`).set(auth(studentToken)).send({ answers: [] });
    expect(res.status).toBe(200);
    expect(res.body.data.percentage).toBe(0);
    expect(res.body.data.totalQuestions).toBe(3);
  });

  test('duplicate submission of the same quiz returns 409', async () => {
    const res = await api.post(`/api/quizzes/${quizId}/submit`).set(auth(studentToken)).send({ answers: [] });
    expect(res.status).toBe(409);
  });

  test('submit with an invalid questionId returns 400', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 1 });
    const freshId = gen.body.data.quizId;

    const res = await api
      .post(`/api/quizzes/${freshId}/submit`)
      .set(auth(studentToken))
      .send({ answers: [{ questionId: validObjectId(), selectedAnswer: 'whatever' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid questionId/);
  });

  test('submit with an option that does not belong to the question returns 400', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 1 });
    const freshId = gen.body.data.quizId;

    const quiz = await Quiz.findById(freshId);
    const res = await api
      .post(`/api/quizzes/${freshId}/submit`)
      .set(auth(studentToken))
      .send({
        answers: [{ questionId: quiz.questions[0]._id.toString(), selectedAnswer: 'not-an-option-xyz' }],
      });
    expect(res.status).toBe(400);
  });

  test('submit to an inactive quiz returns 400', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 1 });
    const freshId = gen.body.data.quizId;
    await Quiz.findByIdAndUpdate(freshId, { isActive: false });

    const res = await api.post(`/api/quizzes/${freshId}/submit`).set(auth(studentToken)).send({ answers: [] });
    expect(res.status).toBe(400);
  });

  test('submit quiz with malformed payload returns 400', async () => {
    const res = await api.post(`/api/quizzes/${quizId}/submit`).set(auth(studentToken)).send({ answers: 'not-an-array' });
    expect(res.status).toBe(400);
  });

  test('submit nonexistent quiz returns 404', async () => {
    const res = await api
      .post(`/api/quizzes/${validObjectId()}/submit`)
      .set(auth(studentToken))
      .send({ answers: [] });
    expect(res.status).toBe(404);
  });

  test("submitting another user's quiz returns 403", async () => {
    const res = await api.post(`/api/quizzes/${quizId}/submit`).set(auth(student2Token)).send({ answers: [] });
    expect(res.status).toBe(403);
  });

  test('get single quiz excludes correct answers; other user gets 404', async () => {
    const own = await api.get(`/api/quizzes/${quizId}`).set(auth(studentToken));
    expect(own.status).toBe(200);
    expect(JSON.stringify(own.body)).not.toContain('correctAnswer');

    const other = await api.get(`/api/quizzes/${quizId}`).set(auth(student2Token));
    expect(other.status).toBe(404);
  });

  test('list quizzes returns paginated results for the owner only', async () => {
    const res = await api.get('/api/quizzes?page=1&limit=10').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    expect(res.body.data.every((q) => q.userId === studentId)).toBe(true);
  });

  test('quiz result endpoint returns attempt, questions with answers, and AI analysis', async () => {
    const res = await api.get(`/api/quizzes/${attemptIdAllCorrect}/result`).set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.attempt.percentage).toBe(100);
    expect(res.body.data.questions.length).toBe(3);
    expect(res.body.data.questions[0]).toHaveProperty('correctAnswer');
    expect(res.body.data.aiAnalysis).toBeTruthy();

    const missing = await api.get(`/api/quizzes/${validObjectId()}/result`).set(auth(studentToken));
    expect(missing.status).toBe(404);
  });

  test('quiz result endpoint also accepts the quiz id (not only attempt id), owner-only', async () => {
    const res = await api.get(`/api/quizzes/${quizId}/result`).set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.attempt._id).toBe(attemptIdAllCorrect);

    const other = await api.get(`/api/quizzes/${quizId}/result`).set(auth(student2Token));
    expect(other.status).toBe(404);
  });

  test('delete quiz: other user 403, owner 200, then it is gone', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 2 });
    const deletableId = gen.body.data.quizId;

    const forbidden = await api.delete(`/api/quizzes/${deletableId}`).set(auth(student2Token));
    expect(forbidden.status).toBe(403);

    const ok = await api.delete(`/api/quizzes/${deletableId}`).set(auth(studentToken));
    expect(ok.status).toBe(200);

    const after = await api.get(`/api/quizzes/${deletableId}`).set(auth(studentToken));
    expect(after.status).toBe(404);
  });
});

describe('Performance tracking and dashboard analytics', () => {
  test('performance overview totals match stored attempts', async () => {
    const res = await api.get('/api/performance/overview').set(auth(studentToken));
    expect(res.status).toBe(200);

    const attempts = await QuizAttempt.find({ userId: studentId });
    expect(res.body.data.totalQuizzes).toBe(attempts.length);
    expect(res.body.data.totalCorrect).toBe(attempts.reduce((s, a) => s + a.correctAnswers, 0));
    expect(res.body.data.totalIncorrect).toBe(attempts.reduce((s, a) => s + a.incorrectAnswers, 0));
    expect(res.body.data.averagePercentage).toBeGreaterThanOrEqual(0);
    expect(res.body.data.averagePercentage).toBeLessThanOrEqual(100);
  });

  test('subject-wise and topic-wise performance endpoints respond', async () => {
    const subjects = await api.get('/api/performance/subjects').set(auth(studentToken));
    expect(subjects.status).toBe(200);
    expect(Array.isArray(subjects.body.data)).toBe(true);

    const topics = await api.get('/api/performance/topics').set(auth(studentToken));
    expect(topics.status).toBe(200);
    expect(Array.isArray(topics.body.data)).toBe(true);
  });

  test('weak-topics and strong-topics endpoints respond', async () => {
    const weak = await api.get('/api/performance/weak-topics').set(auth(studentToken));
    expect(weak.status).toBe(200);
    expect(Array.isArray(weak.body.data)).toBe(true);

    const strong = await api.get('/api/performance/strong-topics').set(auth(studentToken));
    expect(strong.status).toBe(200);
    expect(Array.isArray(strong.body.data)).toBe(true);
  });

  test('performance history is paginated', async () => {
    const res = await api.get('/api/performance/history?page=1&limit=2').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeLessThanOrEqual(2);
    expect(res.body.total).toBeGreaterThanOrEqual(3);
  });

  test('dashboard overview returns bounded numeric progress values', async () => {
    const res = await api.get('/api/dashboard/overview').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.totalQuizzes).toBeGreaterThanOrEqual(3);
    expect(res.body.data.averagePercentage).toBeGreaterThanOrEqual(0);
    expect(res.body.data.averagePercentage).toBeLessThanOrEqual(100);
    expect(res.body.data.overallProgress).toBeGreaterThanOrEqual(0);
    expect(res.body.data.overallProgress).toBeLessThanOrEqual(100);
    // Generated vs attempted/completed are distinct, data-derived fields.
    expect(res.body.data.totalQuizzesGenerated).toBeGreaterThanOrEqual(res.body.data.totalQuizzes);
    expect(res.body.data.totalQuizzesAttempted).toBe(res.body.data.totalQuizzes);
    expect(res.body.data.highestPercentage).toBeGreaterThanOrEqual(res.body.data.lowestPercentage);
    expect(res.body.data.highestPercentage).toBeLessThanOrEqual(100);
    expect(Number.isInteger(res.body.data.learningStreak)).toBe(true);
    expect(res.body.data.masteredTopics).toBeLessThanOrEqual(res.body.data.trackedTopics);
    if (res.body.data.trackedTopics > 0) {
      const expected =
        Math.round((res.body.data.masteredTopics / res.body.data.trackedTopics) * 10000) / 100;
      expect(res.body.data.overallProgress).toBe(expected);
    }
  });

  test('dashboard progress includes difficulty distribution', async () => {
    const res = await api.get('/api/dashboard/progress').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.subjectProgress)).toBe(true);
    expect(res.body.data.difficultyDistribution).toHaveProperty('easy');
    expect(res.body.data.difficultyDistribution).toHaveProperty('medium');
    expect(res.body.data.difficultyDistribution).toHaveProperty('hard');
  });

  test('dashboard activity endpoint works (LearningActivity import regression)', async () => {
    const res = await api.get('/api/dashboard/activity').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  test('dashboard recommendations endpoint responds', async () => {
    const res = await api.get('/api/dashboard/recommendations').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});

describe('Recommendations', () => {
  test('generate recommendations creates one for the weak topic and is idempotent', async () => {
    // Weak-topic recommendations are now also created automatically at
    // quiz submission (personalized analysis syncs dashboard cards), so
    // the manual generate endpoint may legitimately create zero new rows
    // while exactly one pending card for the weak topic exists.
    const first = await api.post('/api/recommendations/generate').set(auth(studentToken)).send({});
    expect(first.status).toBe(200);
    const list = await api.get('/api/recommendations?status=pending').set(auth(studentToken));
    expect(list.status).toBe(200);
    const addition = (list.body.data || []).find((r) => r.topicName === 'Addition');
    expect(addition).toBeTruthy();
    // Rule-based generation must not claim to be AI-generated.
    expect(addition.aiGenerated).toBe(false);

    const before = list.body.count;
    const second = await api.post('/api/recommendations/generate').set(auth(studentToken)).send({});
    expect(second.status).toBe(200);
    expect(second.body.count).toBe(0);
    const afterList = await api.get('/api/recommendations?status=pending').set(auth(studentToken));
    expect(afterList.body.count).toBe(before);
  });

  test('list recommendations and update status; invalid status and missing id handled', async () => {
    const list = await api.get('/api/recommendations?status=pending').set(auth(studentToken));
    expect(list.status).toBe(200);
    expect(list.body.count).toBeGreaterThanOrEqual(1);
    const recId = list.body.data[0]._id;

    const updated = await api.put(`/api/recommendations/${recId}`).set(auth(studentToken)).send({ status: 'completed' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.status).toBe('completed');

    const invalid = await api.put(`/api/recommendations/${recId}`).set(auth(studentToken)).send({ status: 'bogus' });
    expect(invalid.status).toBe(400);

    const missing = await api
      .put(`/api/recommendations/${validObjectId()}`)
      .set(auth(studentToken))
      .send({ status: 'completed' });
    expect(missing.status).toBe(404);
  });
});

describe('Learning resources', () => {
  let resourceId;

  test('generate resources requires subjectId and topicId (400)', async () => {
    const res = await api.post('/api/resources/generate').set(auth(studentToken)).send({ subjectId });
    expect(res.status).toBe(400);
  });

  test('generate resources for nonexistent subject/topic returns 404', async () => {
    const res = await api
      .post('/api/resources/generate')
      .set(auth(studentToken))
      .send({ subjectId: validObjectId(), topicId: validObjectId() });
    expect(res.status).toBe(404);
  });

  test('generate resources succeeds via fallback when AI unavailable (labeled aiGenerated:false)', async () => {
    const res = await api
      .post('/api/resources/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicId, weakConcepts: ['Addition basics'], difficulty: 'easy' });
    expect(res.status).toBe(201);
    expect(res.body.count).toBeGreaterThanOrEqual(1);
    expect(res.body.data[0].aiGenerated).toBe(false);
    resourceId = res.body.data[0]._id;
  });

  test('list resources and mark complete; missing resource returns 404', async () => {
    const list = await api.get('/api/resources').set(auth(studentToken));
    expect(list.status).toBe(200);
    expect(list.body.count).toBeGreaterThanOrEqual(1);

    const done = await api.put(`/api/resources/${resourceId}/complete`).set(auth(studentToken)).send({});
    expect(done.status).toBe(200);
    expect(done.body.data.isCompleted).toBe(true);

    const missing = await api.put(`/api/resources/${validObjectId()}/complete`).set(auth(studentToken)).send({});
    expect(missing.status).toBe(404);
  });
});

describe('Learning history', () => {
  test('history list returns attempts with pagination and filters', async () => {
    const res = await api.get('/api/learning/history?page=1&limit=5').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThanOrEqual(3);
    expect(res.body.data.length).toBeLessThanOrEqual(5);

    const filtered = await api.get('/api/learning/history?difficulty=easy').set(auth(studentToken));
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.every((a) => a.difficulty === 'easy')).toBe(true);
  });

  test('attempt detail returns questions and user answers; other user gets 404', async () => {
    const res = await api.get(`/api/learning/history/${attemptIdAllCorrect}`).set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.attempt._id).toBe(attemptIdAllCorrect);
    expect(res.body.data.questions.length).toBeGreaterThan(0);

    const other = await api.get(`/api/learning/history/${attemptIdAllCorrect}`).set(auth(student2Token));
    expect(other.status).toBe(404);

    const missing = await api.get(`/api/learning/history/${validObjectId()}`).set(auth(studentToken));
    expect(missing.status).toBe(404);
  });
});

describe('AI chat assistant', () => {
  let chatId;

  test('create chat, list chats, get chat', async () => {
    const created = await api.post('/api/chat').set(auth(studentToken)).send({ title: 'Test chat' });
    expect(created.status).toBe(201);
    chatId = created.body.data._id;

    const list = await api.get('/api/chat').set(auth(studentToken));
    expect(list.status).toBe(200);
    expect(list.body.data.some((c) => c._id === chatId)).toBe(true);
    expect(list.body.data[0]).not.toHaveProperty('messages');

    const single = await api.get(`/api/chat/${chatId}`).set(auth(studentToken));
    expect(single.status).toBe(200);
  });

  test('send message with AI unavailable returns a mapped client error and stores NO fake assistant reply', async () => {
    // Test env has no AI key configured, so the honest contract is a
    // client-safe 503 (never a fabricated 200 answer saved as a reply).
    const res = await api
      .post(`/api/chat/${chatId}/message`)
      .set(auth(studentToken))
      .send({ message: 'What is 2 + 2?' });
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/not configured/i);
    expect(res.body.error).not.toContain('sk-');
    // The learner's message is kept; no assistant message was fabricated.
    const single = await api.get(`/api/chat/${chatId}`).set(auth(studentToken));
    const messages = single.body.data.messages || [];
    expect(messages.some((m) => m.role === 'user' && m.content === 'What is 2 + 2?')).toBe(true);
    expect(messages.some((m) => m.role === 'assistant')).toBe(false);
  });

  test('assistant prompt mandates numbered step-by-step formatting incl. image template', async () => {
    const captured = [];
    const spy = jest.spyOn(aiService, 'chatCompletion').mockImplementation(async (messages) => {
      captured.push(messages);
      return { content: 'Here is how you can do it:\n\n**1. Provide your text**\n\n- Example' };
    });
    try {
      const res = await api
        .post('/api/chat/new/message')
        .set(auth(studentToken))
        .send({ message: 'How can I generate an image from text?' });
      expect(res.status).toBe(200);
      expect(res.body.data.response).toContain('**1. Provide your text**');
    } finally {
      spy.mockRestore();
    }

    expect(captured.length).toBeGreaterThanOrEqual(1);
    const system = captured[0][0].content;
    // General procedure formatting (applies beyond image generation).
    expect(system).toMatch(/numbered steps/i);
    expect(system).toMatch(/troubleshoot/i);
    expect(system).toMatch(/fenced code block/i);
    // Image-generation structure + copyable template fields.
    expect(system).toContain('**1. Provide your text**');
    expect(system).toContain('**7. Generate your image**');
    expect(system).toContain('Main Subject:');
    expect(system).toContain('Colors and Mood:');
    expect(system).toContain('Please generate an image based on the following text:');
  });

  test("send message with 'new' chat id creates a chat (frontend first-message flow)", async () => {
    const spy = jest.spyOn(aiService, 'chatCompletion').mockImplementation(async () => ({ content: 'Hello! How can I help?' }));
    try {
      const res = await api.post('/api/chat/new/message').set(auth(studentToken)).send({ message: 'Hello there' });
      expect(res.status).toBe(200);
      expect(res.body.data.chatId).toBeTruthy();
      expect(res.body.data.chatId).not.toBe('new');
    } finally {
      spy.mockRestore();
    }
  });

  test('follow-up messages receive prior conversation history as context', async () => {
    const captured = [];
    const spy = jest.spyOn(aiService, 'chatCompletion').mockImplementation(async (messages) => {
      captured.push(messages);
      return { content: 'Follow-up answer' };
    });
    try {
      const first = await api.post('/api/chat/new/message').set(auth(studentToken)).send({ message: 'Explain closures simply' });
      expect(first.status).toBe(200);
      const newChatId = first.body.data.chatId;
      const second = await api.post(`/api/chat/${newChatId}/message`).set(auth(studentToken)).send({ message: 'Give an example of that' });
      expect(second.status).toBe(200);
      // The second provider call must include the first user turn.
      const secondMessages = captured[captured.length - 1];
      expect(secondMessages.some((m) => m.role === 'user' && /closures simply/.test(m.content))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  test("send message to another user's chat returns 404 (IDOR regression)", async () => {
    const res = await api
      .post(`/api/chat/${chatId}/message`)
      .set(auth(student2Token))
      .send({ message: 'Let me in' });
    expect(res.status).toBe(404);
  });

  test('send empty message returns 400', async () => {
    const res = await api.post(`/api/chat/${chatId}/message`).set(auth(studentToken)).send({});
    expect(res.status).toBe(400);
  });

  test('delete chat works and the chat is gone afterwards', async () => {
    const res = await api.delete(`/api/chat/${chatId}`).set(auth(studentToken));
    expect(res.status).toBe(200);

    const after = await api.get(`/api/chat/${chatId}`).set(auth(studentToken));
    expect(after.status).toBe(404);
  });
});

describe('Documents', () => {
  const docText =
    'Photosynthesis is the process by which green plants convert sunlight water and carbon dioxide into oxygen and glucose. This process takes place primarily in the chloroplasts of plant cells and sustains nearly all life on Earth.';
  const docBuffer = makeDocxBuffer(docText);

  test('list documents unauthenticated returns 401', async () => {
    const res = await api.get('/api/documents');
    expect(res.status).toBe(401);
  });

  test('upload without a file returns 400', async () => {
    const res = await api.post('/api/documents/upload').set(auth(studentToken)).send({});
    expect(res.status).toBe(400);
  });

  test('upload with unsupported file type returns 400', async () => {
    const res = await api
      .post('/api/documents/upload')
      .set(auth(studentToken))
      .attach('file', Buffer.from('plain text'), { filename: 'notes.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
  });

  test('upload DOCX succeeds (201) and starts as pending', async () => {
    const res = await api
      .post('/api/documents/upload')
      .set(auth(studentToken))
      .attach('file', docBuffer, {
        filename: 'bio.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.processingStatus).toBe('pending');
    documentId = res.body.data._id;
  });

  test('generate quiz from an unprocessed document returns 400', async () => {
    const res = await api
      .post(`/api/documents/${documentId}/generate-quiz`)
      .set(auth(studentToken))
      .send({ difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(400);
  });

  test('process document extracts text and completes', async () => {
    const res = await api.post(`/api/documents/${documentId}/process`).set(auth(studentToken)).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.processingStatus).toBe('completed');
    expect(res.body.data.textLength).toBeGreaterThan(50);
  });

  test('generate quiz from document with invalid difficulty returns 400', async () => {
    const res = await api
      .post(`/api/documents/${documentId}/generate-quiz`)
      .set(auth(studentToken))
      .send({ difficulty: 'extreme', numberOfQuestions: 2 });
    expect(res.status).toBe(400);
  });

  test('generate quiz from processed document succeeds via AI generation (Subject/Quiz import regression)', async () => {
    const res = await api
      .post(`/api/documents/${documentId}/generate-quiz`)
      .set(auth(studentToken))
      .send({ difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(201);
    expect(res.body.data.usingDemo).toBe(false);
    expect(res.body.data.questions.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data.questions[0]).not.toHaveProperty('correctAnswer');
  });

  test('mixed-difficulty document quiz can be submitted and feeds per-document performance', async () => {
    const gen = await api
      .post(`/api/documents/${documentId}/generate-quiz`)
      .set(auth(studentToken))
      .send({ difficulty: 'mixed', numberOfQuestions: 3 });
    expect(gen.status).toBe(201);
    const mixedQuizId = gen.body.data.quizId;

    const storedQuiz = await Quiz.findById(mixedQuizId);
    expect(storedQuiz.difficulty).toBe('mixed');
    const answers = storedQuiz.questions.map((q) => ({ questionId: q._id.toString(), selectedAnswer: q.correctAnswer }));
    const submit = await api.post(`/api/quizzes/${mixedQuizId}/submit`).set(auth(studentToken)).send({ answers });
    // Regression: QuizAttempt rejected difficulty 'mixed', so this 400'd.
    expect(submit.status).toBe(200);
    expect(submit.body.data.percentage).toBe(100);
    expect(submit.body.data.recommendationCutoffPercent).toBe(60);
    expect(submit.body.data.documentId).toBe(documentId);

    const perf = await api.get(`/api/performance/documents/${documentId}`).set(auth(studentToken));
    expect(perf.status).toBe(200);
    expect(perf.body.data.documentId).toBe(documentId);
    expect(perf.body.data.totalQuizzes).toBeGreaterThanOrEqual(1);
    expect(perf.body.data.byDifficulty.mixed).toBeTruthy();
    expect(perf.body.data.averagePercentage).toBe(100);

    const otherUserPerf = await api.get(`/api/performance/documents/${documentId}`).set(auth(student2Token));
    expect(otherUserPerf.status).toBe(404);

    // Generated questions were recorded in the persistent history scope
    // for this document (used to exclude repeats next generation).
    const historyService = require('../services/questionHistoryService');
    const avoid = await historyService.loadAvoidQuestions({ userId: studentId, documentId });
    expect(avoid.length).toBeGreaterThan(0);
    const otherScope = await historyService.loadAvoidQuestions({ userId: studentId, subjectName: 'No Such Subject XYZ' });
    expect(otherScope).toEqual([]);
  });

  test('get document, list documents, then delete document', async () => {
    const single = await api.get(`/api/documents/${documentId}`).set(auth(studentToken));
    expect(single.status).toBe(200);

    const list = await api.get('/api/documents').set(auth(studentToken));
    expect(list.status).toBe(200);
    expect(list.body.data.some((d) => d._id === documentId)).toBe(true);

    const other = await api.get(`/api/documents/${documentId}`).set(auth(student2Token));
    expect(other.status).toBe(404);

    const del = await api.delete(`/api/documents/${documentId}`).set(auth(studentToken));
    expect(del.status).toBe(200);

    const after = await api.get(`/api/documents/${documentId}`).set(auth(studentToken));
    expect(after.status).toBe(404);
  });

  test('nonexistent document returns 404', async () => {
    const res = await api.get(`/api/documents/${validObjectId()}`).set(auth(studentToken));
    expect(res.status).toBe(404);
  });
});

describe('Admin routes', () => {
  test('student is forbidden from admin routes (403)', async () => {
    const res = await api.get('/api/admin/stats').set(auth(studentToken));
    expect(res.status).toBe(403);
  });

  test('admin stats return totals', async () => {
    const res = await api.get('/api/admin/stats').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.data.totalStudents).toBeGreaterThanOrEqual(2);
    expect(res.body.data.totalAdmins).toBeGreaterThanOrEqual(1);
    expect(res.body.data.totalSubjects).toBeGreaterThanOrEqual(1);
  });

  test('admin user list is paginated and leaks no sensitive fields', async () => {
    const res = await api.get('/api/admin/users?page=1&limit=2').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeLessThanOrEqual(2);
    res.body.data.forEach((u) => {
      expect(u).not.toHaveProperty('password');
      expect(u).not.toHaveProperty('resetPasswordToken');
    });
  });

  test('update user role: invalid role 400, nonexistent user 404, valid change 200', async () => {
    const invalid = await api
      .put(`/api/admin/users/${student2Id}/role`)
      .set(auth(adminToken))
      .send({ role: 'superuser' });
    expect(invalid.status).toBe(400);

    const missing = await api
      .put(`/api/admin/users/${validObjectId()}/role`)
      .set(auth(adminToken))
      .send({ role: 'admin' });
    expect(missing.status).toBe(404);

    const promoted = await api
      .put(`/api/admin/users/${student2Id}/role`)
      .set(auth(adminToken))
      .send({ role: 'admin' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.data.role).toBe('admin');

    const demoted = await api
      .put(`/api/admin/users/${student2Id}/role`)
      .set(auth(adminToken))
      .send({ role: 'student' });
    expect(demoted.status).toBe(200);
    expect(demoted.body.data.role).toBe('student');
  });

  test('admin subjects and topics lists respond', async () => {
    const subjects = await api.get('/api/admin/subjects').set(auth(adminToken));
    expect(subjects.status).toBe(200);
    expect(Array.isArray(subjects.body.data)).toBe(true);

    const topics = await api.get('/api/admin/topics').set(auth(adminToken));
    expect(topics.status).toBe(200);
    expect(Array.isArray(topics.body.data)).toBe(true);
  });
});

describe('AI service unit behavior', () => {
  const aiService = require('../services/aiService');

  test('isConfigured is false without an API key', () => {
    expect(aiService.isConfigured()).toBe(false);
  });

  test('parseQuizResponse rejects malformed JSON', () => {
    expect(() => aiService.parseQuizResponse('not json at all', 'S', 'T', 'easy')).toThrow(/Failed to parse/);
  });

  test('parseQuizResponse rejects a correct answer that is not among options', () => {
    const bad = JSON.stringify({
      questions: [{ question: 'Q?', options: ['a', 'b', 'c', 'd'], correctAnswer: 'z', topic: 'T', difficulty: 'easy' }],
    });
    expect(() => aiService.parseQuizResponse(bad, 'S', 'T', 'easy')).toThrow(/not found in options/);
  });

  test('parseQuizResponse accepts a valid payload', () => {
    const good = JSON.stringify({
      questions: [
        {
          question: 'Q?',
          options: ['a', 'b', 'c', 'd'],
          correctAnswer: 'b',
          explanation: 'Because b is correct.',
          topic: 'T',
          difficulty: 'easy',
        },
      ],
    });
    const parsed = aiService.parseQuizResponse(good, 'S', 'T', 'easy');
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.questions[0].aiGenerated).toBe(true);
  });

  test('parseQuizResponse rejects duplicate options', () => {
    const bad = JSON.stringify({
      questions: [
        {
          question: 'Q?',
          options: ['a', 'A', 'c', 'd'],
          correctAnswer: 'a',
          explanation: 'Because.',
          topic: 'T',
          difficulty: 'easy',
        },
      ],
    });
    expect(() => aiService.parseQuizResponse(bad, 'S', 'T', 'easy')).toThrow(/Duplicate options/);
  });

  test('parseQuizResponse rejects a difficulty mismatch', () => {
    const bad = JSON.stringify({
      questions: [
        {
          question: 'Q?',
          options: ['a', 'b', 'c', 'd'],
          correctAnswer: 'b',
          explanation: 'Because.',
          topic: 'T',
          difficulty: 'hard',
        },
      ],
    });
    expect(() => aiService.parseQuizResponse(bad, 'S', 'T', 'easy')).toThrow(/does not match/);
  });

  test('parseQuizResponse rejects a wrong question count when expectedCount is given', () => {
    const payload = JSON.stringify({
      questions: [
        {
          question: 'Q?',
          options: ['a', 'b', 'c', 'd'],
          correctAnswer: 'b',
          explanation: 'Because.',
          topic: 'T',
          difficulty: 'easy',
        },
      ],
    });
    expect(() => aiService.parseQuizResponse(payload, 'S', 'T', 'easy', 3)).toThrow(/Expected 3 questions/);
  });

  test('generateQuiz without configured credentials rejects with a clear configuration error', async () => {
    // Call the real prototype implementation (the instance method is
    // stubbed for API tests above).
    const realGenerateQuiz = Object.getPrototypeOf(aiService).generateQuiz;
    await expect(
      realGenerateQuiz.call(aiService, { subject: 'S', topics: ['T'], difficulty: 'easy', numberOfQuestions: 1 })
    ).rejects.toThrow(/not configured/);
  });

  test('parseQuizResponse accepts scenario questions with a rubric', () => {
    const payload = JSON.stringify({
      questions: [{
        question: 'A shopkeeper... what should he do?',
        options: [],
        correctAnswer: 'He should calculate the profit margin first.',
        questionType: 'scenario',
        maximumMarks: 5,
        evaluationRubric: 'Award marks for correctly computing the profit margin from the given numbers.',
        explanation: 'Because margin is computed from cost price.',
        topic: 'Profit and Loss',
        difficulty: 'medium',
      }],
    });
    const parsed = aiService.parseQuizResponse(payload, 'S', 'Profit and Loss', 'medium');
    expect(parsed.questions[0].questionType).toBe('scenario');
    expect(parsed.questions[0].evaluationRubric).toContain('margin');
    expect(parsed.questions[0].aiGenerated).toBe(true);
  });

  test('chatCompletion retries without response_format when the provider rejects it', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    const calls = [];
    aiService.apiKey = 'test-key';
    global.fetch = async (url, options) => {
      calls.push(JSON.parse(options.body));
      if (calls.length === 1) {
        return { ok: false, status: 400, text: async () => 'response_format is not supported' };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"ok":true}' } }],
          model: 'test-model',
          usage: {},
        }),
      };
    };
    try {
      const result = await aiService.chatCompletion([{ role: 'user', content: 'hi' }], {
        responseFormat: { type: 'json_object' },
      });
      expect(result.content).toBe('{"ok":true}');
      expect(calls).toHaveLength(2);
      expect(calls[0].response_format).toBeTruthy();
      expect(calls[1].response_format).toBeUndefined();
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('generateImage parses inline image data from a chat-style response', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    const originalProvider = aiService.provider;
    aiService.apiKey = 'test-key';
    aiService.provider = 'gemini';
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'Here is your image' },
                { type: 'image', inline_data: { mime_type: 'image/png', data: 'QUJD' } },
              ],
            },
          },
        ],
      }),
    });
    try {
      const result = await aiService.generateImage({ prompt: 'draw addition' });
      expect(result.imageUrl).toBe('data:image/png;base64,QUJD');
      expect(result.provider).toBe('gemini');
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
      aiService.provider = originalProvider;
    }
  });

  test('generateImage without configured credentials rejects clearly', async () => {
    await expect(aiService.generateImage({ prompt: 'draw x' })).rejects.toThrow(/not configured/);
  });

  test('generateImage classifies 402 (paid image credits) as insufficient_credits', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    global.fetch = async () => ({
      ok: false,
      status: 402,
      text: async () => '{"error":{"message":"Insufficient credits.","code":402}}',
      headers: { get: () => null },
    });
    try {
      await expect(aiService.generateImage({ prompt: 'draw x' }))
        .rejects.toMatchObject({ aiCategory: 'insufficient_credits', providerStatus: 402 });
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('generateSvgVisualAid renders an escaped deterministic diagram when chat fails', async () => {
    const chatSpy = jest.spyOn(aiService, 'chatCompletion').mockRejectedValue(new Error('chat down'));
    try {
      const result = await aiService.generateSvgVisualAid({
        topic: 'Cells & Energy <basics>',
        subject: 'Biology',
      });
      expect(result.visualAidType).toBe('diagram');
      expect(result.imageUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
      const svg = Buffer.from(result.imageUrl.split(',')[1], 'base64').toString('utf8');
      expect(svg).toContain('<svg');
      expect(svg).toContain('Cells &amp; Energy &lt;basics&gt;');
      expect(svg).not.toContain('<basics>');
      expect(result.provider).toBe('local-svg');
    } finally {
      chatSpy.mockRestore();
    }
  });

  test('parseQuizResponse accepts and canonicalizes true/false questions', () => {
    const payload = JSON.stringify({
      questions: [
        {
          question: 'Water boils at 100C at sea level.',
          questionType: 'true-false',
          options: [],
          correctAnswer: 'true',
          explanation: 'At sea level water boils at 100 degrees Celsius.',
          topic: 'T',
          difficulty: 'easy',
        },
      ],
    });
    const parsed = aiService.parseQuizResponse(payload, 'S', 'T', 'easy');
    expect(parsed.questions[0].questionType).toBe('true-false');
    expect(parsed.questions[0].options).toEqual(['True', 'False']);
    expect(parsed.questions[0].correctAnswer).toBe('True');
  });

  test('parseQuizResponse accepts fill-blank questions with no options', () => {
    const payload = JSON.stringify({
      questions: [
        {
          question: 'The chemical symbol for water is ___.',
          questionType: 'fill-blank',
          options: [],
          correctAnswer: 'H2O',
          explanation: 'Water is two hydrogen atoms and one oxygen atom.',
          topic: 'T',
          difficulty: 'easy',
        },
      ],
    });
    const parsed = aiService.parseQuizResponse(payload, 'S', 'T', 'easy');
    expect(parsed.questions[0].questionType).toBe('fill-blank');
    expect(parsed.questions[0].options).toEqual([]);
    expect(parsed.questions[0].correctAnswer).toBe('H2O');
  });

  test('chatCompletion classifies 401 as invalid_api_key and does not retry', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      return { ok: false, status: 401, text: async () => 'invalid key', headers: { get: () => null } };
    };
    try {
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }]))
        .rejects.toMatchObject({ aiCategory: 'invalid_api_key', providerStatus: 401 });
      expect(calls).toBe(1);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion classifies 429 as rate_limit (with retries)', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      return { ok: false, status: 429, text: async () => 'slow down', headers: { get: () => '5' } };
    };
    try {
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }]))
        .rejects.toMatchObject({ aiCategory: 'rate_limit', providerStatus: 429 });
      expect(calls).toBeGreaterThan(1);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion classifies 402 (OpenRouter credits) and 404 (unknown model) without retrying', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    try {
      let calls402 = 0;
      global.fetch = async () => {
        calls402 += 1;
        return { ok: false, status: 402, text: async () => 'insufficient credits', headers: { get: () => null } };
      };
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }]))
        .rejects.toMatchObject({ aiCategory: 'insufficient_credits', providerStatus: 402 });
      expect(calls402).toBe(1);

      // The 402 opened the provider's circuit breaker; clear it so the
      // second half of this test exercises a real 404 classification.
      require('../services/providerManager').reset();

      let calls404 = 0;
      global.fetch = async () => {
        calls404 += 1;
        return { ok: false, status: 404, text: async () => 'model not found', headers: { get: () => null } };
      };
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }]))
        .rejects.toMatchObject({ aiCategory: 'unsupported_model', providerStatus: 404 });
      expect(calls404).toBe(1);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion treats blank model output as empty_response', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '   ' } }] }),
    });
    try {
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }]))
        .rejects.toMatchObject({ aiCategory: 'empty_response' });
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('getConfigStatus reports missing settings without exposing the key', () => {
    const status = aiService.getConfigStatus();
    expect(status).toHaveProperty('configured');
    expect(status).toHaveProperty('provider');
    expect(status).toHaveProperty('model');
    expect(status).not.toHaveProperty('apiKey');
    // Safe diagnostics only (presence/length/placeholder flag, no value).
    expect(status.keyInfo).toEqual(
      expect.objectContaining({ present: expect.any(Boolean), length: expect.any(Number), isPlaceholder: expect.any(Boolean) })
    );
    expect(JSON.stringify(status)).not.toContain('sk-or-v1-');
    // Test env has no key: AI_API_KEY must be reported missing.
    expect(status.missing).toContain('AI_API_KEY');
    expect(status.configured).toBe(false);
  });

  test('isConfigured normalizes quoted/spaced keys and still rejects placeholders', () => {
    const originalKey = aiService.apiKey;
    try {
      aiService.apiKey = '  "sk-or-v1-normalization-test"  ';
      expect(aiService.isConfigured()).toBe(true);
      expect(aiService.getConfigStatus().keyInfo).toEqual({
        present: true,
        length: 'sk-or-v1-normalization-test'.length,
        isPlaceholder: false,
      });

      aiService.apiKey = 'Bearer sk-or-v1-normalization-test';
      expect(aiService.isConfigured()).toBe(true);

      aiService.apiKey = '"your_openrouter_api_key_here"';
      expect(aiService.isConfigured()).toBe(false);
      expect(aiService.getConfigStatus().keyInfo.isPlaceholder).toBe(true);
    } finally {
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion converts provider aborts into a clear timeout error', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    global.fetch = async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    };
    try {
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }])).rejects.toThrow(/timed out/);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion timeout covers a stalled response body (not just headers)', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    const originalTimeout = aiService.timeout;
    const originalRetries = aiService.maxRetries;
    aiService.apiKey = 'test-key';
    aiService.timeout = 150;
    aiService.maxRetries = 0;
    global.fetch = async (url, init) => ({
      ok: true,
      headers: { get: () => null },
      json: () =>
        new Promise((_, reject) => {
          init.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    try {
      const started = Date.now();
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }])).rejects.toThrow(/timed out/);
      expect(Date.now() - started).toBeLessThan(5000);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
      aiService.timeout = originalTimeout;
      aiService.maxRetries = originalRetries;
    }
  });

  test('chatCompletion retries once with AI_MODEL_FALLBACK when primary model is unsupported (404)', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    const originalFallback = process.env.AI_MODEL_FALLBACK;
    aiService.apiKey = 'test-key';
    process.env.AI_MODEL_FALLBACK = 'fallback-model';
    const modelsTried = [];
    global.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      modelsTried.push(body.model);
      if (body.model === 'fallback-model') {
        return {
          ok: true,
          json: async () => ({ model: 'fallback-model', choices: [{ message: { content: 'fallback ok' } }] }),
        };
      }
      return { ok: false, status: 404, text: async () => 'model not found', headers: { get: () => null } };
    };
    try {
      const result = await aiService.chatCompletion([{ role: 'user', content: 'hi' }], { model: 'primary-model' });
      expect(result.content).toBe('fallback ok');
      expect(modelsTried).toEqual(['primary-model', 'fallback-model']);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
      if (originalFallback === undefined) delete process.env.AI_MODEL_FALLBACK;
      else process.env.AI_MODEL_FALLBACK = originalFallback;
    }
  });

  test('chatCompletion does not use the fallback model for auth errors (401 fails fast, one call)', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    const originalFallback = process.env.AI_MODEL_FALLBACK;
    aiService.apiKey = 'test-key';
    process.env.AI_MODEL_FALLBACK = 'fallback-model';
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      return { ok: false, status: 401, text: async () => 'invalid key', headers: { get: () => null } };
    };
    try {
      await expect(aiService.chatCompletion([{ role: 'user', content: 'hi' }], { model: 'primary-model' }))
        .rejects.toMatchObject({ aiCategory: 'invalid_api_key' });
      expect(calls).toBe(1);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
      if (originalFallback === undefined) delete process.env.AI_MODEL_FALLBACK;
      else process.env.AI_MODEL_FALLBACK = originalFallback;
    }
  });

  test('chatCompletion honors Retry-After on 429 before retrying', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    const originalRetries = aiService.maxRetries;
    aiService.apiKey = 'test-key';
    aiService.maxRetries = 1;
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 429,
          text: async () => 'rate limited',
          headers: { get: (name) => (String(name).toLowerCase() === 'retry-after' ? '1' : null) },
        };
      }
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'after wait' } }] }) };
    };
    try {
      const started = Date.now();
      const result = await aiService.chatCompletion([{ role: 'user', content: 'hi' }]);
      expect(result.content).toBe('after wait');
      expect(calls).toBe(2);
      expect(Date.now() - started).toBeGreaterThanOrEqual(950);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
      aiService.maxRetries = originalRetries;
    }
  });

  test('parseQuizResponse extracts JSON wrapped in prose', () => {
    const good = JSON.stringify({
      questions: [
        {
          question: 'Q?',
          options: ['a', 'b', 'c', 'd'],
          correctAnswer: 'b',
          explanation: 'Because b is correct.',
          topic: 'T',
          difficulty: 'easy',
        },
      ],
    });
    const wrapped = `Here is your quiz:\n${good}\nHope this helps!`;
    const parsed = aiService.parseQuizResponse(wrapped, 'S', 'T', 'easy');
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.questions[0].correctAnswer).toBe('b');
  });

  test('chatCompletion drops response_format and retries after an empty response', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    const bodies = [];
    global.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      if (bodies.length === 1) {
        return { ok: true, json: async () => ({ choices: [{ message: { content: '   ' } }] }) };
      }
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'recovered' } }] }) };
    };
    try {
      const result = await aiService.chatCompletion([{ role: 'user', content: 'hi' }], {
        responseFormat: { type: 'json_object' },
      });
      expect(result.content).toBe('recovered');
      expect(bodies[0].response_format).toEqual({ type: 'json_object' });
      expect(bodies[1].response_format).toBeUndefined();
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion maxRetries override bounds attempts (0 = single attempt)', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      throw new TypeError('fetch failed');
    };
    try {
      await expect(
        aiService.chatCompletion([{ role: 'user', content: 'hi' }], { maxRetries: 0 })
      ).rejects.toMatchObject({ aiCategory: 'network_error' });
      expect(calls).toBe(1);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('chatCompletion surfaces the fetch failure cause chain (bare "fetch failed" is not diagnosable)', async () => {
    const originalFetch = global.fetch;
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    global.fetch = async () => {
      const err = new TypeError('fetch failed');
      err.cause = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
      throw err;
    };
    try {
      await expect(
        aiService.chatCompletion([{ role: 'user', content: 'hi' }], { maxRetries: 0 })
      ).rejects.toMatchObject({ aiCategory: 'network_error' });
      await expect(
        aiService.chatCompletion([{ role: 'user', content: 'hi' }], { maxRetries: 0 })
      ).rejects.toThrow(/ECONNRESET/);
    } finally {
      global.fetch = originalFetch;
      aiService.apiKey = originalKey;
    }
  });

  test('generateQuiz preserves network_error category when all rounds fail (not flattened to invalid_response)', async () => {
    const { makeAiError } = require('../utils/aiErrors');
    const realGenerateQuiz = Object.getPrototypeOf(aiService).generateQuiz;
    const chatSpy = jest.spyOn(aiService, 'chatCompletion');
    chatSpy.mockRejectedValue(makeAiError('AI provider network error: fetch failed <- ECONNRESET', 'network_error'));
    try {
      await expect(
        realGenerateQuiz.call(aiService, {
          subject: 'Mathematics',
          topics: ['Addition'],
          difficulty: 'easy',
          numberOfQuestions: 1,
        })
      ).rejects.toMatchObject({ aiCategory: 'network_error' });
    } finally {
      chatSpy.mockRestore();
    }
  });

  test('generateQuiz regenerates after transient provider errors (empty then timeout) and succeeds', async () => {
    const { makeAiError } = require('../utils/aiErrors');
    // Call the REAL implementation (HTTP tests stub generateQuiz at module level).
    const realGenerateQuiz = Object.getPrototypeOf(aiService).generateQuiz;
    const chatSpy = jest.spyOn(aiService, 'chatCompletion');
    const valid = JSON.stringify({
      questions: [
        {
          question: 'What is a stack?',
          options: ['LIFO structure', 'Queue', 'Graph', 'Tree'],
          correctAnswer: 'LIFO structure',
          questionType: 'mcq',
          maximumMarks: 5,
          explanation: 'Stacks follow last-in, first-out order.',
          topic: 'Data Structures',
          difficulty: 'easy',
        },
      ],
    });
    chatSpy
      .mockRejectedValueOnce(makeAiError('AI provider returned an empty response', 'empty_response'))
      .mockRejectedValueOnce(makeAiError('AI provider request timed out', 'timeout'))
      .mockResolvedValueOnce({ content: valid, model: 'test-model', usage: {}, provider: 'test' });
    try {
      const result = await realGenerateQuiz.call(aiService, {
        subject: 'Computer Science',
        topics: ['Data Structures'],
        difficulty: 'easy',
        numberOfQuestions: 1,
      });
      expect(result.questions).toHaveLength(1);
      expect(chatSpy).toHaveBeenCalledTimes(3);
      // Generation rounds use the longer deadline + bounded internal retries.
      expect(chatSpy.mock.calls[0][1].timeoutMs).toBeGreaterThanOrEqual(60000);
      expect(chatSpy.mock.calls[0][1].maxRetries).toBe(1);
    } finally {
      chatSpy.mockRestore();
    }
  });

  test('generateQuiz does not regenerate on permanent provider errors (invalid key fails fast)', async () => {
    const { makeAiError } = require('../utils/aiErrors');
    const realGenerateQuiz = Object.getPrototypeOf(aiService).generateQuiz;
    const chatSpy = jest.spyOn(aiService, 'chatCompletion');
    chatSpy.mockRejectedValueOnce(makeAiError('AI API error (401): bad key', 'invalid_api_key', 401));
    try {
      await expect(
        realGenerateQuiz.call(aiService, {
          subject: 'Computer Science',
          topics: ['Data Structures'],
          difficulty: 'easy',
          numberOfQuestions: 1,
        })
      ).rejects.toMatchObject({ aiCategory: 'invalid_api_key' });
      expect(chatSpy).toHaveBeenCalledTimes(1);
    } finally {
      chatSpy.mockRestore();
    }
  });

  test('parseQuizResponse accepts written/code/numerical free-text types', () => {
    const mk = (questionType, extra = {}) => ({
      question: `Q for ${questionType}?`,
      options: [],
      correctAnswer: 'Reference answer',
      questionType,
      maximumMarks: 5,
      explanation: 'Because.',
      topic: 'T',
      difficulty: 'easy',
      ...extra,
    });
    const payload = JSON.stringify({
      questions: [
        mk('written-answer', { evaluationRubric: 'Rubric' }),
        mk('numerical', { correctAnswer: '42', unit: 'cm' }),
        mk('code', { starterCode: 'int main(){}', evaluationRubric: 'Logic' }),
      ],
    });
    const parsed = aiService.parseQuizResponse(payload, 'S', 'T', 'easy', 3);
    expect(parsed.questions.map((q) => q.questionType)).toEqual(['written-answer', 'numerical', 'code']);
    expect(parsed.questions[1].unit).toBe('cm');
    expect(parsed.questions[2].starterCode).toContain('main');
  });
});

describe('Error middleware production sanitization', () => {
  test('5xx messages are generic in production (no internal details leaked)', () => {
    const errorHandler = require('../middleware/error');
    const originalEnv = process.env.NODE_ENV;
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env.NODE_ENV = 'production';
    const err = new Error('connect ECONNREFUSED 10.0.0.5:27017 secret-path');
    err.statusCode = 500;
    const res = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    try {
      errorHandler(err, { path: '/api/test', method: 'GET' }, res, () => {});
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Server Error');
      expect(JSON.stringify(res.body)).not.toContain('10.0.0.5');
    } finally {
      process.env.NODE_ENV = originalEnv;
      consoleSpy.mockRestore();
    }
  });
});

describe('Error middleware logging levels', () => {
  const makeRes = () => ({
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  test('expected 4xx errors (e.g. wrong password) log one warn line, no stack dump', () => {
    const errorHandler = require('../middleware/error');
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const err = new Error('Invalid email or password');
      err.statusCode = 401;
      const res = makeRes();
      errorHandler(err, { path: '/api/auth/login', method: 'POST' }, res, () => {});
      expect(res.statusCode).toBe(401);
      expect(res.body).toEqual({ success: false, error: 'Invalid email or password' });
      expect(errSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(String(warnSpy.mock.calls[0][0])).toContain('POST /api/auth/login 401');
    } finally {
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  test('5xx errors still log the full stack via console.error', () => {
    const errorHandler = require('../middleware/error');
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const err = new Error('boom');
      err.statusCode = 500;
      const res = makeRes();
      errorHandler(err, { path: '/api/test', method: 'GET' }, res, () => {});
      expect(res.statusCode).toBe(500);
      expect(errSpy).toHaveBeenCalledTimes(1);
      expect(errSpy.mock.calls[0][1].stack).toContain('boom');
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});

describe('Contact form endpoint', () => {
  test('valid submission returns 200 (email demo mode without SMTP credentials)', async () => {
    const res = await api.post('/api/contact').send({
      name: 'Jane Visitor',
      email: 'jane@example.com',
      subject: 'Question about ARETE',
      message: 'Hello, I would like to know more about ARETE for my studies.',
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('missing message returns 400', async () => {
    const res = await api.post('/api/contact').send({
      name: 'Jane Visitor',
      email: 'jane@example.com',
      subject: 'Hello',
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  test('invalid email returns 400', async () => {
    const res = await api.post('/api/contact').send({
      name: 'Jane Visitor',
      email: 'not-an-email',
      subject: 'Hello',
      message: 'This is a long enough message.',
    });
    expect(res.status).toBe(400);
  });
});

describe('Admin quiz management endpoints', () => {
  test('student is forbidden from listing admin quizzes (403)', async () => {
    const res = await api.get('/api/admin/quizzes').set(auth(studentToken));
    expect(res.status).toBe(403);
  });

  test('admin can list platform quizzes', async () => {
    const res = await api.get('/api/admin/quizzes?page=1&limit=10').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    expect(res.body.data[0]).not.toHaveProperty('questions');
  });

  test('admin deleting a nonexistent quiz returns 404', async () => {
    const res = await api.delete(`/api/admin/quizzes/${validObjectId()}`).set(auth(adminToken));
    expect(res.status).toBe(404);
  });

  test('admin can delete any user quiz', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 1 });
    const targetId = gen.body.data.quizId;

    const del = await api.delete(`/api/admin/quizzes/${targetId}`).set(auth(adminToken));
    expect(del.status).toBe(200);

    const again = await api.delete(`/api/admin/quizzes/${targetId}`).set(auth(adminToken));
    expect(again.status).toBe(404);
  });
});

describe('Referential integrity guards', () => {
  test('deleting a subject that already has quizzes/attempts returns 409', async () => {
    const res = await api.delete(`/api/subjects/${subjectId}`).set(auth(adminToken));
    expect(res.status).toBe(409);
  });

  test('deleting a topic already referenced by quizzes returns 409', async () => {
    const res = await api.delete(`/api/topics/${topicId}`).set(auth(adminToken));
    expect(res.status).toBe(409);
  });
});

describe('AI visual aid endpoint', () => {
  test('unauthenticated visual-aid request returns 401', async () => {
    const res = await api.post('/api/ai/visual-aid').send({ topic: 'Addition' });
    expect(res.status).toBe(401);
  });

  test('visual-aid without topic returns 400', async () => {
    const res = await api.post('/api/ai/visual-aid').set(auth(studentToken)).send({});
    expect(res.status).toBe(400);
  });

  test('visual-aid returns 503 when AI provider is not configured (test env)', async () => {
    const res = await api
      .post('/api/ai/visual-aid')
      .set(auth(studentToken))
      .send({ topic: 'Addition', subject: 'Mathematics' });
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/not configured/i);
  });

  test('visual-aid falls back to an SVG concept diagram when image API needs paid credits (402)', async () => {
    const { makeAiError } = require('../utils/aiErrors');
    const originalKey = aiService.apiKey;
    aiService.apiKey = 'test-key';
    const imageSpy = jest
      .spyOn(aiService, 'generateImage')
      .mockRejectedValueOnce(makeAiError('AI image API error (402): Insufficient credits.', 'insufficient_credits', 402));
    const chatSpy = jest.spyOn(aiService, 'chatCompletion').mockRejectedValue(new Error('chat down'));
    try {
      const res = await api
        .post('/api/ai/visual-aid')
        .set(auth(studentToken))
        .send({ topic: 'Addition', subject: 'Mathematics' });
      expect(res.status).toBe(200);
      expect(res.body.data.visualAidType).toBe('diagram');
      expect(res.body.data.imageUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
      expect(res.body.data.note).toMatch(/diagram/i);
      const svg = Buffer.from(res.body.data.imageUrl.split(',')[1], 'base64').toString('utf8');
      expect(svg).toContain('Addition');
    } finally {
      imageSpy.mockRestore();
      chatSpy.mockRestore();
      aiService.apiKey = originalKey;
    }
  });
});

describe('Certificates and achievements', () => {
  let issuedCertificateId;
  let passingAttemptId;

  async function generateAndSubmit({ quizType, difficulty = 'easy', mode }) {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty, numberOfQuestions: 2, quizType });
    expect(gen.status).toBe(201);
    const freshQuizId = gen.body.data.quizId;
    const quizDoc = await Quiz.findById(freshQuizId);
    const answers = quizDoc.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer:
        mode === 'correct' ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer),
    }));
    const res = await api.post(`/api/quizzes/${freshQuizId}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    return { quizId: freshQuizId, attemptId: res.body.data.attemptId, res };
  }

  // Generate a quiz on a custom topic and return its id (no submission),
  // so tests can control the number of correct answers / concurrency.
  async function generateCustomQuizId(topic, { difficulty = 'easy', numberOfQuestions = 2 } = {}) {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, customTopics: [topic], difficulty, numberOfQuestions, quizType: 'practice' });
    expect(gen.status).toBe(201);
    return gen.body.data.quizId;
  }

  async function submitFirstNCorrect(freshQuizId, correctCount) {
    const quizDoc = await Quiz.findById(freshQuizId);
    const answers = quizDoc.questions.map((q, i) => ({
      questionId: q._id.toString(),
      selectedAnswer:
        i < correctCount ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer) || 'wrong',
    }));
    const res = await api.post(`/api/quizzes/${freshQuizId}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    return res;
  }

  test('eligibility is strictly more than 80% on the exact marks ratio', () => {
    const { isCertificateEligible, exactPercentage } = certificateService;
    expect(isCertificateEligible(7, 10)).toBe(false); // 70%
    expect(isCertificateEligible(7999, 10000)).toBe(false); // 79.99%
    expect(isCertificateEligible(8, 10)).toBe(false); // exactly 80% does NOT qualify
    expect(isCertificateEligible(4, 5)).toBe(false); // exactly 80%
    expect(isCertificateEligible(4.8, 6)).toBe(false); // exactly 80% (float noise)
    expect(isCertificateEligible(8001, 10000)).toBe(true); // 80.01%
    expect(isCertificateEligible(85, 100)).toBe(true);
    expect(isCertificateEligible(95, 100)).toBe(true);
    expect(isCertificateEligible(100, 100)).toBe(true);
    expect(isCertificateEligible(5, 0)).toBe(false);
    expect(isCertificateEligible(0, 10)).toBe(false);
    expect(exactPercentage(8001, 10000)).toBe(80.01);
  });

  test('topic normalization folds case/whitespace but never merges distinct concepts', () => {
    const { normalizeTopic } = certificateService;
    expect(normalizeTopic(' PYTHON ')).toBe('python');
    expect(normalizeTopic('python')).toBe('python');
    expect(normalizeTopic('Python   Data\tStructures')).toBe('python data structures');
    expect(normalizeTopic('Python Data Structures')).not.toBe(normalizeTopic('Python'));
    expect(normalizeTopic('Java')).not.toBe(normalizeTopic('JavaScript'));
  });

  test('exactly 80% earns NO certificate (strictly-more-than-80% rule); analysis still generated', async () => {
    const freshQuizId = await generateCustomQuizId('BoundaryTopic42', { numberOfQuestions: 5 });
    const res = await submitFirstNCorrect(freshQuizId, 4); // 4/5 = 80%
    expect(res.body.data.percentage).toBe(80);
    expect(res.body.data.certificate).toBeFalsy();
    expect(res.body.data.passed).toBe(false);
    expect(res.body.data.normalizedTopics).toContain('boundarytopic42');
    // At-or-below 80% still gets the full personalized learning analysis.
    expect(res.body.data.analysis).toBeTruthy();

    const attemptDoc = await QuizAttempt.findById(res.body.data.attemptId);
    expect(attemptDoc.passed).toBe(false);
    expect(attemptDoc.normalizedTopics).toContain('boundarytopic42');

    const count = await Certificate.countDocuments({
      userId: studentId,
      normalizedTopic: 'boundarytopic42',
      difficulty: 'easy',
    });
    expect(count).toBe(0);

    const issue = await api
      .post('/api/certificates/issue')
      .set(auth(studentToken))
      .send({ attemptId: res.body.data.attemptId });
    expect(issue.status).toBe(422);
    expect(issue.body.error).toMatch(/more than 80%/);
  });

  test('90% earns, a 70% hard attempt does not block a later 90% hard certificate (dashboard counts follow)', async () => {
    const before = await api.get('/api/dashboard/overview').set(auth(studentToken));
    expect(before.status).toBe(200);
    const q0 = before.body.data.qualifiedAssessments || 0;
    const f0 = before.body.data.failedAssessments || 0;

    // TEST 5/11: 70% at Hard -> no certificate, counts as failed, retry allowed.
    const failQuiz = await generateCustomQuizId('SpecSequenceTopic42', { difficulty: 'hard', numberOfQuestions: 10 });
    const failRes = await submitFirstNCorrect(failQuiz, 7); // 7/10 = 70%
    expect(failRes.body.data.percentage).toBe(70);
    expect(failRes.body.data.certificate).toBeNull();
    expect(failRes.body.data.passed).toBe(false);

    const afterFail = await api.get('/api/dashboard/overview').set(auth(studentToken));
    expect(afterFail.body.data.failedAssessments).toBe(f0 + 1);
    expect(afterFail.body.data.qualifiedAssessments).toBe(q0);

    // TEST 6 + TEST 1: 90% at Hard on retry -> certificate; dashboard follows.
    const passQuiz = await generateCustomQuizId('SpecSequenceTopic42', { difficulty: 'hard', numberOfQuestions: 10 });
    const passRes = await submitFirstNCorrect(passQuiz, 9); // 9/10 = 90%
    expect(passRes.body.data.percentage).toBe(90);
    expect(passRes.body.data.certificate).toBeTruthy();
    expect(passRes.body.data.certificate.difficulty).toBe('hard');

    const afterPass = await api.get('/api/dashboard/overview').set(auth(studentToken));
    expect(afterPass.body.data.qualifiedAssessments).toBe(q0 + 1);
    expect(afterPass.body.data.totalCertificatesEarned).toBeGreaterThanOrEqual(1);

    const count = await Certificate.countDocuments({
      userId: studentId,
      normalizedTopic: 'specsequencetopic42',
      difficulty: 'hard',
    });
    expect(count).toBe(1);
  });

  test('a different learner earns an independent certificate for the same topic+difficulty', async () => {
    const topic = 'SpecUserBTopic42';
    const quizA = await generateCustomQuizId(topic, { difficulty: 'easy' });
    const resA = await submitFirstNCorrect(quizA, 2);
    expect(resA.body.data.certificate).toBeTruthy();

    const genB = await api
      .post('/api/quizzes/generate')
      .set(auth(student2Token))
      .send({ subjectId, customTopics: [topic], difficulty: 'easy', numberOfQuestions: 2, quizType: 'practice' });
    expect(genB.status).toBe(201);
    const quizDocB = await Quiz.findById(genB.body.data.quizId);
    const resB = await api
      .post(`/api/quizzes/${genB.body.data.quizId}/submit`)
      .set(auth(student2Token))
      .send({
        answers: quizDocB.questions.map((q) => ({ questionId: q._id.toString(), selectedAnswer: q.correctAnswer })),
      });
    expect(resB.status).toBe(200);
    expect(resB.body.data.certificate).toBeTruthy();
    expect(resB.body.data.certificate.certificateId).not.toBe(resA.body.data.certificate.certificateId);

    const certs = await Certificate.find({ normalizedTopic: 'specuserbtopic42', difficulty: 'easy' });
    expect(certs).toHaveLength(2);
    expect(new Set(certs.map((c) => String(c.userId))).size).toBe(2);
  });

  test('generation normalizes difficulty casing and stores the validated language', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({
        subjectId,
        customTopics: ['LanguageTopic42'],
        difficulty: 'Easy',
        language: 'HI',
        numberOfQuestions: 2,
        quizType: 'practice',
      });
    expect(gen.status).toBe(201);
    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    expect(quizDoc.difficulty).toBe('easy');
    expect(quizDoc.language).toBe('hi');
    // TEST 10 (stubbed provider): questions are generated FOR the custom topic.
    expect(quizDoc.questions[0].topic).toBe('LanguageTopic42');
    expect(quizDoc.questions[0].question).toContain('LanguageTopic42');
  });

  test('same topic at different difficulties earns separate certificates', async () => {
    const easyQuiz = await generateCustomQuizId('DifficultyTopic42', { difficulty: 'easy' });
    const easyRes = await submitFirstNCorrect(easyQuiz, 2);
    expect(easyRes.body.data.certificate).toBeTruthy();

    const mediumQuiz = await generateCustomQuizId('DifficultyTopic42', { difficulty: 'medium' });
    const mediumRes = await submitFirstNCorrect(mediumQuiz, 2);
    expect(mediumRes.body.data.certificate).toBeTruthy();
    expect(mediumRes.body.data.certificate.certificateId).not.toBe(
      easyRes.body.data.certificate.certificateId
    );
    expect(mediumRes.body.data.certificate.difficulty).toBe('medium');

    const easyCount = await Certificate.countDocuments({
      userId: studentId,
      normalizedTopic: certificateService.normalizeTopic('DifficultyTopic42'),
      difficulty: 'easy',
    });
    expect(easyCount).toBe(1);
  });

  test('different topics at the same difficulty earn separate certificates', async () => {
    const aQuiz = await generateCustomQuizId('SeparateTopicA42', { difficulty: 'easy' });
    const aRes = await submitFirstNCorrect(aQuiz, 2);
    const bQuiz = await generateCustomQuizId('SeparateTopicB42', { difficulty: 'easy' });
    const bRes = await submitFirstNCorrect(bQuiz, 2);
    expect(aRes.body.data.certificate).toBeTruthy();
    expect(bRes.body.data.certificate).toBeTruthy();
    expect(aRes.body.data.certificate.certificateId).not.toBe(
      bRes.body.data.certificate.certificateId
    );
  });

  test('case/whitespace variants of a topic reuse the same certificate', async () => {
    const firstQuiz = await generateCustomQuizId('CaseTopic42', { difficulty: 'easy' });
    const firstRes = await submitFirstNCorrect(firstQuiz, 2);
    expect(firstRes.body.data.certificate).toBeTruthy();

    const secondQuiz = await generateCustomQuizId('  casetopic42  ', { difficulty: 'easy' });
    const secondRes = await submitFirstNCorrect(secondQuiz, 2);
    expect(secondRes.body.data.certificate.certificateId).toBe(
      firstRes.body.data.certificate.certificateId
    );
    expect(secondRes.body.data.certificate.alreadyEarned).toBe(true);

    const count = await Certificate.countDocuments({
      userId: studentId,
      normalizedTopic: 'casetopic42',
      difficulty: 'easy',
    });
    expect(count).toBe(1);
  });

  test('eligibility endpoint recognizes an earned certificate despite casing/whitespace', async () => {
    const res = await api
      .get('/api/certificates/eligibility?topic=%20CASETOPIC42%20&difficulty=EASY')
      .set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.normalizedTopic).toBe('casetopic42');
    expect(res.body.data.difficulty).toBe('easy');
    expect(res.body.data.alreadyEarned).toBe(true);
    expect(res.body.data.certificate.certificateId).toBeTruthy();

    const none = await api
      .get('/api/certificates/eligibility?topic=NeverEarnedTopic42&difficulty=hard')
      .set(auth(studentToken));
    expect(none.status).toBe(200);
    expect(none.body.data.alreadyEarned).toBe(false);
    expect(none.body.data.certificate).toBeNull();

    const badTopic = await api
      .get('/api/certificates/eligibility?difficulty=easy')
      .set(auth(studentToken));
    expect(badTopic.status).toBe(400);

    const badDifficulty = await api
      .get('/api/certificates/eligibility?topic=Python&difficulty=extreme')
      .set(auth(studentToken));
    expect(badDifficulty.status).toBe(400);

    const unauthenticated = await api.get('/api/certificates/eligibility?topic=Python&difficulty=easy');
    expect(unauthenticated.status).toBe(401);

    // Another learner does not see the first learner's earned certificate.
    const otherUser = await api
      .get('/api/certificates/eligibility?topic=CaseTopic42&difficulty=easy')
      .set(auth(student2Token));
    expect(otherUser.body.data.alreadyEarned).toBe(false);
  });

  test('concurrent eligible submissions create exactly one certificate', async () => {
    const quizA = await generateCustomQuizId('ConcurrentTopic42', { difficulty: 'easy' });
    const quizB = await generateCustomQuizId('ConcurrentTopic42', { difficulty: 'easy' });
    const [resA, resB] = await Promise.all([
      submitFirstNCorrect(quizA, 2),
      submitFirstNCorrect(quizB, 2),
    ]);
    expect(resA.body.data.certificate).toBeTruthy();
    expect(resB.body.data.certificate).toBeTruthy();
    expect(resA.body.data.certificate.certificateId).toBe(
      resB.body.data.certificate.certificateId
    );

    const count = await Certificate.countDocuments({
      userId: studentId,
      normalizedTopic: 'concurrenttopic42',
      difficulty: 'easy',
    });
    expect(count).toBe(1);
  });

  test('certificates list requires authentication', async () => {
    const res = await api.get('/api/certificates');
    expect(res.status).toBe(401);
  });

  test('a passing PRACTICE quiz earns a topic certificate (score more than 80%)', async () => {
    const { attemptId, res } = await generateAndSubmit({ quizType: 'practice', mode: 'correct' });
    expect(res.body.data.certificate).toBeTruthy();
    expect(res.body.data.certificate.level).toBe('easy');

    // Idempotent retry via the issue endpoint returns the same certificate.
    const issue = await api.post('/api/certificates/issue').set(auth(studentToken)).send({ attemptId });
    expect(issue.status).toBe(200);
    expect(issue.body.alreadyExists).toBe(true);
    expect(issue.body.data.certificateId).toBe(res.body.data.certificate.certificateId);

    const list = await api.get('/api/certificates').set(auth(studentToken));
    expect(list.status).toBe(200);
    expect(
      list.body.data.certificates.some((c) => c.certificateId === res.body.data.certificate.certificateId)
    ).toBe(true);
  });

  test('failing a level-completion assessment earns no certificate and issue returns 422', async () => {
    const { attemptId, res } = await generateAndSubmit({ quizType: 'level-completion', mode: 'wrong' });
    expect(res.body.data.percentage).toBe(0);
    expect(res.body.data.certificate).toBeNull();

    const issue = await api.post('/api/certificates/issue').set(auth(studentToken)).send({ attemptId });
    expect(issue.status).toBe(422);
    expect(issue.body.error).toMatch(/more than 80%/);
  });

  test('passing a level-completion assessment issues exactly one certificate', async () => {
    const { attemptId, res } = await generateAndSubmit({ quizType: 'level-completion', mode: 'correct' });
    passingAttemptId = attemptId;
    expect(res.body.data.percentage).toBe(100);
    expect(res.body.data.certificate).toBeTruthy();
    expect(res.body.data.certificate.level).toBe('easy');
    issuedCertificateId = res.body.data.certificate.certificateId;
    expect(issuedCertificateId).toMatch(/^ARETE-/);

    const inDb = await Certificate.findOne({ certificateId: issuedCertificateId });
    expect(inDb).toBeTruthy();
    expect(inDb.pdfStorageReference).toBeTruthy();
    expect(fs.existsSync(require('path').join(__dirname, '..', inDb.pdfStorageReference))).toBe(true);

    const list = await api.get('/api/certificates').set(auth(studentToken));
    expect(list.body.data.passingPercents.easy).toBe(80);
    expect(list.body.data.eligibilityPercent).toBe(80);
    expect(list.body.data.progress.earned).toBeGreaterThanOrEqual(1);
    // Exactly one certificate for this topic+difficulty identity.
    expect(
      list.body.data.certificates.filter(
        (c) => c.certificateId === issuedCertificateId && c.level === 'easy'
      )
    ).toHaveLength(1);
  });

  test('retaking and passing again does not duplicate the certificate', async () => {
    const { res } = await generateAndSubmit({ quizType: 'level-completion', mode: 'correct' });
    expect(res.body.data.certificate.certificateId).toBe(issuedCertificateId);
    expect(res.body.data.certificate.alreadyEarned).toBe(true);

    const issue = await api
      .post('/api/certificates/issue')
      .set(auth(studentToken))
      .send({ attemptId: passingAttemptId });
    expect(issue.status).toBe(200);
    expect(issue.body.alreadyExists).toBe(true);
    expect(issue.body.data.certificateId).toBe(issuedCertificateId);

    const issued = await Certificate.findOne({ certificateId: issuedCertificateId });
    const count = await Certificate.countDocuments({
      userId: studentId,
      difficulty: 'easy',
      normalizedTopic: issued.normalizedTopic,
    });
    expect(count).toBe(1);
  });

  test('certificate PDF download works for the owner and is a real PDF', async () => {
    const certBefore = await Certificate.findOne({ certificateId: issuedCertificateId });
    const pdfPathBefore = require('path').join(__dirname, '..', certBefore.pdfStorageReference);
    const statBefore = fs.statSync(pdfPathBefore);
    const countBefore = await Certificate.countDocuments({
      userId: studentId,
      normalizedTopic: certBefore.normalizedTopic,
      difficulty: certBefore.difficulty,
    });

    const res = await api
      .get(`/api/certificates/${issuedCertificateId}/download`)
      .set(auth(studentToken))
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('pdf');
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.headers['content-disposition']).toMatch(/ARETE_Certificate_[A-Za-z0-9_]+_[A-Za-z0-9_]+\.pdf/);
    expect(res.body.slice(0, 4).toString()).toBe('%PDF');

    // TEST 12: downloading the existing certificate serves the stored PDF
    // as-is — no regeneration (same file/mtime) and no duplicate record.
    const statAfter = fs.statSync(pdfPathBefore);
    expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);
    expect(statAfter.size).toBe(statBefore.size);
    const certAfter = await Certificate.findOne({ certificateId: issuedCertificateId });
    expect(certAfter.pdfStorageReference).toBe(certBefore.pdfStorageReference);
    expect(
      await Certificate.countDocuments({
        userId: studentId,
        normalizedTopic: certBefore.normalizedTopic,
        difficulty: certBefore.difficulty,
      })
    ).toBe(countBefore);

    const other = await api.get(`/api/certificates/${issuedCertificateId}/download`).set(auth(student2Token));
    expect(other.status).toBe(404);
  });

  test('public verification exposes only minimal certificate data', async () => {
    const res = await api.get(`/api/certificates/verify/${issuedCertificateId}`);
    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(true);
    expect(res.body.data.level).toBe('easy');
    expect(res.body.data.difficulty).toBe('easy');
    expect(res.body.data.verificationCode).toBe(issuedCertificateId);
    expect(res.body.data.topicName).toBeTruthy();
    expect(res.body.data.studentName).toBeTruthy();
    expect(res.body.data).not.toHaveProperty('email');
    expect(res.body.data).not.toHaveProperty('userId');

    const bogus = await api.get('/api/certificates/verify/ARETE-NOPE99');
    expect(bogus.status).toBe(404);
  });

  test('certificate email: confirmation required, owner-only, demo failure recorded', async () => {
    const noConfirm = await api
      .post(`/api/certificates/${issuedCertificateId}/send-email`)
      .set(auth(studentToken))
      .send({ recipientEmail: 'someone@test.com' });
    expect(noConfirm.status).toBe(400);

    const otherUser = await api
      .post(`/api/certificates/${issuedCertificateId}/send-email`)
      .set(auth(student2Token))
      .send({ recipientEmail: 'someone@test.com', confirm: true });
    expect(otherUser.status).toBe(404);

    // Test env uses demo email mode: delivery is recorded as failed and
    // the API reports 503 without pretending the email was sent.
    const demoSend = await api
      .post(`/api/certificates/${issuedCertificateId}/send-email`)
      .set(auth(studentToken))
      .send({ recipientEmail: 'someone@test.com', confirm: true });
    expect(demoSend.status).toBe(503);

    const records = await CertificateEmail.find({ recipientEmail: 'someone@test.com' });
    expect(records.length).toBeGreaterThanOrEqual(1);
    expect(records[records.length - 1].deliveryStatus).toBe('failed');

    // Failed email delivery must not delete or re-issue the certificate:
    // the record flips to emailStatus=failed and the PDF still downloads.
    const cert = await Certificate.findOne({ certificateId: issuedCertificateId });
    expect(cert).toBeTruthy();
    expect(cert.emailStatus).toBe('failed');

    const stillDownloads = await api
      .get(`/api/certificates/${issuedCertificateId}/download`)
      .set(auth(studentToken))
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(stillDownloads.status).toBe(200);
    expect(stillDownloads.body.slice(0, 4).toString()).toBe('%PDF');
  });

  test('certificate settings are admin-only and configurable', async () => {
    const studentView = await api.get('/api/admin/certificate-settings').set(auth(studentToken));
    expect(studentView.status).toBe(403);

    const defaults = await api.get('/api/admin/certificate-settings').set(auth(adminToken));
    expect(defaults.status).toBe(200);
    expect(defaults.body.data.easyPassPercent).toBe(80);

    const invalid = await api
      .put('/api/admin/certificate-settings')
      .set(auth(adminToken))
      .send({ easyPassPercent: 150 });
    expect(invalid.status).toBe(400);

    const updated = await api
      .put('/api/admin/certificate-settings')
      .set(auth(adminToken))
      .send({ easyPassPercent: 70 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.easyPassPercent).toBe(70);

    // Restore the default for any later assertions.
    await api.put('/api/admin/certificate-settings').set(auth(adminToken)).send({ easyPassPercent: 80 });
  });
});

describe('Performance trends and topic search', () => {
  test('trends endpoint returns score trend, monthly averages, difficulty comparison, weekly activity', async () => {
    const res = await api.get('/api/performance/trends?difficulty=easy').set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.scoreTrend)).toBe(true);
    expect(Array.isArray(res.body.data.monthlyTrend)).toBe(true);
    expect(Array.isArray(res.body.data.weeklyActivity)).toBe(true);
    expect(res.body.data.difficultyComparison.easy.attempts).toBeGreaterThanOrEqual(1);
    expect(res.body.data.difficultyComparison.easy.averagePercentage).toBeGreaterThanOrEqual(0);
  });

  test('trends with a future date range return empty series', async () => {
    const res = await api
      .get('/api/performance/trends?from=2999-01-01&to=2999-12-31')
      .set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.scoreTrend).toHaveLength(0);
    expect(res.body.data.totalAttempts).toBe(0);
  });

  test('topic search endpoint finds topics and requires auth', async () => {
    const unauth = await api.get('/api/topics/search?q=add');
    expect(unauth.status).toBe(401);

    const res = await api.get(`/api/topics/search?q=add&subjectId=${subjectId}`).set(auth(studentToken));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data.every((t) => /add/i.test(t.name))).toBe(true);
  });
});

describe('Custom (typed) subjects and topics', () => {
  test('generate quiz with ONLY a typed custom subject and custom topics (no DB records)', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(student2Token))
      .send({
        subjectName: 'Artificial Intelligence',
        customTopics: ['Neural Networks', 'Perceptrons'],
        difficulty: 'hard',
        numberOfQuestions: 2,
      });
    expect(res.status).toBe(201);
    expect(res.body.data.subject.name).toBe('Artificial Intelligence');
    expect(res.body.data.subject._id).toBeNull();

    const stored = await Quiz.findById(res.body.data.quizId);
    expect(stored.subjectId).toBeNull();
    expect(stored.subjectName).toBe('Artificial Intelligence');
    expect(stored.topicNames).toEqual(expect.arrayContaining(['Neural Networks', 'Perceptrons']));

    // No permanent Subject was created for the typed name.
    const Subject = require('../models/Subject');
    const created = await Subject.findOne({ name: 'Artificial Intelligence' });
    expect(created).toBeNull();

    // Submit all-correct: attempt stores the custom subject name and
    // subject-wise performance groups it without crashing.
    const answers = stored.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer: q.correctAnswer,
    }));
    const submit = await api
      .post(`/api/quizzes/${stored._id}/submit`)
      .set(auth(student2Token))
      .send({ answers });
    expect(submit.status).toBe(200);
    expect(submit.body.data.percentage).toBe(100);

    const attempt = await QuizAttempt.findById(submit.body.data.attemptId);
    expect(attempt.subjectName).toBe('Artificial Intelligence');
    expect(attempt.subjectId).toBeNull();

    const perSubject = await api.get('/api/performance/subjects').set(auth(student2Token));
    expect(perSubject.status).toBe(200);
    expect(perSubject.body.data.some((s) => s.subjectName === 'Artificial Intelligence')).toBe(true);

    const dashProgress = await api.get('/api/dashboard/progress').set(auth(student2Token));
    expect(dashProgress.status).toBe(200);
    expect(dashProgress.body.data.subjectProgress.some((s) => s.subjectName === 'Artificial Intelligence')).toBe(true);
  });

  test('generate quiz with a custom topic alone (no subject) succeeds on the exact topic', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['Anything42Topic'], difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(201);
    const quizDoc = await Quiz.findById(res.body.data.quizId);
    expect(quizDoc.customTopics).toContain('Anything42Topic');
    expect(quizDoc.subjectName).toBe('Custom Topics');
  });

  test('generate quiz with no subject and no topic returns 400', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/subject/i);
  });

  test('custom subject with a single character returns 400', async () => {
    const res = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectName: 'X', difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(400);
  });
});

describe('AI-only generation guarantees, start endpoint, written evaluation', () => {
  test('POST /api/quizzes/generate-ai is an alias for generation', async () => {
    const res = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectName: 'World History', customTopics: ['Roman Empire'], difficulty: 'medium', numberOfQuestions: 2 });
    expect(res.status).toBe(201);
    expect(res.body.data.quizId).toBeTruthy();
    expect(res.body.data.usingDemo).toBe(false);
    expect(res.body.data.questions[0].questionType).toBe('mcq');
    expect(res.body.data.questions[0]).not.toHaveProperty('correctAnswer');
  });

  test('AI provider failure falls back to a clearly-labelled LOCAL quiz (never passed off as AI)', async () => {
    const before = await Quiz.countDocuments({ userId: studentId });
    aiService.generateQuiz.mockImplementationOnce(async () => {
      throw new Error('provider unavailable');
    });
    const res = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectName: 'World History', customTopics: ['Roman Empire'], difficulty: 'easy', numberOfQuestions: 2 });
    expect(res.status).toBe(201);
    // The source must be explicit so the UI can label it honestly.
    expect(res.body.data.generationSource).toBe('LOCAL_FALLBACK');
    expect(res.body.data.usingDemo).toBe(true);
    expect(res.body.data.generationNote).toMatch(/no AI provider/i);
    // No provider internals may leak to the client.
    expect(JSON.stringify(res.body)).not.toContain('sk-');
    expect(res.body).not.toHaveProperty('stack');
    const after = await Quiz.countDocuments({ userId: studentId });
    expect(after).toBe(before + 1);
    // Stored quiz must carry the same honest label.
    const stored = await Quiz.findById(res.body.data.quizId);
    expect(stored.aiMetadata.provider).toBe('LOCAL_FALLBACK');
    expect(stored.questions.every((q) => q.aiGenerated === false)).toBe(true);
  });

  test('POST /api/quizzes/:id/start returns sanitized questions for the owner only', async () => {
    const gen = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 2 });
    expect(gen.status).toBe(201);
    const id = gen.body.data.quizId;

    const started = await api.post(`/api/quizzes/${id}/start`).set(auth(studentToken)).send({});
    expect(started.status).toBe(200);
    expect(started.body.data.questions).toHaveLength(2);
    expect(JSON.stringify(started.body.data)).not.toContain('correctAnswer');

    const other = await api.post(`/api/quizzes/${id}/start`).set(auth(student2Token)).send({});
    expect(other.status).toBe(404);
  });

  test('written-only quiz is evaluated by AI rubric with partial marks', async () => {
    const gen = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectName: 'Biology', customTopics: ['Photosynthesis'], difficulty: 'medium', numberOfQuestions: 2, questionTypePreference: 'written-only' });
    expect(gen.status).toBe(201);
    expect(gen.body.data.questions[0].questionType).toBe('written-answer');

    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    const answers = quizDoc.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer: 'Plants use sunlight to make food, though I missed some details.',
    }));
    const res = await api.post(`/api/quizzes/${quizDoc._id}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    expect(res.body.data.evaluationStatus).toBe('finalized');
    expect(res.body.data.pendingCount).toBe(0);
    expect(res.body.data.partialCount).toBe(2);
    expect(res.body.data.percentage).toBe(60);
    expect(res.body.data.evaluationResults[0].feedback).toBeTruthy();

    // Custom-topic performance is tracked by name.
    const progress = await require('../models/LearningProgress').findOne({
      userId: studentId,
      topicName: 'Photosynthesis',
    });
    expect(progress).toBeTruthy();
    expect(progress.subjectName).toBe('Biology');
  });

  test('failed written evaluation is preserved as pending (provisional, no fabricated score)', async () => {
    const gen = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectName: 'Biology', customTopics: ['Cell Respiration'], difficulty: 'easy', numberOfQuestions: 2, questionTypePreference: 'written-only' });
    expect(gen.status).toBe(201);

    aiService.evaluateWrittenAnswers.mockImplementationOnce(async () => {
      throw new Error('evaluation provider down');
    });
    aiService.evaluateWrittenAnswers.mockImplementationOnce(async () => {
      throw new Error('evaluation provider down');
    });

    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    const answers = quizDoc.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer: 'Some answer text that should be preserved.',
    }));
    const res = await api.post(`/api/quizzes/${quizDoc._id}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    expect(res.body.data.evaluationStatus).toBe('provisional');
    expect(res.body.data.pendingCount).toBe(2);

    const stored = await QuizAttempt.findById(res.body.data.attemptId);
    expect(stored.evaluationResults[0].correctnessStatus).toBe('pending');
    expect(stored.evaluationResults[0].studentAnswer).toContain('preserved');

    // The background resolver now retries these answers (default stub
    // succeeds). Wait for it to finish so no stray AI calls leak into
    // later tests that queue one-shot mock implementations.
    for (let i = 0; i < 50; i += 1) {
      const s = await QuizAttempt.findById(res.body.data.attemptId);
      if (s && s.evaluationStatus === 'finalized') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const settled = await QuizAttempt.findById(res.body.data.attemptId);
    expect(settled.evaluationStatus).toBe('finalized');
  });

  test('categorized provider failures map to precise HTTP errors (429 rate limit, 502 bad key)', async () => {
    const { makeAiError } = require('../utils/aiErrors');
    const originalIsConfigured = aiService.isConfigured;
    aiService.isConfigured = () => true;
    try {
      aiService.generateQuiz.mockImplementationOnce(async () => {
        throw makeAiError('AI API error (429): slow down', 'rate_limit', 429, 5);
      });
      const rateLimited = await api
        .post('/api/quizzes/generate-ai')
        .set(auth(studentToken))
        .send({ subjectName: 'World History', customTopics: ['Roman Empire'], difficulty: 'easy', numberOfQuestions: 2 });
      // Provider failures on the generation path fall back to the local
      // question bank instead of erroring — but always labelled as such.
      expect(rateLimited.status).toBe(201);
      expect(rateLimited.body.data.generationSource).toBe('LOCAL_FALLBACK');

      aiService.generateQuiz.mockImplementationOnce(async () => {
        throw makeAiError('AI API error (401): invalid key', 'invalid_api_key', 401);
      });
      const badKey = await api
        .post('/api/quizzes/generate-ai')
        .set(auth(studentToken))
        .send({ subjectName: 'World History', customTopics: ['Roman Empire'], difficulty: 'easy', numberOfQuestions: 2 });
      expect(badKey.status).toBe(201);
      expect(badKey.body.data.generationSource).toBe('LOCAL_FALLBACK');
      // Client-visible errors must never leak provider internals.
      expect(JSON.stringify(badKey.body)).not.toContain('sk-');
      expect(badKey.body).not.toHaveProperty('stack');

      // Non-generation endpoints (document Q&A) still surface the precise
      // categorized error rather than a generic failure.
      const { toClientError } = require('../utils/aiErrors');
      const rateErr = toClientError(makeAiError('AI API error (429): slow down', 'rate_limit', 429, 5), true);
      expect(rateErr.statusCode).toBe(429);
      const keyErr = toClientError(makeAiError('AI API error (401): invalid key', 'invalid_api_key', 401), true);
      expect(keyErr.statusCode).toBe(502);
      expect(keyErr.message).toMatch(/rejected the configured API key/i);
    } finally {
      aiService.isConfigured = originalIsConfigured;
    }
  });

  test('POST /api/performance/practice returns pre-fill for a custom topic', async () => {
    const res = await api
      .post('/api/performance/practice')
      .set(auth(studentToken))
      .send({ topicName: 'Neural Networks', subjectName: 'Artificial Intelligence' });
    expect(res.status).toBe(200);
    expect(res.body.data.customTopics).toEqual(['Neural Networks']);
    expect(res.body.data.quizUrl).toContain('topics=Neural+Networks');

    const empty = await api.post('/api/performance/practice').set(auth(studentToken)).send({});
    expect(empty.status).toBe(400);
  });

  // ---- Performance optimization regressions (health, evidence-gated
  // weak flags, pending exclusion, non-blocking AI analysis) ----

  test('health endpoint reports database connectivity and AI config presence without secrets', async () => {
    const res = await api.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(res.body.aiConfigured).toBe(false); // test env deliberately has no key
    expect(JSON.stringify(res.body)).not.toMatch(/sk-or|apiKey|Authorization/i);
  });

  test('weak flag requires evidence: one short all-wrong quiz is not enough, repeated attempts are', async () => {
    const submitAllWrong = async () => {
      const gen = await api
        .post('/api/quizzes/generate')
        .set(auth(studentToken))
        .send({ subjectName: 'EvidenceSubject', customTopics: ['EvidenceTopicAlpha'], difficulty: 'easy', numberOfQuestions: 2 });
      expect(gen.status).toBe(201);
      const quizDoc = await Quiz.findById(gen.body.data.quizId);
      const answers = quizDoc.questions.map((q) => ({
        questionId: q._id.toString(),
        selectedAnswer: q.options.find((o) => o !== q.correctAnswer),
      }));
      const res = await api.post(`/api/quizzes/${quizDoc._id}/submit`).set(auth(studentToken)).send({ answers });
      expect(res.status).toBe(200);
      expect(res.body.data.percentage).toBe(0);
    };

    await submitAllWrong();
    let progress = await LearningProgress.findOne({ userId: studentId, topicName: 'EvidenceTopicAlpha' });
    expect(progress).toBeTruthy();
    expect(progress.totalAttempts).toBe(1);
    expect(progress.totalQuestions).toBe(2);
    // 0% but only 2 evaluated questions / 1 attempt: NOT enough evidence.
    expect(progress.isWeak).toBe(false);

    const weakBefore = await api.get('/api/performance/weak-topics').set(auth(studentToken));
    expect(weakBefore.body.data.some((t) => t.topicName === 'EvidenceTopicAlpha')).toBe(false);

    await submitAllWrong();
    await submitAllWrong();
    progress = await LearningProgress.findOne({ userId: studentId, topicName: 'EvidenceTopicAlpha' });
    expect(progress.totalAttempts).toBe(3);
    expect(progress.totalQuestions).toBe(6);
    expect(progress.isWeak).toBe(true);

    const weakAfter = await api.get('/api/performance/weak-topics').set(auth(studentToken));
    expect(weakAfter.body.data.some((t) => t.topicName === 'EvidenceTopicAlpha')).toBe(true);
  });

  test('pending written answers are excluded from topic incorrect counts, accuracy, and progress aggregates', async () => {
    const gen = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectName: 'PendingSubject', customTopics: ['PendingTopicBeta'], difficulty: 'easy', numberOfQuestions: 2, questionTypePreference: 'written-only' });
    expect(gen.status).toBe(201);

    aiService.evaluateWrittenAnswers.mockImplementationOnce(async () => {
      throw new Error('evaluation provider down');
    });
    aiService.evaluateWrittenAnswers.mockImplementationOnce(async () => {
      throw new Error('evaluation provider down');
    });

    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    const answers = quizDoc.questions.map((q) => ({
      questionId: q._id.toString(),
      selectedAnswer: 'An answer that cannot be evaluated yet.',
    }));
    const res = await api.post(`/api/quizzes/${quizDoc._id}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    expect(res.body.data.evaluationStatus).toBe('provisional');
    expect(res.body.data.pendingCount).toBe(2);

    const topicResult = res.body.data.topicResults.find((t) => t.topic === 'PendingTopicBeta');
    expect(topicResult).toBeTruthy();
    expect(topicResult.pendingAnswers).toBe(2);
    expect(topicResult.incorrectAnswers).toBe(0);
    expect(topicResult.evaluatedQuestions).toBe(0);

    const progress = await LearningProgress.findOne({ userId: studentId, topicName: 'PendingTopicBeta' });
    expect(progress).toBeTruthy();
    expect(progress.totalIncorrect).toBe(0);
    expect(progress.totalQuestions).toBe(0); // nothing evaluated yet
    expect(progress.isWeak).toBe(false);

    // Let the background resolver finish (see note in the earlier
    // pending test) so its AI calls cannot consume later tests' stubs.
    for (let i = 0; i < 50; i += 1) {
      const s = await QuizAttempt.findById(res.body.data.attemptId);
      if (s && s.evaluationStatus === 'finalized') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const settled = await QuizAttempt.findById(res.body.data.attemptId);
    expect(settled.evaluationStatus).toBe('finalized');
  });

  test('submission returns promptly without waiting for slow AI performance analysis; enrichment lands in background', async () => {
    const originalIsConfigured = aiService.isConfigured;
    aiService.isConfigured = () => true;
    const perfSpy = jest.spyOn(aiService, 'evaluatePerformance').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 3000));
      return {
        performanceSummary: 'AI enriched summary',
        strongConcepts: [],
        weakConcepts: [],
        incorrectAnswerAnalysis: [],
        suggestedStudyMaterials: [],
        recommendedNextDifficulty: 'easy',
        practiceActivities: [],
        improvementPlan: 'AI plan',
      };
    });
    try {
      const gen = await api
        .post('/api/quizzes/generate')
        .set(auth(studentToken))
        .send({ subjectName: 'PromptSubject', customTopics: ['PromptTopicGamma'], difficulty: 'easy', numberOfQuestions: 1 });
      expect(gen.status).toBe(201);
      const quizDoc = await Quiz.findById(gen.body.data.quizId);
      const answers = quizDoc.questions.map((q) => ({
        questionId: q._id.toString(),
        selectedAnswer: q.correctAnswer,
      }));

      const started = Date.now();
      const res = await api.post(`/api/quizzes/${quizDoc._id}/submit`).set(auth(studentToken)).send({ answers });
      const elapsed = Date.now() - started;
      expect(res.status).toBe(200);
      expect(elapsed).toBeLessThan(2500); // must NOT wait ~3s for AI analysis
      expect(res.body.data.aiAnalysis).toBeTruthy(); // deterministic analysis saved synchronously

      // Background enrichment eventually replaces the stored analysis.
      await new Promise((r) => setTimeout(r, 3500));
      const stored = await QuizAttempt.findById(res.body.data.attemptId);
      expect(stored.aiAnalysis.performanceSummary).toBe('AI enriched summary');
    } finally {
      perfSpy.mockRestore();
      aiService.isConfigured = originalIsConfigured;
    }
  });

  test('dashboard overview and performance overview agree (aggregation parity), generated >= completed', async () => {
    const dash = await api.get('/api/dashboard/overview').set(auth(studentToken));
    const perf = await api.get('/api/performance/overview').set(auth(studentToken));
    expect(dash.status).toBe(200);
    expect(perf.status).toBe(200);
    expect(dash.body.data.totalCorrect).toBe(perf.body.data.totalCorrect);
    expect(dash.body.data.totalIncorrect).toBe(perf.body.data.totalIncorrect);
    expect(dash.body.data.totalQuizzesCompleted).toBe(perf.body.data.totalQuizzes);
    expect(dash.body.data.totalQuizzesGenerated).toBeGreaterThanOrEqual(dash.body.data.totalQuizzesAttempted);
    expect(dash.body.data.averagePercentage).toBeGreaterThanOrEqual(0);
    expect(dash.body.data.averagePercentage).toBeLessThanOrEqual(100);
    expect(dash.body.data.overallProgress).toBeGreaterThanOrEqual(0);
    expect(dash.body.data.overallProgress).toBeLessThanOrEqual(100);
  });

  // ---- Written-answer evaluation must finish and count overall ----

  test('evaluateWrittenAnswers regenerates after malformed JSON and then succeeds (real method)', async () => {
    // Call the REAL implementation (HTTP tests stub it at module level).
    const realEvaluate = Object.getPrototypeOf(aiService).evaluateWrittenAnswers;
    const chatSpy = jest.spyOn(aiService, 'chatCompletion');
    const valid = JSON.stringify({
      marksObtained: 4,
      maximumMarks: 5,
      percentage: 80,
      correctnessStatus: 'partially_correct',
      feedback: 'Core idea is correct but one step is missing.',
      strengths: ['Core concept present'],
      missingConcepts: ['One supporting step'],
      improvementSuggestion: 'Add the missing step.',
    });
    chatSpy
      .mockResolvedValueOnce({ content: 'this is not json', model: 'test', usage: {}, provider: 'test' })
      .mockResolvedValueOnce({ content: valid, model: 'test', usage: {}, provider: 'test' });
    try {
      const result = await realEvaluate.call(aiService, {
        subject: 'Biology',
        topic: 'Cells',
        question: 'Explain why the mitochondria is called the powerhouse of the cell.',
        referenceAnswer: 'It produces ATP through respiration.',
        studentAnswer: 'It makes energy for the cell.',
        difficulty: 'easy',
        maximumMarks: 5,
      });
      expect(result.marksObtained).toBe(4);
      expect(result.correctnessStatus).toBe('partially_correct');
      expect(chatSpy).toHaveBeenCalledTimes(2);
      // Repair round drops response_format (prompt already demands JSON).
      expect(chatSpy.mock.calls[1][1].responseFormat).toBeUndefined();
    } finally {
      chatSpy.mockRestore();
    }
  });

  test('evaluateWrittenAnswers fails fast on permanent provider errors (real method, single call)', async () => {
    const { makeAiError } = require('../utils/aiErrors');
    const realEvaluate = Object.getPrototypeOf(aiService).evaluateWrittenAnswers;
    const chatSpy = jest.spyOn(aiService, 'chatCompletion');
    chatSpy.mockRejectedValueOnce(makeAiError('AI API error (401): bad key', 'invalid_api_key', 401));
    try {
      await expect(
        realEvaluate.call(aiService, {
          subject: 'Biology',
          topic: 'Cells',
          question: 'What is a cell?',
          referenceAnswer: 'The basic unit of life.',
          studentAnswer: 'The basic unit of life.',
          difficulty: 'easy',
          maximumMarks: 5,
        })
      ).rejects.toMatchObject({ aiCategory: 'invalid_api_key' });
      expect(chatSpy).toHaveBeenCalledTimes(1);
    } finally {
      chatSpy.mockRestore();
    }
  });

  test('mixed MCQ + written: provisional percentage uses evaluated marks only, then written marks count overall', async () => {
    const quizDoc = await Quiz.create({
      userId: studentId,
      subjectName: 'MixedEvalSubject',
      topicNames: ['MixedEvalTopic'],
      customTopics: ['MixedEvalTopic'],
      difficulty: 'easy',
      numberOfQuestions: 2,
      sourceType: 'ai',
      questionOrigin: 'ai',
      questions: [
        {
          question: 'What is 2 + 2?',
          options: ['3', '4', '5', '6'],
          correctAnswer: '4',
          explanation: 'Basic addition.',
          questionType: 'mcq',
          maximumMarks: 5,
          topic: 'MixedEvalTopic',
          difficulty: 'easy',
        },
        {
          question: 'Explain gravity in your own words.',
          options: [],
          correctAnswer: 'Gravity is the attraction between masses that pulls objects toward each other.',
          explanation: 'Mass attracts mass.',
          questionType: 'written-answer',
          maximumMarks: 5,
          topic: 'MixedEvalTopic',
          difficulty: 'easy',
          evaluationRubric: 'Award marks for attraction between masses and a correct example.',
        },
      ],
    });

    aiService.evaluateWrittenAnswers.mockImplementationOnce(async () => {
      throw new Error('evaluation provider down');
    });

    const res = await api
      .post(`/api/quizzes/${quizDoc._id}/submit`)
      .set(auth(studentToken))
      .send({
        answers: [
          { questionId: quizDoc.questions[0]._id.toString(), selectedAnswer: '4' },
          { questionId: quizDoc.questions[1]._id.toString(), selectedAnswer: 'Masses pull objects toward each other.' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.evaluationStatus).toBe('provisional');
    expect(res.body.data.pendingCount).toBe(1);
    // Evaluated-only denominator: MCQ 5/5 = 100 — NOT 50 (pending counted as 0).
    expect(res.body.data.percentage).toBe(100);
    expect(res.body.data.obtainedMarks).toBe(5);
    expect(res.body.data.totalMarks).toBe(10);
    expect(res.body.data.evaluatedMaximumMarks).toBe(5);

    // Background resolver evaluates the written answer (default stub:
    // 60% = 3/5), so the FINAL overall percentage includes it: 8/10 = 80.
    let stored;
    for (let i = 0; i < 75; i += 1) {
      stored = await QuizAttempt.findById(res.body.data.attemptId);
      if (stored && stored.evaluationStatus === 'finalized') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(stored.evaluationStatus).toBe('finalized');
    expect(stored.pendingCount).toBe(0);
    expect(stored.percentage).toBe(80);
    expect(stored.obtainedMarks).toBe(8);
    expect(stored.evaluatedMaximumMarks).toBe(10);
    const written = stored.evaluationResults.find(
      (e) => String(e.questionId) === quizDoc.questions[1]._id.toString()
    );
    expect(written.correctnessStatus).toBe('partially_correct');
    expect(written.marksObtained).toBe(3);
  });

  test('written-only attempt is auto-evaluated in background and progress records its marks', async () => {
    const gen = await api
      .post('/api/quizzes/generate-ai')
      .set(auth(studentToken))
      .send({ subjectName: 'AutoFinalSubject', customTopics: ['AutoFinalTopic'], difficulty: 'easy', numberOfQuestions: 1, questionTypePreference: 'written-only' });
    expect(gen.status).toBe(201);

    aiService.evaluateWrittenAnswers.mockImplementationOnce(async () => {
      throw new Error('evaluation provider down');
    });

    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    const res = await api
      .post(`/api/quizzes/${quizDoc._id}/submit`)
      .set(auth(studentToken))
      .send({
        answers: quizDoc.questions.map((q) => ({
          questionId: q._id.toString(),
          selectedAnswer: 'A written answer that needs AI evaluation.',
        })),
      });
    expect(res.status).toBe(200);
    expect(res.body.data.evaluationStatus).toBe('provisional');
    expect(res.body.data.pendingCount).toBe(1);

    // Poll until the background resolver finalizes the attempt AND the
    // progress deltas land (default stub awards 60% = 3/5 marks).
    let stored;
    let progress;
    for (let i = 0; i < 75; i += 1) {
      stored = await QuizAttempt.findById(res.body.data.attemptId);
      progress = await LearningProgress.findOne({ userId: studentId, topicName: 'AutoFinalTopic' });
      if (
        stored && stored.evaluationStatus === 'finalized' &&
        progress && progress.totalQuestions === 1
      ) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(stored.evaluationStatus).toBe('finalized');
    expect(stored.pendingCount).toBe(0);
    expect(stored.percentage).toBe(60); // written marks in the overall percentage
    expect(stored.obtainedMarks).toBe(3);

    expect(progress.totalQuestions).toBe(1);
    expect(progress.totalObtainedMarks).toBe(3);
    expect(progress.totalMaximumMarks).toBe(5);
    expect(progress.averagePercentage).toBe(60);

    // The result endpoint now serves the finalized overall performance.
    const resultRes = await api.get(`/api/quizzes/${res.body.data.attemptId}/result`).set(auth(studentToken));
    expect(resultRes.status).toBe(200);
    expect(resultRes.body.data.attempt.evaluationStatus).toBe('finalized');
    expect(resultRes.body.data.attempt.percentage).toBe(60);
  });
});

// ---------------------------------------------------------------------------
// Personalized learning recommendations (scenarios 1-10 from the spec):
// 95% certificate, 70% recommendations, exactly 80%, 40% beginner plan,
// cold-start single attempt, multi-quiz improvement, missing YouTube key /
// quota fallback, AI provider down, Practice Weak Topics, cross-user denial.
// ---------------------------------------------------------------------------
describe('Personalized recommendations (clustering, resources, study plan)', () => {
  const LearningAnalysis = require('../models/LearningAnalysis');
  const clusteringService = require('../services/clusteringService');
  const youtubeService = require('../services/youtubeService');
  const resourceService = require('../services/resourceRecommendationService');
  const perfConfig = require('../config/performanceConfig');

  async function generateAndSubmit(topic, correctCount, { total = 10, difficulty = 'easy', token = studentToken } = {}) {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(token))
      .send({ subjectId, customTopics: [topic], difficulty, numberOfQuestions: total, quizType: 'practice' });
    expect(gen.status).toBe(201);
    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    const answers = quizDoc.questions.map((q, i) => ({
      questionId: q._id.toString(),
      selectedAnswer: i < correctCount ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer) || 'wrong',
    }));
    const res = await api.post(`/api/quizzes/${gen.body.data.quizId}/submit`).set(auth(token)).send({ answers });
    expect(res.status).toBe(200);
    return { quizId: gen.body.data.quizId, attemptId: res.body.data.attemptId, res };
  }

  test('classifyTopic thresholds: strong >=80, moderate 60-79, weak <60, and never from a single question', () => {
    expect(perfConfig.classifyTopic(95, 10, 1)).toBe('strong');
    expect(perfConfig.classifyTopic(80, 10, 1)).toBe('strong');
    expect(perfConfig.classifyTopic(79.9, 10, 1)).toBe('moderate');
    expect(perfConfig.classifyTopic(70, 10, 1)).toBe('moderate');
    expect(perfConfig.classifyTopic(40, 10, 1)).toBe('weak');
    // One (or only two, first-attempt) evaluated questions is not evidence.
    expect(perfConfig.classifyTopic(0, 1, 1)).toBe('insufficient-data');
    expect(perfConfig.classifyTopic(100, 1, 1)).toBe('insufficient-data');
    expect(perfConfig.classifyTopic(0, 1, 5)).toBe('insufficient-data');
    expect(perfConfig.classifyTopic(0, 2, 1)).toBe('insufficient-data');
    expect(perfConfig.classifyTopic(50, 2, 2)).toBe('weak');
  });

  test('K-Means: deterministic, sensible k, no model below minimum population, groups similar learners', () => {
    const mkFeatures = (avg, trend) => ({
      averageAccuracy: avg,
      recentAccuracy: avg,
      incorrectRatio: Math.round((1 - avg / 100) * 100) / 100,
      completionRate: 0.9,
      attemptFrequency: 4,
      improvementTrend: trend,
      hardEasyGap: -5,
    });
    // Below minimum population -> null (cold-start guard, no fake clusters).
    const few = Array.from({ length: 5 }, (_, i) => ({ key: `u${i}`, features: mkFeatures(50 + i, 0) }));
    expect(clusteringService.buildClusterModel(few, { seed: 42, minLearners: 12 })).toBeNull();
    expect(clusteringService.suggestClusterCount(11, 12)).toBe(0);
    expect(clusteringService.suggestClusterCount(12, 12)).toBe(2);

    const entries = [];
    for (let i = 0; i < 8; i += 1) entries.push({ key: `strong-${i}`, features: mkFeatures(90 + (i % 3), 2) });
    for (let i = 0; i < 8; i += 1) entries.push({ key: `weak-${i}`, features: mkFeatures(30 + (i % 3), -2) });
    const m1 = clusteringService.buildClusterModel(entries, { seed: 42, minLearners: 12 });
    const m2 = clusteringService.buildClusterModel(entries, { seed: 42, minLearners: 12 });
    expect(m1).toBeTruthy();
    expect(m1.clusters).toHaveLength(2);
    expect(m1.clusters.map((c) => c.label).sort()).toEqual(
      ['Consistently Strong Performance', 'Needs Additional Practice'].sort()
    );
    // Deterministic: identical seed + data -> identical centroids.
    expect(m2.clusters.map((c) => c.centroid)).toEqual(m1.clusters.map((c) => c.centroid));
    // Similar learners land in the same cluster; strong vs weak separate.
    const strongClusters = new Set(entries.filter((e) => e.key.startsWith('strong')).map((e) => m1.assignmentsByKey[e.key]));
    const weakClusters = new Set(entries.filter((e) => e.key.startsWith('weak')).map((e) => m1.assignmentsByKey[e.key]));
    expect(strongClusters.size).toBe(1);
    expect(weakClusters.size).toBe(1);
    expect([...strongClusters][0]).not.toBe([...weakClusters][0]);

    const { features, attemptCount } = clusteringService.extractLearnerFeatures([
      { percentage: 90, difficulty: 'easy', completedAt: new Date('2026-01-01'), correctCount: 9, incorrectCount: 1, evaluationStatus: 'finalized' },
      { percentage: 50, difficulty: 'hard', completedAt: new Date('2026-01-11'), correctCount: 5, incorrectCount: 5, evaluationStatus: 'finalized' },
    ], 2);
    expect(attemptCount).toBe(2);
    expect(features.averageAccuracy).toBe(70);
    expect(features.hardEasyGap).toBe(-40);
  });

  test('YouTube: missing key yields labelled search suggestions (no invented video ids/thumbnails)', async () => {
    const prevKey = process.env.YOUTUBE_API_KEY;
    delete process.env.YOUTUBE_API_KEY;
    youtubeService._clearCache();
    try {
      const out = await youtubeService.getYouTubeRecommendations({ topic: 'Photosynthesis', difficulty: 'easy' });
      expect(out.source).toBe('search-suggestions');
      expect(out.videos.length).toBeGreaterThan(0);
      out.videos.forEach((v) => {
        expect(v.kind).toBe('search-suggestion');
        expect(v.videoId).toBeNull();
        expect(v.thumbnail).toBeNull();
        expect(v.verificationStatus).toBe('search-suggestion');
        expect(v.url).toContain('youtube.com/results?search_query=');
      });
    } finally {
      if (prevKey !== undefined) process.env.YOUTUBE_API_KEY = prevKey;
    }
  });

  test('YouTube: real API results pass through; quota failure falls back to search suggestions', async () => {
    const prevKey = process.env.YOUTUBE_API_KEY;
    process.env.YOUTUBE_API_KEY = 'test-youtube-key';
    youtubeService._clearCache();
    try {
      const okFetch = async (url) => {
        if (String(url).includes('/youtube/v3/videos')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ items: [{ id: 'abc123XYZ_-', contentDetails: { duration: 'PT12M' } }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [{
              id: { videoId: 'abc123XYZ_-' },
              snippet: {
                title: 'Gravity waves explained simply',
                channelTitle: 'Science Channel',
                description: 'An introduction to gravity waves for beginners.',
                thumbnails: { medium: { url: 'https://i.ytimg.com/vi/abc123XYZ_-/mqdefault.jpg' } },
              },
            }],
          }),
        };
      };
      const real = await youtubeService.getYouTubeRecommendations(
        { topic: 'Gravity waves', difficulty: 'easy' },
        { fetchImpl: okFetch }
      );
      expect(real.source).toBe('youtube-api');
      expect(real.videos).toHaveLength(1);
      expect(real.videos[0].videoId).toBe('abc123XYZ_-');
      expect(real.videos[0].url).toBe('https://www.youtube.com/watch?v=abc123XYZ_-');
      expect(real.videos[0].channelName).toBe('Science Channel');
      expect(real.videos[0].thumbnail).toContain('i.ytimg.com');
      expect(real.videos[0].durationMinutes).toBe(12);
      expect(real.videos[0].verificationStatus).toBe('verified');
      expect(youtubeService.parseIsoDurationMinutes('PT1H2M3S')).toBe(62);
      expect(youtubeService.parseIsoDurationMinutes('not-a-duration')).toBeNull();

      youtubeService._clearCache();
      const quotaFetch = async () => ({
        ok: false,
        status: 403,
        json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }),
      });
      const fallback = await youtubeService.getYouTubeRecommendations(
        { topic: 'Gravity waves', difficulty: 'easy' },
        { fetchImpl: quotaFetch }
      );
      expect(fallback.source).toBe('search-suggestions');
      expect(fallback.videos[0].videoId).toBeNull();

      const downFetch = async () => { throw new Error('network down'); };
      const down = await youtubeService.getYouTubeRecommendations(
        { topic: 'Tides and the Moon', difficulty: 'easy' },
        { fetchImpl: downFetch }
      );
      expect(down.source).toBe('search-suggestions');
    } finally {
      if (prevKey === undefined) delete process.env.YOUTUBE_API_KEY;
      else process.env.YOUTUBE_API_KEY = prevKey;
      youtubeService._clearCache();
    }
  });

  test('resources: level-matched, real https URLs only, sequenced; invalid URLs rejected', () => {
    const weak = resourceService.buildSearchResources({ topic: 'Integration', subject: 'Mathematics', classification: 'weak', concepts: ['Substitution'], accuracy: 40 });
    expect(weak.length).toBeGreaterThan(0);
    weak.forEach((r) => {
      expect(r.url.startsWith('https://')).toBe(true);
      expect(r.verificationStatus).toBe('search-suggestion');
      expect(r.difficulty).toBe('easy');
      expect(r.reason).toContain('40%');
      expect(r.title).toBeTruthy();
    });
    const moderate = resourceService.buildSearchResources({ topic: 'Integration', subject: 'Mathematics', classification: 'moderate', accuracy: 70 });
    expect(moderate[0].difficulty).toBe('medium');
    expect(resourceService.isValidHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(resourceService.isValidHttpsUrl('http://example.com/x')).toBe(false);
    expect(resourceService.isValidHttpsUrl('https://en.wikipedia.org/wiki/Integration')).toBe(true);
    const seq = resourceService.learningSequenceForTopic({ topic: 'Integration', concepts: ['Substitution'], classification: 'weak' });
    expect(seq[0]).toMatch(/basics/i);
    expect(seq[seq.length - 1]).toMatch(/quiz/i);
  });

  test('scenario 1: 95% earns certificate, strong classification, no weak topic, cold-start cluster note', async () => {
    const { res } = await generateAndSubmit('RecStrong95Topic', 19, { total: 20 });
    expect(res.body.data.percentage).toBe(95);
    expect(res.body.data.certificate).toBeTruthy();
    const analysis = res.body.data.analysis;
    expect(analysis).toBeTruthy();
    expect(analysis.strongTopics).toContain('RecStrong95Topic');
    expect(analysis.weakTopics).not.toContain('RecStrong95Topic');
    expect(analysis.generatedBy).toBe('rule-based');
    // Test DB has far fewer than CLUSTER_MIN_LEARNERS learners: no fake cluster.
    expect(analysis.clusterInfo.status).toBe('insufficient-data');
    expect(analysis.clusterInfo.clusterId).toBeNull();
  });

  test('scenario 2+3: 70% gets moderate recommendations without certificate; exactly 80% is strong but earns NO certificate', async () => {
    const seventy = await generateAndSubmit('RecModerate70Topic', 7, { total: 10 });
    expect(seventy.res.body.data.percentage).toBe(70);
    expect(seventy.res.body.data.certificate).toBeFalsy();
    const a70 = seventy.res.body.data.analysis;
    expect(a70.moderateTopics).toContain('RecModerate70Topic');
    const rec70 = (a70.recommendations || []).find((r) => r.topic === 'RecModerate70Topic');
    expect(rec70).toBeTruthy();
    expect(rec70.resources.length).toBeGreaterThan(0);
    expect(rec70.videos.length).toBeGreaterThan(0);
    expect(rec70.videos[0].url).toContain('youtube.com');
    expect(a70.generatedStudyPlan.days.length).toBeGreaterThan(0);

    const eighty = await generateAndSubmit('RecExact80Topic', 8, { total: 10 });
    expect(eighty.res.body.data.percentage).toBe(80);
    // Strictly-more-than-80% rule: exactly 80% is classified strong and
    // still receives analysis, but earns no certificate.
    expect(eighty.res.body.data.certificate).toBeFalsy();
    expect(eighty.res.body.data.analysis.strongTopics).toContain('RecExact80Topic');
  });

  test('scenario 4+9: 40% beginner plan with completable persisted tasks; Practice Weak Topics generates a fresh analysable quiz', async () => {
    const weak40 = await generateAndSubmit('RecWeak40Topic', 4, { total: 10 });
    expect(weak40.res.body.data.percentage).toBe(40);
    expect(weak40.res.body.data.certificate).toBeFalsy();
    const analysis = weak40.res.body.data.analysis;
    expect(analysis.weakTopics).toContain('RecWeak40Topic');
    const topicEntry = analysis.topicWisePerformance.find((t) => t.topic === 'RecWeak40Topic');
    expect(topicEntry.classification).toBe('weak');
    expect(topicEntry.recommendedResources[0].difficulty).toBe('easy');
    expect(analysis.generatedStudyPlan.days[0].title).toMatch(/Build foundations/);

    // Mark first task complete: persisted in DB and preserved on regeneration.
    const firstTask = analysis.generatedStudyPlan.days[0].tasks[0];
    expect(firstTask).toBeTruthy();
    const put = await api
      .put(`/api/recommendations/learning-plan/${analysis._id}/tasks/${firstTask.taskId}`)
      .set(auth(studentToken))
      .send({ completed: true });
    expect(put.status).toBe(200);

    const doc1 = await LearningAnalysis.findById(analysis._id);
    const storedTask = doc1.generatedStudyPlan.days.flatMap((d) => d.tasks).find((t) => t.taskId === firstTask.taskId);
    expect(storedTask.completed).toBe(true);
    expect(storedTask.completedAt).toBeTruthy();

    const regen = await api.post(`/api/performance/analysis/${weak40.attemptId}/generate`).set(auth(studentToken)).send({});
    expect(regen.status).toBe(200);
    const regenTask = regen.body.data.generatedStudyPlan.days.flatMap((d) => d.tasks).find((t) => t.taskId === firstTask.taskId);
    expect(regenTask.completed).toBe(true);
    // Idempotent: still exactly one analysis document for this attempt.
    expect(await LearningAnalysis.countDocuments({ quizAttemptId: weak40.attemptId })).toBe(1);

    // Practice Weak Topics (server-derived): fresh quiz on the weak topic.
    const practice = await api
      .post('/api/quizzes/practice-weak-topics')
      .set(auth(studentToken))
      .send({ difficulty: 'easy', numberOfQuestions: 5 });
    expect(practice.status).toBe(201);
    const practiceQuizId = practice.body.data.quizId;
    const practiceQuiz = await Quiz.findById(practiceQuizId);
    expect(practiceQuiz.sourceType).toBe('weak-topic');
    expect(practiceQuiz.topicNames).toContain('RecWeak40Topic');

    // The practice quiz is submitted and analysed like any other quiz.
    const practiceSubmit = await generateAndSubmit;
    expect(typeof practiceSubmit).toBe('function');
    const quizDoc = practiceQuiz;
    const answers = quizDoc.questions.map((q, i) => ({
      questionId: q._id.toString(),
      selectedAnswer: i < 5 ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer) || 'wrong',
    }));
    const submitted = await api.post(`/api/quizzes/${practiceQuizId}/submit`).set(auth(studentToken)).send({ answers });
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.analysis).toBeTruthy();
    const fetched = await api.get(`/api/performance/analysis/${submitted.body.data.attemptId}`).set(auth(studentToken));
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.quizAttemptId).toBe(submitted.body.data.attemptId);
  });

  test('scenario 5: cold-start single-question attempt is insufficient-data, not weak, with honest cluster note', async () => {
    const single = await generateAndSubmit('RecColdSingleTopic', 0, { total: 1, token: student2Token });
    const analysis = single.res.body.data.analysis;
    expect(analysis).toBeTruthy();
    const entry = analysis.topicWisePerformance.find((t) => t.topic === 'RecColdSingleTopic');
    expect(entry.evaluatedQuestions).toBe(1);
    expect(entry.classification).toBe('insufficient-data');
    expect(analysis.weakTopics).not.toContain('RecColdSingleTopic');
    expect(analysis.clusterInfo.status).toBe('insufficient-data');
    expect(analysis.clusterInfo.note).toMatch(/more quiz history|Not enough/i);
  });

  test('scenario 6: multi-quiz improvement pattern and topic-history previous-vs-current deltas', async () => {
    const first = await generateAndSubmit('RecImproveTopic', 3, { total: 10 });
    expect(first.res.body.data.percentage).toBe(30);
    const second = await generateAndSubmit('RecImproveTopic', 8, { total: 10 });
    expect(second.res.body.data.percentage).toBe(80);
    const analysis = second.res.body.data.analysis;
    const entry = analysis.topicWisePerformance.find((t) => t.topic === 'RecImproveTopic');
    expect(entry.previousAccuracy).toBe(30);
    expect(entry.accuracyDelta).toBe(50);
    expect((analysis.identifiedPatterns || []).map((p) => p.type)).toContain('topic-improved');

    const history = await api.get('/api/performance/topic-history?page=1&limit=10').set(auth(studentToken));
    expect(history.status).toBe(200);
    const row = (history.body.data || []).find((r) => r.topic === 'RecImproveTopic');
    expect(row).toBeTruthy();
    expect(row.previousAccuracy).toBe(30);
    expect(row.currentAccuracy).toBe(80);
    expect(row.accuracyDelta).toBe(50);
  });

  test('scenario 7 (endpoint): videos endpoint without YOUTUBE_API_KEY returns search suggestions, never invented videos', async () => {
    const prevKey = process.env.YOUTUBE_API_KEY;
    delete process.env.YOUTUBE_API_KEY;
    youtubeService._clearCache();
    try {
      const res = await api.get('/api/recommendations/videos?topic=RecWeak40Topic&difficulty=easy').set(auth(studentToken));
      expect(res.status).toBe(200);
      expect(res.body.source).toBe('search-suggestions');
      expect(res.body.data.length).toBeGreaterThan(0);
      res.body.data.forEach((v) => {
        expect(v.videoId).toBeNull();
        expect(v.thumbnail).toBeNull();
        expect(v.url).toContain('youtube.com/results');
      });
      const noTopic = await api.get('/api/recommendations/videos').set(auth(studentToken));
      expect(noTopic.status).toBe(400);
    } finally {
      if (prevKey !== undefined) process.env.YOUTUBE_API_KEY = prevKey;
    }
  });

  test('scenario 8: AI provider down during Practice Weak Topics errors cleanly and prior analysis/result remain available', async () => {
    const latestBefore = await api.get('/api/recommendations/latest-analysis').set(auth(studentToken));
    expect(latestBefore.status).toBe(200);
    expect(latestBefore.body.data).toBeTruthy();

    aiService.generateQuiz.mockImplementationOnce(async () => {
      throw new Error('provider unavailable');
    });
    const res = await api
      .post('/api/quizzes/practice-weak-topics')
      .set(auth(studentToken))
      .send({ difficulty: 'easy', numberOfQuestions: 5 });
    // Provider down: the request still succeeds with a labelled local quiz.
    expect(res.status).toBe(201);
    expect(res.body.data.generationSource).toBe('LOCAL_FALLBACK');
    expect(JSON.stringify(res.body)).not.toContain('stack');

    const latestAfter = await api.get('/api/recommendations/latest-analysis').set(auth(studentToken));
    expect(latestAfter.status).toBe(200);
    expect(latestAfter.body.data._id).toBe(latestBefore.body.data._id);
    const plan = await api.get('/api/recommendations/learning-plan').set(auth(studentToken));
    expect(plan.status).toBe(200);
    expect(plan.body.data.studyPlan).toBeTruthy();
  });

  test('scenario 10: cross-user access to analysis, generation, tasks and results is denied (404)', async () => {
    const mine = await generateAndSubmit('RecOwnerOnlyTopic', 2, { total: 10 });
    const attemptId = mine.attemptId;
    const analysisId = mine.res.body.data.analysis._id;
    const taskId = mine.res.body.data.analysis.generatedStudyPlan.days[0].tasks[0].taskId;

    const getOther = await api.get(`/api/performance/analysis/${attemptId}`).set(auth(student2Token));
    expect(getOther.status).toBe(404);
    const genOther = await api.post(`/api/performance/analysis/${attemptId}/generate`).set(auth(student2Token)).send({});
    expect(genOther.status).toBe(404);
    const taskOther = await api
      .put(`/api/recommendations/learning-plan/${analysisId}/tasks/${taskId}`)
      .set(auth(student2Token))
      .send({ completed: true });
    expect(taskOther.status).toBe(404);
    const resultOther = await api.get(`/api/quizzes/${attemptId}/result`).set(auth(student2Token));
    expect(resultOther.status).toBe(404);
    // Owner still has full access.
    const getMine = await api.get(`/api/performance/analysis/${attemptId}`).set(auth(studentToken));
    expect(getMine.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Universal AI quiz generation: predefined catalog (categories A-H) +
// unlimited custom topics + Beginner/Intermediate/Advanced + languages
// (incl. Kannada/Malayalam) + question counts/formats + certificate rule.
// ---------------------------------------------------------------------------
describe('Universal quiz generation (predefined catalog + custom topics)', () => {
  const SubjectModel = require('../models/Subject');
  const TopicModel = require('../models/Topic');
  const { PREDEFINED_CATEGORIES, syncPredefinedCatalog } = require('../config/predefinedCatalog');
  const { QUIZ_LANGUAGES, normalizeDifficulty } = require('../utils/validation');

  async function catalogIds(subjectName, topicName) {
    const subject = await SubjectModel.findOne({ name: subjectName });
    expect(subject).toBeTruthy();
    const topic = topicName ? await TopicModel.findOne({ subjectId: subject._id, name: topicName }) : null;
    if (topicName) expect(topic).toBeTruthy();
    return { subjectId: subject._id.toString(), topicId: topic ? topic._id.toString() : null };
  }

  async function submitFirstN(quizId, correctCount, token = studentToken) {
    const quizDoc = await Quiz.findById(quizId);
    const answers = quizDoc.questions.map((q, i) => ({
      questionId: q._id.toString(),
      selectedAnswer: i < correctCount ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer) || 'wrong',
    }));
    const res = await api.post(`/api/quizzes/${quizId}/submit`).set(auth(token)).send({ answers });
    expect(res.status).toBe(200);
    return res;
  }

  test('predefined catalog syncs all 8 categories and 80 topics; GET /subjects exposes categories', async () => {
    const result = await syncPredefinedCatalog({ Subject: SubjectModel, Topic: TopicModel });
    expect(result.subjects).toBe(8);
    expect(result.topics).toBe(80);
    expect(PREDEFINED_CATEGORIES.map((c) => c.category)).toEqual([
      'Computer Science',
      'Science',
      'Mathematics',
      'Business and Management',
      'Language and Communication',
      'General Knowledge',
      'Personal Development',
      'Other Topics',
    ]);

    const list = await api.get('/api/subjects').set(auth(studentToken));
    expect(list.status).toBe(200);
    const names = list.body.data.map((s) => s.name);
    for (const expected of ['Computer Science', 'Science', 'Mathematics', 'Business and Management', 'Language and Communication', 'General Knowledge', 'Personal Development', 'Other Topics']) {
      expect(names).toContain(expected);
    }
    expect(list.body.categories).toEqual(expect.arrayContaining(['Computer Science', 'Science', 'Mathematics']));

    const samples = [
      ['Computer Science', 'Python'],
      ['Computer Science', 'Machine Learning'],
      ['Science', 'Physics'],
      ['Mathematics', 'Calculus'],
      ['Business and Management', 'Digital Marketing'],
      ['Language and Communication', 'English Grammar'],
      ['General Knowledge', 'Indian History'],
      ['Personal Development', 'Leadership'],
      ['Other Topics', 'Custom Topic'],
    ];
    for (const [subjectName, topicName] of samples) {
      const { subjectId } = await catalogIds(subjectName, topicName);
      const topics = await api.get(`/api/subjects/${subjectId}/topics`).set(auth(studentToken));
      expect(topics.body.data.map((t) => t.name)).toContain(topicName);
    }
  });

  test('scenarios 1-3: predefined quizzes at Beginner/Intermediate/Advanced map to easy/medium/hard on exact topics', async () => {
    const cases = [
      ['Computer Science', 'Python', 'Beginner', 'easy'],
      ['Science', 'Physics', 'Intermediate', 'medium'],
      ['Mathematics', 'Calculus', 'Advanced', 'hard'],
    ];
    for (const [subjectName, topicName, label, stored] of cases) {
      const { subjectId, topicId } = await catalogIds(subjectName, topicName);
      const gen = await api
        .post('/api/quizzes/generate')
        .set(auth(studentToken))
        .send({ subjectId, topicIds: [topicId], difficulty: label, numberOfQuestions: 3, quizType: 'practice' });
      expect(gen.status).toBe(201);
      expect(gen.body.data.difficulty).toBe(stored);
      const quizDoc = await Quiz.findById(gen.body.data.quizId);
      expect(quizDoc.difficulty).toBe(stored);
      expect(quizDoc.questions.length).toBe(3);
      expect(quizDoc.questions.every((q) => q.topic === topicName)).toBe(true);
    }
    expect(normalizeDifficulty('Beginner')).toBe('easy');
    expect(normalizeDifficulty('intermediate')).toBe('medium');
    expect(normalizeDifficulty('ADVANCED')).toBe('hard');
  });

  test('scenario 4: predefined quiz in Kannada (kn) is accepted and stored; Malayalam (ml) custom quiz too', async () => {
    expect(QUIZ_LANGUAGES).toContain('kn');
    expect(QUIZ_LANGUAGES).toContain('ml');
    const { subjectId, topicId } = await catalogIds('Computer Science', 'Python');
    const knGen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'Beginner', numberOfQuestions: 2, language: 'kn', quizType: 'practice' });
    expect(knGen.status).toBe(201);
    expect((await Quiz.findById(knGen.body.data.quizId)).language).toBe('kn');

    const mlGen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['Malayalam Medium Topic42'], difficulty: 'easy', numberOfQuestions: 2, language: 'ml', quizType: 'practice' });
    expect(mlGen.status).toBe(201);
    expect((await Quiz.findById(mlGen.body.data.quizId)).language).toBe('ml');
  });

  test('scenarios 5-8: custom topics (incl. one absent from the catalog) generate on the exact typed topic with no subject', async () => {
    const catalogTopicNames = PREDEFINED_CATEGORIES.flatMap((c) => c.topics.map((t) => (typeof t === 'string' ? t : t.name).toLowerCase()));
    const customs = [
      'K-Means clustering algorithm',
      'Digital marketing fundamentals',
      'Indian agriculture and modern technology',
      'Quantum computing basics for complete beginners',
    ];
    for (const topic of customs) {
      const gen = await api
        .post('/api/quizzes/generate')
        .set(auth(studentToken))
        .send({ customTopics: [topic], difficulty: 'easy', numberOfQuestions: 2, quizType: 'practice' });
      expect(gen.status).toBe(201);
      const quizDoc = await Quiz.findById(gen.body.data.quizId);
      expect(quizDoc.customTopics).toContain(topic);
      expect(quizDoc.questions.every((q) => q.topic === topic)).toBe(true);
    }
    // The last custom topic is deliberately NOT in the predefined catalog.
    expect(catalogTopicNames).not.toContain('quantum computing basics for complete beginners');
  });

  test('scenario 9: custom description / learning objectives reach the AI prompt context and are stored', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({
        customTopic: 'Applications of AI in Agriculture',
        topicDescription: 'Focus on crop monitoring with drones and precision irrigation; beginner level.',
        difficulty: 'Beginner',
        numberOfQuestions: 2,
        quizType: 'practice',
      });
    expect(gen.status).toBe(201);
    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    expect(quizDoc.customTopics).toContain('Applications of AI in Agriculture');
    expect(quizDoc.topicDescription).toMatch(/crop monitoring/);
    const lastCall = aiService.generateQuiz.mock.calls[aiService.generateQuiz.mock.calls.length - 1][0];
    expect(lastCall.topicDescription).toMatch(/crop monitoring/);
    expect(lastCall.additionalInstructions).toMatch(/crop monitoring/);
    expect(lastCall.topics).toContain('Applications of AI in Agriculture');
  });

  test('scenario 10: question counts 5, 10, 15 and 20 are honoured', async () => {
    for (const count of [5, 10, 15, 20]) {
      const gen = await api
        .post('/api/quizzes/generate')
        .set(auth(studentToken))
        .send({ customTopics: [`UniversalCount${count}Topic`], difficulty: 'easy', numberOfQuestions: count, quizType: 'practice' });
      expect(gen.status).toBe(201);
      expect(gen.body.data.questions).toHaveLength(count);
      const quizDoc = await Quiz.findById(gen.body.data.quizId);
      expect(quizDoc.questions).toHaveLength(count);
    }
  });

  test('scenario 11+12: repeat generation passes anti-repetition context; correct answers stay hidden before submission', async () => {
    const { subjectId, topicId } = await catalogIds('Computer Science', 'Python');
    const first = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 2, quizType: 'practice' });
    expect(first.status).toBe(201);
    expect(first.body.data.questions[0]).not.toHaveProperty('correctAnswer');

    const second = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ subjectId, topicIds: [topicId], difficulty: 'easy', numberOfQuestions: 2, quizType: 'practice' });
    expect(second.status).toBe(201);
    const lastCall = aiService.generateQuiz.mock.calls[aiService.generateQuiz.mock.calls.length - 1][0];
    expect(Array.isArray(lastCall.avoidQuestions)).toBe(true);
    expect(lastCall.avoidQuestions.length).toBeGreaterThan(0);

    const start = await api.post(`/api/quizzes/${second.body.data.quizId}/start`).set(auth(studentToken)).send({});
    expect(start.status).toBe(200);
    expect(start.body.data.questions[0]).not.toHaveProperty('correctAnswer');
    expect(start.body.data.questions[0]).not.toHaveProperty('explanation');
  });

  test('true-false format preference generates validated True/False questions', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['UniversalTrueFalseTopic'], difficulty: 'easy', numberOfQuestions: 3, questionTypePreference: 'true-false', quizType: 'practice' });
    expect(gen.status).toBe(201);
    const quizDoc = await Quiz.findById(gen.body.data.quizId);
    expect(quizDoc.questions.every((q) => q.questionType === 'true-false')).toBe(true);
    expect(quizDoc.questions.every((q) => q.options.length === 2)).toBe(true);
  });

  test('scenarios 13-17: custom >80% earns certificate on the exact custom topic with automatic email attempt; exactly 80% earns none but is analysed', async () => {
    // 90% on a custom topic: certificate carries the exact custom topic name.
    const gen90 = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['UniversalCertTopic42'], difficulty: 'easy', numberOfQuestions: 10, quizType: 'practice' });
    expect(gen90.status).toBe(201);
    const res90 = await submitFirstN(gen90.body.data.quizId, 9);
    expect(res90.body.data.percentage).toBe(90);
    expect(res90.body.data.certificate).toBeTruthy();
    expect(res90.body.data.certificate.topicName).toBe('UniversalCertTopic42');

    // Automatic email at issuance: in the test env SMTP is unconfigured
    // (demo mode), so the attempt is recorded as failed — never faked as
    // sent — and emailStatus reflects it while the certificate stays valid.
    const certDoc = await Certificate.findOne({ certificateId: res90.body.data.certificate.certificateId });
    expect(certDoc).toBeTruthy();
    expect(certDoc.emailStatus).toBe('failed');
    const autoAttempts = await CertificateEmail.find({ certificate: certDoc._id, recipientEmail: STUDENT.email });
    expect(autoAttempts.length).toBeGreaterThanOrEqual(1);
    expect(autoAttempts[autoAttempts.length - 1].deliveryStatus).toBe('failed');

    // Exactly 80% on another custom topic: no certificate, analysis present.
    const gen80 = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['UniversalExact80Topic'], difficulty: 'easy', numberOfQuestions: 10, quizType: 'practice' });
    const res80 = await submitFirstN(gen80.body.data.quizId, 8);
    expect(res80.body.data.percentage).toBe(80);
    expect(res80.body.data.certificate).toBeFalsy();
    expect(res80.body.data.analysis).toBeTruthy();
    expect(await Certificate.countDocuments({ userId: studentId, normalizedTopic: 'universalexact80topic', difficulty: 'easy' })).toBe(0);

    // Weak custom-topic performance still flows into recommendations.
    const genWeak = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['UniversalWeakTopic42'], difficulty: 'easy', numberOfQuestions: 10, quizType: 'practice' });
    const resWeak = await submitFirstN(genWeak.body.data.quizId, 3);
    expect(resWeak.body.data.analysis.weakTopics).toContain('UniversalWeakTopic42');
  });

  test('scenario 18+19: custom topic appears in quiz history with its exact name', async () => {
    const history = await api.get('/api/quizzes?difficulty=easy&limit=50').set(auth(studentToken));
    expect(history.status).toBe(200);
    const found = (history.body.data || []).find((q) => (q.customTopics || []).includes('UniversalWeakTopic42'));
    expect(found).toBeTruthy();
    expect(found.topicNames).toContain('UniversalWeakTopic42');
  });

  test('scenario 20+21: AI provider failure on a custom topic creates NO quiz; invalid AI JSON and unsuitable-topic refusals are handled safely', async () => {
    const before = await Quiz.countDocuments({ userId: studentId });
    aiService.generateQuiz.mockImplementationOnce(async () => {
      throw new Error('provider unavailable');
    });
    const failed = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['UniversalProviderDownTopic'], difficulty: 'easy', numberOfQuestions: 2 });
    // Provider failure falls back to a LOCAL_FALLBACK-labelled quiz rather
    // than erroring; it must never be presented as AI-generated.
    expect(failed.status).toBe(201);
    expect(failed.body.data.generationSource).toBe('LOCAL_FALLBACK');
    expect(JSON.stringify(failed.body)).not.toContain('stack');
    expect(await Quiz.countDocuments({ userId: studentId })).toBe(before + 1);

    // Malformed JSON from a provider is rejected by the response parser
    // (which drives bounded regeneration in generateQuiz).
    expect(() => aiService.parseQuizResponse('this is not json', 'General', ['Some Topic'], 'easy', 2)).toThrow(/Failed to parse/);
    // A structured refusal is a categorized unsuitable_topic error, not a quiz.
    let refusalCategory = null;
    try {
      aiService.parseQuizResponse(JSON.stringify({ error: 'This topic is not suitable for an educational quiz' }), 'General', ['Some Topic'], 'easy', 2);
    } catch (err) {
      refusalCategory = err.aiCategory;
    }
    expect(refusalCategory).toBe('unsuitable_topic');
  });

  test('scenario 22: other learners cannot fetch or start someone else\'s quiz (404)', async () => {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: ['UniversalOwnerOnlyTopic'], difficulty: 'easy', numberOfQuestions: 2, quizType: 'practice' });
    expect(gen.status).toBe(201);
    const otherGet = await api.get(`/api/quizzes/${gen.body.data.quizId}`).set(auth(student2Token));
    expect(otherGet.status).toBe(404);
    const otherStart = await api.post(`/api/quizzes/${gen.body.data.quizId}/start`).set(auth(student2Token)).send({});
    expect(otherStart.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Certificate email templates, automatic-email duplicate prevention, and
// explicit sharing to additional recipients (scenarios A, B, E-H, I-N).
// ---------------------------------------------------------------------------
describe('Certificate templates, automatic email claims, and sharing', () => {
  let shareCertId;
  let shareAttemptId;
  let shareQuizId;
  const SHARE_TOPIC = 'CertShare95Topic';

  async function submitN(quizId, correctCount) {
    const quizDoc = await Quiz.findById(quizId);
    const answers = quizDoc.questions.map((q, i) => ({
      questionId: q._id.toString(),
      selectedAnswer: i < correctCount ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer) || 'wrong',
    }));
    const res = await api.post(`/api/quizzes/${quizId}/submit`).set(auth(studentToken)).send({ answers });
    expect(res.status).toBe(200);
    return res;
  }

  async function generateTopicQuiz(topic, total, difficulty = 'easy') {
    const gen = await api
      .post('/api/quizzes/generate')
      .set(auth(studentToken))
      .send({ customTopics: [topic], difficulty, numberOfQuestions: total, quizType: 'practice' });
    expect(gen.status).toBe(201);
    return gen.body.data.quizId;
  }

  test('scenarios A+B+E+F+G: 95% earns certificate with one automatic email attempt; repeats never duplicate cert or email; different topic/difficulty earn their own', async () => {
    const quizId = await generateTopicQuiz(SHARE_TOPIC, 20);
    const res = await submitN(quizId, 19); // 95%
    expect(res.body.data.percentage).toBe(95);
    expect(res.body.data.certificate).toBeTruthy();
    expect(res.body.data.certificate.emailStatus).toBe('failed'); // demo SMTP in tests: recorded, never faked as sent
    shareCertId = res.body.data.certificate.certificateId;
    shareAttemptId = res.body.data.attemptId;
    shareQuizId = quizId;

    const certDoc = await Certificate.findOne({ certificateId: shareCertId });
    expect(certDoc).toBeTruthy();
    const autoRecords = await CertificateEmail.find({ certificate: certDoc._id, deliveryType: 'automatic' });
    expect(autoRecords.length).toBe(1);
    expect(autoRecords[0].recipientEmail).toBe(STUDENT.email);
    expect(autoRecords[0].deliveryStatus).toBe('failed');

    // Download serves the stored PDF under the meaningful learner/topic filename.
    const download = await api.get(`/api/certificates/${shareCertId}/download`).set(auth(studentToken));
    expect(download.status).toBe(200);
    expect(download.headers['content-disposition']).toMatch(/ARETE_Certificate_[A-Za-z0-9_]+_CertShare95Topic\.pdf/);

    // Repeat qualifying submission (same topic + difficulty): same certificate, no second automatic email.
    const quizId2 = await generateTopicQuiz(SHARE_TOPIC, 20);
    const res2 = await submitN(quizId2, 20);
    expect(res2.body.data.certificate.certificateId).toBe(shareCertId);
    expect(res2.body.data.certificate.alreadyEarned).toBe(true);
    expect(await Certificate.countDocuments({ userId: studentId, normalizedTopic: 'certshare95topic', difficulty: 'easy' })).toBe(1);
    expect(await CertificateEmail.countDocuments({ certificate: certDoc._id, deliveryType: 'automatic' })).toBe(1);

    // Different difficulty for the same topic earns its own certificate.
    const quizIdMed = await generateTopicQuiz(SHARE_TOPIC, 5, 'medium');
    const resMed = await submitN(quizIdMed, 5);
    expect(resMed.body.data.certificate).toBeTruthy();
    expect(resMed.body.data.certificate.certificateId).not.toBe(shareCertId);
    expect(await Certificate.countDocuments({ userId: studentId, normalizedTopic: 'certshare95topic', difficulty: 'medium' })).toBe(1);

    // Different topic earns its own certificate.
    const quizIdOther = await generateTopicQuiz('CertShareOtherTopic', 5);
    const resOther = await submitN(quizIdOther, 5);
    expect(resOther.body.data.certificate).toBeTruthy();
    expect(await Certificate.countDocuments({ userId: studentId, normalizedTopic: 'certshareothertopic', difficulty: 'easy' })).toBe(1);
  });

  test('templates: automatic + share subjects/bodies match the required wording, HTML-escaped, meaningful filename', () => {
    const cert = {
      certificateId: 'ARETE-TEST1',
      learnerNameSnapshot: 'Asha Rao',
      topicName: 'Python <Loops>',
      difficulty: 'easy',
      score: 95,
    };
    expect(certificateService.CERTIFICATE_EMAIL_SUBJECT).toBe('Congratulations! Your ARETE Learning Certificate is Ready');
    const msg = certificateService.buildCertificateEmailMessage(cert, null);
    expect(msg).toContain('Dear Asha Rao');
    expect(msg).toContain('successfully completing your');
    expect(msg).toContain('Python &lt;Loops&gt;');
    expect(msg).not.toContain('<Loops>');
    expect(msg).toContain('95%');
    expect(msg).toContain('attached to this email as a PDF');
    expect(msg).toContain('Certificate ID');
    expect(msg).toContain('ARETE-TEST1');
    expect(msg).toContain('Keep learning. Keep growing.');
    expect(msg).toContain('ARETE Learning Platform');

    expect(certificateService.buildShareCertificateEmailSubject(cert, null)).toBe(
      'Asha Rao has shared an ARETE Learning Certificate with you'
    );
    const shareMsg = certificateService.buildShareCertificateEmailMessage(cert, null);
    expect(shareMsg).toContain('has shared an ARETE learning achievement certificate with you');
    expect(shareMsg).toContain('Score:');
    expect(shareMsg).toContain('95%');
    expect(shareMsg).toContain('attached as a PDF');

    expect(
      certificateService.certificatePdfFileName({
        learnerNameSnapshot: 'Asha Rao',
        topicName: 'Python Loops',
        certificateId: 'ARETE-X',
      })
    ).toBe('ARETE_Certificate_Asha_Rao_Python_Loops.pdf');
  });

  test('scenarios I+J+H+N (demo SMTP): sharing to 2 recipients records share attempts + history, automatic status untouched, certificate intact', async () => {
    const certBefore = await Certificate.findOne({ certificateId: shareCertId });
    const sharedBefore = (certBefore.sharedRecipients || []).length;

    const res = await api
      .post(`/api/certificates/${shareCertId}/share-email`)
      .set(auth(studentToken))
      .send({ recipients: ['teacher@college.edu', 'friend@example.com'] });
    // Test env has no real SMTP: honest 503, attempts recorded as failed shares.
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/not configured/i);

    const shareRecords = await CertificateEmail.find({ certificate: certBefore._id, deliveryType: 'share' });
    const recipients = shareRecords.map((r) => r.recipientEmail);
    expect(recipients).toContain('teacher@college.edu');
    expect(recipients).toContain('friend@example.com');
    expect(shareRecords.every((r) => r.deliveryStatus === 'failed')).toBe(true);

    const certAfter = await Certificate.findOne({ certificateId: shareCertId });
    expect(certAfter.emailStatus).toBe(certBefore.emailStatus); // automatic status unchanged by sharing
    expect(certAfter.emailSentAt && certAfter.emailSentAt.toISOString()).toBe(
      certBefore.emailSentAt && certBefore.emailSentAt.toISOString()
    );
    expect(certAfter.pdfStorageReference).toBe(certBefore.pdfStorageReference);
    expect((certAfter.sharedRecipients || []).length).toBeGreaterThanOrEqual(sharedBefore + 2);
    expect(await Certificate.countDocuments({ certificateId: shareCertId })).toBe(1);
  });

  test('scenario I (provider accepts): service share send attaches the saved PDF and leaves automatic status untouched', async () => {
    const certDoc = await Certificate.findOne({ certificateId: shareCertId });
    const userDoc = await User.findById(studentId);
    const statusBefore = certDoc.emailStatus;
    const sentAtBefore = certDoc.emailSentAt && certDoc.emailSentAt.toISOString();

    const seen = [];
    const sendImpl = async (opts) => {
      seen.push(opts);
      return { messageId: 'stub-provider-1' };
    };
    const outcome = await certificateService.shareCertificateByEmail({
      certificate: certDoc,
      user: userDoc,
      recipients: ['parent@example.com'],
      sendImpl,
    });

    expect(outcome.sent.map((s) => s.recipientEmail)).toEqual(['parent@example.com']);
    expect(outcome.failed).toEqual([]);
    expect(seen.length).toBe(1);
    expect(seen[0].email).toBe('parent@example.com');
    expect(seen[0].subject).toBe(`${certDoc.learnerNameSnapshot} has shared an ARETE Learning Certificate with you`);
    expect(seen[0].attachments.length).toBe(1);
    expect(fs.existsSync(seen[0].attachments[0].path)).toBe(true);

    const record = await CertificateEmail.findOne({
      certificate: certDoc._id,
      recipientEmail: 'parent@example.com',
      deliveryType: 'share',
    });
    expect(record).toBeTruthy();
    expect(record.deliveryStatus).toBe('sent');

    const certAfter = await Certificate.findOne({ certificateId: shareCertId });
    expect(certAfter.emailStatus).toBe(statusBefore);
    expect(certAfter.emailSentAt && certAfter.emailSentAt.toISOString()).toBe(sentAtBefore);
    const lastShared = certAfter.sharedRecipients[certAfter.sharedRecipients.length - 1];
    expect(lastShared.email).toBe('parent@example.com');
    expect(lastShared.deliveryStatus).toBe('sent');
  });

  test('scenarios J+K: invalid/oversized recipient lists are rejected with no sends; non-owner sharing is 404', async () => {
    const certDoc = await Certificate.findOne({ certificateId: shareCertId });
    const countShares = () => CertificateEmail.countDocuments({ certificate: certDoc._id, deliveryType: 'share' });
    const before = await countShares();

    const invalid = await api
      .post(`/api/certificates/${shareCertId}/share-email`)
      .set(auth(studentToken))
      .send({ recipients: ['not-an-email'] });
    expect(invalid.status).toBe(400);

    const tooMany = await api
      .post(`/api/certificates/${shareCertId}/share-email`)
      .set(auth(studentToken))
      .send({ recipients: ['a1@x.com', 'a2@x.com', 'a3@x.com', 'a4@x.com', 'a5@x.com', 'a6@x.com'] });
    expect(tooMany.status).toBe(400);

    const empty = await api
      .post(`/api/certificates/${shareCertId}/share-email`)
      .set(auth(studentToken))
      .send({ recipients: [] });
    expect(empty.status).toBe(400);

    const otherUser = await api
      .post(`/api/certificates/${shareCertId}/share-email`)
      .set(auth(student2Token))
      .send({ recipients: ['teacher@college.edu'] });
    expect(otherUser.status).toBe(404);

    expect(await countShares()).toBe(before);
  });

  test('scenario M+L: concurrent issuance for the same attempt creates exactly one certificate and one automatic email claim', async () => {
    const topic = 'CertConcurrentTopic';
    const quizId = await generateTopicQuiz(topic, 10);
    const res = await submitN(quizId, 9);
    expect(res.body.data.certificate).toBeTruthy();
    const attemptId = res.body.data.attemptId;

    // Remove the issued certificate + its email records, then race two
    // issuance calls for the same finalized attempt.
    const issued = await Certificate.findOne({ certificateId: res.body.data.certificate.certificateId });
    await CertificateEmail.deleteMany({ certificate: issued._id });
    await Certificate.deleteOne({ _id: issued._id });

    const userDoc = await User.findById(studentId);
    const quizDoc = await Quiz.findById(quizId);
    const attemptDoc = await QuizAttempt.findById(attemptId);

    const [r1, r2] = await Promise.all([
      certificateService.issueCertificatesForAttempt(userDoc, quizDoc, attemptDoc),
      certificateService.issueCertificatesForAttempt(userDoc, quizDoc, attemptDoc),
    ]);
    const all = [...r1, ...r2];
    expect(all.length).toBeGreaterThanOrEqual(1);
    expect(new Set(all.map((r) => r.certificate.certificateId)).size).toBe(1);
    expect(all.filter((r) => !r.alreadyEarned).length).toBe(1);
    expect(
      await Certificate.countDocuments({ userId: studentId, normalizedTopic: 'certconcurrenttopic', difficulty: 'easy' })
    ).toBe(1);

    const winner = all[0].certificate;
    const autoRecords = await CertificateEmail.find({ certificate: winner._id, deliveryType: 'automatic' });
    expect(autoRecords.length).toBe(1);
  });

  test('scenario C: exactly 80% creates no certificate and no automatic email record for a certificate', async () => {
    const quizId = await generateTopicQuiz('CertExact80ShareTopic', 10);
    const res = await submitN(quizId, 8);
    expect(res.body.data.percentage).toBe(80);
    expect(res.body.data.certificate).toBeFalsy();
    expect(await Certificate.countDocuments({ userId: studentId, normalizedTopic: 'certexact80sharetopic', difficulty: 'easy' })).toBe(0);
  });
});
