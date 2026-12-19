const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pm = require('../services/providerManager');

async function probeProvider(cfg) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const url = `${cfg.baseUrl}/chat/completions`;
    const body = {
      model: cfg.model,
      messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
      max_tokens: 5,
      temperature: 0,
    };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) {}
    if (!res.ok) {
      const msg = (data && (data.error?.message || data.message)) || text.slice(0, 300);
      const lower = String(msg).toLowerCase();
      let category = 'http_error';
      if (res.status === 401 || res.status === 403 || /invalid api key|unauthorized|auth/.test(lower)) category = 'auth_failed';
      else if (res.status === 429 || /rate limit|quota|insufficient_quota|exceeded/.test(lower)) category = 'rate_limited_or_quota';
      else if (res.status === 404 || /model.*not found|does not exist|unsupported/.test(lower)) category = 'model_unavailable';
      else if (res.status >= 500) category = 'provider_unavailable';
      return { ok: false, provider: cfg.name, model: cfg.model, baseUrl: cfg.baseUrl, status: res.status, category, message: String(msg).slice(0, 300) };
    }
    const content = data?.choices?.[0]?.message?.content;
    const reply = typeof content === 'string' ? content.trim().slice(0, 100) : '';
    return { ok: true, provider: cfg.name, model: cfg.model, baseUrl: cfg.baseUrl, status: res.status, responsePreview: reply, responseReceived: Boolean(reply) };
  } catch (err) {
    const msg = String(err && err.message || err);
    const category = err && err.name === 'AbortError' ? 'timeout' : (/ENOTFOUND|ECONNREFUSED|network|fetch failed/i.test(msg) ? 'network_error' : 'unknown');
    return { ok: false, provider: cfg.name, model: cfg.model, baseUrl: cfg.baseUrl, category, message: msg.slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  const chain = pm.getChain();
  const names = String(process.env.AI_PROVIDER || 'openai');
  const fallback = String(process.env.AI_FALLBACK_PROVIDER || '').trim() || null;
  const summary = {
    configuredProvider: names,
    fallbackProvider: fallback,
    chainLength: chain.length,
    providers: chain.map(c => ({ name: c.name, model: c.model, baseUrl: c.baseUrl, keyConfigured: Boolean(c.apiKey) })),
  };
  if (chain.length === 0) {
    console.log(JSON.stringify({ ok: false, reason: 'no_configured_provider', ...summary }, null, 2));
    process.exit(0);
  }
  // Probe at most 2 providers to limit cost/quota usage.
  const toProbe = chain.slice(0, 2);
  const results = [];
  for (const cfg of toProbe) {
    results.push(await probeProvider(cfg));
  }
  const anyOk = results.some(r => r.ok);
  console.log(JSON.stringify({ ok: anyOk, ...summary, probed: results.length, results }, null, 2));
  if (!anyOk) process.exitCode = 1;
})();
