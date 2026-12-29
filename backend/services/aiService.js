// AI Service - Provider-independent architecture supporting OpenAI-compatible APIs
// (OpenAI, Google Gemini via its OpenAI-compatible endpoint, OpenRouter, ...).
const {
  classifyProviderStatus,
  makeAiError,
  sanitizeProviderText,
  NON_RETRYABLE_CATEGORIES,
} = require('../utils/aiErrors');
const { normalizeDifficulty } = require('../utils/validation');
const {
  isNearDuplicate,
  contentTokenSet,
  hasAnySharedToken,
  NEAR_DUPLICATE_THRESHOLD,
} = require('../utils/questionSimilarity');

const PROVIDER_DEFAULTS = {
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-3.5-turbo' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite' },
  grok: { baseUrl: 'https://api.x.ai/v1', model: 'grok-4' },
  xai: { baseUrl: 'https://api.x.ai/v1', model: 'grok-4' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
};

// Centralized provider chain (primary + optional secondary), health
// tracking and circuit breaker. See services/providerManager.js.
const providerManager = require('./providerManager');
let _generationMetrics;
function generationMetrics() {
  if (!_generationMetrics) {
    try { _generationMetrics = require('./generationMetrics'); } catch (_) { _generationMetrics = null; }
  }
  return _generationMetrics;
}

// Forgiving key normalization: users commonly paste keys into .env with
// surrounding quotes, stray spaces, a trailing comment fragment, or a
// "Bearer " prefix. Real API keys never contain whitespace or quotes, so
// stripping those makes a correctly-pasted key reliable. The normalized
// value is only ever used server-side (Authorization header) and is never
// logged or returned to clients.
function normalizeApiKey(value) {
  let key = String(value || '').trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/^Bearer\s+/i, '');
  return key.replace(/\s+/g, '');
}

// undici's fetch throws a bare TypeError('fetch failed') for every network
// problem and hides the real reason (ENOTFOUND, ECONNRESET, ETIMEDOUT,
// UND_ERR_SOCKET, TLS errors, ...) on err.cause. Surface the cause chain
// (code + message only — never credentials) so a provider outage can be
// told apart from local DNS/network trouble in the logs at a glance.
function describeFetchError(err) {
  const parts = [];
  const seen = new Set();
  let current = err;
  while (current && !seen.has(current)) {
    seen.add(current);
    const label = [current.code, current.message].filter(Boolean).join(': ');
    if (label && !parts.includes(label)) parts.push(label);
    current = current.cause;
  }
  return parts.join(' <- ') || 'unknown network error';
}

const LANGUAGE_NAMES = {
  en: 'English', hi: 'Hindi', kn: 'Kannada', ml: 'Malayalam', ta: 'Tamil',
  te: 'Telugu', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi',
  ur: 'Urdu', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese',
  it: 'Italian', ru: 'Russian', tr: 'Turkish', ja: 'Japanese', ko: 'Korean',
  zh: 'Simplified Chinese', id: 'Indonesian', vi: 'Vietnamese', th: 'Thai',
  he: 'Hebrew', fa: 'Persian', ar: 'Arabic',
};

function languageName(code) {
  return LANGUAGE_NAMES[String(code || 'en').toLowerCase()] || 'English';
}

function isPlaceholderKey(key) {
  const normalized = normalizeApiKey(key).toLowerCase();
  if (!normalized) return true;
  const placeholders = [
    'your_openai_api_key_here',
    'your_openrouter_api_key_here',
    'your_gemini_api_key_here',
    'your_api_key_here',
    'your_api_key',
    'gemini_api_key_here',
    'api_key_here',
    'changeme',
    'placeholder',
  ];
  if (placeholders.includes(normalized)) return true;
  if (/your[_-].*here/i.test(normalized) || /^<.*>$/.test(normalized)) return true;
  return false;
}

// --- Local SVG concept-diagram rendering (free visual-aid fallback) ---
// Image-generation models require paid credits on most providers (e.g.
// OpenRouter returns 402 for image models on a free key). When that
// happens we render a clean, labelled study diagram as SVG instead:
// the structure can come from the (free) text AI, and the rendering is
// deterministic and fully server-side. All text is XML-escaped.
function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapTextLines(text, maxChars, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.length) {
    const joined = lines.join(' ');
    if (joined.length < words.join(' ').length) {
      lines[maxLines - 1] = lines[maxLines - 1].replace(/…?$/, '…');
    }
  }
  return lines.length ? lines : [''];
}

function renderConceptDiagramSvg(spec) {
  const width = 880;
  const pad = 32;
  const nodes = spec.nodes;
  const cols = nodes.length <= 3 ? nodes.length : 3;
  const rows = Math.ceil(nodes.length / cols);
  const gap = 18;
  const boxW = Math.floor((width - pad * 2 - gap * (cols - 1)) / cols);
  const boxH = 124;
  const boxesTop = 118;
  const footerH = spec.takeaway ? 52 : 12;
  const height = boxesTop + rows * boxH + (rows - 1) * gap + footerH + 24;
  const fills = ['#eef2ff', '#ecfeff', '#fef9c3', '#fdf2f8', '#ecfdf5', '#fff7ed'];
  const labelChars = Math.max(10, Math.floor((boxW - 56) / 8.5));
  const detailChars = Math.max(12, Math.floor((boxW - 32) / 7));

  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif">`
  );
  parts.push(
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" fill="#ffffff" stroke="#e5e7eb"/>`
  );
  parts.push(
    '<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#6366f1"/></marker></defs>'
  );
  parts.push(
    `<text x="${pad}" y="52" font-size="29" font-weight="bold" fill="#111827">${escapeXml(spec.title)}</text>`
  );
  if (spec.subtitle) {
    parts.push(
      `<text x="${pad}" y="82" font-size="16" fill="#6b7280">${escapeXml(spec.subtitle)}</text>`
    );
  }

  nodes.forEach((node, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (boxW + gap);
    const y = boxesTop + row * (boxH + gap);
    if (col > 0) {
      parts.push(
        `<line x1="${x - gap + 2}" y1="${y + boxH / 2}" x2="${x - 2}" y2="${y + boxH / 2}" stroke="#6366f1" stroke-width="3" marker-end="url(#arrow)"/>`
      );
    }
    parts.push(
      `<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="14" fill="${fills[i % fills.length]}" stroke="#c7d2fe"/>`
    );
    parts.push(
      `<circle cx="${x + 20}" cy="${y + 22}" r="12" fill="#4f46e5"/><text x="${x + 20}" y="${y + 27}" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="middle">${i + 1}</text>`
    );
    const labelLines = wrapTextLines(node.label, labelChars, 2);
    const labelText = labelLines
      .map((line, li) =>
        li === 0
          ? `<tspan x="${x + 40}" y="${y + 28}">${escapeXml(line)}</tspan>`
          : `<tspan x="${x + 40}" dy="20">${escapeXml(line)}</tspan>`
      )
      .join('');
    parts.push(`<text font-size="16" font-weight="bold" fill="#1f2937">${labelText}</text>`);
    const detailLines = wrapTextLines(node.detail || '', detailChars, 3);
    const detailText = detailLines
      .map((line, li) =>
        li === 0
          ? `<tspan x="${x + 16}" y="${y + 68}">${escapeXml(line)}</tspan>`
          : `<tspan x="${x + 16}" dy="18">${escapeXml(line)}</tspan>`
      )
      .join('');
    parts.push(`<text font-size="13" fill="#4b5563">${detailText}</text>`);
  });

  if (spec.takeaway) {
    const ty = boxesTop + rows * boxH + (rows - 1) * gap + 14;
    parts.push(
      `<rect x="${pad}" y="${ty}" width="${width - pad * 2}" height="38" rx="10" fill="#fffbeb" stroke="#fde68a"/>`
    );
    const takeawayLines = wrapTextLines(spec.takeaway, 95, 1);
    parts.push(
      `<text x="${width / 2}" y="${ty + 25}" font-size="14" fill="#92400e" text-anchor="middle">${escapeXml(takeawayLines[0])}</text>`
    );
  }

  parts.push('</svg>');
  return parts.join('\n');
}

class AIService {
  constructor() {
    // AI_PRIMARY_PROVIDER is the preferred knob (prompt/ops); AI_PROVIDER kept for back-compat.
    this.provider = String(process.env.AI_PRIMARY_PROVIDER || process.env.AI_PROVIDER || 'openai').trim().toLowerCase();
    this.apiKey = normalizeApiKey(process.env.AI_API_KEY || '');
    // Explicit env values always win; provider presets only fill gaps, so
    // switching providers is a pure .env change (key + base URL + model).
    const defaults = PROVIDER_DEFAULTS[this.provider] || PROVIDER_DEFAULTS.openai;
    this.baseUrl = (process.env.AI_BASE_URL || defaults.baseUrl).replace(/\/$/, '');
    this.model = process.env.AI_MODEL || defaults.model;
    this.maxTokens = parseInt(process.env.AI_MAX_TOKENS, 10) || 2000;
    this.temperature = parseFloat(process.env.AI_TEMPERATURE) || 0.7;
    // Configurable per-request timeout. Default 8s to avoid long hangs on
    // slow/free providers; an overall generation deadline caps total wall-clock time.
    const configuredTimeout = parseInt(process.env.AI_TIMEOUT_MS || process.env.AI_PROVIDER_TIMEOUT_MS, 10);
    this.timeout = Number.isFinite(configuredTimeout)
      ? Math.min(120000, Math.max(3000, configuredTimeout))
      : 8000;
    const configuredRetries = parseInt(process.env.AI_MAX_RETRIES, 10);
    this.maxRetries = Number.isFinite(configuredRetries)
      ? Math.min(2, Math.max(0, configuredRetries))
      : 1;
  }

  // Resolve the effective API key at call time. Sources, in order:
  //  1. this.apiKey (constructor value from AI_API_KEY)
  //  2. process.env.AI_API_KEY (e.g. set in the terminal before starting)
  //  3. provider-specific env var (OPENROUTER_API_KEY / OPENAI_API_KEY /
  //     GEMINI_API_KEY / GOOGLE_API_KEY)
  // The first non-placeholder normalized value wins. This matters in
  // practice: dotenv never overwrites variables already set in the shell,
  // and students commonly export OPENROUTER_API_KEY in their terminal
  // instead of editing .env — both must work.
  resolveApiKey() {
    const providerEnvName = {
      openrouter: 'OPENROUTER_API_KEY',
      openai: 'OPENAI_API_KEY',
      gemini: 'GEMINI_API_KEY',
      grok: 'GROK_API_KEY',
      xai: 'XAI_API_KEY',
      groq: 'GROQ_API_KEY',
    }[this.provider];
    const candidates = [
      this.apiKey,
      process.env.AI_API_KEY,
      providerEnvName ? process.env[providerEnvName] : undefined,
      this.provider === 'gemini' ? process.env.GOOGLE_API_KEY : undefined,
      this.provider === 'grok' ? process.env.XAI_API_KEY : undefined,
      this.provider === 'xai' ? process.env.GROK_API_KEY : undefined,
    ]
      .map((c) => normalizeApiKey(c))
      .filter(Boolean);
    return candidates.find((k) => !isPlaceholderKey(k)) || candidates[0] || '';
  }

