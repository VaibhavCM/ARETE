/**
 * Unit tests for the AI reliability / quiz variation / document analysis
 * changes. No network or database is used here: fetch is stubbed where the
 * provider failover chain is exercised.
 */
const {
  questionSimilarity,
  isNearDuplicate,
  questionFingerprint,
  normalizeQuestionText,
} = require('../utils/questionSimilarity');
const localQuizFallback = require('../services/localQuizFallback');
const providerManager = require('../services/providerManager');
const documentService = require('../services/documentService');

const aiService = require('../services/aiService');

const ENV_KEYS = [
  'AI_PROVIDER',
  'AI_FALLBACK_PROVIDER',
  'AI_API_KEY',
  'OPENROUTER_API_KEY',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'AI_FALLBACK_API_KEY',
  'AI_BASE_URL',
  'AI_MODEL',
  'AI_FALLBACK_BASE_URL',
  'AI_FALLBACK_MODEL',
  'AI_DAILY_QUOTA_COOLDOWN_MS',
  'AI_RATE_LIMIT_COOLDOWN_MS',
  'GROK_API_KEY',
  'XAI_API_KEY',
  'GROQ_API_KEY',
  'AI_MODEL_FALLBACK',
];
const originalEnv = {};

beforeAll(() => {
  ENV_KEYS.forEach((key) => {
    originalEnv[key] = process.env[key];
  });
});

afterAll(() => {
  ENV_KEYS.forEach((key) => {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  });
});

beforeEach(() => {
  ENV_KEYS.forEach((key) => {
    delete process.env[key];
  });
  providerManager.reset();
});

describe('question similarity', () => {
  test('normalizes punctuation and casing', () => {
    expect(normalizeQuestionText('  What   IS a Closure?! ')).toBe('what is a closure');
    expect(questionFingerprint('What is a closure?')).toBe(questionFingerprint('what is a closure'));
  });

  test('detects exact and paraphrased duplicates but not different questions', () => {
    expect(questionSimilarity('What is a stack?', 'What is a stack?')).toBe(1);
    const paraphraseA = 'Which data structure follows Last-In-First-Out order in a stack?';
    const paraphraseB = 'Which data structure follows Last In First Out order in a stack?';
    expect(isNearDuplicate(paraphraseA, paraphraseB)).toBe(true);
    expect(
      isNearDuplicate(
        'Which keyword declares a block-scoped variable in JavaScript that can be reassigned?',
        'What does a closure in JavaScript allow a function to do?'
      )
    ).toBe(false);
  });
});

describe('local quiz fallback variation', () => {
  test('generates the requested count, labelled LOCAL_FALLBACK, for Python', () => {
    const first = localQuizFallback.generate({
      subject: 'Computer Science',
      topics: ['Python'],
      difficulty: 'easy',
      numberOfQuestions: 5,
    });
    expect(first.questions).toHaveLength(5);
    expect(first.aiMetadata.provider).toBe('LOCAL_FALLBACK');
    expect(first.questions.every((q) => q.aiGenerated === false)).toBe(true);
    expect(first.questions.every((q) => Array.isArray(q.options) && q.options.length === 4)).toBe(true);
    // Python-specific curated bank matched (not only generic study-method stems).
    expect(first.questions.some((q) => /python|def |list|len\(\)/i.test(q.question))).toBe(true);
  });

  test('avoids recent questions when generating another quiz on the same topic', () => {
    const first = localQuizFallback.generate({
      subject: 'Computer Science',
      topics: ['Python'],
      difficulty: 'easy',
      numberOfQuestions: 5,
    });
    const firstTexts = first.questions.map((q) => q.question);
    const second = localQuizFallback.generate({
      subject: 'Computer Science',
      topics: ['Python'],
      difficulty: 'easy',
      numberOfQuestions: 5,
      avoidQuestions: firstTexts,
    });
    expect(second.questions).toHaveLength(5);
    const repeated = second.questions.filter((q) =>
      firstTexts.some((prev) => isNearDuplicate(q.question, prev))
    );
    expect(repeated).toHaveLength(0);
  });

  test('querying an unknown topic returns honest study-method questions, not invented facts', () => {
    const result = localQuizFallback.generate({
      subject: 'General',
      topics: ['Quantum Basket Weaving'],
      difficulty: 'medium',
      numberOfQuestions: 3,
    });
    expect(result.questions).toHaveLength(3);
    expect(result.aiMetadata.note).toMatch(/no facts about the topic were invented/i);
  });
});

