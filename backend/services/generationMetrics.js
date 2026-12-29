/**
 * In-process quiz generation / AI provider metrics.
 * Safe to expose in aggregate (no keys, no prompts, no user content).
 */

const MAX_LATENCIES = 500;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function pushBounded(arr, value, max = MAX_LATENCIES) {
  arr.push(value);
  if (arr.length > max) arr.splice(0, arr.length - max);
}

const state = {
  startedAt: Date.now(),
  generation: {
    total: 0,
    success: 0,
    failed: 0,
    cacheHits: 0,
    cacheMisses: 0,
    cacheExpirations: 0,
    inFlightJoins: 0,
    latenciesMs: [],
    cacheLatenciesMs: [],
  },
  provider: {
    // providerName -> { calls, success, failures, timeouts, rateLimits, fallbacks, latenciesMs, lastErrorCategory, lastLatencyMs }
    byName: {},
  },
  validation: {
    jsonFailures: 0,
    schemaFailures: 0,
    invalidOptionFailures: 0,
  },
};

function ensureProvider(name) {
  const key = String(name || 'unknown').trim().toLowerCase() || 'unknown';
  if (!state.provider.byName[key]) {
    state.provider.byName[key] = {
      calls: 0,
      success: 0,
      failures: 0,
      timeouts: 0,
      rateLimits: 0,
      fallbacks: 0,
      latenciesMs: [],
      lastErrorCategory: null,
      lastLatencyMs: null,
    };
  }
  return state.provider.byName[key];
}

function recordGenerationStart() {
  state.generation.total += 1;
}

function recordGenerationSuccess({ latencyMs = 0, cacheHit = false, provider = null, joined = false } = {}) {
  state.generation.success += 1;
  if (cacheHit) {
    state.generation.cacheHits += 1;
    pushBounded(state.generation.cacheLatenciesMs, latencyMs);
  } else {
    state.generation.cacheMisses += 1;
  }
  if (joined) state.generation.inFlightJoins += 1;
  pushBounded(state.generation.latenciesMs, latencyMs);
  if (provider) ensureProvider(provider).lastLatencyMs = latencyMs;
}

function recordGenerationFailure({ latencyMs = 0, provider = null, joined = false } = {}) {
  state.generation.failed += 1;
  if (joined) state.generation.inFlightJoins += 1;
  pushBounded(state.generation.latenciesMs, latencyMs);
  if (provider) ensureProvider(provider).lastLatencyMs = latencyMs;
}

function recordCacheExpiration() {
  state.generation.cacheExpirations += 1;
}

function recordProviderCall({ provider, success, latencyMs = 0, errorCategory = null, fallback = false } = {}) {
  const p = ensureProvider(provider);
  p.calls += 1;
  p.lastLatencyMs = latencyMs;
  pushBounded(p.latenciesMs, latencyMs);
  if (fallback) p.fallbacks += 1;
  if (success) {
    p.success += 1;
    p.lastErrorCategory = null;
    return;
  }
  p.failures += 1;
  p.lastErrorCategory = errorCategory || 'error';
  if (errorCategory === 'timeout') p.timeouts += 1;
  if (errorCategory === 'rate_limit') p.rateLimits += 1;
}

function recordValidationFailure(kind = 'schema') {
  if (kind === 'json') state.validation.jsonFailures += 1;
  else if (kind === 'invalid_options') state.validation.invalidOptionFailures += 1;
  else state.validation.schemaFailures += 1;
}

function summarizeLatencies(values) {
  if (!values.length) return { avgMs: 0, medianMs: 0, p95Ms: 0, p99Ms: 0, minMs: 0, maxMs: 0, count: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: sorted.length,
    avgMs: Math.round(sum / sorted.length),
    medianMs: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
  };
}

function snapshot(cacheSnapshot = null) {
  const providers = Object.fromEntries(
    Object.entries(state.provider.byName).map(([name, p]) => [
      name,
      {
        calls: p.calls,
        success: p.success,
        failures: p.failures,
        timeouts: p.timeouts,
        rateLimits: p.rateLimits,
        fallbacks: p.fallbacks,
        successRate: p.calls ? Math.round((p.success / p.calls) * 100) : 0,
        lastErrorCategory: p.lastErrorCategory,
        lastLatencyMs: p.lastLatencyMs,
        latency: summarizeLatencies(p.latenciesMs),
      },
    ])
  );

  const totalCacheLookups = state.generation.cacheHits + state.generation.cacheMisses;
  return {
    uptimeMs: Date.now() - state.startedAt,
    generation: {
      total: state.generation.total,
      success: state.generation.success,
      failed: state.generation.failed,
      cacheHits: state.generation.cacheHits,
      cacheMisses: state.generation.cacheMisses,
      inFlightJoins: state.generation.inFlightJoins,
      cacheHitRate: totalCacheLookups ? Math.round((state.generation.cacheHits / totalCacheLookups) * 100) : 0,
      latency: summarizeLatencies(state.generation.latenciesMs),
      cacheLatency: summarizeLatencies(state.generation.cacheLatenciesMs),
    },
    providers,
    validation: { ...state.validation },
    cache: cacheSnapshot,
  };
}

function reset() {
  state.startedAt = Date.now();
  state.generation.total = 0;
  state.generation.success = 0;
  state.generation.failed = 0;
  state.generation.cacheHits = 0;
  state.generation.cacheMisses = 0;
  state.generation.cacheExpirations = 0;
  state.generation.inFlightJoins = 0;
  state.generation.latenciesMs = [];
  state.generation.cacheLatenciesMs = [];
  state.provider.byName = {};
  state.validation.jsonFailures = 0;
  state.validation.schemaFailures = 0;
  state.validation.invalidOptionFailures = 0;
}

module.exports = {
  recordGenerationStart,
  recordGenerationSuccess,
  recordGenerationFailure,
  recordCacheExpiration,
  recordProviderCall,
  recordValidationFailure,
  snapshot,
  reset,
};
