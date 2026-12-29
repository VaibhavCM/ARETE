// Centralized AI provider management for ARETE.
//
// Responsibilities:
//   1. Resolve the configured PRIMARY and optional FALLBACK providers from env.
//   2. Order them into a failover chain (primary -> fallback).
//   3. Track per-provider health and apply a circuit breaker so an
//      exhausted/rate-limited provider is not hammered on every request.
//   4. Classify failures so auth/credit errors cool down hard, while
//      transient errors cool down briefly.
//   5. Distinguish daily-quota exhaustion (long cooldown) from temporary
//      rate limits (short cooldown + backoff).
//
// Nothing here ever logs or returns an API key - only provider names,
// base URLs and error categories.
const { NON_RETRYABLE_CATEGORIES } = require('../utils/aiErrors');

// Provider presets: OpenAI-compatible chat endpoint defaults + which env
// var holds that provider's key. Explicit env values always win.
const PROVIDER_PRESETS = {
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openrouter/free',
    keyEnv: 'OPENROUTER_API_KEY',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-3.5-turbo',
    keyEnv: 'OPENAI_API_KEY',
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    // Verified live 2026-12-16: Google returns 404 for gemini-2.5-flash
    // on new API keys ("no longer available to new users... use
    // gemini-3.5-flash-lite"), while 3.5-flash-lite answers in ~1s.
    // Users can still override via GEMINI_MODEL / AI_FALLBACK_MODEL.
    model: 'gemini-3.5-flash-lite',
    keyEnv: 'GEMINI_API_KEY',
    extraKeyEnv: ['GOOGLE_API_KEY'],
  },
  // xAI Grok (OpenAI-compatible). The exact model slug varies by account
  // tier — set GROK_MODEL or AI_FALLBACK_MODEL to a model your key can
  // access (see console.x.ai) if the default is unavailable; an
  // unsupported-model error then opens this provider's breaker and
  // failover continues with the next provider.
  grok: {
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-4',
    keyEnv: 'GROK_API_KEY',
    extraKeyEnv: ['XAI_API_KEY'],
  },
  xai: {
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-4',
    keyEnv: 'XAI_API_KEY',
    extraKeyEnv: ['GROK_API_KEY'],
  },
  // Groq (OpenAI-compatible, generous free tier, very fast inference).
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    keyEnv: 'GROQ_API_KEY',
  },
};

// Same forgiving normalization as aiService (quotes, stray spaces,
// trailing "Bearer "). Server-side only; never logged.
function normalizeKey(value) {
  let key = String(value || '').trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/^Bearer\s+/i, '');
  return key.replace(/\s+/g, '');
}

