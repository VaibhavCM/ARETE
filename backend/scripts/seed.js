const mongoose = require('mongoose');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const User = require('../models/User');
const { PREDEFINED_CATEGORIES, topicEntries } = require('../config/predefinedCatalog');

const MONGODB_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/arete';

// Starter catalog lives in config/predefinedCatalog.js (data only — the
// quiz engine accepts any predefined or custom topic). This seed is the
// fresh-install path: it clears subjects/topics, then inserts the full
// predefined catalog. For an existing database that must keep admin
// additions and learner history, use scripts/seedPredefinedCatalog.js
// (non-destructive upsert) instead.
const seed = async () => {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('Connected to MongoDB');

    await Subject.deleteMany({});
    await Topic.deleteMany({});
    console.log('Cleared existing subjects and topics');

    for (let i = 0; i < PREDEFINED_CATEGORIES.length; i += 1) {
      const cat = PREDEFINED_CATEGORIES[i];
      const subject = await Subject.create({
        name: cat.subjectName,
        description: cat.description,
        category: cat.category,
        icon: cat.icon,
        color: cat.color,
        order: i + 1,
        status: 'active',
      });
      const topics = topicEntries(cat).map((t) => ({ ...t, subjectId: subject._id, status: 'active' }));
      await Topic.insertMany(topics);
      console.log(`Inserted ${topics.length} topics for ${subject.name} (${cat.category})`);
    }

    // Create default admin user if not exists
    const adminExists = await User.findOne({ email: 'admin@arete.edu' });
    if (!adminExists) {
      await User.create({
        name: 'Administrator',
        email: 'admin@arete.edu',
        password: 'admin123',
        role: 'admin',
      });
      console.log('Created default admin user: admin@arete.edu / admin123');
    }

    console.log('Seed completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Seed error:', error);
    process.exit(1);
  }
};

seed();