  isConfigured() {
    // Chain-aware: the app is "configured" when ANY provider in the
    // failover chain has a usable key (primary or secondary), so a
    // secondary-only setup still works instead of reporting 503.
    const chain = providerManager.getChain();
    if (chain.some((c) => c.apiKey && !isPlaceholderKey(c.apiKey))) return true;
    const key = this.resolveApiKey();
    if (!key) return false;
    // Placeholder values shipped in .env examples must never be treated as
    // a real key — otherwise generation would silently call a provider
    // with a bogus credential instead of reporting "not configured".
    return !isPlaceholderKey(key);
  }

  // Structured, key-free provider chain status (for /api/health logs).
  getProviderStatus() {
    return providerManager.getStatus();
  }

  // Startup/diagnostic summary. Never includes the API key itself — only
  // which settings are present, valid-looking, or missing.
  getConfigStatus() {
    const normalizedKey = this.resolveApiKey();
    const missing = [];
    if (!normalizedKey || !this.isConfigured()) missing.push('AI_API_KEY');
    if (!this.baseUrl) missing.push('AI_BASE_URL');
    if (!this.model) missing.push('AI_MODEL');
    return {
      configured: missing.length === 0,
      missing,
      provider: this.provider,
      baseUrl: this.baseUrl,
      model: this.model,
      // Safe diagnostics only: presence/length/placeholder flag — never
      // any part of the key value itself. A length of 28 with
      // isPlaceholder=true means the .env still contains the shipped
      // placeholder text rather than a real key.
      keyInfo: {
        present: normalizedKey.length > 0,
        length: normalizedKey.length,
        isPlaceholder: isPlaceholderKey(normalizedKey),
      },
    };
  }

  async chatCompletion(messages, options = {}) {
    // Failover chain: primary -> optional secondary provider. Each entry
    // gets its own bounded retry loop (inside chatCompletionOnProvider);
    // this wrapper only decides WHICH provider to try next and maintains
    // the circuit breaker so an exhausted provider is not re-hit.
    const chain = providerManager.getChain();
    // The service-level key (AI_API_KEY / provider env var / instance
    // override applied in tests) is authoritative for the primary slot, so
    // a key exported in the shell or stubbed at runtime both work.
    const resolvedPrimaryKey = this.resolveApiKey();
    // Only apply the service-level key to the slot it actually belongs to
    // (the configured primary provider), never overwrite an auto-selected or
    // fallback provider's own provider-specific key.
    if (resolvedPrimaryKey && chain[0] && chain[0].name === this.provider) {
      chain[0] = { ...chain[0], apiKey: resolvedPrimaryKey };
    }
    const attempted = [];
    let lastError = null;
    // Providers skipped because their circuit is open. If EVERY provider
    // was skipped this way, the request must fail with the category that
    // opened the breaker (rate_limit / invalid_api_key / ...) — reporting
    // "not configured" would be wrong and would hide a real outage.
    const skippedForCooldown = [];

    for (let i = 0; i < chain.length; i++) {
      const cfg = chain[i];
      if (!cfg.apiKey) {
        attempted.push(`${cfg.name}:no-key`);
        continue;
      }
      if (!providerManager.isHealthy(cfg.name)) {
        attempted.push(`${cfg.name}:cooling-down`);
        skippedForCooldown.push(cfg.name);
        console.warn(`[AI] skipping provider "${cfg.name}" (circuit open)`);
        continue;
      }
      const providerStartedAt = Date.now();
      try {
        const providerTimeoutEnv = cfg.name === 'openrouter'
          ? process.env.AI_OPENROUTER_TIMEOUT_MS
          : cfg.name === 'gemini'
            ? process.env.AI_GEMINI_TIMEOUT_MS
            : process.env.AI_PROVIDER_TIMEOUT_MS;
        const providerTimeoutMs = Math.min(
          120000,
          Math.max(3000, parseInt(providerTimeoutEnv, 10) || parseInt(options.timeoutMs, 10) || this.timeout || 8000)
        );
        const totalRemainingMs = options.totalDeadlineMs ? Math.max(1000, options.totalDeadlineMs - (Date.now() - (options._requestStartedAt || providerStartedAt))) : undefined;
        const effectiveTimeoutMs = Math.min(providerTimeoutMs, totalRemainingMs || providerTimeoutMs);
        const result = await this.chatCompletionOnProvider(cfg, messages, { ...options, timeoutMs: effectiveTimeoutMs });
        const latencyMs = Date.now() - providerStartedAt;
        providerManager.recordSuccess(cfg.name);
        const m = generationMetrics(); if (m) m.recordProviderCall({ provider: cfg.name, success: true, latencyMs, fallback: i > 0 });
        if (i > 0) {
          console.warn(`[AI] request succeeded via fallback provider "${cfg.name}" (${latencyMs}ms)`);
        }
        return { ...result, provider: cfg.name, providerLatencyMs: latencyMs };
      } catch (err) {
        const latencyMs = Date.now() - providerStartedAt;
        providerManager.recordFailure(cfg.name, err.aiCategory, err.retryAfterSeconds, {
          dailyQuotaExhausted: Boolean(err.dailyQuotaExhausted),
        });
        const m = generationMetrics(); if (m) m.recordProviderCall({ provider: cfg.name, success: false, latencyMs, errorCategory: err.aiCategory, fallback: i > 0 });
        attempted.push(`${cfg.name}:${err.aiCategory || 'error'}`);
        lastError = err;
        const isLastUsable = chain
          .slice(i + 1)
          .every((next) => !next.apiKey || !providerManager.isHealthy(next.name));
        // Always try the next configured provider on failure: a rate-limited
        // or mis-keyed primary must not block a healthy secondary. Auth and
        // credit errors are never RETRIED on the same provider (the breaker
        // records that), but they do fail over to the next one.
        if (isLastUsable) break;
        console.warn(
          `[AI] provider "${cfg.name}" failed (${err.aiCategory || 'error'}, ${latencyMs}ms); failing over to next provider`
        );
      }
    }

    if (lastError) {
      lastError.message = `${lastError.message} [providers attempted: ${attempted.join(', ')}]`;
      throw lastError;
    }

    if (skippedForCooldown.length > 0) {
      // Every configured provider is inside a cooldown window: surface the
      // category that opened the breaker so the client gets an accurate
      // 429/502 instead of a misleading "not configured".
      const category =
        providerManager.lastFailureCategory(skippedForCooldown[0]) || 'provider_unavailable';
      const retryAfterSeconds = providerManager.getRetryAfterSeconds(skippedForCooldown[0]);
      const dailyQuotaExhausted = skippedForCooldown.some((name) =>
        providerManager.isDailyQuotaExhausted(name)
      );
      const statusByCategory = {
        rate_limit: 429,
        invalid_api_key: 502,
        insufficient_credits: 402,
        unsupported_model: 502,
        timeout: 504,
        provider_unavailable: 503,
        network_error: 502,
      };
      const skippedErr = makeAiError(
        dailyQuotaExhausted
          ? 'The configured AI provider has reached its quota limit. Please try again after the quota resets or configure another AI provider.'
          : `AI provider is temporarily unavailable (${category}). Please try again shortly.`,
        category,
        statusByCategory[category] || 503,
        retryAfterSeconds
      );
      if (dailyQuotaExhausted) skippedErr.dailyQuotaExhausted = true;
      throw skippedErr;
    }

    // Nothing configured at all.
    throw makeAiError(
      'AI provider is not configured. Please set AI_API_KEY and AI_BASE_URL in environment variables.',
      'not_configured'
    );
  }