function isPlaceholderKey(key) {
  const normalized = normalizeKey(key).toLowerCase();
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

// Circuit-breaker policy per failure category.
//  - auth/credit/model errors: the credential itself is wrong, so a long
//    cooldown prevents burning every request on a dead key.
//  - rate_limit (temporary): short cooldown with backoff, then retry.
//  - rate_limit (daily quota exhausted): long cooldown (until UTC midnight).
//  - transient (timeout/5xx/network): short cooldown, then retry.
const COOLDOWN_MS = {
  invalid_api_key: 30 * 60 * 1000,
  insufficient_credits: 30 * 60 * 1000,
  unsupported_model: 30 * 60 * 1000,
  rate_limit: 60 * 1000,            // base for temporary rate limits
  rate_limit_daily: 24 * 60 * 60 * 1000, // daily quota: cooldown until roughly UTC midnight
  timeout: 15 * 1000,
  provider_unavailable: 30 * 1000,
  network_error: 15 * 1000,
  empty_response: 10 * 1000,
  invalid_response: 10 * 1000,
  default: 30 * 1000,
};

// Consecutive failures before the breaker opens for transient categories.
const FAILURE_THRESHOLD = 2;

// Daily quota cooldown: until roughly the next UTC midnight (free-model
// quotas typically reset at 00:00 UTC).
function dailyQuotaCooldownMs() {
  const now = new Date();
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.max(30 * 60 * 1000, tomorrow - now); // at least 30 minutes
}

class ProviderManager {
  constructor() {
    // name -> { consecutiveFailures, openUntil, lastCategory, lastAt, dailyQuotaExhausted }
    this.health = new Map();
    // Success resets the breaker; recorded for diagnostics only.
    this.successes = 0;
    this.failures = 0;
  }

  /**
   * Resolve one provider's effective configuration.
   * Returns null when the provider is unknown or has no usable key.
   * Keys are read at call time so .env edits / shell exports both work.
   */
  resolve(name, { requireKey = true } = {}) {
    const providerName = String(name || '').trim().toLowerCase();
    if (!providerName) return null;
    const preset = PROVIDER_PRESETS[providerName];
    if (!preset) return null;

    // Key candidates: provider-specific env, then shared AI_API_KEY for
    // the primary provider. Explicit provider env vars always win.
    const isPrimary = providerName === String(process.env.AI_PRIMARY_PROVIDER || process.env.AI_PROVIDER || 'openai').trim().toLowerCase();
    const keyCandidates = [
      preset.keyEnv ? process.env[preset.keyEnv] : undefined,
      ...(preset.extraKeyEnv || []).map((k) => process.env[k]),
      // Fallback provider key env (AI_FALLBACK_API_KEY).
      providerName === String(process.env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase()
        ? process.env.AI_FALLBACK_API_KEY
        : undefined,
      // Shared generic var (only meaningful for the primary provider).
      isPrimary ? process.env.AI_API_KEY : undefined,
    ]
      .map(normalizeKey)
      .filter((k) => k && !isPlaceholderKey(k));

    const apiKey = keyCandidates[0] || '';
    if (requireKey && !apiKey) return null;

    // Base URL / model: explicit provider-specific env wins, then the
    // shared AI_* vars (primary provider only), then fallback env vars,
    // then the preset default.
    const specificBase = process.env[`${providerName.toUpperCase()}_BASE_URL`];
    const specificModel = process.env[`${providerName.toUpperCase()}_MODEL`];
    const fallbackBase = process.env.AI_FALLBACK_BASE_URL;
    const fallbackModel = process.env.AI_FALLBACK_MODEL;

    const baseUrl = String(
      specificBase ||
        (isPrimary ? process.env.AI_BASE_URL : '') ||
        (providerName === String(process.env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase() ? fallbackBase : '') ||
        preset.baseUrl ||
        ''
    ).replace(/\/$/, '');
    const model = String(
      specificModel ||
        (isPrimary ? process.env.AI_MODEL : '') ||
        (providerName === String(process.env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase() ? fallbackModel : '') ||
        preset.model ||
        ''
    ).trim();

    return { name: providerName, baseUrl, model, apiKey, isPrimary };
  }

  /**
   * Build the failover chain: primary first, then the optional fallback
   * (AI_FALLBACK_PROVIDER). Duplicates and unconfigured entries are
   * dropped. With AI_PROVIDER=auto every provider preset that has a
   * usable key is considered (in preset order), plus a custom
   * OpenAI-compatible endpoint when AI_BASE_URL + AI_API_KEY are set.
   * Falls back to the primary preset when nothing is configured so callers
   * still receive a "not configured" error from aiService.
   */
  getChain() {
    const primaryName = String(process.env.AI_PRIMARY_PROVIDER || process.env.AI_PROVIDER || 'openai').trim().toLowerCase();
    const fallbackName = String(process.env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase();

    const names = [];
    if (primaryName === 'auto') {
      for (const presetName of Object.keys(PROVIDER_PRESETS)) names.push(presetName);
      if (process.env.AI_FALLBACK_PROVIDER) names.push(fallbackName);
    } else {
      names.push(primaryName);
      if (fallbackName && fallbackName !== primaryName) names.push(fallbackName);
    }

    const chain = [];
    for (const name of names) {
      const cfg = this.resolve(name);
      // Dedupe by name AND by identical endpoint+key (e.g. the grok/xai
      // aliases resolving the same xAI key must not enter the chain twice).
      if (
        cfg &&
        !chain.some((c) => c.name === cfg.name || (c.baseUrl === cfg.baseUrl && c.apiKey === cfg.apiKey))
      ) {
        chain.push(cfg);
      }
    }

    // Auto mode with a generic OpenAI-compatible configuration
    // (AI_API_KEY + AI_BASE_URL/AI_MODEL): the explicitly configured
    // generic endpoint is the learner's intended primary, so it goes
    // FIRST — ahead of any preset provider that merely happens to have a
    // stray key in the environment. Its effective name is inferred from
    // the base URL so circuit-breaker state stays meaningful (an
    // exhausted OpenRouter quota must not block a Gemini preset behind
    // it, and vice versa). When no generic base/model is configured but a
    // generic key exists, it is attached to the OpenRouter preset (the
    // historical ARETE default) instead of being silently ignored.
    if (primaryName === 'auto') {
      const genericKey = normalizeKey(process.env.AI_API_KEY);
      const genericBase = String(process.env.AI_BASE_URL || '').trim().replace(/\/$/, '');
      const genericModel = String(process.env.AI_MODEL || '').trim();
      if (genericKey && !isPlaceholderKey(genericKey) && (genericBase || genericModel)) {
        const inferredName = genericBase.includes('openrouter.ai')
          ? 'openrouter'
          : genericBase.includes('api.openai.com')
            ? 'openai'
            : genericBase.includes('googleapis.com')
              ? 'gemini'
              : 'custom';
        const existingIdx = chain.findIndex((c) => c.baseUrl === genericBase || c.name === inferredName);
        const genericEntry = {
          name: inferredName,
          baseUrl: genericBase || chain[existingIdx]?.baseUrl || PROVIDER_PRESETS[inferredName]?.baseUrl || '',
          model: genericModel || chain[existingIdx]?.model || PROVIDER_PRESETS[inferredName]?.model || '',
          apiKey: genericKey,
          isPrimary: true,
        };
        if (existingIdx >= 0) chain[existingIdx] = genericEntry;
        else chain.unshift(genericEntry);
      } else if (genericKey && !isPlaceholderKey(genericKey) && chain.length === 0) {
        // Generic key only (the documented first-run setup): historically
        // AI_API_KEY was the OpenRouter key, so the bare auto chain falls
        // back to OpenRouter with that key rather than reporting
        // "not configured" despite a key being present.
        chain.push({
          name: 'openrouter',
          baseUrl: PROVIDER_PRESETS.openrouter.baseUrl,
          model: PROVIDER_PRESETS.openrouter.model,
          apiKey: genericKey,
          isPrimary: true,
        });
      }
    }

    if (chain.length === 0) {
      // No usable key anywhere: still return the primary's non-secret
      // settings so aiService can raise its precise not_configured error.
      const bare = this.resolve(primaryName === 'auto' ? 'openrouter' : primaryName, { requireKey: false });
      if (bare) chain.push(bare);
    }
    return chain;
  }

  /** True when the provider's circuit is closed (safe to call). */
  isHealthy(name) {
    const state = this.health.get(name);
    if (!state || !state.openUntil) return true;
    if (Date.now() >= state.openUntil) {
      // Cooldown elapsed: half-open. Allow one trial request.
      state.openUntil = 0;
      state.consecutiveFailures = Math.max(0, state.consecutiveFailures - 1);
      return true;
    }
    return false;
  }

  /**
   * Category that opened (or last failed) a provider's breaker.
   * Used to report an accurate error when every provider is cooling down.
   */
  lastFailureCategory(name) {
    const state = this.health.get(name);
    return state && state.lastCategory ? state.lastCategory : null;
  }

  /** Whether the provider's breaker is open specifically due to daily
   *  quota exhaustion. Used to surface a distinct client message. */
  isDailyQuotaExhausted(name) {
    const state = this.health.get(name);
    return Boolean(state && state.dailyQuotaExhausted && state.openUntil && Date.now() < state.openUntil);
  }

  /** Providers currently inside a cooldown window (diagnostics). */
  trippedProviders() {
    const out = [];
    for (const [name, state] of this.health.entries()) {
      if (state.openUntil && Date.now() < state.openUntil) {
        out.push({ name, category: state.lastCategory, retryInMs: state.openUntil - Date.now(), dailyQuotaExhausted: Boolean(state.dailyQuotaExhausted) });
      }
    }
    return out;
  }

  /** Seconds until a cooling-down provider's breaker may allow a retry. */
  getRetryAfterSeconds(name) {
    const state = this.health.get(name);
    if (!state || !state.openUntil || Date.now() >= state.openUntil) return undefined;
    return Math.max(1, Math.ceil((state.openUntil - Date.now()) / 1000));
  }

  recordSuccess(name) {
    this.successes += 1;
    const state = this.health.get(name) || { consecutiveFailures: 0, openUntil: 0 };
    state.consecutiveFailures = 0;
    state.openUntil = 0;
    state.dailyQuotaExhausted = false;
    state.lastAt = Date.now();
    this.health.set(name, state);
  }

  /**
   * Record a failure and open the breaker when the threshold is reached.
   * Honors the provider's Retry-After for rate limits (longer of the two).
   * Daily-quota exhaustion gets a much longer cooldown (until ~UTC midnight)
   * so the provider is not repeatedly hammered all day.
   */
  recordFailure(name, category, retryAfterSeconds, options = {}) {
    this.failures += 1;
    const cat = category || 'default';
    const state = this.health.get(name) || { consecutiveFailures: 0, openUntil: 0 };
    state.consecutiveFailures += 1;
    state.lastCategory = cat;
    state.lastAt = Date.now();

    let baseCooldown = COOLDOWN_MS[cat] !== undefined ? COOLDOWN_MS[cat] : COOLDOWN_MS.default;
    let dailyQuotaExhausted = Boolean(options.dailyQuotaExhausted);

    // Daily quota exhaustion: cooldown until ~UTC midnight regardless of
    // the base rate-limit cooldown. Detected either from the provider's
    // explicit error flag or a Retry-After/X-RateLimit-Reset far in the
    // future (OpenRouter reports the reset as ~6+ hours away).
    if (cat === 'rate_limit' && Number.isFinite(retryAfterSeconds)) {
      const retryAfterMs = retryAfterSeconds * 1000;
      if (retryAfterMs > 60 * 60 * 1000) dailyQuotaExhausted = true;
    }
    if (dailyQuotaExhausted) {
      const dailyOverride = parseInt(process.env.AI_DAILY_QUOTA_COOLDOWN_MS, 10);
      baseCooldown = Number.isFinite(dailyOverride) && dailyOverride > 0
        ? dailyOverride
        : dailyQuotaCooldownMs();
    } else if (cat === 'rate_limit') {
      const rateOverride = parseInt(process.env.AI_RATE_LIMIT_COOLDOWN_MS, 10);
      if (Number.isFinite(rateOverride) && rateOverride > 0) baseCooldown = rateOverride;
    }
    const retryAfterMs = Number.isFinite(retryAfterSeconds) ? retryAfterSeconds * 1000 : 0;
    const cooldown = Math.max(baseCooldown, retryAfterMs);

    state.dailyQuotaExhausted = dailyQuotaExhausted;

    // Auth/credit/model errors open the breaker immediately (retrying
    // cannot help). Daily quota exhaustion must also open immediately so
    // every later request fails over instead of re-hitting the provider.
    // Other transient errors need the consecutive threshold.
    const shouldOpen =
      NON_RETRYABLE_CATEGORIES.has(cat) ||
      dailyQuotaExhausted ||
      state.consecutiveFailures >= FAILURE_THRESHOLD;

    if (shouldOpen) {
      state.openUntil = Date.now() + cooldown;
      console.warn(
        `[AI] circuit open for provider "${name}" (${cat})${dailyQuotaExhausted ? ' [DAILY QUOTA EXHAUSTED]' : ''} for ${Math.round(cooldown / 1000)}s ` +
          `after ${state.consecutiveFailures} consecutive failure(s)`
      );
    }
    this.health.set(name, state);
  }

  /** Structured, key-free status line for startup logs / health checks. */
  getStatus() {
    return {
      primary: String(process.env.AI_PRIMARY_PROVIDER || process.env.AI_PROVIDER || 'openai').trim().toLowerCase(),
      fallback: String(process.env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase() || null,
      chain: this.getChain().map((c) => ({ name: c.name, model: c.model, baseUrl: c.baseUrl })),
      successes: this.successes,
      failures: this.failures,
      tripped: this.trippedProviders(),
    };
  }

  /** Test hook: clear all health state. */
  reset() {
    this.health.clear();
    this.successes = 0;
    this.failures = 0;
  }
}

module.exports = new ProviderManager();
module.exports.PROVIDER_PRESETS = PROVIDER_PRESETS;
module.exports.normalizeKey = normalizeKey;
module.exports.isPlaceholderKey = isPlaceholderKey;
