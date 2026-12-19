# ARETE — Root Cause Audit

## 1. OpenRouter 429 Error (AI Assistant / Document Q&A / Quiz Generation)

**Root Cause:** The configured provider `openrouter/free` has exhausted its free daily quota (50 requests/day, 0 remaining). Every AI call hits `429 free-models-per-day`, the circuit breaker opens, and all AI-dependent features fail.

**Files involved:**
- `backend/services/providerManager.js` — Circuit breaker opens for `rate_limit` with 60s base cooldown, but OpenRouter's `X-RateLimit-Reset` header can extend this much longer
- `backend/services/aiService.js` — `dailyQuotaExhausted` detection exists but provider failover only works if a secondary provider is configured
- `backend/utils/aiErrors.js` — `rate_limit` maps to 429 with actionable message (already patched)
- `backend/middleware/error.js` — 429 responses include `retryAfterSeconds` + `Retry-After` header (already patched)

**Current behavior:**
- All AI features depend on the single exhausted OpenRouter provider
- No automatic failover to an alternative provider unless `SECONDARY_AI_PROVIDER` is configured
- Daily quota exhaustion causes 3 wasted retries before fast-fail

**Required fix:**
- Multi-provider architecture with `AI_FALLBACK_PROVIDER` / `AI_FALLBACK_MODEL` / `AI_FALLBACK_API_KEY` / `AI_FALLBACK_BASE_URL` env vars
- Circuit breaker that distinguishes daily quota exhaustion (long cooldown) from temporary rate limits (short cooldown + backoff)
- Automatic failover to healthy secondary provider when primary is rate-limited

---

## 2. Quiz Question Repetition

**Root Cause:** The `avoidQuestions` anti-repetition mechanism only passes the last 10 questions (truncated to 120 chars each) from recent quizzes for the same subject. There is no:
- Question fingerprinting with semantic similarity
- Per-document question history for document quizzes
- Persistent question history across quiz generations
- Similarity threshold for detecting near-duplicates

**Files involved:**
- `backend/services/aiService.js` — `generateQuiz()` accepts `avoidQuestions` but only uses exact match
- `backend/controllers/quizController.js` — Loads only 3 recent quizzes, 10 questions each
- `backend/models/Quiz.js` — No question history tracking

**Required fix:**
- Add question history collection tracking (user + topic + document + question fingerprint)
- Normalize question text for comparison (lowercase, trim, collapse whitespace)
- Implement similarity threshold (e.g., Jaccard or Levenshtein-based) for near-duplicate detection
- Pass exclusion context to AI prompts with fingerprints
- Track per-document question history separately from per-topic history

---

## 3. Document Processing & "Learn from my PDF"

**Current state:**
- PDF/DOCX/image upload works
- Text extraction works (pdf-parse, mammoth, Tesseract OCR)
- AI summary/topics/concepts generation works
- Document Q&A works via `askDocument` with RAG-style chunk retrieval
- Document quiz generation works (grounded in extracted text)

**Gaps:**
- Processing statuses limited to pending/processing/completed/failed (no granular "extracted" / "analyzed" / "ready" states)
- Document quiz generation doesn't track per-document question history for variation
- Large document chunking works but could be improved with better relevance scoring

**Required fix:**
- Add granular processing statuses
- Ensure document quiz variation tracks previous questions per document
- Document Q&A already works but needs provider failover (Part 1)

---

## 4. Performance Tracking

**Current state:** Normal vs document performance already separated via `sourceType` field on `QuizAttempt`. Dashboard shows separate cards. Analytics shows separate normal/document cards.

**Status:** ✅ Already implemented correctly.

---

## 5. Voice Assistance

**Current state:** `frontend/src/pages/student/Chat.jsx` already has:
- Voice input via Web Speech API (`SpeechRecognition`)
- Voice output via `speechSynthesis`
- Language selection
- Unsupported-browser fallback

**Status:** ✅ Already implemented. Needs provider failover (Part 1) to work when AI is unavailable.

---

## 6. Recommendations, Certificates, Emails

**Current state:** All implemented with:
- Weak-topic recommendations
- YouTube video recommendations (API v3 + search-suggestion fallback)
- Certificate PDF generation with QR code
- Automatic email at issuance + manual retry
- Duplicate prevention (unique compound index)

**Status:** ✅ Already implemented correctly.

---

## 7. Summary of Required Code Changes

| Component | Change |
|-----------|--------|
| `backend/services/providerManager.js` | Multi-provider support, smarter circuit breaker, daily quota vs temporary rate limit distinction |
| `backend/services/aiService.js` | Quiz variation improvements, question fingerprinting |
| `backend/controllers/quizController.js` | Question history tracking, per-document anti-repetition |
| `backend/models/` | Question history model (new) |
| `backend/utils/aiErrors.js` | Already patched |
| `backend/middleware/error.js` | Already patched |
| `backend/.env.example` | Document new env vars |
| Frontend | Minor UI improvements for quiz variation feedback |