describe('multi-provider failover and circuit breaker', () => {
  const chatResponse = (content) => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: { get: () => null },
    json: async () => ({
      model: 'gemini-2.5-flash',
      choices: [{ message: { content } }],
      usage: {},
    }),
  });
  const errorResponse = (status, body, headers = {}) => ({
    ok: false,
    status,
    statusText: 'Error',
    headers: { get: (name) => headers[name] || null },
    text: async () => body,
  });

  afterEach(() => {
    if (global.fetch && global.fetch.mockRestore) global.fetch.mockRestore();
  });

  test('OpenRouter daily-quota 429 fails over to configured fallback provider', async () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'test-or-key';
    process.env.AI_FALLBACK_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    // Reset so aiService's resolved primary provider matches the env.
    aiService.provider = 'openrouter';
    aiService.apiKey = '';
    aiService.baseUrl = 'https://openrouter.ai/api/v1';
    aiService.model = 'openrouter/free';

    const futureReset = Date.now() + 6 * 60 * 60 * 1000;
    const fetchMock = jest.fn(async (url) => {
      if (String(url).includes('openrouter')) {
        return errorResponse(
          429,
          '{"error":{"message":"Rate limit exceeded: free-models-per-day"}}',
          { 'X-RateLimit-Reset': String(futureReset) }
        );
      }
      return chatResponse('answer from fallback provider');
    });
    global.fetch = fetchMock;

    const first = await aiService.chatCompletion([{ role: 'user', content: 'hello' }], { maxRetries: 0 });
    expect(first.content).toBe('answer from fallback provider');
    expect(first.provider).toBe('gemini');
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('openrouter'))).toHaveLength(1);
    expect(providerManager.isHealthy('openrouter')).toBe(false);
    expect(providerManager.isDailyQuotaExhausted('openrouter')).toBe(true);
    // Healthy fallback provider remains usable.
    expect(providerManager.isHealthy('gemini')).toBe(true);

    // Second request must skip the exhausted primary entirely (no retry storm).
    const second = await aiService.chatCompletion([{ role: 'user', content: 'again' }], { maxRetries: 0 });
    expect(second.provider).toBe('gemini');
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('openrouter'))).toHaveLength(1);
  });

  test('with no healthy fallback, repeated calls fail fast without hammering the provider', async () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'test-or-key';
    aiService.provider = 'openrouter';
    aiService.apiKey = '';
    aiService.baseUrl = 'https://openrouter.ai/api/v1';
    aiService.model = 'openrouter/free';

    const futureReset = Date.now() + 6 * 60 * 60 * 1000;
    const fetchMock = jest.fn(async () =>
      errorResponse(429, '{"error":{"message":"free-models-per-day"}}', {
        'X-RateLimit-Reset': String(futureReset),
      })
    );
    global.fetch = fetchMock;

    await expect(
      aiService.chatCompletion([{ role: 'user', content: 'hello' }], { maxRetries: 0 })
    ).rejects.toMatchObject({ aiCategory: 'rate_limit', dailyQuotaExhausted: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    let secondError;
    try {
      await aiService.chatCompletion([{ role: 'user', content: 'again' }], { maxRetries: 0 });
    } catch (err) {
      secondError = err;
    }
    expect(secondError).toBeTruthy();
    expect(secondError.aiCategory).toBe('rate_limit');
    expect(secondError.dailyQuotaExhausted).toBe(true);
    expect(secondError.retryAfterSeconds).toBeGreaterThan(0);
    // Circuit breaker skipped the exhausted provider: still only one call.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('permanent auth errors open the breaker immediately and fail over to a healthy provider', async () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'bad-or-key';
    process.env.AI_FALLBACK_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'good-gemini-key';
    aiService.provider = 'openrouter';
    aiService.apiKey = '';
    aiService.baseUrl = 'https://openrouter.ai/api/v1';
    aiService.model = 'openrouter/free';

    const fetchMock = jest.fn(async (url) => {
      if (String(url).includes('openrouter')) {
        return errorResponse(401, '{"error":{"message":"invalid api key"}}');
      }
      return chatResponse('fallback works');
    });
    global.fetch = fetchMock;

    const result = await aiService.chatCompletion([{ role: 'user', content: 'hi' }], { maxRetries: 0 });
    expect(result.provider).toBe('gemini');
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('openrouter'))).toHaveLength(1);
  });
});

