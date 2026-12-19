// K-Means clustering over anonymized per-learner performance feature
// vectors. Pure functions (no DB, no I/O) so the algorithm is unit-testable
// and deterministic: a fixed-seed PRNG drives k-means++ initialization, so
// the same population always yields the same model.
//
// What this is: unsupervised grouping of SIMILAR performance patterns
// across learners. Cluster labels are interpreted afterwards from the
// resulting centroids (average accuracy, trend, ...), never assumed.
//
// What this is NOT: a recommender. Educational correctness of a resource
// never comes from clustering — recommendations are rule/search based on
// the learner's own evidence (see performanceAnalysisService).

const FEATURE_NAMES = [
  'averageAccuracy', // mean attempt percentage (0-100)
  'recentAccuracy', // mean of the most recent (up to) 3 attempts
  'incorrectRatio', // incorrect / evaluated answers (0-1)
  'completionRate', // attempts / generated quizzes (0-1)
  'attemptFrequency', // attempts per 30 active days
  'improvementTrend', // second-half mean % minus first-half mean %
  'hardEasyGap', // hard-attempt mean % minus easy-attempt mean % (null if a level is missing)
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Extract one learner's feature vector from their attempts (lean objects
 * with percentage, difficulty, completedAt, correctAnswers,
 * incorrectAnswers, correctCount, partialCount, incorrectCount,
 * pendingCount, evaluationStatus) and their generated-quiz count.
 * Missing features are null (imputed with the population mean during
 * normalization) — never fabricated zeros passed off as measurements,
 * except completionRate/trend which are genuinely 0 with no attempts.
 */
function extractLearnerFeatures(attempts = [], generatedCount = 0) {
  const list = (attempts || [])
    .filter((a) => a && a.evaluationStatus !== 'provisional')
    .slice()
    .sort((a, b) => new Date(a.completedAt || 0) - new Date(b.completedAt || 0));

  if (list.length === 0) {
    return {
      attemptCount: 0,
      features: {
        averageAccuracy: null,
        recentAccuracy: null,
        incorrectRatio: null,
        completionRate: 0,
        attemptFrequency: 0,
        improvementTrend: null,
        hardEasyGap: null,
      },
    };
  }

  const percentages = list.map((a) => Number(a.percentage) || 0);
  const averageAccuracy = percentages.reduce((s, p) => s + p, 0) / percentages.length;
  const recent = percentages.slice(-3);
  const recentAccuracy = recent.reduce((s, p) => s + p, 0) / recent.length;

  let correct = 0;
  let incorrect = 0;
  list.forEach((a) => {
    correct += Number(a.correctCount ?? a.correctAnswers) || 0;
    incorrect += Number(a.incorrectCount ?? a.incorrectAnswers) || 0;
  });
  const evaluated = correct + incorrect;
  const incorrectRatio = evaluated > 0 ? incorrect / evaluated : null;

  const completionRate = Math.min(1, list.length / Math.max(list.length, Number(generatedCount) || 0));

  const first = new Date(list[0].completedAt);
  const last = new Date(list[list.length - 1].completedAt);
  const spanDays = Number.isFinite(first.getTime()) && Number.isFinite(last.getTime())
    ? Math.max(0, (last - first) / (24 * 60 * 60 * 1000))
    : 0;
  const attemptFrequency = list.length / Math.max(1, spanDays) * 30;

  let improvementTrend = null;
  if (percentages.length >= 2) {
    const mid = Math.floor(percentages.length / 2);
    const firstHalf = percentages.slice(0, mid);
    const secondHalf = percentages.slice(mid);
    improvementTrend =
      secondHalf.reduce((s, p) => s + p, 0) / secondHalf.length -
      firstHalf.reduce((s, p) => s + p, 0) / firstHalf.length;
  }

  const levelAvg = (level) => {
    const subset = list.filter((a) => a.difficulty === level).map((a) => Number(a.percentage) || 0);
    return subset.length ? subset.reduce((s, p) => s + p, 0) / subset.length : null;
  };
  const easyAvg = levelAvg('easy');
  const hardAvg = levelAvg('hard');
  const hardEasyGap = easyAvg !== null && hardAvg !== null ? hardAvg - easyAvg : null;

  return {
    attemptCount: list.length,
    features: {
      averageAccuracy: round2(averageAccuracy),
      recentAccuracy: round2(recentAccuracy),
      incorrectRatio: incorrectRatio === null ? null : round2(incorrectRatio),
      completionRate: round2(completionRate),
      attemptFrequency: round2(attemptFrequency),
      improvementTrend: improvementTrend === null ? null : round2(improvementTrend),
      hardEasyGap: hardEasyGap === null ? null : round2(hardEasyGap),
    },
  };
}

