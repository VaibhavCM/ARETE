// Persistent anti-repetition history for quiz generation.
//
// Every generated question is recorded here (normalized text + fingerprint,
// scoped by user and by document/topic). The next generation loads the
// recent history for that scope — merged with questions from recent Quiz
// records so legacy quizzes created before this collection existed still
// count — and passes them to the AI as exclusion context and to the local
// fallback's duplicate filter. Similarity is checked on normalized text
// (utils/questionSimilarity), so paraphrased repeats are caught, not just
// exact string matches.

const QuestionHistory = require('../models/QuestionHistory');
const Quiz = require('../models/Quiz');
const {
  normalizeQuestionText,
  questionFingerprint,
} = require('../utils/questionSimilarity');

const MAX_HISTORY_QUESTIONS = 80;

/**
 * Record the questions of a freshly generated quiz. Best-effort by design
 * at call sites that wrap this in try/catch — a history write failure must
 * never fail an otherwise valid generation (it is logged instead).
 */
async function recordQuestions({ userId, quiz, questions }) {
  const items = (questions || []).filter((q) => q && q.question);
  if (!userId || !quiz || items.length === 0) return 0;
  const topicName = (quiz.topicNames || [])[0] || '';
  const docs = items.map((q) => ({
    userId,
    quizId: quiz._id || null,
    questionText: normalizeQuestionText(q.question).slice(0, 500),
    fingerprint: questionFingerprint(q.question),
    topicName: String(q.topic || topicName || '').slice(0, 160),
    subjectName: String(quiz.subjectName || '').slice(0, 160),
    documentId: quiz.documentId || null,
    difficulty: ['easy', 'medium', 'hard', 'mixed'].includes(quiz.difficulty)
      ? quiz.difficulty
      : 'easy',
  }));
  await QuestionHistory.insertMany(docs);
  return docs.length;
}

/**
 * Load recent question texts to exclude from the next generation.
 * Scope: same user + same document (document quizzes) or same user +
 * subject (normal quizzes). Legacy Quiz rows are merged in (deduped by
 * fingerprint, most recent first) so history predating this collection
 * is honoured too.
 */
async function loadAvoidQuestions({ userId, documentId = null, subjectId = null, subjectName = '', limit = MAX_HISTORY_QUESTIONS }) {
  const texts = [];
  if (!userId) return texts;
  const seenFingerprints = new Set();
  const push = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return;
    const fingerprint = questionFingerprint(text);
    if (seenFingerprints.has(fingerprint)) return;
    seenFingerprints.add(fingerprint);
    texts.push(text.slice(0, 200));
  };

  const capped = Math.min(200, Math.max(1, Number(limit) || MAX_HISTORY_QUESTIONS));

  // Fetch history and legacy quiz questions in parallel (independent reads).
  const historyQuery = documentId
    ? { userId, documentId }
    : subjectName
      ? { userId, subjectName }
      : { userId };
  const quizQuery = documentId
    ? { userId, documentId }
    : subjectId
      ? { userId, subjectId }
      : { userId, subjectName };

  const [historyRows, recentQuizzes] = await Promise.all([
    QuestionHistory.find(historyQuery)
      .sort({ createdAt: -1 })
      .limit(capped)
      .select('questionText')
      .lean()
      .catch((err) => {
        console.warn('Could not load question history:', err.message);
        return [];
      }),
    Quiz.find(quizQuery)
      .sort({ createdAt: -1 })
      .limit(10)
      .select('questions.question')
      .lean()
      .catch((err) => {
        console.warn('Could not load recent quiz questions:', err.message);
        return [];
      }),
  ]);

  // 1) Dedicated history (newest first).
  for (const row of historyRows || []) {
    push(row.questionText);
    if (texts.length >= capped) break;
  }

  // 2) Legacy/recent Quiz records for the same scope (covers quizzes
  //    generated before QuestionHistory existed and any generation whose
  //    history write failed).
  for (const recent of recentQuizzes || []) {
    for (const item of recent.questions || []) {
      push(item && item.question);
      if (texts.length >= capped) break;
    }
    if (texts.length >= capped) break;
  }

  return texts;
}

module.exports = { recordQuestions, loadAvoidQuestions, MAX_HISTORY_QUESTIONS };
