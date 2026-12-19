const mongoose = require('mongoose');

const connectDB = async () => {
  // Connection lifecycle logging: a dropped MongoDB must be visible in
  // logs (and is auto-reconnected by the driver) instead of surfacing
  // only as mysterious request failures. Registered once.
  if (!connectDB._listenersRegistered) {
    connectDB._listenersRegistered = true;
    mongoose.connection.on('disconnected', () => {
      console.warn('MongoDB disconnected — driver will attempt reconnection');
    });
    mongoose.connection.on('reconnected', () => {
      console.log('MongoDB reconnected');
    });
    mongoose.connection.on('error', (err) => {
      console.error(`MongoDB connection error: ${err.message}`);
    });
  }

  try {
    const conn = await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
    // Drop indexes that no longer exist in the schemas (e.g. the old
    // LearningProgress unique index on DB ids, replaced by a name-based
    // index so custom topics can be tracked). Non-fatal if it cannot run.
    try {
      const LearningProgress = require('../models/LearningProgress');
      await LearningProgress.syncIndexes();
    } catch (indexError) {
      console.warn(`LearningProgress index sync skipped: ${indexError.message}`);
    }
    try {
      // Legacy builds left UNIQUE indexes on documents.storageKey and
      // documents.filename. The current schema has neither field/index:
      // every document lacks storageKey, so the stale unique index made
      // the SECOND upload fail with a misleading 409 ("Duplicate field
      // value entered for storageKey"). syncIndexes drops any index not
      // in the schema, fixing existing databases on boot.
      const Document = require('../models/Document');
      await Document.syncIndexes();
    } catch (indexError) {
      console.warn(`Document index sync skipped: ${indexError.message}`);
    }
    try {
      // Quiz retakes are allowed, so the legacy UNIQUE {userId, quizId}
      // index must become a normal index. Dropping/rebuilding an INDEX
      // never removes any quiz attempt history.
      const QuizAttempt = require('../models/QuizAttempt');
      await QuizAttempt.syncIndexes();
    } catch (indexError) {
      console.warn(`QuizAttempt index sync skipped: ${indexError.message}`);
    }
    try {
      // Certificate identity is learner + topic + difficulty. The service
      // migration backfills only the new topicId field where unambiguous,
      // checks for legacy duplicates BEFORE creating unique indexes, and
      // never deletes or rewrites existing certificate records.
      const certificateService = require('../services/certificateService');
      await certificateService.ensureCertificateIndexes();
    } catch (indexError) {
      console.warn(`Certificate index sync skipped: ${indexError.message}`);
    }
    return conn;
  } catch (error) {
    console.error(`MongoDB Connection Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