/** Per-feature population statistics from non-null values only. */
function computeFeatureStats(featureObjects = []) {
  return FEATURE_NAMES.map((name) => {
    const values = featureObjects
      .map((f) => (f ? Number(f[name]) : NaN))
      .filter((v) => Number.isFinite(v));
    if (values.length === 0) return { name, mean: 0, stdDev: 1, min: 0, max: 0 };
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
    const stdDev = Math.sqrt(variance);
    return {
      name,
      mean: round2(mean),
      // A constant feature (stdDev 0) would blow up z-scores; treat as 1.
      stdDev: stdDev > 1e-9 ? round2(stdDev) : 1,
      min: round2(Math.min(...values)),
      max: round2(Math.max(...values)),
    };
  });
}

/**
 * Z-score a feature object with population stats. Missing/null features
 * become 0 (the population mean) — safe imputation that neither invents
 * extreme values nor drops the learner from the model.
 */
function normalizeVector(features = {}, stats = computeFeatureStats([])) {
  return FEATURE_NAMES.map((name, i) => {
    const stat = stats[i] || { mean: 0, stdDev: 1 };
    const value = Number(features[name]);
    if (!Number.isFinite(value) || features[name] === null || features[name] === undefined) return 0;
    const std = stat.stdDev > 1e-9 ? stat.stdDev : 1;
    return (value - stat.mean) / std;
  });
}

function denormalizeVector(normalized = [], stats = []) {
  const out = {};
  FEATURE_NAMES.forEach((name, i) => {
    const stat = stats[i] || { mean: 0, stdDev: 1 };
    out[name] = round2(stat.mean + (Number(normalized[i]) || 0) * stat.stdDev);
  });
  return out;
}

/** Sensible cluster count by population size; 0 when data is insufficient. */
function suggestClusterCount(populationSize, minLearners) {
  const n = Number(populationSize) || 0;
  const min = Number(minLearners) || 12;
  if (n < min) return 0;
  if (n < 24) return 2;
  if (n < 48) return 3;
  return 4;
}

// Deterministic PRNG (mulberry32). Same seed + same data = same model.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function euclidean(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = (a[i] || 0) - (b[i] || 0);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/**
 * K-Means with k-means++ seeding (seeded RNG) on already-normalized
 * vectors. Returns centroids, per-vector assignments, iteration count and
 * convergence. Empty clusters keep their previous centroid.
 */
function kMeans(vectors = [], k = 2, { seed = 42, maxIterations = 100, tolerance = 1e-6 } = {}) {
  const n = vectors.length;
  const dim = vectors[0] ? vectors[0].length : 0;
  if (n === 0 || dim === 0 || k < 1) return { centroids: [], assignments: [], iterations: 0, converged: false };
  const clusters = Math.min(k, n);
  const rand = mulberry32(seed);

  // k-means++ initialization
  const centroids = [vectors[Math.floor(rand() * n)].slice()];
  while (centroids.length < clusters) {
    const distances = vectors.map((v) => {
      let best = Infinity;
      centroids.forEach((c) => {
        const d = euclidean(v, c);
        if (d < best) best = d;
      });
      return best * best; // squared distance weighting
    });
    const total = distances.reduce((s, d) => s + d, 0);
    if (total <= 0) {
      centroids.push(vectors[Math.floor(rand() * n)].slice());
      continue;
    }
    let threshold = rand() * total;
    let picked = 0;
    for (let i = 0; i < n; i += 1) {
      threshold -= distances[i];
      if (threshold <= 0) {
        picked = i;
        break;
      }
      picked = i;
    }
    centroids.push(vectors[picked].slice());
  }

  let assignments = new Array(n).fill(0);
  let iterations = 0;
  let converged = false;

  for (let iter = 0; iter < maxIterations; iter += 1) {
    iterations = iter + 1;
    assignments = vectors.map((v) => {
      let bestIdx = 0;
      let bestDist = Infinity;
      centroids.forEach((c, ci) => {
        const d = euclidean(v, c);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = ci;
        }
      });
      return bestIdx;
    });

    const next = centroids.map((c) => c.slice());
    const counts = new Array(clusters).fill(0);
    const sums = centroids.map(() => new Array(dim).fill(0));
    vectors.forEach((v, vi) => {
      const ci = assignments[vi];
      counts[ci] += 1;
      for (let d = 0; d < dim; d += 1) sums[ci][d] += v[d];
    });
    let shift = 0;
    for (let ci = 0; ci < clusters; ci += 1) {
      if (counts[ci] === 0) continue; // keep previous centroid
      for (let d = 0; d < dim; d += 1) next[ci][d] = sums[ci][d] / counts[ci];
      shift = Math.max(shift, euclidean(next[ci], centroids[ci]));
    }
    for (let ci = 0; ci < clusters; ci += 1) centroids[ci] = next[ci];
    if (shift < tolerance) {
      converged = true;
      break;
    }
  }

  return { centroids, assignments, iterations, converged };
}

