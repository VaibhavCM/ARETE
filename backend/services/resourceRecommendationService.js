// Personalized learning-resource recommendations for weak/moderate topics.
//
// Honesty rules enforced here:
// - Every URL is a real, resolvable platform search page constructed from
//   the learner's exact topic/concepts (Wikipedia, MDN/Khan Academy, web
//   search for tutorials/practice). No specific article/page is invented.
// - verificationStatus is 'search-suggestion' for these: the resource is
//   a guided search, clearly labelled as such in the UI.
// - Difficulty is matched to the learner's evidence: weak topics get
//   beginner material first (never an advanced research paper), moderate
//   topics get intermediate material.
// - Persisted LearningResource rows are deduped per user+URL.

const LearningResource = require('../models/LearningResource');
const { normalizeTopic } = require('./certificateService');

const PROGRAMMING_HINTS = [
  'python', 'javascript', 'typescript', 'java', 'c++', 'c#', 'sql', 'react', 'node',
  'programming', 'coding', 'algorithm', 'data structure', 'web development', 'software',
  'machine learning', 'artificial intelligence', 'deep learning', 'html', 'css',
];

function isProgrammingTopic(topic, subject) {
  const haystack = `${topic} ${subject}`.toLowerCase();
  return PROGRAMMING_HINTS.some((h) => haystack.includes(h));
}

function isValidHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    return u.protocol === 'https:' && Boolean(u.hostname);
  } catch (e) {
    return false;
  }
}

function levelForClassification(classification) {
  if (classification === 'weak' || classification === 'insufficient-data') {
    return { label: 'Beginner', difficulty: 'easy', minutes: 20 };
  }
  if (classification === 'moderate') return { label: 'Intermediate', difficulty: 'medium', minutes: 30 };
  return { label: 'Advanced', difficulty: 'hard', minutes: 45 };
}

/**
 * Build search-guide resources for one topic. `concepts` are the actual
 * concepts the learner missed (subtopics / missingConcepts), so searches
 * target the gap, not just the broad topic.
 */
function buildSearchResources({ topic, subject = '', classification = 'weak', concepts = [], accuracy = null }) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) return [];
  const level = levelForClassification(classification);
  const conceptList = (concepts || []).map((c) => String(c || '').trim()).filter(Boolean);
  const focus = conceptList[0] || cleanTopic;
  const programming = isProgrammingTopic(cleanTopic, subject);

  const reason =
    accuracy !== null && accuracy !== undefined
      ? `You scored ${Math.round(Number(accuracy) || 0)}% on ${cleanTopic}${conceptList.length ? `, with misses around ${conceptList.slice(0, 2).join(', ')}` : ''} — start with ${level.label.toLowerCase()} material on exactly these ideas.`
      : `Based on your recent answers in ${cleanTopic}${conceptList.length ? ` (misses around ${conceptList.slice(0, 2).join(', ')})` : ''}, start with ${level.label.toLowerCase()} material on exactly these ideas.`;

  const resources = [
    {
      title: `${focus} — beginner-friendly overview`,
      description: `A structured overview of ${focus}${focus.toLowerCase() !== cleanTopic.toLowerCase() ? ` (part of ${cleanTopic})` : ''} written for learners at ${level.label.toLowerCase()} level.`,
      resourceType: 'search-guide',
      source: 'Wikipedia',
      topic: cleanTopic,
      difficulty: level.difficulty,
      difficultyLabel: level.label,
      url: `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(focus)}`,
      thumbnail: null,
      durationMinutes: level.minutes,
      verificationStatus: 'search-suggestion',
      reason,
    },
    programming
      ? {
          title: `${focus} — developer documentation & tutorials`,
          description: `Documentation and tutorials for ${focus} from Mozilla's developer references — concrete examples first, theory second.`,
          resourceType: 'documentation',
          source: 'MDN Web Docs',
          topic: cleanTopic,
          difficulty: level.difficulty,
          difficultyLabel: level.label,
          url: `https://developer.mozilla.org/en-US/search?q=${encodeURIComponent(focus)}`,
          thumbnail: null,
          durationMinutes: level.minutes + 10,
          verificationStatus: 'search-suggestion',
          reason,
        }
      : {
          title: `${focus} — lessons & exercises`,
          description: `Free lessons and exercises on ${focus} matched to ${level.label.toLowerCase()} learners.`,
          resourceType: 'search-guide',
          source: 'Khan Academy',
          topic: cleanTopic,
          difficulty: level.difficulty,
          difficultyLabel: level.label,
          url: `https://www.khanacademy.org/search?page_search_query=${encodeURIComponent(focus)}`,
          thumbnail: null,
          durationMinutes: level.minutes + 10,
          verificationStatus: 'search-suggestion',
          reason,
        },
    {
      title: `${cleanTopic} — worked examples & practice problems`,
      description: `Worked examples and practice problems for ${cleanTopic}, progressing from simple ${level.label.toLowerCase()} questions upwards.`,
      resourceType: 'exercise',
      source: 'Web search',
      topic: cleanTopic,
      difficulty: level.difficulty,
      difficultyLabel: level.label,
      url: `https://www.google.com/search?q=${encodeURIComponent(`${focus} worked examples practice problems ${level.label.toLowerCase()}`)}`,
      thumbnail: null,
      durationMinutes: level.minutes + 15,
      verificationStatus: 'search-suggestion',
      reason,
    },
  ];

  return resources.filter((r) => isValidHttpsUrl(r.url));
}

