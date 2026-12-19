// Question similarity helpers for anti-repetition validation.
//
// "Do not repeat questions" cannot rely on exact string equality: a model
// (or a question bank) can paraphrase the same question with slightly
// different wording. These helpers normalize text into meaningful tokens
// and compare them with a Jaccard + containment similarity so reworded
// duplicates are still detected while genuinely different questions pass.

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'and',
  'or', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'what', 'which',
  'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'does', 'do',
  'did', 'can', 'could', 'would', 'should', 'following', 'statement',
  'true', 'correct', 'best', 'given', 'about', 'from', 'this', 'that',
  'these', 'those', 'it', 'its', 'as', 'by', 'if', 'then', 'than',
]);

/** Lowercase, strip punctuation/whitespace noise, collapse spacing. */
function normalizeQuestionText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable content fingerprint of the normalized question wording. */
function questionFingerprint(text) {
  const normalized = normalizeQuestionText(text);
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `q_${(hash >>> 0).toString(36)}_${normalized.length}`;
}

function tokenSet(text) {
  const normalized = normalizeQuestionText(text);
  if (!normalized) return new Set();
  const tokens = normalized.split(' ').filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  // Very short questions: keep every token so comparisons still work.
  return new Set(tokens.length > 0 ? tokens : normalized.split(' '));
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function containment(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / Math.min(a.size, b.size);
}

/**
 * Similarity in [0,1] between two question texts. Jaccard catches shared
 * wording; containment catches a short rephrasing of the same stem.
 */
function questionSimilarity(a, b) {
  const na = normalizeQuestionText(a);
  const nb = normalizeQuestionText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = tokenSet(na);
  const tb = tokenSet(nb);
  const j = jaccard(ta, tb);
  const c = containment(ta, tb);
  // Containment only counts as strong similarity when both stems have
  // enough content tokens; otherwise generic short questions collide.
  const effectiveContainment = Math.min(ta.size, tb.size) >= 4 ? c : 0;
  return Math.max(j, effectiveContainment * 0.95);
}

// Threshold chosen so a reworded duplicate (same concept, reordered words)
// is caught while different questions on the same topic pass: e.g.
// "What does a closure allow a function to do?" vs
// "What can a JavaScript closure let a function access?" share the core
// tokens but not enough to be flagged; near-identical paraphrases exceed 0.8.
const NEAR_DUPLICATE_THRESHOLD = 0.8;

function isNearDuplicate(a, b, threshold = NEAR_DUPLICATE_THRESHOLD) {
  return questionSimilarity(a, b) >= threshold;
}

/**
 * Split generated questions into novel vs duplicate relative to `avoid`.
 * `avoid` entries may be strings or objects `{ question }`.
 */
function partitionNovelQuestions(questions, avoid = [], threshold = NEAR_DUPLICATE_THRESHOLD) {
  const avoidTexts = (Array.isArray(avoid) ? avoid : [])
    .map((item) => (typeof item === 'string' ? item : item && item.question))
    .map((text) => String(text || '').trim())
    .filter(Boolean);
  const novel = [];
  const duplicates = [];
  const seenHere = [];
  for (const item of Array.isArray(questions) ? questions : []) {
    const text = typeof item === 'string' ? item : item && item.question;
    if (!text) continue;
    const dupAgainst = [...avoidTexts, ...seenHere];
    if (dupAgainst.some((prior) => isNearDuplicate(text, prior, threshold))) {
      duplicates.push(item);
    } else {
      novel.push(item);
      seenHere.push(String(text));
    }
  }
  return { novel, duplicates };
}

/**
 * Meaningful content tokens (lowercase, >= 4 chars, stopwords removed) used
 * for source-grounding checks. Returns a Set.
 */
function contentTokenSet(text) {
  const normalized = normalizeQuestionText(text);
  if (!normalized) return new Set();
  return new Set(normalized.split(' ').filter((token) => token.length >= 4 && !STOPWORDS.has(token)));
}

function hasAnySharedToken(text, tokenSet) {
  if (!tokenSet || tokenSet.size === 0) return true;
  const tokens = contentTokenSet(text);
  if (tokens.size === 0) return true;
  for (const token of tokens) {
    if (tokenSet.has(token)) return true;
  }
  return false;
}

module.exports = {
  normalizeQuestionText,
  questionFingerprint,
  questionSimilarity,
  isNearDuplicate,
  partitionNovelQuestions,
  contentTokenSet,
  hasAnySharedToken,
  NEAR_DUPLICATE_THRESHOLD,
};
