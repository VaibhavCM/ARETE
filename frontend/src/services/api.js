import axios from 'axios';
import i18n from '../i18n';

// Backend routes are mounted under /api. All call sites use paths like
// '/auth/me', so the base URL must include the /api prefix.
const RAW_API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');
const API_BASE_URL = RAW_API_BASE_URL.endsWith('/api') ? RAW_API_BASE_URL : `${RAW_API_BASE_URL}/api`;
// Origin without the /api suffix — for absolute asset URLs (profile photos
// are served from /uploads/avatars on the backend origin).
export const API_ORIGIN = API_BASE_URL.replace(/\/api$/, '');

// Default timeout for ordinary API/database calls. AI generation and
// submission override this per-request (they legitimately take longer
// because they wait on the external AI provider). Without ANY timeout
// (the previous behaviour) a stalled request hung the UI forever and
// surfaced only as a misleading "unable to connect" message.
const DEFAULT_TIMEOUT_MS = 30000;

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
  timeout: DEFAULT_TIMEOUT_MS,
});

// Request interceptor - attach token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('arete-auth-storage');
    if (token) {
      try {
        const parsed = JSON.parse(token);
        if (parsed.state && parsed.state.token) {
          config.headers.Authorization = `Bearer ${parsed.state.token}`;
        }
      } catch (e) {
        // ignore parse errors
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor - handle auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      // Token expired or invalid — only redirect when there actually is
      // a stored session (login/register failures also return 401 and
      // must show their own error, not bounce the page).
      const hadSession = Boolean(localStorage.getItem('arete-auth-storage'));
      localStorage.removeItem('arete-auth-storage');
      if (hadSession && !window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

/**
 * Classify an axios error into a safe, user-facing message.
 *
 * Crucially distinguishes a REAL network failure (no response received:
 * backend down, restarting, or client-side timeout) from a normal HTTP
 * error (400/401/404/429/500/502/504...) where the server DID respond
 * and its message should be shown instead of "unable to connect".
 *
 * @param {Error} error axios error
 * @param {object} [opts]
 * @param {string} [opts.networkMessage] message for genuine network failures
 * @param {string} [opts.fallback] message when the server sent no error text
 * @returns {string} user-facing message
 */
export function apiErrorMessage(error, opts = {}) {
  const fallback = opts.fallback || i18n.t('errors.somethingWentWrong');
  const networkMessage =
    opts.networkMessage ||
    i18n.t('errors.networkUnreachable');

  if (!error) return fallback;

  // Server responded with an HTTP status — show ITS message (400 validation,
  // 401 auth, 404 not found, 429 rate limit, 502/504 AI provider, 503 not
  // configured...). These are NOT connection failures.
  if (error.response) {
    return error.response.data?.error || fallback;
  }

  // No response at all: timeout vs unreachable. Distinguish them.
  if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message || '')) {
    return opts.timeoutMessage || i18n.t('errors.serverTimeout');
  }
  if (error.code === 'ERR_NETWORK' || error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED') {
    return networkMessage;
  }
  // Request was cancelled (component unmount / manual abort) — treat as
  // a transient failure rather than a scary disconnect.
  if (error.code === 'ERR_CANCELED' || error.name === 'CanceledError') {
    return fallback;
  }
  return networkMessage;
}

/**
 * Is this error a genuine "no response from server" failure (backend
 * unreachable / timed out), as opposed to an HTTP error the server sent?
 */
export function isNetworkError(error) {
  if (!error) return false;
  if (error.response) return false;
  return (
    error.code === 'ECONNABORTED' ||
    error.code === 'ERR_NETWORK' ||
    error.code === 'ENOTFOUND' ||
    error.code === 'ECONNREFUSED' ||
    /timeout/i.test(error.message || '') ||
    /network/i.test(error.message || '')
  );
}

/**
 * Quick backend reachability probe (GET /api/health). Returns true when
 * the backend responds (any HTTP response counts as "reachable" — the
 * health payload itself reports DB/AI detail). Never throws.
 */
export async function checkBackendHealth(timeoutMs = 5000) {
  try {
    const res = await api.get('/health', { timeout: timeoutMs });
    return res.status >= 200 && res.status < 500;
  } catch (_) {
    return false;
  }
}

// Per-call timeouts (ms) for the slow, AI-bound endpoints. Ordinary
// database/API calls keep the 30s default above.
export const API_TIMEOUTS = {
  generation: 240000, // AI quiz generation: regeneration rounds are bounded server-side
  submission: 240000, // AI written-answer evaluation can legitimately take a while
  ai: 120000, // chat, visual aids, learning resources, document analysis
};

export default api;