/**
 * Interpret clusters from their (denormalized) centroids. Labels are
 * assigned by observed characteristics — highest average accuracy is the
 * strong cluster, lowest is the needs-practice cluster, and among the
 * middle clusters the one with the strongest positive trend is the
 * improving cluster. Deterministic tie-break by cluster index.
 */
function interpretClusters(centroidsDenormalized = []) {
  const items = centroidsDenormalized.map((c, index) => ({
    index,
    accuracy: Number(c.averageAccuracy) || 0,
    recentAccuracy: Number(c.recentAccuracy) || 0,
    trend: Number(c.improvementTrend) || 0,
    incorrectRatio: Number(c.incorrectRatio) || 0,
  }));

  const byAccuracyDesc = items.slice().sort((a, b) => b.accuracy - a.accuracy || a.index - b.index);
  const labels = new Array(items.length).fill(null);
  const descriptions = new Array(items.length).fill('');

  if (items.length === 1) {
    labels[0] = 'Moderate Performance';
    descriptions[0] = 'All learners with sufficient history currently fall into a single performance pattern.';
    return items.map((it) => ({ label: labels[it.index], description: descriptions[it.index] }));
  }

  const strongIdx = byAccuracyDesc[0].index;
  labels[strongIdx] = 'Consistently Strong Performance';
  descriptions[strongIdx] = `Highest average accuracy in the population (around ${Math.round(items[strongIdx].accuracy)}%) with recent accuracy around ${Math.round(items[strongIdx].recentAccuracy)}%.`;

  const lowestIdx = byAccuracyDesc[byAccuracyDesc.length - 1].index;
  if (lowestIdx !== strongIdx) {
    labels[lowestIdx] = 'Needs Additional Practice';
    descriptions[lowestIdx] = `Lowest average accuracy in the population (around ${Math.round(items[lowestIdx].accuracy)}%) — frequent incorrect answers suggest foundational concepts need reinforcement.`;
  }

  const middle = items.filter((it) => labels[it.index] === null);
  if (middle.length > 0) {
    const improving = middle.slice().sort((a, b) => b.trend - a.trend || a.index - b.index)[0];
    labels[improving.index] = 'Improving Performance';
    descriptions[improving.index] = `Scores are trending upward (recent improvement of about ${Math.round(improving.trend)} points between earlier and later attempts) from a moderate base.`;
    middle.forEach((it) => {
      if (labels[it.index] === null) {
        labels[it.index] = 'Moderate Performance';
        descriptions[it.index] = `Mixed results around ${Math.round(it.accuracy)}% average accuracy — some topics mastered, others still developing.`;
      }
    });
  }

  return items.map((it) => ({ label: labels[it.index], description: descriptions[it.index] }));
}

/** Index of the nearest centroid for a normalized vector (-1 if none). */
function assignToNearest(normalizedVector, centroids = []) {
  if (!centroids.length) return -1;
  let bestIdx = -1;
  let bestDist = Infinity;
  centroids.forEach((c, ci) => {
    const d = euclidean(normalizedVector, c);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = ci;
    }
  });
  return bestIdx;
}

/**
 * Build a full population model from entries [{ key, features }].
 * Returns null when the population is below the configured minimum —
 * callers must then use cold-start rule-based analysis and say so.
 */
function buildClusterModel(entries = [], { seed = 42, minLearners = 12 } = {}) {
  const usable = (entries || []).filter((e) => e && e.features);
  const k = suggestClusterCount(usable.length, minLearners);
  if (k === 0) return null;

  const stats = computeFeatureStats(usable.map((e) => e.features));
  const vectors = usable.map((e) => normalizeVector(e.features, stats));
  const { centroids, assignments, iterations, converged } = kMeans(vectors, k, { seed });

  const denormalized = centroids.map((c) => denormalizeVector(c, stats));
  const interpretations = interpretClusters(denormalized);
  const counts = new Array(centroids.length).fill(0);
  assignments.forEach((ci) => {
    counts[ci] += 1;
  });

  return {
    seed,
    populationSize: usable.length,
    featureNames: FEATURE_NAMES.slice(),
    featureStats: stats,
    iterations,
    converged,
    clusters: centroids.map((centroid, ci) => ({
      clusterId: `cluster-${ci}`,
      label: interpretations[ci].label,
      description: interpretations[ci].description,
      centroid, // normalized space (paired with featureStats for assignment)
      centroidSummary: denormalized[ci],
      learnerCount: counts[ci],
    })),
    assignmentsByKey: usable.reduce((acc, e, i) => {
      acc[e.key] = assignments[i];
      return acc;
    }, {}),
  };
}

module.exports = {
  FEATURE_NAMES,
  extractLearnerFeatures,
  computeFeatureStats,
  normalizeVector,
  denormalizeVector,
  suggestClusterCount,
  mulberry32,
  euclidean,
  kMeans,
  interpretClusters,
  assignToNearest,
  buildClusterModel,
};
