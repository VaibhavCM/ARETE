// Shared AI-provider error taxonomy.
//
// aiService tags every provider failure with an `aiCategory` (see
// classifyProviderStatus). Controllers translate that category into a
// safe, meaningful HTTP error via toClientError() — fixed message strings
// only, never provider response bodies, API keys, or stack traces.

function classifyProviderStatus(status) {
  if (status === 401 || status === 403) return 'invalid_api_key';
  if (status === 402) return 'insufficient_credits';
  if (status === 404) return 'unsupported_model';
  if (status === 429) return 'rate_limit';
  if (status === 408) return 'timeout';
  if (status >= 500) return 'provider_unavailable';
  return 'invalid_request';
}

const NON_RETRYABLE_CATEGORIES = new Set([
  'invalid_api_key',
  'unsupported_model',
  'insufficient_credits',
]);

function makeAiError(message, category, providerStatus, retryAfterSeconds) {
  const err = new Error(message);
  err.aiCategory = category;
  if (providerStatus !== undefined) err.providerStatus = providerStatus;
  if (retryAfterSeconds !== undefined) err.retryAfterSeconds = retryAfterSeconds;
  return err;
}

// Strip anything that looks like a credential from provider text before
// it is logged or embedded in an error message.
function sanitizeProviderText(text, apiKey) {
  let out = String(text || '');
  if (apiKey) out = out.split(String(apiKey)).join('[redacted]');
  return out.slice(0, 300);
}

const CLIENT_MESSAGES = {
  not_configured: {
    statusCode: 503,
    message: 'AI provider is not configured on this server. Please ask the administrator to set AI_API_KEY.',
  },
  invalid_api_key: {
    statusCode: 502,
    message: 'AI provider rejected the configured API key. Please check the AI_API_KEY setting on the server.',
  },
  unsupported_model: {
    statusCode: 502,
    message: 'The configured AI model is not available from the provider. Please check the AI_MODEL setting on the server.',
  },
  insufficient_credits: {
    statusCode: 502,
    message: 'AI provider reports insufficient credits for this API key. Please top up the account or choose a free model.',
  },
  rate_limit: {
    statusCode: 429,
    message: 'AI provider rate limit reached. Please wait a minute and try again. If you are using a free-tier model, your daily quota may be exhausted — wait for the quota reset or switch to a different AI model/key in backend .env (AI_MODEL / AI_API_KEY).',
  },
  timeout: {
    statusCode: 504,
    message: 'AI provider timed out. Please try again in a moment.',
  },
  network_error: {
    statusCode: 502,
    message: 'Could not reach the AI provider. Please try again in a moment.',
  },
  empty_response: {
    statusCode: 502,
    message: 'AI provider returned an empty response. Please try again.',
  },
  invalid_response: {
    statusCode: 502,
    message: 'AI provider returned an invalid response. Please try again.',
  },
  provider_unavailable: {
    statusCode: 502,
    message: 'AI provider is temporarily unavailable. Please try again in a moment.',
  },
  invalid_request: {
    statusCode: 502,
    message: 'AI provider rejected the generation request. Please try again.',
  },
  unsuitable_topic: {
    statusCode: 400,
    message: 'This topic does not look suitable for an educational quiz, or it cannot be answered reliably. Please rephrase the topic or add a short description / learning objectives and try again.',
  },
};

// Map any AI failure to a client-safe HTTP error.
// `isConfigured` decides the missing-configuration case (503), which is
// distinct from provider-side failures (invalid key, rate limit, ...).
function toClientError(aiError, isConfigured) {
  let mapped;
  if (!isConfigured) {
    mapped = CLIENT_MESSAGES.not_configured;
  } else {
    mapped = CLIENT_MESSAGES[aiError?.aiCategory] || CLIENT_MESSAGES.provider_unavailable;
  }
  const err = new Error(mapped.message);
  err.statusCode = mapped.statusCode;
  if (aiError?.retryAfterSeconds !== undefined) err.retryAfterSeconds = aiError.retryAfterSeconds;
  return err;
}

module.exports = {
  classifyProviderStatus,
  makeAiError,
  sanitizeProviderText,
  toClientError,
  NON_RETRYABLE_CATEGORIES,
  CLIENT_MESSAGES,
};
