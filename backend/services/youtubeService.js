// YouTube recommendations for weak topics.
//
// Preferred path: YouTube Data API v3 (YOUTUBE_API_KEY in the backend
// environment only — never sent to the frontend). Returns REAL videos:
// title, channel, thumbnail, description and a watch URL built from the
// API's videoId. Results are relevance-filtered against the topic and
// cached per normalized query to protect API quota.
//
// Fallback path (no key, quota exceeded, network/API failure): honestly
// labelled YouTube SEARCH suggestions — real youtube.com/results URLs for
// the exact topic. No video IDs, thumbnails or channel names are ever
// fabricated. This service never throws to its caller.

const config = require('../config/performanceConfig');

const cache = new Map(); // key -> { expiresAt, payload }

function clearCache() {
  cache.clear();
}

function significantTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 3);
}

function difficultyHint(difficulty) {
  if (difficulty === 'hard') return 'advanced';
  if (difficulty === 'medium') return 'tutorial';
  return 'for beginners'; // easy / weak-topic default
}

function buildQueries({ topic, subject, difficulty, concepts = [] }) {
  const hint = difficultyHint(difficulty);
  const concept = (concepts || []).find((c) => String(c || '').trim());
  const queries = [
    `${topic} explained ${hint}`,
    concept ? `${concept} explained ${hint}` : `${topic} tutorial ${hint}`,
    `${topic} practice problems`,
  ];
  return [...new Set(queries.map((q) => q.trim()).filter(Boolean))];
}

function searchSuggestionVideos({ topic, subject, difficulty, concepts }) {
  return buildQueries({ topic, subject, difficulty, concepts }).slice(0, 3).map((query) => ({
    kind: 'search-suggestion',
    videoId: null,
    title: `YouTube search: ${query}`,
    channelName: 'YouTube',
    description: `Search YouTube for "${query}" — results are actual videos for this topic; open the search to browse and pick one that matches your level.`,
    thumbnail: null,
    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    topic,
    difficulty: difficulty || 'easy',
    durationMinutes: null,
    verificationStatus: 'search-suggestion',
  }));
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: controller ? controller.signal : undefined,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ISO-8601 duration (PT#H#M#S) -> whole minutes (rounded, min 1 when >0s).
function parseIsoDurationMinutes(iso) {
  const m = String(iso || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const seconds = (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
  if (seconds <= 0) return null;
  return Math.max(1, Math.round(seconds / 60));
}

function isRelevant(item, topic) {
  const tokens = significantTokens(topic);
  if (tokens.length === 0) return true;
  const haystack = `${item.title || ''} ${item.description || ''}`.toLowerCase();
  return tokens.some((t) => haystack.includes(t));
}

/**
 * @returns {Promise<{source:'youtube-api'|'search-suggestions', videos:Array, message?:string}>}
 */
async function getYouTubeRecommendations(
  { topic, subject = '', difficulty = 'easy', concepts = [] } = {},
  { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}
) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    return { source: 'search-suggestions', videos: [], message: 'No topic was provided for video recommendations.' };
  }

  const fallback = (message) => ({
    source: 'search-suggestions',
    videos: searchSuggestionVideos({ topic: cleanTopic, subject, difficulty, concepts }),
    ...(message ? { message } : {}),
  });

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey || typeof fetchImpl !== 'function') {
    return fallback('YouTube API is not configured on the server, so these are labelled YouTube search suggestions rather than verified videos. Add YOUTUBE_API_KEY to the backend .env to show real video results.');
  }

  const query = buildQueries({ topic: cleanTopic, subject, difficulty, concepts })[0];
  const cacheKey = `${query.toLowerCase()}|${difficulty}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.payload;

  const url =
    'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=' +
    `${config.YOUTUBE_MAX_RESULTS}&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetchWithTimeout(fetchImpl, url, timeoutMs);
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      if (res.status === 403 && (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')) {
        return fallback('The YouTube API quota is currently exhausted, so these are labelled YouTube search suggestions. Real video results will return automatically once quota resets.');
      }
      return fallback('The YouTube API could not be reached right now, so these are labelled YouTube search suggestions.');
    }

    const items = Array.isArray(data.items) ? data.items : [];
    const videos = items
      .map((item) => {
        const videoId = item?.id?.videoId;
        if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
        const snippet = item.snippet || {};
        return {
          kind: 'video',
          videoId,
          title: String(snippet.title || '').trim(),
          channelName: String(snippet.channelTitle || '').trim(),
          description: String(snippet.description || '').trim().slice(0, 400),
          thumbnail: snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || null,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          topic: cleanTopic,
          difficulty: difficulty || 'easy',
          durationMinutes: null, // enriched from videos.list below when available; never invented
          verificationStatus: 'verified',
        };
      })
      .filter(Boolean)
      .filter((v) => v.title && isRelevant(v, cleanTopic));

    if (videos.length === 0) {
      return fallback('No YouTube videos closely matching this topic were returned, so these are labelled YouTube search suggestions instead.');
    }

    // search.list carries no duration; fetch contentDetails for the kept
    // videos in ONE extra quota unit. Any failure leaves durationMinutes
    // null — it is never estimated or fabricated.
    try {
      const ids = videos.map((v) => v.videoId).join(',');
      const detUrl =
        'https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=' +
        `${encodeURIComponent(ids)}&key=${encodeURIComponent(apiKey)}`;
      const detRes = await fetchWithTimeout(fetchImpl, detUrl, timeoutMs);
      if (detRes.ok) {
        const detData = await detRes.json().catch(() => ({}));
        const byId = new Map(
          (Array.isArray(detData.items) ? detData.items : []).map((it) => [
            it.id,
            parseIsoDurationMinutes(it.contentDetails?.duration),
          ])
        );
        videos.forEach((v) => {
          const d = byId.get(v.videoId);
          if (d !== null && d !== undefined) v.durationMinutes = d;
        });
      }
    } catch (err) {
      // Duration enrichment is best-effort only.
    }

    const payload = { source: 'youtube-api', videos };
    cache.set(cacheKey, {
      expiresAt: Date.now() + config.YOUTUBE_CACHE_TTL_MINUTES * 60 * 1000,
      payload,
    });
    return payload;
  } catch (err) {
    return fallback('The YouTube API could not be reached right now, so these are labelled YouTube search suggestions.');
  }
}

module.exports = {
  getYouTubeRecommendations,
  searchSuggestionVideos,
  buildQueries,
  parseIsoDurationMinutes,
  _clearCache: clearCache,
};
