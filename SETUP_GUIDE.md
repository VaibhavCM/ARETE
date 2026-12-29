# SETUP_GUIDE.md

## 1. Prerequisites

- Node.js 18+ and npm (tested with npm 11).
- MongoDB (local `mongodb://localhost:27017` or a hosted URI).
- For AI features: an OpenAI-compatible API key (OpenRouter, Gemini, or OpenAI). Without it, standalone quizzes use a clearly labeled local fallback and document quizzes fail cleanly (no fabricated questions).
- Optional: SMTP credentials for certificate/password-reset email; YouTube Data API v3 key for real video recommendations.

## 2. Install

```bash
cd backend
npm install

cd ../frontend
npm install
```

## 3. Environment configuration

Copy the example and edit your real environment file (never commit it):

```bash
cd backend
cp .env.example .env      # Windows: copy .env.example .env
```

Key settings in `backend/.env`:

| Variable | Purpose | Default when unset |
| --- | --- | --- |
| `PORT` | Backend port | `5000` |
| `CLIENT_URL` | Frontend origin for CORS/reset links | `http://localhost:5173` |
| `MONGO_URI` | MongoDB connection string | `mongodb://localhost:27017/arete` |
| `JWT_SECRET`, `JWT_EXPIRE`, `JWT_COOKIE_EXPIRE` | Auth tokens | set strong values in production |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Backend-only AI provider | none (AI disabled / labeled fallback) |
| `AI_MODEL_FALLBACK` | Optional secondary model on 404/5xx/empty | disabled |
| `EMAIL_SERVICE` / `EMAIL_HOST`+`EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` | Nodemailer delivery | demo/log-only |
| `YOUTUBE_API_KEY` | Real YouTube recommendations | labeled search-suggestion links |
| `RECOMMENDATION_CUTOFF_PERCENT` | Below-cutoff remediation threshold | **60** |
| `CERTIFICATE_PASS_PERCENT` | Certificate eligibility (strictly greater) | **80** |
| `TOPIC_STRONG_PERCENT`, `TOPIC_MODERATE_PERCENT`, `MIN_EVIDENCE_QUESTIONS` | Topic classification | 80 / 60 / 3 |
| `CLUSTER_MIN_LEARNERS`, `CLUSTER_MIN_ATTEMPTS_PER_LEARNER`, `CLUSTER_MODEL_TTL_HOURS` | Recommendation clustering | 12 / 2 / 168 |
| `YOUTUBE_CACHE_TTL_MINUTES`, `YOUTUBE_MAX_RESULTS` | YouTube cache/results | 60 / 5 |

Notes:
- `RECOMMENDATION_CUTOFF_PERCENT` and `CERTIFICATE_PASS_PERCENT` are independent. Recommendations below 60 get personalized analysis/resources by default; certificates require a score of 80% or higher by default.
- Admin certificate settings (`easyPassPercent`, `mediumPassPercent`, `hardPassPercent`) override the env default per level; a score exactly at cutoff qualifies (>= 80%).
- Values are bounded and non-numeric values fall back to safe defaults.
- The real `.env` is never touched by setup scripts or reports; only `.env.example` documents the variables.

## 4. Run locally

```bash
# terminal 1
cd backend
npm run dev        # or: npm start

# terminal 2
cd frontend
npm run dev
```

Frontend dev server: `http://localhost:5173` (must match `CLIENT_URL`).

Optional seed scripts (existing project scripts):
```bash
cd backend
npm run seed            # base seed data
npm run seed:catalog    # predefined subjects/topics catalog
```
Use seeds only in a development database.

## 5. Verification

```bash
# backend (uses isolated arete_test DB; no real AI/email)
cd backend
npm test

# frontend production build
cd frontend
npm run build
```

Expected: backend `246 passed` across 2 suites; frontend build succeeds (a chunk-size advisory warning is expected). See `TESTING_REPORT.md`.

## 6. Feature quick-start

- **Normal quiz:** Quiz → choose subject/topics/difficulty → generate → answer → submit → result/analysis/certificate (if eligible).
- **Document learning:** Documents → upload PDF/DOCX/image → Process → generate quiz from extracted text, or use Ask AI about the document. A valid AI key is required for document quizzes; insufficient text yields a clear 422.
- **Performance separation:** Analytics → filter by "Quiz type" and view normal vs document cards; Dashboard shows both splits and a Type column in recent attempts.
- **Voice assistant:** Chat → use the mic (speech-to-text) and speaker (text-to-speech) controls; language follows the interface language. Unsupported browsers show an explicit message.
- **Certificates:** automatically issued on eligible final submission; download/share/verify and email status/retry are available in My Certificates. Admin can adjust per-level pass percents and issuer name.

## 7. Production notes

- Set strong `JWT_SECRET`, real `CLIENT_URL`, production `MONGO_URI`, real SMTP, and a configured AI provider.
- Serve the frontend `dist/` build behind a reverse proxy; keep `backend/.env` and all keys server-side only.
- The frontend bundle-size advisory can be addressed later with route-level code splitting; it is not a blocker.
- No deployment or paid-service changes are performed by this guide.
