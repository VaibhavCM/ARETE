const { body, param } = require('express-validator');

const registerValidation = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ max: 50 })
    .withMessage('Name cannot be more than 50 characters'),
  body('email')
    .isEmail()
    .withMessage('Please enter a valid email')
    .normalizeEmail(),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters'),
];

const loginValidation = [
  body('email')
    .isEmail()
    .withMessage('Please enter a valid email')
    .normalizeEmail(),
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
];

const forgotPasswordValidation = [
  body('email')
    .isEmail()
    .withMessage('Please enter a valid email')
    .normalizeEmail(),
];

// Accepts either the OTP-verified reset authorization token
// (resetAuthToken, preferred) or a legacy emailed reset link token
// (resetToken). At least one is enforced in the controller.
const resetPasswordValidation = [
  body('resetAuthToken')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Reset authorization token is required'),
  body('resetToken')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Reset token is required'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters'),
];

const updatePasswordValidation = [
  body('currentPassword')
    .notEmpty()
    .withMessage('Current password is required'),
  body('newPassword')
    .isLength({ min: 6 })
    .withMessage('New password must be at least 6 characters'),
];

// Languages the quiz generator can be asked to write questions in
// (ISO codes; the AI service maps them to display names for the prompt).
// Includes the Indian languages Kannada (kn) and Malayalam (ml) alongside
// the previously supported set.
const QUIZ_LANGUAGES = [
  'en', 'hi', 'kn', 'ml', 'ta', 'te', 'bn', 'mr', 'gu', 'pa', 'ur',
  'es', 'fr', 'de', 'pt', 'it', 'ru', 'tr', 'ja', 'ko', 'zh', 'id', 'vi', 'th', 'he', 'fa', 'ar',
];

// Resolve the AI content language from candidate values (explicit request
// value first, then the learner's stored preference). Anything outside the
// allow-list falls through to English — never an arbitrary string in a prompt.
function resolveContentLanguage(...candidates) {
  for (const candidate of candidates) {
    const code = String(candidate || '').trim().toLowerCase();
    if (QUIZ_LANGUAGES.includes(code)) return code;
  }
  return 'en';
}

// Learner-facing difficulty labels (Beginner / Intermediate / Advanced)
// map onto the stored engine levels (easy / medium / hard) so existing
// progress, certificate identity, and stored quizzes stay compatible.
const DIFFICULTY_ALIASES = {
  beginner: 'easy',
  easy: 'easy',
  intermediate: 'medium',
  medium: 'medium',
  advanced: 'hard',
  hard: 'hard',
};

function normalizeDifficulty(value) {
  return DIFFICULTY_ALIASES[String(value || '').trim().toLowerCase()] || null;
}

const generateQuizValidation = [
  // Either an existing subject (subjectId) or a typed custom subject
  // (subjectName) is accepted; presence of one is enforced in the controller.
  body('subjectId')
    .optional()
    .custom((value) => value === '' || /^[0-9a-fA-F]{24}$/.test(String(value)))
    .withMessage('Invalid subject ID'),
  body('subjectName')
    .optional()
    .trim()
    .isLength({ min: 2, max: 80 })
    .withMessage('Subject name must be between 2 and 80 characters'),
  // Difficulty is normalized (trim + lowercase + label alias) BEFORE the
  // whitelist so "Easy", "EASY", "Beginner" and "beginner" are the same
  // level everywhere downstream (generation, attempts, certificate
  // identity). Stored level remains easy/medium/hard.
  body('difficulty')
    .optional()
    .customSanitizer((value) => normalizeDifficulty(value) || String(value || '').trim().toLowerCase())
    .isIn(['easy', 'medium', 'hard'])
    .withMessage('Invalid difficulty level'),
  body('language')
    .optional()
    .toLowerCase()
    .isIn(QUIZ_LANGUAGES)
    .withMessage('Invalid language'),
  body('numberOfQuestions')
    .optional()
    .isInt({ min: 1, max: 50 })
    .withMessage('Number of questions must be between 1 and 50'),
  body('customTopics')
    .optional()
    .isArray({ max: 10 })
    .withMessage('You can add up to 10 custom topics'),
  // Length is capped here; empty/whitespace entries are dropped and
  // duplicates removed (case-insensitive) in the controller.
  body('customTopics.*')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 80 })
    .withMessage('Each custom topic must be 80 characters or fewer'),
  // Single-topic shorthand used by the "Create Quiz with Custom Topic"
  // form; merged into customTopics by the controller.
  body('customTopic')
    .optional()
    .trim()
    .isLength({ max: 80 })
    .withMessage('Custom topic must be 80 characters or fewer'),
  // Optional short description / learning objectives for a custom topic.
  // Sent to the AI as topic context (and stored on the quiz) — it resolves
  // ambiguity and scope without replacing the learner's exact topic.
  body('topicDescription')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Topic description must be 500 characters or fewer'),
  body('additionalInstructions')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Additional instructions must be 500 characters or fewer'),
  body('quizType')
    .optional()
    .isIn(['practice', 'level-completion'])
    .withMessage('Invalid quiz type'),
  body('questionTypePreference')
    .optional()
    .isIn(['mixed', 'mcq-only', 'true-false', 'written-only', 'numerical', 'programming'])
    .withMessage('Invalid question type preference'),
];

module.exports = {
  QUIZ_LANGUAGES,
  resolveContentLanguage,
  DIFFICULTY_ALIASES,
  normalizeDifficulty,
  registerValidation,
  loginValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  updatePasswordValidation,
  generateQuizValidation,
};