/** Ordered learning sequence for one weak/moderate topic. */
function learningSequenceForTopic({ topic, concepts = [], classification = 'weak' }) {
  const cleanTopic = String(topic || '').trim();
  const conceptList = (concepts || []).map((c) => String(c || '').trim()).filter(Boolean);
  const steps = [`Understand the basics of ${cleanTopic} with a ${levelForClassification(classification).label.toLowerCase()}-friendly overview`];
  if (conceptList[0]) steps.push(`Study "${conceptList[0]}" with a simple worked example`);
  if (conceptList[1]) steps.push(`Work through "${conceptList[1]}" step by step`);
  steps.push(`Solve guided practice problems on ${cleanTopic}`);
  steps.push(`Take a short follow-up practice quiz on ${cleanTopic} and review any mistakes`);
  return steps;
}

/**
 * Persist resources for a user (deduped by user+URL). `content` mirrors
 * the description because LearningResource.content is required for the
 * legacy AI-text resources sharing this collection.
 */
async function persistResources(userId, resources, { subjectId = null, topicId = null, sourceQuizAttemptId = null } = {}) {
  const saved = [];
  for (const r of resources || []) {
    if (!r || !isValidHttpsUrl(r.url)) continue;
    const existing = await LearningResource.findOne({ userId, url: r.url }).select('_id');
    if (existing) {
      saved.push(existing);
      continue;
    }
    const doc = await LearningResource.create({
      userId,
      subjectId: subjectId || null,
      topicId: topicId || null,
      topicName: r.topic || '',
      normalizedTopic: normalizeTopic(r.topic || ''),
      resourceType: r.resourceType || 'search-guide',
      title: r.title || 'Learning resource',
      description: r.description || '',
      content: r.description || r.title || '',
      source: r.source || '',
      url: r.url,
      thumbnail: r.thumbnail || '',
      durationMinutes: Number(r.durationMinutes) || 0,
      verificationStatus: r.verificationStatus || 'search-suggestion',
      difficulty: ['easy', 'medium', 'hard'].includes(r.difficulty) ? r.difficulty : 'easy',
      aiGenerated: false,
      sourceQuizAttemptId: sourceQuizAttemptId || null,
    });
    saved.push(doc);
  }
  return saved;
}

module.exports = {
  buildSearchResources,
  learningSequenceForTopic,
  persistResources,
  isValidHttpsUrl,
  isProgrammingTopic,
  levelForClassification,
};
