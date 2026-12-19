// Non-destructive predefined-catalog sync.
//
// Upserts the starter catalog from config/predefinedCatalog.js into the
// configured MongoDB database (MONGO_URI, default mongodb://localhost:27017/arete).
// Existing subjects/topics with the same names are updated in place;
// admin-added subjects/topics and all learner data are preserved —
// nothing is deleted. Safe to run repeatedly.
//
//   npm run seed:catalog
const mongoose = require('mongoose');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const { syncPredefinedCatalog } = require('../config/predefinedCatalog');

const MONGODB_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/arete';

(async () => {
  try {
    await mongoose.connect(MONGODB_URI);
    const result = await syncPredefinedCatalog({ Subject, Topic });
    console.log(
      `Predefined catalog synced: ${result.subjects} categories/subjects, ${result.topics} topics (existing records updated, none deleted).`
    );
    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Catalog sync error:', error);
    process.exit(1);
  }
})();
