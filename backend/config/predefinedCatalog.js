// Predefined subject catalog: the starter categories/topics offered in
// the "Predefined Topic" quiz flow. This is DATA, not engine logic — the
// quiz generator works for any subject/topic (predefined or custom), and
// administrators can add/update categories and topics at runtime through
// the existing admin Subject/Topic CRUD without code changes.
// `syncPredefinedCatalog` upserts this starter catalog into MongoDB
// (used by scripts/seed.js for fresh installs and by
// scripts/seedPredefinedCatalog.js for non-destructive updates of an
// existing database — it never deletes admin-added subjects/topics).

const PREDEFINED_CATEGORIES = [
  {
    category: 'Computer Science',
    subjectName: 'Computer Science',
    description: 'Programming, computing systems, data, AI, and security',
    icon: '💻',
    color: '#8b5cf6',
    topics: [
      'Programming Fundamentals',
      'C Programming',
      'C++',
      'Java',
      'Python',
      'JavaScript',
      'Data Structures and Algorithms',
      'Operating Systems',
      'Database Management Systems',
      'Computer Networks',
      'Software Engineering',
      'Computer Architecture',
      'Web Development',
      'HTML and CSS',
      'React.js',
      'Node.js',
      'MongoDB',
      'Artificial Intelligence',
      'Machine Learning',
      'Deep Learning',
      'Cybersecurity',
      'Cloud Computing',
      'Data Science',
      'Computer Graphics',
    ],
  },
  {
    category: 'Science',
    subjectName: 'Science',
    description: 'Physics, chemistry, biology, and scientific inquiry',
    icon: '🔬',
    color: '#10b981',
    topics: [
      'Physics',
      'Chemistry',
      'Biology',
      'Environmental Science',
      'Biotechnology',
      'Astronomy',
      'Human Anatomy',
      'Scientific Discoveries',
      'Renewable Energy',
      'Basic Electronics',
    ],
  },
  {
    category: 'Mathematics',
    subjectName: 'Mathematics',
    description: 'Numbers, algebra, geometry, calculus, and mathematical reasoning',
    icon: '🔢',
    color: '#3b82f6',
    topics: [
      'Algebra',
      'Geometry',
      'Trigonometry',
      'Calculus',
      'Statistics',
      'Probability',
      'Number Systems',
      'Linear Algebra',
      'Discrete Mathematics',
      'Quantitative Aptitude',
    ],
  },
  {
    category: 'Business and Management',
    subjectName: 'Business and Management',
    description: 'Management, marketing, finance, and professional business skills',
    icon: '💼',
    color: '#f59e0b',
    topics: [
      'Business Management',
      'Marketing',
      'Digital Marketing',
      'Entrepreneurship',
      'Finance',
      'Accounting',
      'Human Resource Management',
      'Business Analytics',
      'Economics',
      'Project Management',
    ],
  },
  {
    category: 'Language and Communication',
    subjectName: 'Language and Communication',
    description: 'Language, writing, and communication skills',
    icon: '🗣️',
    color: '#ec4899',
    topics: [
      'English Grammar',
      'Vocabulary',
      'Reading Comprehension',
      'Communication Skills',
      'Public Speaking',
      'Business Communication',
      'Technical Writing',
      'Creative Writing',
    ],
  },
  {
    category: 'General Knowledge',
    subjectName: 'General Knowledge',
    description: 'History, geography, civics, current affairs, and general awareness',
    icon: '🌍',
    color: '#06b6d4',
    topics: [
      'Indian History',
      'World History',
      'Geography',
      'Indian Constitution',
      'Current Affairs',
      'General Science',
      'Sports',
      'Technology Awareness',
      'International Organizations',
    ],
  },
  {
    category: 'Personal Development',
    subjectName: 'Personal Development',
    description: 'Productivity, leadership, and essential life skills',
    icon: '🌱',
    color: '#22c55e',
    topics: [
      'Time Management',
      'Leadership',
      'Problem Solving',
      'Critical Thinking',
      'Decision Making',
      'Emotional Intelligence',
      'Teamwork',
      'Productivity',
    ],
  },
  {
    category: 'Other Topics',
    subjectName: 'Other Topics',
    description: 'Any educational topic not listed above — use Create Quiz with Custom Topic',
    icon: '🧭',
    color: '#6366f1',
    topics: [
      {
        name: 'Custom Topic',
        description:
          'Enter any valid educational topic of your choice in Create Quiz with Custom Topic; AI generates a fresh quiz on your exact topic.',
      },
    ],
  },
];

function topicEntries(category) {
  return category.topics.map((t, index) => {
    const entry = typeof t === 'string' ? { name: t } : t;
    return {
      name: entry.name,
      description: entry.description || `${entry.name}: key concepts, terminology, and applications.`,
      order: index + 1,
    };
  });
}

/**
 * Upsert the starter catalog into MongoDB. Existing documents with the
 * same subject/topic name are updated in place; nothing is deleted, so
 * admin-added subjects/topics and learner history are preserved.
 * Returns { subjects, topics, subjectIdsByName }.
 */
async function syncPredefinedCatalog({ Subject, Topic }) {
  const subjectIdsByName = {};
  let topicCount = 0;

  for (let i = 0; i < PREDEFINED_CATEGORIES.length; i += 1) {
    const cat = PREDEFINED_CATEGORIES[i];
    let subject = await Subject.findOne({ name: cat.subjectName });
    if (subject) {
      subject.description = cat.description;
      subject.category = cat.category;
      subject.icon = cat.icon;
      subject.color = cat.color;
      subject.order = i + 1;
      subject.status = 'active';
      await subject.save();
    } else {
      subject = await Subject.create({
        name: cat.subjectName,
        description: cat.description,
        category: cat.category,
        icon: cat.icon,
        color: cat.color,
        order: i + 1,
        status: 'active',
      });
    }
    subjectIdsByName[cat.subjectName] = subject._id;

    for (const topic of topicEntries(cat)) {
      const existing = await Topic.findOne({ subjectId: subject._id, name: topic.name });
      if (existing) {
        existing.description = topic.description;
        existing.order = topic.order;
        existing.status = 'active';
        await existing.save();
      } else {
        await Topic.create({
          subjectId: subject._id,
          name: topic.name,
          description: topic.description,
          order: topic.order,
          status: 'active',
        });
      }
      topicCount += 1;
    }
  }

  return { subjects: PREDEFINED_CATEGORIES.length, topics: topicCount, subjectIdsByName };
}

module.exports = {
  PREDEFINED_CATEGORIES,
  topicEntries,
  syncPredefinedCatalog,
};