describe('provider auto mode with a bare generic key', () => {
  test('AI_PROVIDER=auto + AI_API_KEY without base/model still resolves a usable provider', () => {
    process.env.AI_PROVIDER = 'auto';
    process.env.AI_API_KEY = 'generic-auto-key';
    delete process.env.AI_BASE_URL;
    delete process.env.AI_MODEL;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_FALLBACK_PROVIDER;
    const chain = providerManager.getChain();
    expect(chain.length).toBeGreaterThan(0);
    expect(chain[0].apiKey).toBe('generic-auto-key');
    expect(chain[0].baseUrl).toContain('openrouter.ai');
  });

  test('AI_PROVIDER=auto with explicit generic base/model treats it as primary', () => {
    process.env.AI_PROVIDER = 'auto';
    process.env.AI_API_KEY = 'generic-auto-key';
    process.env.AI_BASE_URL = 'https://openrouter.ai/api/v1';
    process.env.AI_MODEL = 'openrouter/free';
    const chain = providerManager.getChain();
    expect(chain[0].name).toBe('openrouter');
    expect(chain[0].apiKey).toBe('generic-auto-key');
  });
});

describe('grok/xai and groq provider presets', () => {
  test('AI_FALLBACK_PROVIDER=grok resolves the xAI endpoint with XAI_API_KEY', () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'test-or-key';
    process.env.AI_FALLBACK_PROVIDER = 'grok';
    process.env.XAI_API_KEY = 'test-xai-key';
    delete process.env.GROK_API_KEY;
    delete process.env.AI_FALLBACK_API_KEY;
    const chain = providerManager.getChain();
    const grok = chain.find((c) => c.name === 'grok');
    expect(grok).toBeTruthy();
    expect(grok.baseUrl).toBe('https://api.x.ai/v1');
    expect(grok.apiKey).toBe('test-xai-key');
  });

  test('groq fallback resolves with GROQ_API_KEY and auto mode dedupes xai aliases', () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'test-or-key';
    process.env.AI_FALLBACK_PROVIDER = 'groq';
    process.env.GROQ_API_KEY = 'test-groq-key';
    const chain = providerManager.getChain();
    expect(chain.find((c) => c.name === 'groq')?.baseUrl).toBe('https://api.groq.com/openai/v1');

    process.env.AI_PROVIDER = 'auto';
    delete process.env.AI_FALLBACK_PROVIDER;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    process.env.XAI_API_KEY = 'test-xai-key';
    const autoChain = providerManager.getChain();
    const xaiEntries = autoChain.filter((c) => c.baseUrl === 'https://api.x.ai/v1');
    expect(xaiEntries).toHaveLength(1);
  });
});

describe('parametric local fallback questions are factually computed', () => {
  test('python parametric pool answers are correct and varied', () => {
    const f = localQuizFallback.buildParametricPool;
    const pool1 = f('python', 'easy', (() => { let s = 42; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; })());
    expect(pool1.length).toBe(14);
    for (const item of pool1) {
      expect(item.options).toContain(item.correct);
      expect(new Set(item.options).size).toBe(4);
      expect(item.exp.length).toBeGreaterThan(0);
    }
    const distinct = new Set(pool1.map((i) => i.q));
    expect(distinct.size).toBeGreaterThan(8);
  });

  test('repeated local generations with history excluded produce no repeats', () => {
    const first = localQuizFallback.generate({ subject: 'Computer Science', topics: ['Python'], difficulty: 'easy', numberOfQuestions: 5 });
    const second = localQuizFallback.generate({
      subject: 'Computer Science', topics: ['Python'], difficulty: 'easy', numberOfQuestions: 5,
      avoidQuestions: first.questions.map((q) => q.question),
    });
    const firstTexts = first.questions.map((q) => q.question);
    const repeated = second.questions.filter((q) => firstTexts.some((prev) => isNearDuplicate(q.question, prev)));
    expect(repeated).toHaveLength(0);
  });
});

