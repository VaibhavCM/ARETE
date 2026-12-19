# QUIZ_GENERATION_GUIDE.md — dynamic generation, anti-repetition & fallback

## Why repeated generations used to return the same questions

Root causes found in this codebase:

1. **Single-knob prompts**: the same subject/topic/difficulty/count produced
   a near-identical prompt, so the model returned near-identical questions.
2. **Thin exclusion context**: only a few recent questions (truncated) were
   passed as “avoid” hints, with exact-match dedupe only.
3. **Exhausted-provider fallback**: with OpenRouter at its daily quota,
   every generation fell through to the small static local bank
   (e.g. 6 easy Python questions), so “Generate again” reshuffled the
   same handful.

All three are fixed below; generation is never cached across explicit
“generate” requests (only resuming/opening an existing quiz reuses it).

## Dynamic generation (AI path)

Every `POST /api/quizzes/generate` (and document equivalent) creates a
**new** quiz:

- A random variation seed plus the learner's recent-question exclusion
  list are embedded in the prompt; the model is instructed to vary
  sub-concepts, examples, scenarios and distractors, not rewordings.
- Difficulty is honoured structurally: easy = definitions/fundamentals,
  medium = application/comparison/multi-step, hard = analysis/scenario/
  critical thinking; `mixed` distributes per-question levels, each
  validated against the requested level.
- Output must be strict JSON matching the schema (question, 4 options for
  MCQ, correct answer ∈ options, explanation, topic/subtopic,
  difficulty, type, marks). Invalid/duplicate/unsupported questions fail
  validation in `parseQuizResponse` and trigger bounded regeneration
  (3 rounds) — malformed questions are never stored.
- Identical requests already in flight for the same user are rejected
  with `409` (double-click protection) — sequential identical requests
  are legitimate new generations and proceed.

## Question history & near-duplicate detection

- New collection `QuestionHistory`: one row per served question with
  `userId, quizId, fingerprint, questionText (normalized), topicName,
  subjectName, documentId, difficulty, createdAt`.
- On generation, `questionHistoryService.loadAvoidQuestions` loads the
  newest ≤80 questions for the exact scope (user+document, or
  user+subject), merged with legacy `Quiz` rows (deduped by fingerprint)
  so quizzes predating the collection still count.
- Up to 40 recent questions go into the AI prompt as exclusions.
- Validation compares normalized token sets (Jaccard + containment,
  threshold 0.8 in `utils/questionSimilarity`): exact repeats **and**
  paraphrases are rejected both within a quiz and against history.
  Changing only numbers/names is not required to differ — the check is
  on wording tokens.

## Local fallback (only when every AI provider is unavailable)

`backend/services/localQuizFallback.js` is used **only** for standalone
topic quizzes when all configured providers fail, and is always labelled:

- API: `usingDemo: true`, `generationSource: "LOCAL_FALLBACK"`, note text.
- UI: amber “Offline question bank” badge + explanatory note on the quiz
  preview card. It is never presented as AI-generated.
- Selection: curated verified bank (matched by topic keywords, topic
  weighted over subject) → **parametric questions** for Python/maths
  (seeded operands, answers computed exactly, e.g. new `a // b`, `len()`,
  slicing, derivative, mean problems every generation) → honest
  study-method stems for unmatched topics (assert nothing false about
  the topic; explanation says so). History is honoured at every tier:
  novel items first, repeats only if every novel source is exhausted.
- Document quizzes never use this fallback (they would not be about the
  document) — they fail cleanly with the mapped provider error.

Verified: two consecutive Python/easy/5 local generations with history
excluded share **zero** near-duplicate questions, and parametric answers
are arithmetically correct by construction (unit tests).

## Scoring, cutoff recommendations & certificates

- Scores are always computed server-side from stored correct answers
  (MCQ exact, numerical tolerance, fill-blank similarity, written/code
  via AI rubric with provisional→background resolution — never guessed).
- Below-cutoff handling uses the configured
  `RECOMMENDATION_CUTOFF_PERCENT` (default **60**, `backend/config/performanceConfig.js`),
  returned to the client as `recommendationCutoffPercent`/`belowCutoff`
  (no hardcoded 60 in the frontend). Below-cutoff learners get: mistake
  breakdown, weak concepts, personalized analysis with search-guide
  resources, real YouTube Data API v3 videos when `YOUTUBE_API_KEY` is
  set (otherwise honestly labelled YouTube search links — no invented
  video IDs), a study plan, and one-click fresh practice.
- Certificates are **separate** from the cutoff: strictly more than the
  configured pass percent (default/admin per-level, env
  `CERTIFICATE_PASS_PERCENT=80`) on the exact marks ratio, one per
  learner + normalized topic + difficulty (unique index), PDF + QR,
  email recorded honestly (`sent` only after the provider accepts;
  failures stay retryable, certificate retained).
- **Mixed difficulty** quizzes are fully submittable: attempts accept
  quiz-level `mixed`, and certificates are evaluated per
  (topic × question-difficulty) bucket so a mixed quiz can earn the
  easy/medium/hard certificate its questions actually reached.
