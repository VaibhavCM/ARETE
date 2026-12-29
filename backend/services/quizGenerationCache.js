/**
 * Small in-memory LRU cache with TTL for AI quiz generation templates.
 *
 * Stores ONLY reusable quiz template payloads (questions + AI metadata),
 * never user-specific ownership/attempt state. Callers create per-user Quiz
 * records and apply history/ownership rules.
 */
class LruTtlCache {
  constructor({ maxEntries = 200, ttlMs = 15 * 60 * 1000 } = {}) {
    this.maxEntries = Math.max(10, Number(maxEntries) || 200);
    this.ttlMs = Math.max(1000, Number(ttlMs) || 15 * 60 * 1000);
    this.map = new Map(); // key -> { value, expiresAt, createdAt }
    this.stats = { hits: 0, misses: 0, expirations: 0, evictions: 0, sets: 0 };
  }

  _isExpired(entry) {
    return !entry || entry.expiresAt <= Date.now();
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) {
      this.stats.misses += 1;
      return null;
    }
    if (this._isExpired(entry)) {
      this.map.delete(key);
      this.stats.expirations += 1;
      this.stats.misses += 1;
      return null;
    }
    // LRU refresh: reinsert to tail.
    this.map.delete(key);
    this.map.set(key, entry);
    this.stats.hits += 1;
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    if (!key) return;
    const expiresAt = Date.now() + Math.max(1000, Number(ttlMs) || this.ttlMs);
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt, createdAt: Date.now() });
    this.stats.sets += 1;
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
      this.stats.evictions += 1;
    }
  }

  delete(key) {
    this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }

  prune() {
    const now = Date.now();
    for (const [key, entry] of this.map.entries()) {
      if (entry.expiresAt <= now) {
        this.map.delete(key);
        this.stats.expirations += 1;
      }
    }
  }

  snapshot() {
    this.prune();
    return {
      size: this.map.size,
      maxEntries: this.maxEntries,
      ttlMs: this.ttlMs,
      ...this.stats,
    };
  }
}

const cache = new LruTtlCache({
  maxEntries: parseInt(process.env.QUIZ_CACHE_MAX_ENTRIES, 10) || 300,
  ttlMs: (parseInt(process.env.QUIZ_CACHE_TTL_SECONDS, 10) || 15 * 60) * 1000,
});

function normalizeForKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildQuizCacheKey({
  subjectName,
  topicNames = [],
  difficulty,
  numberOfQuestions,
  questionTypePreference = 'mixed',
  language = 'en',
  sourceType = 'ai',
  documentId = null,
  sourceFingerprint = '',
  generationVersion = 'v2',
}) {
  const topics = (Array.isArray(topicNames) ? topicNames : [topicNames])
    .map(normalizeForKey)
    .filter(Boolean)
    .sort();
  return [
    `ver:${generationVersion}`,
    `src:${normalizeForKey(sourceType) || 'ai'}`,
    `sub:${normalizeForKey(subjectName)}`,
    `topics:${topics.join('|')}`,
    `diff:${normalizeForKey(difficulty)}`,
    `n:${Number(numberOfQuestions) || 0}`,
    `qtype:${normalizeForKey(questionTypePreference) || 'mixed'}`,
    `lang:${normalizeForKey(language) || 'en'}`,
    `doc:${documentId ? String(documentId) : ''}`,
    `fp:${sourceFingerprint || ''}`,
  ].join('::');
}

module.exports = {
  cache,
  buildQuizCacheKey,
  LruTtlCache,
};
