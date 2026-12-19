const mongoose = require('mongoose');

// Stored population K-Means model over anonymized per-learner performance
// feature vectors. Contains NO learner-identifying information — only
// cluster centroids, interpretations, population counts and the feature
// normalization statistics needed to assign a new learner's vector to the
// nearest cluster. One active document per model version (keyed by
// modelKey); recomputed lazily when stale, never on every submission.
const performanceClusterSchema = new mongoose.Schema(
  {
    modelKey: { type: String, required: true, unique: true, index: true },
    algorithm: { type: String, default: 'k-means' },
    version: { type: Number, default: 1 },
    seed: { type: Number, default: 42 },
    populationSize: { type: Number, default: 0 },
    featureNames: { type: [String], default: [] },
    featureStats: [
      {
        name: { type: String, default: '' },
        mean: { type: Number, default: 0 },
        stdDev: { type: Number, default: 1 },
        min: { type: Number, default: 0 },
        max: { type: Number, default: 0 },
        _id: false,
      },
    ],
    clusters: [
      {
        clusterId: { type: String, default: '' },
        label: { type: String, default: '' },
        description: { type: String, default: '' },
        centroid: { type: [Number], default: [] },
        learnerCount: { type: Number, default: 0 },
        _id: false,
      },
    ],
    iterations: { type: Number, default: 0 },
    converged: { type: Boolean, default: false },
    computedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PerformanceCluster', performanceClusterSchema);
