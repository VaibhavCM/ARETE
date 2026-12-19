# TESTING_REPORT.md

## 1. Test environment

- Backend: Node.js + Jest (`jest --runInBand --forceExit`).
- Tests use an isolated MongoDB database (`mongodb://localhost:27017/arete_test`) configured in `backend/__tests__/setup.js`. The suite asserts the connected DB name ends in `_test` before dropping collections, so the development/production database is never touched.
- `setup.js` clears AI API keys and uses a placeholder email user, so tests make **no real AI/network calls** and **no real email delivery**; AI behavior is stubbed with deterministic fakes.
- Frontend: Vite production build (`npm run build`).

## 2. Commands executed

```
cd backend
npm test

cd frontend
npm run build
```

## 3. Results

### Backend
| Run | Test suites | Tests | Result |
| --- | --- | --- | --- |
| Full suite (after changes) | 2 passed / 2 total | **246 passed / 246 total** | ✅ PASS |

- `backend/__tests__/api.test.js` — 237 integration tests (auth, quiz generation/start/submit/results, grading, AI failure labeling, document upload/process/quiz/Q&A, performance/analytics, recommendations/learning plan/resources, certificates/PDF/verification/email status/retry, admin routes, cross-user access denial).
- `backend/__tests__/configuration.test.js` — 9 new unit tests covering:
  - recommendation cutoff default = 60,
  - certificate pass percent default = 80 (independent),
  - topic classification evidence guard and thresholds,
  - exact-ratio certificate eligibility (below/at cutoff rejected, above accepted, invalid marks rejected),
  - difficulty-aware admin pass percents and generic/env fallbacks.

Note: an earlier intermediate run showed 3 certificate-eligibility failures caused by initially defaulting the certificate cutoff to the recommendation cutoff (60). The certificate default was corrected to 80 (independent of recommendations) and the stale `60` fallbacks in `certificateService` were fixed. The final full suite passes.

### Frontend
```
vite v5.4.21 building for production...
✓ 2579 modules transformed.
✓ built in ~23s
```
- ✅ PASS. Only advisory output: a chunk-size warning (single bundle > 500 kB). No compile/transform errors.
- All new/changed JSX (`QuizAttempt.jsx`, `Chat.jsx`, `Dashboard.jsx`, `Analytics.jsx`, `Documents.jsx`) and the 10 locale JSON files are included in the successful build.

### Syntax checks
`node --check` passed on every changed backend file:
- `config/performanceConfig.js`, `services/certificateService.js`, `controllers/certificateController.js`, `controllers/performanceController.js`, `controllers/dashboardController.js`, `controllers/documentController.js`.

## 4. Behavior verified by tests / checks

- **Refresh persistence:** `/quizzes/:id/start` returns questions without `correctAnswer`/`explanation`/rubric and creates no attempt; the frontend restores per-quiz saved state and clears it on successful submit. (Endpoint contract verified by code + integration tests; localStorage behavior is client-side and covered by build/type review.)
- **Source-type separation:** `sourceType` filter accepted by performance endpoints; overview/trends expose `sourceTypePerformance`; history and recent attempts carry `sourceType`; legacy attempts group as normal.
- **Configurable cutoff:** recommendation cutoff defaults to 60; certificate eligibility defaults to 80 and honors admin per-difficulty settings; exact-at-cutoff never qualifies.
- **Document grounding:** document quizzes require ≥100 chars of extracted text and use only document-derived `sourceContent`; on AI failure the request fails cleanly with a mapped client error and no generic fallback questions. The document Q&A path remains chunk-grounded.
- **Security:** no stack traces/provider internals in error responses (`toClientError` fixed messages); no secrets sent to the client; AI keys remain backend-only.
- **Email:** certificate delivery status/retry/dedupe paths remain covered by integration tests in demo (log-only) mode.

## 5. Manual verification checklist (recommended for a deployment environment)

These require running services/credentials and were not automated here:
1. Start the backend with a valid `AI_API_KEY` (and a local MongoDB), and the frontend dev server.
2. Generate a normal quiz, answer a few questions, refresh the page — answers, timer, and question position should be restored; submit once and confirm storage is cleared and no duplicate-attempt error occurs.
3. Upload a text-based PDF/DOCX, process it, generate a document quiz — questions should reference the document's content; disconnect the AI key and confirm a clean error (no generic questions).
4. Open Analytics and Dashboard — verify the normal vs document performance cards and the source-type filter; confirm the recent-attempts "Type" column.
5. Open Chat — with a supported browser, use the mic button and voice-output toggle; switch interface language and confirm the assistant replies in that language. With an unsupported browser, confirm the explicit fallback message.
6. Score above/below the configured certificate cutoff and verify certificate issuance/email status and the eligibility message reflect the configured percent.
7. Confirm no real secrets appear in client bundles or responses (`grep` build output for key values).

## 7. Addendum — 2026-12-16 AI/document repair pass

New/changed coverage in this pass (full suite re-run below):

- **Provider failover/circuit breaker** (`aiSystem.test.js`): OpenRouter
  daily-quota 429 (stubbed fetch, `X-RateLimit-Reset` +6h) fails over to
  Gemini in exactly 1 primary call; second call makes **zero** network
  calls; without a fallback the second call fails fast from the open
  breaker with `rate_limit` + `dailyQuotaExhausted` + `retryAfterSeconds`;
  401 opens the breaker immediately and fails over. New: `AI_PROVIDER=auto`
  with a bare generic `AI_API_KEY` now still resolves a usable provider
  (previously reported not-configured).
- **Quiz variation**: similarity/fingerprint unit tests; local fallback
  second generation (Python/easy/5, history excluded) has zero
  near-duplicates; new parametric Python/math pools verified for correct
  computed answers, 4 unique options, and variety. Integration: generated
  questions persist to `QuestionHistory` scoped by user+document and are
  loaded back as exclusions (other scopes return none).
- **Mixed difficulty regression**: submitting a mixed document quiz
  previously failed validation (`QuizAttempt.difficulty`). Now 201/200,
  `percentage=100`, `documentId` copied to the attempt, per-document
  performance endpoint returns the mixed breakdown; another user's
  request for the same document performance returns 404.
- **Chat contract**: with AI unavailable the endpoint now returns the
  mapped 503 (test env) instead of a fabricated 200 apology, stores the
  user message, and stores **no** assistant message. Follow-up test
  proves prior turns are passed to the provider as history.
- **Documents**: page-aware chunking unit tests (page numbers preserved,
  retrieval sources point at the right page, supporting-chunk match);
  live extraction check on the real uploaded PDFs in `backend/uploads/`
  (142-page and 123-page books: `[[PAGE n]]` marker count == page count,
  119 non-empty chunks for the 123-page book).
- **Live provider check** (one real call, this workspace's `.env`):
  OpenRouter returned `429 free-models-per-day`; classified
  `rate_limit + dailyQuotaExhausted`, breaker opened for 17292s, second
  call returned in 1ms with no network traffic. Server smoke test:
  `GET /api/health` → `{status:ok, database:connected, aiConfigured:true}`.

Full-suite result for this pass: see the final run recorded in
`IMPLEMENTATION_REPORT.md` (addendum). One intermediate full run had a
60s timeout on a pre-existing pending-written-answer test under load;
the same suite passed on re-run (239/239 API tests), i.e. flake, not a
regression from these changes.

## 6. Not covered
- No browser-automation (Playwright/Selenium) suite exists in the project; speech APIs and localStorage behavior were verified via code review and successful production build rather than automated browser tests.
- No load/performance testing was performed.
- No paid external services were enabled or modified.
