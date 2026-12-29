// Centralized performance/certificate configuration.
// Values can be overridden by environment variables; defaults are safe.
// RECOMMENDATION_CUTOFF_PERCENT controls below-cutoff remediation logic
// (default 60 when not configured). CERTIFICATE_PASS_PERCENT controls
// certificate eligibility independently (default 80 when unset, matching
// the admin-configurable CertificateSetting defaults). Eligibility is based
// on exact marks ratio: a score greater than or equal to the configured
// percent qualifies (exactly equal qualifies).

const numFromEnv = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

const recommendationCutoff = Math.min(100, Math.max(0, numFromEnv('RECOMMENDATION_CUTOFF_PERCENT', 60)));
const certificatePassPercent = Math.min(100, Math.max(0, numFromEnv('CERTIFICATE_PASS_PERCENT', 80)));

const CONFIG = {
  // Personalized-learning / recommendation cutoff (below this needs remediation).
  RECOMMENDATION_CUTOFF_PERCENT: recommendationCutoff,

  // Certificate threshold percent (exact marks ratio, >= qualifies).
  CERTIFICATE_PASS_PERCENT: certificatePassPercent,

  // Topic classification thresholds (per-topic accuracy percent):
  //   >= STRONG  -> "strong"
  //   >= MODERATE -> "moderate"
  //   below       -> "weak"
  TOPIC_STRONG_PERCENT: numFromEnv('TOPIC_STRONG_PERCENT', Math.max(certificatePassPercent, 80)),
  TOPIC_MODERATE_PERCENT: numFromEnv('TOPIC_MODERATE_PERCENT', recommendationCutoff),

  // Minimum evaluated questions in the current attempt (or cumulative
  // attempts for the topic) before a topic is labelled strong/weak
  // instead of "insufficient-data". One or two questions is not evidence.
  MIN_EVIDENCE_QUESTIONS: Math.max(1, Math.round(numFromEnv('MIN_EVIDENCE_QUESTIONS', 3))),

  // K-Means population clustering: minimum learner population before any
  // clustering is attempted (cold-start guard), and how stale a stored
  // cluster model may be before it is recomputed (hours).
  CLUSTER_MIN_LEARNERS: Math.max(4, Math.round(numFromEnv('CLUSTER_MIN_LEARNERS', 12))),
  CLUSTER_MIN_ATTEMPTS_PER_LEARNER: Math.max(1, Math.round(numFromEnv('CLUSTER_MIN_ATTEMPTS_PER_LEARNER', 2))),
  CLUSTER_MODEL_TTL_HOURS: Math.max(1, numFromEnv('CLUSTER_MODEL_TTL_HOURS', 168)),

  // YouTube recommendation cache lifetime (minutes) per normalized query.
  YOUTUBE_CACHE_TTL_MINUTES: Math.max(1, numFromEnv('YOUTUBE_CACHE_TTL_MINUTES', 60)),
  YOUTUBE_MAX_RESULTS: Math.min(10, Math.max(1, Math.round(numFromEnv('YOUTUBE_MAX_RESULTS', 5)))),
};

function classifyTopic(accuracyPercent, evaluatedQuestions, cumulativeAttempts = 0) {
  const acc = Number(accuracyPercent);
  if (!Number.isFinite(acc)) return 'insufficient-data';
  const evaluated = Number(evaluatedQuestions) || 0;
  const hasEvidence =
    evaluated >= CONFIG.MIN_EVIDENCE_QUESTIONS ||
    (evaluated >= 2 && (Number(cumulativeAttempts) || 0) >= 2);
  if (!hasEvidence) return 'insufficient-data';
  if (acc >= CONFIG.TOPIC_STRONG_PERCENT) return 'strong';
  if (acc >= CONFIG.TOPIC_MODERATE_PERCENT) return 'moderate';
  return 'weak';
}

module.exports = { ...CONFIG, classifyTopic };