  /**
   * Single-provider call: bounded retries, exponential backoff, timeout,
   * response_format healing and the optional AI_MODEL_FALLBACK retry.
   * `cfg` comes from providerManager (baseUrl/model/apiKey).
   */
  async chatCompletionOnProvider(cfg, messages, options = {}) {
    const {
      model = cfg.model,
      temperature = options.temperature !== undefined ? options.temperature : this.temperature,
      maxTokens = options.maxTokens || this.maxTokens,
      responseFormat = options.responseFormat || { type: 'text' },
      retryCount = 0,
    } = options;

    // Per-call overrides (bounded): generation gets a longer deadline and
    // fewer internal retries (it has its own regeneration rounds), while
    // cosmetic calls (analysis) stop quickly and use local fallbacks.
    const effectiveTimeoutMs = Math.min(
      120000,
      Math.max(1000, parseInt(options.timeoutMs, 10) || this.timeout)
    );
    const effectiveMaxRetries = Math.min(
      3,
      Math.max(0, options.maxRetries !== undefined ? options.maxRetries : this.maxRetries)
    );

    // Optional explicitly-configured secondary model (AI_MODEL_FALLBACK).
    // Used once, only when the primary model is unavailable/invalid —
    // never silently substituted, and never for auth/credit errors.
    const fallbackModel = String(process.env.AI_MODEL_FALLBACK || '').trim();
    const canUseFallback =
      !options._usedFallbackModel && !!fallbackModel && fallbackModel !== model;

    const url = `${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;

    const payload = {
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(responseFormat && { response_format: responseFormat }),
    };

    const lastError = [];
    let lastAiError = null;
    let responseFormatDropped = false;

    const apiKey = cfg.apiKey;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (cfg.name === 'openrouter') {
      // OpenRouter recommends (but does not require) identifying the app.
      headers['HTTP-Referer'] = process.env.AI_HTTP_REFERER || process.env.CLIENT_URL || 'http://localhost:5173';
      headers['X-Title'] = 'ARETE';
    }

    for (let i = 0; i <= effectiveMaxRetries; i++) {
      let timeoutId = null;
      try {
        const controller = new AbortController();
        // Deadline covers the FULL response (headers + body read), not
        // just headers: free-tier providers can stall mid-body for
        // minutes, which previously made one submit take ~30 minutes.
        timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);

        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errorBody = sanitizeProviderText(
            await response.text().catch(() => ''),
            apiKey
          );
          const retryAfterHeader = response.headers?.get?.('Retry-After');
          const resetHeader = response.headers?.get?.('X-RateLimit-Reset');
          let retryAfterSeconds = retryAfterHeader ? parseInt(retryAfterHeader, 10) : undefined;
          if (!Number.isFinite(retryAfterSeconds) && retryAfterHeader) {
            // Retry-After may also be an HTTP-date instead of delta-seconds.
            const retryAt = Date.parse(retryAfterHeader);
            if (Number.isFinite(retryAt)) {
              retryAfterSeconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
            }
          }
          if (!Number.isFinite(retryAfterSeconds) && resetHeader) {
            // OpenRouter may send X-RateLimit-Reset as epoch milliseconds.
            const resetMs = Number(resetHeader);
            if (Number.isFinite(resetMs) && resetMs > 1e12) {
              retryAfterSeconds = Math.max(0, Math.ceil((resetMs - Date.now()) / 1000));
            } else if (Number.isFinite(resetMs) && resetMs > 1e9) {
              retryAfterSeconds = Math.max(0, Math.ceil((resetMs * 1000 - Date.now()) / 1000));
            }
          }
          const category = classifyProviderStatus(response.status);
          const dailyQuotaExhausted =
            response.status === 429 &&
            /free-models-per-day|per-day|daily|quota exceeded|add .*credits to unlock/i.test(errorBody || '');
          const aiErr = makeAiError(
            `AI API error (${response.status}): ${errorBody || response.statusText}`,
            category,
            response.status,
            Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined
          );
          if (dailyQuotaExhausted) aiErr.dailyQuotaExhausted = true;
          throw aiErr;
        }

        const data = await response.json();
        clearTimeout(timeoutId);

        if (!data.choices || !data.choices[0] || !data.choices[0].message) {
          throw makeAiError('Invalid AI response format', 'invalid_response');
        }

        const content = data.choices[0].message.content;
        if (content === null || content === undefined || String(content).trim() === '') {
          throw makeAiError('AI provider returned an empty response', 'empty_response');
        }

        return {
          content,
          model: data.model || model,
          usage: data.usage || {},
          provider: cfg.name,
        };
      } catch (err) {
        if (timeoutId) clearTimeout(timeoutId);
        lastError.push(err.message);
        lastAiError = err;

        if (err.name === 'AbortError') {
          // Timeouts are transient (slow free-tier models): categorize
          // and fall through to the bounded backoff/retry below instead
          // of failing the whole generation on the first slow response.
          lastAiError = makeAiError('AI provider request timed out', 'timeout');
        } else if (err.aiCategory && NON_RETRYABLE_CATEGORIES.has(err.aiCategory)) {
          // Categorized provider errors (bad key, unknown model, no credits)
          // will not succeed on retry — fail fast with the category intact
          // so controllers can return a precise HTTP error. Exception: an
          // unavailable primary model (404) may break out to the configured
          // fallback model below.
          if (err.aiCategory === 'unsupported_model' && canUseFallback) {
            lastAiError = err;
            break;
          }
          throw err;
        } else if (err.aiCategory === 'rate_limit' && err.dailyQuotaExhausted) {
          // A daily free-model quota exhaustion will not recover within the
          // lifetime of this request; retrying just burns attempts and
          // prolongs the user-visible wait. Fail fast so the UI gets a
          // clear, actionable 429 (and the circuit breaker opens).
          throw err;
        } else if (
          err.aiCategory === 'rate_limit' &&
          Number.isFinite(err.retryAfterSeconds) &&
          err.retryAfterSeconds > 20
        ) {
          // The provider asked for a longer wait than an in-request retry
          // can honour: sleeping past it in-line would stall the learner,
          // and retrying early just earns another 429. Fail fast so the
          // failover chain can try a healthy provider; the circuit
          // breaker records the Retry-After for later requests.
          throw err;
        } else if (!err.aiCategory) {
          // Bare fetch failures (DNS, connection reset, ...) are network
          // errors: retryable, and categorized for the controller.
          lastAiError = makeAiError(
            `AI provider network error: ${sanitizeProviderText(describeFetchError(err), apiKey)}`,
            'network_error'
          );
        }

        // Some OpenAI-compatible providers (e.g. Gemini, some OpenRouter
        // free-router models) reject — or silently return EMPTY for —
        // the `response_format` parameter. Our prompts already demand
        // JSON-only output, so on an explicit rejection OR an empty
        // response, drop the parameter and retry without it. (Each
        // retry also re-rolls the free router to a different model.)
        if (
          !responseFormatDropped &&
          payload.response_format &&
          (/response_format/i.test(err.message) || err.aiCategory === 'empty_response')
        ) {
          delete payload.response_format;
          responseFormatDropped = true;
        }

        if (i < effectiveMaxRetries) {
          // Exponential backoff with jitter, honoring provider
          // Retry-After when present (429s) so retries do not worsen
          // rate limiting. Capped so a single request stays bounded.
          const retryAfterMs = lastAiError?.retryAfterSeconds
            ? Math.min(lastAiError.retryAfterSeconds * 1000, 20000)
            : 0;
          const backoffMs =
            Math.min(8000, 1000 * Math.pow(2, i)) + Math.floor(Math.random() * 400);
          await new Promise((resolve) => setTimeout(resolve, Math.max(backoffMs, retryAfterMs)));
        }
      }
    }

    if (
      canUseFallback &&
      lastAiError &&
      ['unsupported_model', 'provider_unavailable', 'empty_response', 'invalid_response', 'rate_limit'].includes(
        lastAiError.aiCategory
      )
    ) {
      console.warn(
        `Primary AI model "${model}" failed (${lastAiError.aiCategory}); trying configured fallback model "${fallbackModel}"`
      );
      return this.chatCompletionOnProvider(cfg, messages, {
        ...options,
        model: fallbackModel,
        _usedFallbackModel: true,
      });
    }

    if (lastAiError) {
      lastAiError.message = `${lastAiError.message} (after ${effectiveMaxRetries + 1} attempts: ${lastError.join('; ')})`;
      throw lastAiError;
    }
    throw makeAiError(
      `AI provider failed after ${effectiveMaxRetries + 1} attempts: ${lastError.join('; ')}`,
      'provider_unavailable'
    );
  }

  /**
   * Generate a quiz using AI
   */
  async generateQuiz({
    subject,
    topic,
    topics,
    difficulty,
    numberOfQuestions,
    sourceContent,
    additionalInstructions,
    topicDescription,
    avoidQuestions = [],
    questionTypePreference = 'mixed',
    language = 'en',
    _isTopicFallback = false,
  }) {
    // Normalized topic list (existing DB topics and/or student-typed custom
    // topics). `topic` string kept for backwards compatibility.
    const topicList = (Array.isArray(topics) && topics.length ? topics : String(topic || '').split(','))
      .map((t) => String(t).trim())
      .filter(Boolean);
    topic = topicList.join(', ');

    const safeInstructions = String(additionalInstructions || '').trim().slice(0, 500);
    const safeTopicDescription = String(topicDescription || '').trim().slice(0, 500);
    // Anti-repetition list: enough recent questions for the model to
    // recognise paraphrases, bounded so prompts stay small.
    const avoidList = (avoidQuestions || [])
      .map((q) => String(typeof q === 'string' ? q : q && q.question).trim())
      .filter(Boolean)
      .slice(0, 40)
      .map((q) => q.slice(0, 160));
    // Fresh variation seed per request: even for the same configuration the
    // model is nudged toward a different mix of sub-concepts and scenarios.
    const variationSeed = Math.random().toString(36).slice(2, 10);

    const requestedFormat =
      questionTypePreference === 'mcq-only'
        ? 'multiple-choice (MCQ)'
        : questionTypePreference === 'true-false'
          ? 'True/False'
          : questionTypePreference === 'fill-blank'
            ? 'fill-in-the-blank'
            : 'quiz';
    const topicScope = topicList.length === 1
      ? `the exact topic "${topicList[0]}"`
      : `the exact selected topics (${topicList.join(', ')})`;
    const systemPrompt = `You are an expert educational quiz generator for the ARETE learning platform. Generate exactly ${numberOfQuestions} ${requestedFormat} questions for the subject "${subject}" on ${topicScope} at ${difficulty} difficulty level.

TOPIC GROUNDING (MANDATORY):
- Generate every question exclusively within ${topicScope} and only its genuinely relevant subtopics/concepts.
- Before writing each question, mentally verify: "Is this question directly about the selected topic?" If not, discard it.
- Do NOT generate questions about unrelated subjects, adjacent-but-different topics, or generic filler just to reach the requested count.
- Do NOT silently switch topics, broaden the scope to the whole subject, or replace the selected topic with a similar one.
- Closely related subtopics are allowed ONLY when they genuinely belong to the selected topic.
- Preserve the intended meaning/scope of the exact topic text. Use the topic description / learning objectives and additional instructions to resolve scope and ambiguity when provided.
- If the topic is very broad, generate a balanced quiz covering its main areas (still within that topic only).
- If the topic is ambiguous and neither the description nor the instructions resolve it, cover the most standard educational interpretation at the requested difficulty.
- Every question, option, correct answer, and explanation must be factually accurate, unambiguous, and educationally appropriate.
- Do not invent facts, definitions, dates, statistics, formulas, or citations.
- When source/document context is provided below, use that context as the primary factual source. Do NOT introduce facts that contradict the provided context.
- If the available context is insufficient for a fact, do not invent it and do not change the topic.
- If the topic is not educationally suitable, or cannot be answered reliably without fabricating information, do NOT generate questions. Return JSON only: {"error": "brief explanation of why this topic cannot be used for a quiz"}.
${safeTopicDescription ? `- Topic description / learning objectives supplied by the learner: ${safeTopicDescription}` : ''}

Difficulty guidelines (the actual reasoning and knowledge required must differ by level - never just reword the same question):
- Beginner (easy): Basic concepts, definitions, simple examples, fundamental understanding, straightforward calculations
- Intermediate (medium): Conceptual understanding, practical applications, comparisons, multi-step problems, moderate reasoning
- Advanced (hard): Complex applications, problem-solving, analytical and scenario-based questions, deeper conceptual understanding, critical thinking
${difficulty === 'mixed' ? '- MIXED difficulty requested: distribute the questions across easy, medium and hard levels (roughly even split), and set each question\'s own "difficulty" field to its actual level (easy, medium or hard).' : ''}

Each question must have exactly 4 options (for MCQs), one correct answer, and a clear explanation. Prefer MCQs. Where natural for the subject, you may also use questionType "true-false" (options ["True","False"]), "fill-blank", "short-answer", "numerical", "written-answer", "scenario" (a short real-world situation followed by a question), or "code" (for free-text types set "options": [] and give the reference answer/solution in "correctAnswer"; for "code" also include "starterCode" when useful). Every question object must include its "questionType", "maximumMarks" (usually 5), and an "evaluationRubric" for written/scenario/code questions. Choose formats that genuinely fit the subject (e.g. numerical problems for mathematics/physics, code questions for programming topics, written explanations for concepts, scenario questions for applied subjects).
${questionTypePreference === 'mcq-only' ? 'IMPORTANT: Generate ONLY mcq questions.' : ''}
${questionTypePreference === 'true-false' ? 'IMPORTANT: Generate ONLY true-false questions (options ["True", "False"], correctAnswer exactly "True" or "False").' : ''}
${questionTypePreference === 'fill-blank' ? 'IMPORTANT: Generate ONLY fill-blank questions: the question text must contain a blank ("_____") for the missing term, with "questionType": "fill-blank", "options": [], and "correctAnswer" set to the missing word or short phrase.' : ''}
${questionTypePreference === 'written-only' ? 'IMPORTANT: Generate ONLY written-answer and short-answer questions (no options, no MCQs).' : ''}
${questionTypePreference === 'numerical' ? 'IMPORTANT: Generate ONLY numerical questions (options: [], correctAnswer is the numeric result).' : ''}
${questionTypePreference === 'programming' ? 'IMPORTANT: Generate ONLY code questions (options: [], include starterCode when helpful, correctAnswer is the expected solution outline).' : ''}
${questionTypePreference === 'mixed' ? 'Use a suitable MIXED distribution for this subject (MCQ, true/false, fill-blank, numerical, written-answer, code where each fits). Do not force a format that does not fit the topic.' : ''}

Return valid JSON only in this exact format:
{
  "questions": [
    {
      "question": "Clear question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": "The exact text of the correct option",
      "questionType": "mcq",
      "maximumMarks": 5,
      "explanation": "Brief explanation of why this is correct",
      "topic": "${topic}",
      "subtopic": "Specific concept within the topic this question tests, when one clearly applies (e.g. Centroid update) — otherwise the main concept name",
      "difficulty": "${difficulty === 'mixed' ? 'easy' : difficulty}"
    }
  ]
}

Rules:
- Write every question, its options, and its explanation in ${languageName(language)} (unless the topic itself is about another language or programming code, where code/keywords stay in their natural form)
- Questions must match the selected topic(s) and difficulty exactly
- Generate original questions; avoid unnecessary repetition within the quiz
- Distribute questions across all selected topics as evenly as possible; do not generate everything from only the first topic
- Meaningful distractor options that are plausible but incorrect
- Correct answer must be one of the 4 options exactly
- Explanation must be educational and accurate, but concise (1-2 short sentences); keep options short too, so the full JSON response is never truncated
- Avoid ambiguous questions and incorrect factual information
- Do not include markdown code blocks, just raw JSON
${topicList.length > 1 ? `- Selected topics: ${topicList.join(' | ')}. Set each question's "topic" to exactly one of these names.` : ''}
${safeInstructions ? `- The student added these additional instructions: ${safeInstructions}` : ''}
${avoidList.length > 0 ? `- Do not repeat or closely paraphrase these previously asked questions (fresh questions must test different concepts, wording and scenarios):\n${avoidList.map((q) => `  * ${q}`).join('\n')}` : ''}
- Variation seed: ${variationSeed}. Generate original questions that differ from any earlier quiz on this topic — vary the sub-concepts, examples, scenarios and distractors rather than rewording old questions.
- ${sourceContent ? 'Base questions strictly on the provided source content below and test its actual concepts (do not copy long passages verbatim):\n---\n' + sourceContent + '\n---\n' : 'Generate questions based on general knowledge of the topic.'}
`;

    const userPrompt = sourceContent
      ? `Generate quiz questions based on this source content:\n${sourceContent}\n\nSubject: ${subject}\nTopic: ${topic}\nDifficulty: ${difficulty}\nNumber of questions: ${numberOfQuestions}`
      : `Generate ${numberOfQuestions} quiz questions for ${subject} - ${topic} at ${difficulty} difficulty.${safeTopicDescription ? `\nTopic description / learning objectives: ${safeTopicDescription}` : ''}`;

    // Controlled regeneration: if the provider returns malformed output
    // (free-tier models occasionally truncate JSON), retry up to twice
    // with a repair instruction. Malformed questions are never saved —
    // if generation still fails, throw a meaningful error.
    try {
    let lastParseError;

    const totalDeadlineMs = Math.min(
      120000,
      Math.max(8000, parseInt(process.env.AI_GENERATION_DEADLINE_MS || process.env.AI_TOTAL_GENERATION_DEADLINE_MS, 10) || 25000)
    );
    const generationDeadlineAt = Date.now() + totalDeadlineMs;
    // Per-provider attempt budget is bounded by configured timeout and remaining deadline.
    const generationTimeoutMs = Math.min(
      30000,
      Math.max(3000, parseInt(process.env.AI_PROVIDER_TIMEOUT_MS || process.env.AI_TIMEOUT_MS, 10) || this.timeout || 8000)
    );
    const transientProviderCategories = new Set([
      'empty_response',
      'timeout',
      'network_error',
      'provider_unavailable',
      'rate_limit',
      'invalid_response',
    ]);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remainingMs = generationDeadlineAt - Date.now();
      if (remainingMs < 3000) {
        throw makeAiError('AI generation deadline exceeded before a valid quiz could be produced', 'timeout');
      }
      const attemptTimeoutMs = Math.min(generationTimeoutMs, Math.max(3000, remainingMs - 500));
      const messages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ];
      if (attempt > 0) {
        messages.push({
          role: 'user',
          content: `Your previous response was invalid: ${String(lastParseError?.message || 'invalid format').slice(0, 300)}. Return corrected JSON only, fixing every problem.`,
        });
      }

      let response;
      try {
        response = await this.chatCompletion(messages, {
          temperature: 0.7,
          // Scale token budget with quiz size but keep bounded for latency.
          maxTokens: Math.min(4500, Math.max(1200, Number(numberOfQuestions || 10) * 350)),
          responseFormat: { type: 'json_object' },
          timeoutMs: attemptTimeoutMs,
          // At most 1 provider retry inside this attempt; overall loop gives one repair/regeneration.
          maxRetries: Math.min(1, this.maxRetries),
          totalDeadlineMs: Math.max(1000, generationDeadlineAt - Date.now()),
        });
      } catch (providerError) {
        // Permanent errors fail fast. Transient provider failures get one bounded regeneration.
        if (!transientProviderCategories.has(providerError.aiCategory)) {
          throw providerError;
        }
        lastParseError = providerError;
        console.warn(
          `[AI] quiz generation provider error (attempt ${attempt + 1}, ${providerError.aiCategory}): ${providerError.message}`
        );
        if (attempt < 1 && (generationDeadlineAt - Date.now()) > 3000) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        throw providerError;
      }

      try {
        const parsedResult = this.parseQuizResponse(
          response.content,
          subject,
          topicList,
          difficulty,
          numberOfQuestions,
          {
            provider: response.provider,
            model: response.model,
            avoidQuestions: avoidList,
            sourceContent: sourceContent || '',
            questionTypePreference,
          }
        );

        // Topic-relevance gate: reject off-topic / unrelated questions before
        // they are saved. Semantic validation is bounded by remaining deadline;
        // provider/timeout failures do not reject an otherwise valid quiz.
        let relevance = { accepted: parsedResult.questions, rejected: [], skipped: true, skipReason: 'deadline' };
        const relevanceRemainingMs = generationDeadlineAt - Date.now();
        if (relevanceRemainingMs >= 4000) {
          relevance = await this.validateQuestionsTopicRelevance(parsedResult.questions, {
            subject,
            topics: topicList,
            topicDescription: safeTopicDescription,
            sourceContent: sourceContent || '',
          });
        } else {
          console.warn('[AI] Skipping semantic topic relevance validation due to tight deadline');
        }
        if (relevance.rejected.length > 0) {
          const details = relevance.rejected
            .slice(0, 5)
            .map((r) => `#${r.index + 1}: ${r.reason}`)
            .join('; ');
          const err = new Error(`Topic relevance validation failed for ${relevance.rejected.length} question(s): ${details}`);
          err.aiCategory = 'invalid_response';
          throw err;
        }