describe('page-aware document chunks', () => {
  test('buildChunks preserves page numbers and retrieval returns sources', () => {
    const text = `[[PAGE 1]]\nIntro page about cells.\n[[PAGE 2]]\n${'Mitochondria produce ATP through respiration. '.repeat(30)}\n[[PAGE 3]]\n${'Ribosomes build proteins inside the cell. '.repeat(30)}`;
    const chunks = documentService.buildChunks(text, 500);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.some((c) => c.pageStart === 2)).toBe(true);
    const retrieved = documentService.retrieveRelevantChunksWithSources(text, 'mitochondria ATP', { chunkSize: 500, maxChunks: 1, maxChars: 1200 });
    // Small text is returned whole (all chunk sources); with maxChars
    // forcing selection, page 2 must be among the retrieved sources.
    expect(retrieved.sources.some((s) => s.pageStart === 2)).toBe(true);
    expect(retrieved.content).toMatch(/Mitochondria/);
  });

  test('findSupportingChunk matches a grounded question to its chunk', () => {
    const chunks = documentService.buildChunks('[[PAGE 1]]\nWhich organelle produces ATP? Mitochondria produce ATP through cellular respiration.', 3000);
    const hit = documentService.findSupportingChunk(
      { question: 'Which organelle produces ATP?', correctAnswer: 'Mitochondria', explanation: 'Mitochondria produce ATP through respiration.' },
      chunks
    );
    expect(hit).toBeTruthy();
    expect(hit.pageStart).toBe(1);
  });
});

describe('document analysis separation and grounded quiz options', () => {
  test('AI analysis failure leaves summary empty and analysisStatus unavailable (no fake description)', async () => {
    const text = `${'Photosynthesis converts light energy into chemical energy. '.repeat(6)}`;
    const extractSpy = jest
      .spyOn(documentService, 'extractText')
      .mockResolvedValue({ text, textLength: text.length, pages: 1 });
    try {
      const result = await documentService.processDocument(
        {
          storagePath: __filename,
          fileType: 'pdf',
          originalName: 'bio.pdf',
        },
        {
          generateDocumentSummary: jest.fn().mockRejectedValue(new Error('provider down')),
        },
        'en'
      );
      expect(result.processingStatus).toBe('completed');
      expect(result.analysisStatus).toBe('unavailable');
      expect(result.summary).toBe('');
      expect(result.extractedText.length).toBeGreaterThan(100);
    } finally {
      extractSpy.mockRestore();
    }
  });

  test('AI analysis success stores meaningful analysis fields separately from extracted text', async () => {
    const text = `${'Cell biology covers organelles and their functions. '.repeat(6)}`;
    const extractSpy = jest
      .spyOn(documentService, 'extractText')
      .mockResolvedValue({ text, textLength: text.length, pages: 1 });
    try {
      const result = await documentService.processDocument(
        { storagePath: __filename, fileType: 'pdf', originalName: 'cells.pdf' },
        {
          generateDocumentSummary: jest.fn().mockResolvedValue({
            summary: 'This document explains cell organelles.',
            mainSubject: 'Biology',
            topics: ['Cells', 'Organelles'],
            chapters: ['Chapter 1: The Cell'],
            concepts: ['Mitochondria'],
            keyPoints: ['Energy production'],
            learningObjectives: ['Describe organelle functions'],
            difficultyAssessment: 'easy',
          }),
        },
        'en'
      );
      expect(result.analysisStatus).toBe('completed');
      expect(result.summary).toBe('This document explains cell organelles.');
      expect(result.mainSubject).toBe('Biology');
      expect(result.chapters).toEqual(['Chapter 1: The Cell']);
      expect(result.learningObjectives).toEqual(['Describe organelle functions']);
    } finally {
      extractSpy.mockRestore();
    }
  });

  test('generateQuizFromDocument passes recent questions and chapter scope to the AI service', async () => {
    const extractedText = 'Mitochondria produce ATP through cellular respiration. '.repeat(10);
    const generateQuiz = jest.fn().mockResolvedValue({
      questions: [],
      aiMetadata: { provider: 'test', model: 'test' },
    });
    await documentService.generateQuizFromDocument(
      { extractedText, originalName: 'cells.pdf' },
      {
        subject: 'Document-Based Learning',
        difficulty: 'medium',
        numberOfQuestions: 5,
        topics: [],
        avoidQuestions: ['What is photosynthesis?'],
        chapter: 'Chapter 2: Energy',
        questionTypePreference: 'mcq-only',
        language: 'en',
      },
      { generateQuiz }
    );
    expect(generateQuiz).toHaveBeenCalledTimes(1);
    const args = generateQuiz.mock.calls[0][0];
    expect(args.avoidQuestions).toEqual(['What is photosynthesis?']);
    expect(args.topics).toEqual(['Chapter 2: Energy']);
    expect(args.sourceContent).toMatch(/Mitochondria produce ATP/);
    expect(args.additionalInstructions).toMatch(/Focus on the chapter: Chapter 2: Energy/);
  });
});

