# AI_SETUP_GUIDE.md — ARETE AI provider configuration

## Current state of this workspace (verified 2026-12-16)

`backend/.env` configures **only** OpenRouter (`AI_PROVIDER=openrouter`,
`AI_MODEL=openrouter/free`, `AI_BASE_URL=https://openrouter.ai/api/v1`) with a
single `AI_API_KEY`. **No fallback provider is configured.** One live call
made during testing returned:

```
429 Rate limit exceeded: free-models-per-day ... X-RateLimit-Limit: 50, remaining 0
```

So right now, with this exact `.env`:

- The AI assistant, document Q&A and document quizzes return a clear
  `429` with `Retry-After` (no fake answers are fabricated or stored).
- Standalone topic quizzes fall back to the clearly labelled offline
  question bank (`LOCAL_FALLBACK`, badge shown in the UI).
- The circuit breaker opens for OpenRouter until the daily reset
  (~4.8 h at time of testing) and subsequent requests fail in ~1 ms
  **without any network call** — no retry storm.

**The code is fixed; the missing piece is a healthy provider key.** Pick any
one option below, restart the backend, and all AI features work.

## Option A — Add a free Gemini fallback (recommended, keeps OpenRouter primary)

Get a free key at https://aistudio.google.com/apikey, then add to `backend/.env`:

```ini
AI_FALLBACK_PROVIDER=gemini
GEMINI_API_KEY=<your-gemini-key>
# or equivalently: AI_FALLBACK_API_KEY=<your-gemini-key>
```

When OpenRouter returns 429 (or 401/402/404/5xx/timeout), requests
automatically fail over to Gemini. OpenRouter's breaker opens independently;
Gemini keeps working.

## Option B — Use Gemini as the primary provider

```ini
AI_PROVIDER=gemini
AI_API_KEY=<your-gemini-key>
AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
AI_MODEL=gemini-2.5-flash
```

## Option C2 — Groq (free, very fast) or Grok/xAI (paid)

```ini
# Groq — free tier, OpenAI-compatible (console.groq.com/keys):
AI_FALLBACK_PROVIDER=groq
GROQ_API_KEY=<your-groq-key>
# AI_FALLBACK_MODEL=llama-3.3-70b-versatile   (default; override if deprecated)

# Grok (xAI) — paid/prepaid credits (console.x.ai), OpenAI-compatible:
AI_FALLBACK_PROVIDER=grok
XAI_API_KEY=<your-xai-key>        # GROK_API_KEY also honoured
# AI_FALLBACK_MODEL=grok-4        # set to a slug your key can access
```

`grok` and `xai` are aliases for the same provider and are deduped in the
chain. All of `openrouter | openai | gemini | grok | xai | groq` can be used
as primary (`AI_PROVIDER=`) or fallback (`AI_FALLBACK_PROVIDER=`).

## Option C — Use OpenAI as primary or fallback

```ini
AI_PROVIDER=openai            # primary, or AI_FALLBACK_PROVIDER=openai
AI_API_KEY=<your-openai-key>  # or OPENAI_API_KEY=... / AI_FALLBACK_API_KEY=...
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
```

## Option D — Top up OpenRouter / wait for the daily reset

The free-models-per-day quota (50/day) resets daily. Adding credits
(https://openrouter.ai/settings/credits) unlocks 1000 free requests/day.
No code change needed.

## Option E — `AI_PROVIDER=auto`

With `AI_PROVIDER=auto`, every provider that has a usable key joins the
failover chain in order `openrouter → openai → gemini`. An explicit generic
`AI_BASE_URL` + `AI_MODEL` + `AI_API_KEY` is treated as the primary. A bare
generic `AI_API_KEY` (the documented first-run setup) is attached to the
OpenRouter preset instead of being silently ignored.

## How failover and the circuit breaker behave

- **Daily quota exhaustion** (429 mentioning free-models-per-day/quota):
  breaker opens until ~next UTC midnight (or the provider's
  `X-RateLimit-Reset`), minimum 30 min. No in-request retries.
- **Temporary rate limit**: short cooldown (default 60 s,
  `AI_RATE_LIMIT_COOLDOWN_MS`), `Retry-After` honoured; a `Retry-After`
  longer than 20 s fails over immediately instead of stalling/sleeping.
- **Auth (401/403), credits (402), unknown model (404)**: breaker opens
  immediately for 30 min; never retried on the same provider.
- **Timeouts/5xx/network**: bounded retries with exponential backoff+jitter.
- Breaker state is **per provider**: an exhausted OpenRouter never disables
  a healthy Gemini/OpenAI fallback. State is in-memory (restarts reset it;
  one probing call is made after restart).
- Every provider failure is classified (`rate_limit`, `invalid_api_key`,
  `insufficient_credits`, `unsupported_model`, `timeout`, `network_error`,
  `empty_response`, `invalid_response`, `provider_unavailable`,
  `not_configured`) and mapped to a safe client message — provider response
  bodies/keys/stack traces are never sent to the browser.

## All AI environment variables

See `backend/.env.example` for the annotated list. Summary:

| Variable | Meaning |
| --- | --- |
| `AI_PROVIDER` | `openrouter` \| `openai` \| `gemini` \| `auto` |
| `AI_API_KEY` | Primary provider key (backend-only, never exposed) |
| `AI_BASE_URL` | OpenAI-compatible base URL of the primary |
| `AI_MODEL` | Primary chat model |
| `AI_MODEL_FALLBACK` | Optional one-shot secondary model on the same provider |
| `AI_FALLBACK_PROVIDER` | Secondary provider name for failover |
| `AI_FALLBACK_MODEL` / `AI_FALLBACK_BASE_URL` / `AI_FALLBACK_API_KEY` | Secondary provider config |
| `OPENROUTER_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` / `GOOGLE_API_KEY` | Provider-specific keys (also honoured) |
| `AI_IMAGE_MODEL` | Image model for visual aids (paid on most providers; SVG diagram fallback is automatic) |
| `AI_MAX_TOKENS`, `AI_TEMPERATURE`, `AI_TIMEOUT_MS` | Generation tuning (timeout clamped 5–120 s) |
| `AI_RATE_LIMIT_COOLDOWN_MS`, `AI_DAILY_QUOTA_COOLDOWN_MS` | Circuit-breaker cooldown overrides |

Never commit real keys. `.env.example` contains placeholders only.