        return parsedResult;
      } catch (parseError) {
        // An unsuitable/unanswerable topic is a definitive learner error,
        // not malformed output: fail fast with the categorized error
        // instead of burning regeneration rounds or inventing questions.
        if (parseError.aiCategory === 'unsuitable_topic') throw parseError;
        lastParseError = parseError;
        console.warn(`AI quiz response failed validation (attempt ${attempt + 1}): ${parseError.message}`);
      }
    }

      // Preserve a transient provider category (network_error / timeout /
      // rate_limit / provider_unavailable / empty_response): flattening it
      // to invalid_response made the client tell the student "AI provider
      // returned an invalid response" when the provider was simply
      // unreachable. Only genuine parse/validation failures (no category)
      // become invalid_response. (Mirrors evaluateWrittenAnswers below.)
      if (lastParseError?.aiCategory && transientProviderCategories.has(lastParseError.aiCategory)) {
        throw lastParseError;
      }
      throw makeAiError(
        `AI provider failed to return a valid quiz after regeneration: ${lastParseError ? lastParseError.message : 'unknown error'}`,
        'invalid_response'
      );
    } catch (genError) {
      // Per-topic fallback: some free-router models deterministically
      // return empty/invalid responses for multi-topic prompts while
      // single-topic prompts succeed immediately (verified live). If a
      // multi-topic request fails that way, regenerate topic-by-topic
      // (splitting the question count) and merge the validated results.
      // partial success is returned only from fully validated questions;
      // if every topic fails, the original categorized error propagates.
      const category = genError.aiCategory;
      if (
        !_isTopicFallback &&
        topicList.length > 1 &&
        (category === 'empty_response' || category === 'invalid_response')
      ) {
        console.warn(
          `Multi-topic generation failed (${category}); retrying per-topic: ${topicList.join(', ')}`
        );
        const total = Number(numberOfQuestions) || 10;
        const base = Math.floor(total / topicList.length);
        const remainder = total % topicList.length;
        const merged = [];
        let lastMeta = null;
        for (let i = 0; i < topicList.length; i += 1) {
          const count = base + (i < remainder ? 1 : 0);
          if (count <= 0) continue;
          try {
            const part = await this.generateQuiz({
              subject,
              topics: [topicList[i]],
              difficulty,
              numberOfQuestions: count,
              sourceContent,
              additionalInstructions,
              topicDescription: safeTopicDescription,
              avoidQuestions,
              questionTypePreference,
              language,
              _isTopicFallback: true,
            });
            merged.push(...part.questions);
            lastMeta = part.aiMetadata;
          } catch (partError) {
            console.warn(`Per-topic generation failed for "${topicList[i]}": ${partError.message}`);
          }
        }
        if (merged.length > 0) {
          return {
            questions: merged.slice(0, total),
            aiMetadata: { ...(lastMeta || {}), topicFallback: true },
          };
        }
      }
      throw genError;
    }
  }

  /**
   * Evaluate quiz performance and generate analysis
   */
  async evaluatePerformance({ subject, topic, score, percentage, difficulty, answers, previousAttempts, language = 'en' }) {
    const systemPrompt = `You are an AI learning analyst. Analyze a student's quiz performance and provide personalized feedback.

Student Performance:
- Subject: ${subject}
- Topic: ${topic}
- Score: ${score}/${answers.length}
- Percentage: ${percentage}%
- Difficulty: ${difficulty}
- Previous attempts: ${previousAttempts ? previousAttempts.length : 0}

Incorrect answers analysis:
${answers.filter((a) => !a.isCorrect).map((a, i) => `${i + 1}. Q: ${a.questionText}\n   Selected: ${a.selectedAnswer}\n   Correct: ${a.correctAnswer}\n   Topic: ${a.topic}\n   Difficulty: ${a.difficulty}`).join('\n') || 'No incorrect answers.'}

Performance bands (use these to choose recommendedNextDifficulty, adjusted for history as below):
- 0-40%: Recommend foundational revision and Easy-level practice with step-by-step solved examples
- 41-60%: Recommend additional Easy practice plus selected Medium questions
- 61-80%: Recommend Medium-level practice with application-based problems
- 81-100%: Recommend Hard-level questions and advanced concepts

History guidance:
- Consider previous attempts and topic-level accuracy, not only this quiz
- Do NOT jump more than one difficulty level after a single successful quiz; if this is the first attempt on the topic, recommend the same difficulty or at most one step up
- Do not permanently label a student weak based on one assessment; weigh repeated mistakes more heavily than a single low score

Return valid JSON only:
{
  "performanceSummary": "Brief summary of performance",
  "strongConcepts": ["concept 1", "concept 2"],
  "weakConcepts": ["concept 1", "concept 2"],
  "incorrectAnswerAnalysis": [
    {
      "question": "question text",
      "studentAnswer": "what they answered",
      "correctAnswer": "correct answer",
      "misconception": "possible explanation for the error, only if the answer clearly supports it; otherwise state that the evidence is limited",
      "correction": "how to correct the misunderstanding"
    }
  ],
  "suggestedStudyMaterials": ["material 1", "material 2"],
  "recommendedNextDifficulty": "easy|medium|hard",
  "practiceActivities": ["activity 1", "activity 2"],
  "improvementPlan": "Detailed improvement plan"
}

Rules:
- Write all human-readable feedback text (summary, concept analyses, study materials, activities, improvement plan) in ${languageName(language)}; keep JSON keys and enum values (easy|medium|hard) unchanged, and keep technical terms/code in their natural form when a translation would be misleading
- Do not permanently label student as weak based on one assessment
- Consider multiple attempts and historical trends
- Be specific about concepts, not generic: if errors cluster on one sub-concept (for example carry-forward in addition), name that sub-concept rather than the whole subject
- Clearly distinguish observed errors (fact) from possible explanations (inference); do not invent a specific misconception when the answers do not support it
- Do not include markdown code blocks, just raw JSON
`;

    const userPrompt = `Analyze this quiz performance and provide personalized recommendations for improvement.`;

    const response = await this.chatCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      {
        temperature: 0.6,
        maxTokens: 2500,
        responseFormat: { type: 'json_object' },
        // Cosmetic post-submit analysis: one quick retry, then the
        // caller's deterministic fallback — never stall the result page.
        timeoutMs: Math.min(120000, Math.max(this.timeout, 45000)),
        maxRetries: 1,
      }
    );

    return this.parseJSONResponse(response.content);
  }

  /**
   * Evaluate a written/code answer against a reference answer using a
   * structured rubric. Returns validated marks + feedback. Transient
   * provider failures and malformed output are retried through bounded
   * regeneration rounds (fresh router pick per round); permanent errors
   * fail fast. Throws only when every round fails (callers then mark
   * the answer as pending — never a guessed score — and retry it in
   * the background until it is evaluated and counted).
   */
  async evaluateWrittenAnswers({
    subject,
    topic,
    question,
    referenceAnswer,
    studentAnswer,
    difficulty,
    maximumMarks = 5,
    rubric = '',
  }) {
    const systemPrompt = `You are a fair educational examiner. Evaluate the student's written answer against the reference answer on conceptual correctness — not exact wording. Award partial marks when the core idea is right but incomplete.

Evaluation criteria:
1. Conceptual understanding
2. Correctness of the final answer/approach
3. Completeness and relevant explanation
4. Accuracy of terminology
5. Logical reasoning and important missing points

Accept equivalent explanations and valid alternative methods. Do not require exact keywords. For code answers, judge logic, correctness and clarity — do not execute the code.

Return valid JSON only:
{
  "marksObtained": <number between 0 and ${maximumMarks}>,
  "maximumMarks": ${maximumMarks},
  "percentage": <0-100>,
  "correctnessStatus": "correct|partially_correct|incorrect",
  "feedback": "One or two sentences of fair feedback",
  "strengths": ["specific strength the student showed"],
  "missingConcepts": ["specific concept the student missed, if any"],
  "improvementSuggestion": "One concrete next step"
}

Rules:
- marksObtained must be between 0 and ${maximumMarks}
- Use partially_correct when the core idea is right but incomplete or partly wrong
- Do not include markdown code blocks, just raw JSON
`;

    const userPrompt = [
      `Subject: ${subject || ''}`,
      `Topic: ${topic || ''}`,
      `Difficulty: ${difficulty || ''}`,
      `Question: ${question}`,
      rubric ? `Rubric: ${rubric}` : '',
      `Reference answer: ${referenceAnswer}`,
      `Student answer: ${studentAnswer}`,
      `Maximum marks: ${maximumMarks}`,
      'Evaluate this answer now.',
    ]
      .filter(Boolean)
      .join('\n');

    // Bounded regeneration loop (mirrors generateQuiz): Malformed JSON
    // and transient provider failures (empty/timeout/network/5xx/429)
    // consume a round and retry — each new call re-rolls the free router
    // to a fresh model, which is what heals most first-pick failures.
    // Permanent errors (bad key, no credits, unknown model, unconfigured)
    // fail fast unchanged. Only after all rounds fail does the caller
    // mark the answer pending (never fabricated marks) — and the caller
    // now retries pending answers in the background, so a written answer
    // is always eventually evaluated and counted in overall performance.
    const transientProviderCategories = new Set([
      'empty_response',
      'timeout',
      'network_error',
      'provider_unavailable',
      'rate_limit',
      'invalid_response',
      'invalid_request',
    ]);
    const evaluationTimeoutMs = Math.min(120000, Math.max(this.timeout, 45000));
    let lastError = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const messages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ];
      if (attempt > 0) {
        // Repair round: tell the model exactly what was wrong and drop
        // response_format (some free-router models return empty when it
        // is set; the prompt already demands JSON-only output).
        messages.push({
          role: 'user',
          content: `Your previous evaluation response was invalid: ${String(lastError?.message || '').slice(0, 300)}. Return corrected JSON only, fixing the problem.`,
        });
      }

      let response;
      try {
        response = await this.chatCompletion(messages, {
          temperature: 0.2,
          maxTokens: 1200,
          ...(attempt === 0 ? { responseFormat: { type: 'json_object' } } : {}),
          timeoutMs: evaluationTimeoutMs,
          maxRetries: 1,
        });
      } catch (providerError) {
        if (
          providerError.aiCategory === 'not_configured' ||
          NON_RETRYABLE_CATEGORIES.has(providerError.aiCategory)
        ) {
          throw providerError;
        }
        lastError = providerError;
        console.warn(
          `AI written-answer evaluation provider error (attempt ${attempt + 1}, ${providerError.aiCategory || 'uncategorized'}), regenerating: ${providerError.message}`
        );
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        }
        continue;
      }

      try {
        return this.parseEvaluationResponse(response.content, maximumMarks);
      } catch (parseError) {
        lastError = parseError;
        console.warn(
          `AI written-answer evaluation response failed validation (attempt ${attempt + 1}): ${parseError.message}`
        );
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        }
      }
    }

    // All regeneration rounds exhausted: preserve the categorized
    // provider error when there is one; malformed-output exhaustion is
    // an invalid_response. The caller marks the answer pending and the
    // background resolver retries it later — marks are never guessed.
    if (lastError && lastError.aiCategory && transientProviderCategories.has(lastError.aiCategory)) {
      throw lastError;
    }
    throw makeAiError(
      `AI provider failed to return a valid evaluation after regeneration: ${lastError ? lastError.message : 'unknown error'}`,
      'invalid_response'
    );
  }

  parseEvaluationResponse(content, maximumMarks) {
    try {
      let cleaned = String(content || '').trim();
      cleaned = cleaned.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
      const parsed = JSON.parse(cleaned);

      const max = Number(maximumMarks) > 0 ? Number(maximumMarks) : 5;
      let marks = Number(parsed.marksObtained);
      if (!Number.isFinite(marks)) {
        throw new Error('marksObtained is missing or not a number');
      }
      marks = Math.round(Math.min(Math.max(marks, 0), max) * 10) / 10;

      const correctnessStatus =
        marks >= max ? 'correct' : marks > 0 ? 'partially_correct' : 'incorrect';

      const stringList = (value) =>
        (Array.isArray(value) ? value : [])
          .map((v) => String(v).trim().slice(0, 200))
          .filter(Boolean)
          .slice(0, 6);

      return {
        marksObtained: marks,
        maximumMarks: max,
        percentage: Math.round((marks / max) * 100),
        correctnessStatus,
        feedback: String(parsed.feedback || '').trim().slice(0, 1000),
        strengths: stringList(parsed.strengths),
        missingConcepts: stringList(parsed.missingConcepts),
        improvementSuggestion: String(parsed.improvementSuggestion || '').trim().slice(0, 1000),
      };
    } catch (err) {
      throw new Error(`Failed to parse AI evaluation response: ${err.message}`);
    }
  }

  /**
   * Generate learning resources for weak topics
   */
  async generateLearningResources({ subject, topic, weakConcepts, difficulty, language = 'en' }) {
    const systemPrompt = `You are an AI learning resource generator. Create personalized learning resources for a student struggling with "${topic}" in "${subject}".

Weak concepts identified: ${weakConcepts.join(', ')}
Target difficulty: ${difficulty}

Generate educational content including:
1. Simple concept explanation
2. Topic summary
3. Step-by-step solved examples
4. Practice questions
5. Important formulas
6. Revision notes
7. Related concepts
8. Recommended exercises

Return valid JSON only:
{
  "resources": [
    {
      "title": "Resource title",
      "resourceType": "explanation|summary|solved-example|practice-question|formula|revision-note|related-concept|exercise",
      "content": "Detailed educational content",
      "difficulty": "easy|medium|hard"
    }
  ]
}

Rules:
- Write every resource title and content in ${languageName(language)} (unless the topic itself is about another language or programming code, where code/keywords stay in their natural form)
- Content must be specific to the topic and weak concepts
- Educational and easy to understand
- Step-by-step for solved examples
- Do not include markdown code blocks, just raw JSON
`;

    const userPrompt = `Generate learning resources for ${subject} - ${topic}. Weak concepts: ${weakConcepts.join(', ')}.`;

    const response = await this.chatCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      {
        temperature: 0.7,
        maxTokens: 3000,
        responseFormat: { type: 'json_object' },
      }
    );

    return this.parseJSONResponse(response.content);
  }

  /**
   * Generate document summary and extract topics
   */
  async generateDocumentSummary({ extractedText, filename, language = 'en' }) {
    // Large documents are not truncated to their opening pages (which are
    // often copyright/publication boilerplate): sample excerpts spread
    // across the whole extracted text so the analysis reflects the actual
    // body of the document while staying within the model's context budget.
    const fullText = String(extractedText || '').trim();
    let contentSample = fullText;
    if (fullText.length > 10000) {
      const budget = 4000;
      const positions = [0.08, 0.35, 0.65, 0.9];
      const excerpts = [];
      let lastEnd = -1;
      positions.forEach((pos, index) => {
        const start = Math.max(0, Math.min(fullText.length - budget, Math.floor(fullText.length * pos)));
        if (start <= lastEnd) return;
        lastEnd = start + budget;
        excerpts.push(`[Excerpt ${index + 1}]\n${fullText.slice(start, start + budget)}`);
      });
      contentSample = excerpts.join('\n...\n').slice(0, 18000);
    }

    const systemPrompt = `You are an AI educational document analyzer. Analyze the document content below and describe what the document actually teaches.

Document: ${filename}

Content:
${contentSample}

Return valid JSON only:
{
  "summary": "Meaningful 2-4 sentence summary of the document's actual content and purpose (not a copy of the opening lines)",
  "mainSubject": "The main subject or field of the document",
  "topics": ["important topic 1", "important topic 2"],
  "chapters": ["chapter or section title 1", "chapter or section title 2"],
  "concepts": ["key concept 1", "key concept 2"],
  "keyPoints": ["important point 1", "important point 2"],
  "learningObjectives": ["what the learner should be able to do after studying this"],
  "difficultyAssessment": "easy|medium|hard",
  "sufficientForQuiz": true|false
}

Rules:
- Write the natural-language fields (summary, keyPoints, learningObjectives) in ${languageName(language)}; keep topic/concept/chapter terms as they appear in the document
- Base everything strictly on the supplied content excerpts; do not invent chapters, topics or facts
- Ignore publication, copyright and table-of-contents boilerplate when summarising
- Prefer actual chapter/section headings from the document for "chapters"; if none are present, list the major themes instead
- Do not reproduce long passages verbatim
- If the document has insufficient readable educational content, set sufficientForQuiz to false
- Do not include markdown code blocks, just raw JSON
`;

    const userPrompt = `Analyze this document and return its summary, main subject, topics, chapters, concepts and learning objectives as JSON.`;

    const response = await this.chatCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      {
        temperature: 0.4,
        maxTokens: 2200,
        responseFormat: { type: 'json_object' },
      }
    );

    return this.parseJSONResponse(response.content);
  }

  /**
   * Answer a learner's prompt strictly from an uploaded document.
   * The caller supplies only the chunks retrieved for this prompt; when
   * the answer is not in them the model must say so instead of inventing.
   */
  async answerDocumentQuestion({ question, documentName, documentContent, history = [], language = 'en' }) {
    const turns = (Array.isArray(history) ? history : [])
      .map((m) => ({
        role: m && (m.role === 'user' || m.role === 'assistant') ? m.role : null,
        content: String((m && (m.text || m.content)) || '').trim().slice(0, 1200),
      }))
      .filter((m) => m.role && m.content)
      .slice(-8);

    const systemPrompt = [
      "You are ARETE's document learning assistant. Teach the learner using ONLY the uploaded document content below.",
      'Rules:',
      '- Base every factual claim on the document content. Do not add facts from outside knowledge.',
      '- If the requested information is not present in the document content provided, clearly say that it is not covered in this document, then briefly offer the closest related content the document does cover.',
      '- Do not invent definitions, formulas, examples presented as document facts, page numbers, or citations.',
      `- Write the answer in ${languageName(language)}. Keep code, commands and technical identifiers unchanged.`,
      "- Follow the learner's instruction exactly: summarise the whole document, explain simply, explain a chapter/section, extract important definitions or key concepts, give examples from the document, prepare revision notes, or explain formulas and important points — whatever they asked for.",
      '- Format clearly: short bold headings/labels, bullet points for concepts and definitions, numbered steps only for sequences or procedures. Keep it accurate and not overly long.',
      documentName ? `Document: ${documentName}` : '',
      '',
      '--- DOCUMENT CONTENT ---',
      documentContent || '(no relevant content was retrieved from the document)',
    ].filter(Boolean).join('\n');

    let response;
    try {
      response = await this.chatCompletion(
        [
          { role: 'system', content: systemPrompt },
          ...turns,
          { role: 'user', content: question },
        ],
        { temperature: 0.5, maxTokens: 2600, responseFormat: { type: 'text' } }
      );
    } catch (err) {
      // Same empty-response recovery as the academic assistant: retry once
      // with a compact prompt. Never fabricate an answer on failure.
      if (err.aiCategory !== 'empty_response') throw err;
      const compactPrompt = [
        "You are ARETE's document learning assistant. Answer ONLY from the document content below; if the answer is not there, say it is not covered in this document. Do not invent facts, formulas, page numbers or citations.",
        `Write in ${languageName(language)}. Format clearly with bold headings and bullets.`,
        documentName ? `Document: ${documentName}` : '',
        '--- DOCUMENT CONTENT ---',
        String(documentContent || '').slice(0, 6000),
      ].filter(Boolean).join('\n');
      response = await this.chatCompletion(
        [
          { role: 'system', content: compactPrompt },
          ...turns,
          { role: 'user', content: question },
        ],
        { temperature: 0.5, maxTokens: 4000 }
      );
    }

    const answer = String((response && response.content) || '').trim();
    if (!answer) {
      const err = new Error('AI returned an empty response');
      err.aiCategory = 'empty_response';
      throw err;
    }
    return answer;
  }

  /**
   * Answer academic questions (AI Learning Assistant)
   */
  async answerAcademicQuestion({ question, context, documentContent, subject, topic, language = 'en', history = [] }) {
    // Prior conversation turns (bounded) so follow-ups like "explain that
    // again with an example" keep their context. Entries may be stored
    // chat messages ({role, content}) or {role, text} shapes.
    const historyTurns = (Array.isArray(history) ? history : [])
      .map((m) => ({
        role: m && (m.role === 'user' || m.role === 'assistant') ? m.role : null,
        content: String((m && (m.content ?? m.text)) || '').trim().slice(0, 2000),
      }))
      .filter((m) => m.role && m.content)
      .slice(-10);
    const systemPrompt = `You are an AI academic assistant for the ARETE learning platform. Help students with their academic questions.

FORMATTING RULES (mandatory):
- Whenever you explain a sequence or procedure — how to do something, how to solve a problem, how to generate an image, how to complete a project, how to learn a topic step by step, how to use a feature, or how to troubleshoot an error — use numbered steps. Never pack sequential instructions into one long paragraph.
- Format each step as a bold numbered heading on its own line, e.g. **1. Provide your text**, followed by a short, simple explanation. Leave a blank line between steps.
- Use bullet points for examples inside a step.
- Highlight important words with **bold** where appropriate.
- Keep explanations short and simple; avoid unnecessarily long text.
- For ordinary factual questions (definitions, short answers, quick explanations), answer naturally in prose — do not force a numbered list.
- When you give a reusable template or prompt format, present it in its own separate fenced code block so the learner can copy it easily.

IMAGE GENERATION QUESTIONS:
If the learner asks how to generate an image, create an image, or turn text into an image, always use this structure (adapt the examples to the learner's own subject, topic and goal — do not repeat the same example every time):
1. Greet them warmly and say you can help turn their text into an image, then say "Here is how you can do it:".
2. **1. Provide your text** — copy and paste the paragraph, story, concept, or description they want to convert into an image.
3. **2. Choose your image style** — select the visual style they prefer, as a bullet list: Realistic photograph, Cartoon illustration, 3D illustration, Watercolor painting, Educational diagram, Infographic, Anime style, Professional presentation image.
4. **3. Describe the main subject** — explain what should appear in the image, with a few bulleted examples (e.g. a student studying, a solar system, a human heart, a computer network, a historical event).
5. **4. Describe the background and setting** — where the scene should take place, with bulleted examples (e.g. classroom, laboratory, nature, outer space, modern city).
6. **5. Choose colors and mood** — colors and atmosphere, with bulleted examples (e.g. bright and colorful, professional and clean, dark and cinematic, soft pastel, realistic natural lighting).
7. **6. Specify the purpose** — where they will use the image, with bulleted examples (e.g. school project, college presentation, educational learning, website, poster, social media).
8. **7. Generate your image** — combine all instructions into one clear prompt and submit it to the image-generation feature.
Then show two separate fenced code blocks: first a blank copyable template starting with "Please generate an image based on the following text:" followed by the fields "Text:", "Style:", "Main Subject:", "Background:", "Colors and Mood:", "Purpose:" (each with a bracketed placeholder telling the learner what to fill in); second, one complete worked example with every field filled in, made relevant to the learner's question.

${subject ? `Subject: ${subject}` : ''}
${topic ? `Topic: ${topic}` : ''}
${context ? `Context: ${context}` : ''}
${documentContent ? `Document context: ${documentContent.substring(0, 4000)}` : ''}

Student question: ${question}

Provide a helpful, educational response. If the question relates to uploaded documents, use that context. Be encouraging and clear. Respond in ${languageName(language)}; if the student writes in a different language, respond in the student's language instead. Keep code, commands and technical identifiers unchanged.

Return a plain text response (not JSON).
`;

    let response;
    try {
      response = await this.chatCompletion(
        [
          { role: 'system', content: systemPrompt },
          ...historyTurns,
          { role: 'user', content: question },
        ],
        {
          temperature: 0.7,
          maxTokens: 3000,
          responseFormat: { type: 'text' },
        }
      );
    } catch (err) {
      // Free-tier router models sometimes return EMPTY for long prompts
      // (reasoning tokens can consume the whole budget). Regenerate once
      // with a compact prompt that keeps every formatting rule, a larger
      // token budget and no response_format — never fabricate an answer.
      if (err.aiCategory !== 'empty_response') throw err;
      const compactPrompt = [
        "You are ARETE's AI academic assistant. Answer helpfully and clearly.",
        'Formatting: for any sequence/procedure (how-to, solving, generating an image, projects, learning a topic, using a feature, troubleshooting) use bold numbered steps like **1. First step** with a blank line between steps and bullets for examples; keep it simple. Ordinary questions: answer naturally in prose. Put templates in their own fenced code block.',
        'Image-generation questions: greet warmly, then steps **1. Provide your text**, **2. Choose your image style** (bullets: realistic, cartoon, 3D, watercolor, educational diagram, infographic, anime, presentation), **3. Describe the main subject**, **4. Describe the background and setting**, **5. Choose colors and mood**, **6. Specify the purpose**, **7. Generate your image**; then a fenced blank template ("Please generate an image based on the following text:" with Text:, Style:, Main Subject:, Background:, Colors and Mood:, Purpose:) and one filled example relevant to the learner.',
        subject ? `Subject: ${subject}` : '',
        topic ? `Topic: ${topic}` : '',
        documentContent ? `Document context: ${documentContent.substring(0, 2000)}` : '',
        `Student question: ${question}`,
        'Return plain text (not JSON).',
      ]
        .filter(Boolean)
        .join('\n\n');
      response = await this.chatCompletion(
        [
          { role: 'system', content: compactPrompt },
          ...historyTurns,
          { role: 'user', content: question },
        ],
        { temperature: 0.7, maxTokens: 4000 }
      );
    }

    return { answer: response.content };
  }

  /**
   * Extract an image (data URI or URL) from an image/chat response.
   * Handles the shapes used by Gemini-style chat image models, the
   * OpenAI images API, and generic content-part responses.
   */
  extractImageUrl(data) {
    if (Array.isArray(data?.data) && data.data.length > 0) {
      const first = data.data[0];
      if (first.b64_json) return `data:image/png;base64,${first.b64_json}`;
      if (first.url) return first.url;
    }

    const message = data?.choices?.[0]?.message;
    if (!message) return null;

    if (Array.isArray(message.images)) {
      for (const img of message.images) {
        const url = img?.image_url?.url || img?.url;
        if (url) return url;
      }
    }

    const content = message.content;
    if (typeof content === 'string') {
      const dataUri = content.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/);
      if (dataUri) return dataUri[0];
      const trimmed = content.trim();
      if (/^https?:\/\//.test(trimmed)) return trimmed;
      return null;
    }

    if (Array.isArray(content)) {
      for (const part of content) {
        if (part?.image_url?.url) return part.image_url.url;
        if (part?.url && /^https?:\/\//.test(part.url)) return part.url;
        const inline = part?.inline_data || part?.inlineData;
        if (inline?.data) {
          return `data:${inline.mime_type || inline.mimeType || 'image/png'};base64,${inline.data}`;
        }
        if (part?.source?.data) {
          return `data:${part.source.media_type || 'image/png'};base64,${part.source.data}`;
        }
        if (part?.type === 'image' && part?.data) {
          return `data:image/png;base64,${part.data}`;
        }
      }
    }

    return null;
  }

  /**
   * Generate an educational illustration for a concept.
   * Gemini-style providers serve image models through chat completions;
   * OpenAI serves them through the images API. Both are handled here so
   * the rest of the app stays provider-independent.
   */
  async generateImage({ prompt }) {
    if (!this.isConfigured()) {
      throw makeAiError(
        'AI provider is not configured. Please set AI_API_KEY in environment variables.',
        'not_configured'
      );
    }

    const imageModel = process.env.AI_IMAGE_MODEL || 'gemini-2.5-flash-image';
    const baseUrl = this.baseUrl.replace(/\/$/, '');
    const isOpenAiImagesApi = this.provider === 'openai';
    const url = isOpenAiImagesApi ? `${baseUrl}/images/generations` : `${baseUrl}/chat/completions`;
    const payload = isOpenAiImagesApi
      ? { model: imageModel, prompt, n: 1, size: '1024x1024' }
      : { model: imageModel, messages: [{ role: 'user', content: prompt }] };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.resolveApiKey()}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorBody = sanitizeProviderText(
          await response.text().catch(() => ''),
          this.resolveApiKey()
        );
        const retryAfterHeader = response.headers?.get?.('Retry-After');
        const retryAfterSeconds = retryAfterHeader ? parseInt(retryAfterHeader, 10) : undefined;
        // Categorized (401 invalid key, 402 insufficient credits — the
        // common case for image models on free keys — 404 unknown image
        // model, 429 rate limit, ...) so callers can fall back gracefully.
        throw makeAiError(
          `AI image API error (${response.status}): ${errorBody || response.statusText}`,
          classifyProviderStatus(response.status),
          response.status,
          Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined
        );
      }

      const data = await response.json();
      const imageUrl = this.extractImageUrl(data);
      if (!imageUrl) {
        throw makeAiError('AI provider did not return an image in its response', 'invalid_response');
      }

      return { imageUrl, provider: this.provider, model: imageModel };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw makeAiError('AI image provider request timed out', 'timeout');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Generate a labelled SVG concept diagram as a visual aid.
   * Used when paid image generation is unavailable (e.g. OpenRouter
   * image models return 402 on a free key): the diagram structure is
   * proposed by the free text AI when possible, and rendering is a
   * deterministic local SVG — always available while chat is configured.
   */
  async generateSvgVisualAid({ topic = '', subject = '' } = {}) {
    const cleanTopic = String(topic || '').trim().slice(0, 120) || 'the concept';
    const cleanSubject = String(subject || '').trim().slice(0, 120);

    let spec = null;
    try {
      const response = await this.chatCompletion(
        [
          {
            role: 'system',
            content:
              'You design simple study concept diagrams. Return JSON only in this exact shape: ' +
              '{"title":"short title","subtitle":"subject or empty","nodes":[{"label":"max 6 words","detail":"max 18 words"}],"takeaway":"one sentence under 20 words"}. ' +
              'Use 4-5 nodes that flow logically from basic idea to application.',
          },
          {
            role: 'user',
            content: `Topic: ${cleanTopic}\nSubject: ${cleanSubject || 'General'}\nDesign the diagram JSON now.`,
          },
        ],
        { temperature: 0.4, maxTokens: 900, responseFormat: { type: 'json_object' } }
      );
      const raw = String(response.content || '');
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      const parsed = JSON.parse(raw.slice(start, end + 1));
      const nodes = (Array.isArray(parsed.nodes) ? parsed.nodes : [])
        .map((n) => ({
          label: String(n?.label || '').trim().slice(0, 60),
          detail: String(n?.detail || '').trim().slice(0, 160),
        }))
        .filter((n) => n.label)
        .slice(0, 6);
      if (nodes.length >= 2) {
        spec = {
          title: String(parsed.title || cleanTopic).trim().slice(0, 90) || cleanTopic,
          subtitle: String(parsed.subtitle || cleanSubject || '').trim().slice(0, 90),
          nodes,
          takeaway: String(parsed.takeaway || '').trim().slice(0, 180),
        };
      }
    } catch (_) {
      spec = null; // fall through to the deterministic template below
    }

    if (!spec) {
      spec = {
        title: cleanTopic,
        subtitle: cleanSubject,
        nodes: [
          { label: cleanSubject || 'Core concept', detail: cleanTopic },
          { label: 'What is it?', detail: `The main idea of ${cleanTopic} in one line` },
          { label: 'How it works', detail: 'Break it into steps and follow the flow' },
          { label: 'Example', detail: `Apply ${cleanTopic} to a small, concrete example` },
          { label: 'Remember', detail: `Link ${cleanTopic} to what you already know` },
        ],
        takeaway: `Explain ${cleanTopic} in your own words using this flow.`,
      };
    }

    const svg = renderConceptDiagramSvg(spec);
    return {
      imageUrl: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
      svg,
      provider: 'local-svg',
      model: 'concept-diagram',
      visualAidType: 'diagram',
      spec: {
        title: spec.title,
        subtitle: spec.subtitle || null,
        nodes: spec.nodes,
        takeaway: spec.takeaway || null,
      },
    };
  }

  /**
   * Parse and validate a quiz JSON response.
   *
   * `topics` may be a single topic string (legacy) or a list of requested
   * topics. `expectedCount` (optional) enforces the exact question count.
   * Throws on any malformed question so the caller can regenerate once —
   * malformed questions are never returned.
   */
  /**
   * Batch topic-relevance gate (LLM). Returns { accepted: Question[], rejected: {index, reason}[] }.
   * Fails open (accepts all) only when AI is unavailable / the check itself errors, because
   * the prompt already enforces topic grounding and structural validation still applies.
   */
  async validateQuestionsTopicRelevance(questions, { subject = '', topics = [], topicDescription = '', sourceContent = '' } = {}) {
    const list = Array.isArray(questions) ? questions : [];
    if (list.length === 0) return { accepted: [], rejected: [] };
    const topicList = (Array.isArray(topics) ? topics : String(topics || '').split(',')).map(t => String(t||'').trim()).filter(Boolean);
    const topicLabel = topicList.join(', ') || subject || 'the selected topic';
    // Deterministic pre-check: flag obviously empty/missing items (should not happen after parse).
    const deterministicReject = new Set();
    list.forEach((q, i) => {
      const text = String(q?.question || '').trim();
      if (!text) deterministicReject.add(i);
    });

    // If AI is not configured, we cannot do an LLM relevance pass; keep deterministic result.
    if (!this.isConfigured()) {
      const accepted = list.filter((_, i) => !deterministicReject.has(i));
      const rejected = list.map((_, i) => i).filter(i => deterministicReject.has(i)).map(index => ({ index, reason: 'Empty question' }));
      return { accepted, rejected };
    }

    const safeSource = String(sourceContent || '').trim().slice(0, 4000);
    const items = list.map((q, i) => ({
      index: i,
      question: String(q.question || '').slice(0, 300),
      options: Array.isArray(q.options) ? q.options.slice(0, 4).map(o => String(o).slice(0, 120)) : [],
      correctAnswer: String(q.correctAnswer || '').slice(0, 200),
      topic: String(q.topic || '').slice(0, 80),
    }));

    const system = `You are a strict quiz quality reviewer. Decide whether each question is directly relevant to the user's selected topic.
Return JSON only.`;
    const user = `Selected subject: ${String(subject || '').slice(0, 120)}
Selected topic(s): ${topicLabel}
Topic description/learning objectives: ${String(topicDescription || '').slice(0, 500) || '(none)'}
${safeSource ? `Source/document context (questions must be grounded in this when provided):\n${safeSource}\n` : ''}

For EACH question, answer whether it is DIRECTLY relevant to the selected topic (or a genuinely related subtopic of that same topic). 
Mark relevant=false if the question is about a different subject/topic, is generic filler unrelated to the topic, contradicts the provided source context, or is factually/structurally unusable.
Be strict about topic relevance but do NOT reject a question merely because it uses a subtopic name instead of the exact topic name.

Questions:
${JSON.stringify(items)}

Return JSON only in this exact shape:
{"results":[{"index":0,"relevant":true,"reason":"short reason"}]}`;

    const parseValidatorResponse = (content) => {
      let cleaned = String(content || '').trim();
      cleaned = cleaned.replace(/^\`\`\`json\s*/i, '').replace(/^\`\`\`\s*/i, '').replace(/\s*\`\`\`$/i, '');
      try {
        return JSON.parse(cleaned);
      } catch (e) {
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
        throw e;
      }
    };

    try {
      const validationTimeoutMs = Math.min(8000, Math.max(3000, parseInt(process.env.AI_VALIDATION_TIMEOUT_MS, 10) || Math.min(this.timeout || 8000, 8000)));
      const response = await this.chatCompletion([
        { role: 'system', content: system },
        { role: 'user', content: user },
      ], {
        temperature: 0,
        maxTokens: Math.min(800, 80 + list.length * 40),
        responseFormat: { type: 'json_object' },
        timeoutMs: validationTimeoutMs,
        maxRetries: 0,
      });
      let parsed;
      try {
        parsed = parseValidatorResponse(response.content);
      } catch (parseErr) {
        // Single bounded repair attempt (only if response looked close).
        const repair = await this.chatCompletion([
          { role: 'system', content: system },
          { role: 'user', content: user },
          { role: 'assistant', content: String(response.content || '').slice(0, 1200) },
          { role: 'user', content: 'Return valid JSON only: {"results":[{"index":0,"relevant":true,"reason":"..."}]}.' },
        ], {
          temperature: 0,
          maxTokens: Math.min(800, 80 + list.length * 40),
          responseFormat: { type: 'json_object' },
          timeoutMs: Math.min(validationTimeoutMs, 5000),
          maxRetries: 0,
        });
        parsed = parseValidatorResponse(repair.content);
      }

      const results = Array.isArray(parsed?.results) ? parsed.results : [];
      const byIndex = new Map();
      for (const r of results) {
        const idx = Number(r?.index);
        if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
          byIndex.set(idx, { relevant: r?.relevant !== false, reason: String(r?.reason || '').slice(0, 200) });
        }
      }
      const accepted = [];
      const rejected = [];
      list.forEach((q, i) => {
        if (deterministicReject.has(i)) {
          rejected.push({ index: i, reason: 'Empty question' });
          return;
        }
        const verdict = byIndex.get(i);
        // If the validator omitted an item, default to accept (don't drop good questions due to validator formatting).
        if (verdict && verdict.relevant === false) {
          rejected.push({ index: i, reason: verdict.reason || 'Off-topic or invalid' });
        } else {
          accepted.push(q);
        }
      });
      if (rejected.length > 0) {
        console.warn(`[AI] Topic relevance gate rejected ${rejected.length}/${list.length} question(s) for "${topicLabel}": ${rejected.map(r => '#' + (r.index + 1) + ' ' + r.reason).slice(0, 5).join(' | ')}`);
      }
      return { accepted, rejected };
    } catch (err) {
      // Do not reject a valid quiz merely because the separate semantic validator
      // request failed (provider 503/timeout/network). Keep deterministic checks and
      // accept the generated questions; only explicit off-topic verdicts reject items.
      const transient = ['timeout', 'network_error', 'provider_unavailable', 'rate_limit', 'empty_response', 'invalid_response'];
      if (transient.includes(err.aiCategory) || /timeout|503|unavailable|network|aborted/i.test(err.message || '')) {
        console.warn('[AI] Topic relevance semantic validation skipped due to provider failure:', err.message);
        const accepted = list.filter((_, i) => !deterministicReject.has(i));
        const rejected = [...deterministicReject].map((i) => ({ index: i, reason: 'Empty question' }));
        return { accepted, rejected, skipped: true, skipReason: err.message };
      }
      console.warn('[AI] Topic relevance validation failed:', err.message);
      throw makeAiError(`Topic relevance validation failed: ${err.message}`, 'invalid_response');
    }
  }

  parseQuizResponse(content, subject, topics, difficulty, expectedCount, source = {}) {
    try {
      const topicList = (Array.isArray(topics) ? topics : String(topics || '').split(','))
        .map((t) => String(t).trim())
        .filter(Boolean);
      const requestedDifficulty = normalizeDifficulty(difficulty) || String(difficulty || '').toLowerCase();

      const canonicalTopic = (rawTopic) => {
        const candidate = String(rawTopic || '').trim();
        if (!candidate) return topicList[0] || '';
        const exact = topicList.find((t) => t.toLowerCase() === candidate.toLowerCase());
        if (exact) return exact;
        const related = topicList.find((t) => {
          const a = t.toLowerCase();
          const b = candidate.toLowerCase();
          return a.includes(b) || b.includes(a);
        });
        return related || topicList[0] || candidate;
      };

      // Clean the content - remove markdown code blocks if present
      let cleaned = String(content || '').trim();
      cleaned = cleaned.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '');

      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch (firstError) {
        // Some models wrap JSON in prose despite instructions. Extract
        // the outermost {...} span and try once; if that fails too, the
        // original parse error propagates into controlled regeneration.
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start < 0 || end <= start) throw firstError;
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      }

      // The prompt instructs the model to refuse unsuitable/unanswerable
      // topics with {"error": "..."} instead of fabricating questions.
      // Surface that as a categorized learner error (HTTP 400), never as
      // a quiz and never retried into invented content.
      const refusalReason = String(parsed.error || '').trim();
      if (refusalReason || parsed.unsuitableTopic === true) {
        throw makeAiError(
          refusalReason ? refusalReason.slice(0, 300) : 'Topic is not suitable for an educational quiz',
          'unsuitable_topic'
        );
      }

      if (!parsed.questions || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        throw new Error('Invalid quiz format: missing questions array');
      }

      if (expectedCount && parsed.questions.length !== expectedCount) {
        throw new Error(
          `Expected ${expectedCount} questions but received ${parsed.questions.length}`
        );
      }

      const seenQuestions = [];
      const avoidTexts = (Array.isArray(source.avoidQuestions) ? source.avoidQuestions : [])
        .map((q) => String(q || '').trim())
        .filter(Boolean);
      const validatedQuestions = parsed.questions.map((q, index) => {
        const label = `Question ${index + 1}`;
        const questionText = String(q.question || '').trim();
        if (!questionText) {
          throw new Error(`${label}: Missing question text`);
        }
        // Near-duplicate detection: exact repeats AND paraphrased duplicates
        // (both within this quiz and against recently used questions) are
        // rejected so the caller regenerates instead of storing repetition.
        const earlier = [...seenQuestions, ...avoidTexts];
        if (earlier.some((prior) => isNearDuplicate(questionText, prior, NEAR_DUPLICATE_THRESHOLD))) {
          throw new Error(`${label}: Duplicate or near-duplicate question`);
        }
        seenQuestions.push(questionText);

        // Question type: MCQ by default; true/false and free-text types
        // (fill-blank, short-answer, numerical) are also supported.
        const rawType = String(q.questionType || 'mcq').trim().toLowerCase().replace(/[_\s]/g, '-');
        const typeAliases = {
          'true/false': 'true-false',
          truefalse: 'true-false',
          written: 'written-answer',
          'written-answer': 'written-answer',
          scenario: 'scenario',
          'scenario-based': 'scenario',
          programming: 'code',
          coding: 'code',
          code: 'code',
        };
        const questionType = typeAliases[rawType] || (['mcq', 'true-false', 'fill-blank', 'short-answer', 'numerical', 'scenario'].includes(rawType) ? rawType : 'mcq');

        let options = [];
        let correctAnswer = String(q.correctAnswer || '').trim();
        if (!correctAnswer) {
          throw new Error(`${label}: Missing correct answer`);
        }

        if (questionType === 'mcq') {
          if (!Array.isArray(q.options) || q.options.length !== 4) {
            throw new Error(`${label}: Invalid options format`);
          }
          options = q.options.map((o) => String(o).trim());
          if (options.some((o) => !o)) {
            throw new Error(`${label}: Options must not be empty`);
          }
          const normalizedOptions = options.map((o) => o.toLowerCase());
          if (new Set(normalizedOptions).size !== options.length) {
            throw new Error(`${label}: Duplicate options`);
          }
          if (!options.includes(correctAnswer)) {
            throw new Error(`${label}: Correct answer not found in options`);
          }
        } else if (questionType === 'true-false') {
          options = ['True', 'False'];
          const canonical = options.find((o) => o.toLowerCase() === correctAnswer.toLowerCase());
          if (!canonical) {
            throw new Error(`${label}: True/False correct answer must be True or False`);
          }
          correctAnswer = canonical;
        } else {
          // Free-text types (fill-blank, short-answer, numerical,
          // written-answer, code) have no options; reference answers are
          // graded server-side (deterministically or via AI rubric).
          options = [];
          correctAnswer = correctAnswer.slice(0, questionType === 'code' || questionType === 'written-answer' || questionType === 'scenario' ? 3000 : 500);
        }

        const maximumMarksRaw = Number(q.maximumMarks);
        const maximumMarks =
          Number.isFinite(maximumMarksRaw) && maximumMarksRaw >= 1 && maximumMarksRaw <= 20
            ? Math.round(maximumMarksRaw)
            : 5;

        const explanation = String(q.explanation || '').trim();
        if (!explanation) {
          throw new Error(`${label}: Missing explanation`);
        }

        const questionDifficulty =
          normalizeDifficulty(q.difficulty || requestedDifficulty) || String(q.difficulty || requestedDifficulty).toLowerCase();
        if (requestedDifficulty === 'mixed') {
          if (!['easy', 'medium', 'hard'].includes(questionDifficulty)) {
            throw new Error(
              `${label}: Difficulty "${questionDifficulty}" is invalid for a mixed quiz (use easy, medium or hard per question)`
            );
          }
        } else if (requestedDifficulty && questionDifficulty !== requestedDifficulty) {
          throw new Error(
            `${label}: Difficulty "${questionDifficulty}" does not match requested "${requestedDifficulty}"`
          );
        }

        // Enforce an explicit question-type preference when the caller
        // requested one (e.g. document quizzes asking for True/False only).
        const preference = String(source.questionTypePreference || '').trim();
        if (preference && preference !== 'mixed') {
          const expectedByPreference = {
            'mcq-only': ['mcq'],
            'true-false': ['true-false'],
            'fill-blank': ['fill-blank'],
            'written-only': ['written-answer', 'short-answer'],
            numerical: ['numerical'],
            programming: ['code'],
          };
          const expected = expectedByPreference[preference];
          if (expected && !expected.includes(questionType)) {
            throw new Error(
              `${label}: Question type "${questionType}" does not match requested preference "${preference}"`
            );
          }
        }

        // Document-grounded validation: when source content was supplied,
        // the question + answer + explanation must share at least one
        // meaningful content term with that source. Questions with no
        // textual support in the document are rejected (and regenerated)
        // instead of being stored as if they came from the document.
        if (source.sourceContent) {
          if (!source._sourceTokenSet) {
            source._sourceTokenSet = contentTokenSet(source.sourceContent);
          }
          const combined = `${questionText} ${correctAnswer} ${explanation}`;
          if (!hasAnySharedToken(combined, source._sourceTokenSet)) {
            throw new Error(`${label}: Question is not supported by the source content`);
          }
        }

        return {
          question: questionText,
          questionType,
          options,
          correctAnswer,
          explanation,
          maximumMarks,
          unit: questionType === 'numerical' ? String(q.unit || '').trim().slice(0, 20) : '',
          starterCode: questionType === 'code' ? String(q.starterCode || '').slice(0, 4000) : '',
          evaluationRubric:
            questionType === 'written-answer' || questionType === 'code' || questionType === 'short-answer' || questionType === 'scenario'
              ? String(q.evaluationRubric || '').trim().slice(0, 1000)
              : '',
          topic: canonicalTopic(q.topic).slice(0, 80),
          subtopic: String(q.subtopic || '').trim().slice(0, 120),
          difficulty: questionDifficulty,
          aiGenerated: true,
        };
      });

      return {
        questions: validatedQuestions,
        aiMetadata: {
          provider: source.provider || this.provider,
          model: source.model || this.model,
        },
      };
    } catch (err) {
      // Preserve categorized errors (e.g. unsuitable_topic) untouched so
      // callers can map them precisely; plain validation failures are
      // wrapped as before.
      if (err.aiCategory) throw err;
      throw new Error(`Failed to parse AI quiz response: ${err.message}`);
    }
  }

  /**
   * Parse generic JSON response
   */
  parseJSONResponse(content) {
    try {
      let cleaned = content.trim();
      cleaned = cleaned.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
      return JSON.parse(cleaned);
    } catch (err) {
      throw new Error(`Failed to parse AI response: ${err.message}`);
    }
  }
}

module.exports = new AIService();