describe('document-grounded quiz validation', () => {
  const mcq = (overrides = {}) => ({
    question: 'Which organelle produces ATP?',
    options: ['Mitochondria', 'Nucleus', 'Ribosome', 'Golgi apparatus'],
    correctAnswer: 'Mitochondria',
    explanation: 'Mitochondria produce ATP through cellular respiration.',
    topic: 'Cells',
    difficulty: 'easy',
    questionType: 'mcq',
    maximumMarks: 5,
    ...overrides,
  });

  test('accepts a question supported by the source content', () => {
    const parsed = aiService.parseQuizResponse(
      JSON.stringify({ questions: [mcq()] }),
      'Biology',
      ['Cells'],
      'easy',
      1,
      {
        provider: 'test',
        model: 'test',
        sourceContent: 'Mitochondria produce ATP through cellular respiration in the cell.',
      }
    );
    expect(parsed.questions).toHaveLength(1);
  });

  test('rejects a question with no textual support in the source content', () => {
    expect(() =>
      aiService.parseQuizResponse(
        JSON.stringify({
          questions: [
            mcq({
              question: 'What is the capital of Australia?',
              options: ['Canberra', 'Sydney', 'Melbourne', 'Perth'],
              correctAnswer: 'Canberra',
              explanation: 'Canberra is the capital city of Australia.',
            }),
          ],
        }),
        'Geography',
        ['Australia'],
        'easy',
        1,
        {
          provider: 'test',
          model: 'test',
          sourceContent: 'Mitochondria produce ATP through cellular respiration in the cell.',
        }
      )
    ).toThrow(/not supported by the source content/);
  });

  test('mixed difficulty accepts per-question easy/medium/hard levels', () => {
    const parsed = aiService.parseQuizResponse(
      JSON.stringify({
        questions: [
          mcq({ question: 'Which organelle produces ATP in the cell?', difficulty: 'easy' }),
          mcq({
            question: 'Where does cellular respiration produce ATP?',
            options: ['Mitochondria', 'Nucleus', 'Ribosome', 'Golgi apparatus'],
            difficulty: 'hard',
          }),
        ],
      }),
      'Biology',
      ['Cells'],
      'mixed',
      2,
      { provider: 'test', model: 'test' }
    );
    expect(parsed.questions.map((q) => q.difficulty)).toEqual(['easy', 'hard']);
  });

  test('rejects a paraphrased repeat of a recently used question', () => {
    expect(() =>
      aiService.parseQuizResponse(
        JSON.stringify({ questions: [mcq()] }),
        'Biology',
        ['Cells'],
        'easy',
        1,
        {
          provider: 'test',
          model: 'test',
          avoidQuestions: ['Which organelle produces ATP!?'],
        }
      )
    ).toThrow(/Duplicate or near-duplicate/);
  });
});
