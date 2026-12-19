const asyncHandler = require('express-async-handler');
const aiService = require('../services/aiService');
const { toClientError } = require('../utils/aiErrors');

// @desc    Generate an educational illustration for a concept (visual aid)
// @route   POST /api/ai/visual-aid
// @access  Private
const generateVisualAid = asyncHandler(async (req, res) => {
  const { topic, subject } = req.body || {};

  const cleanTopic = String(topic || '').trim().slice(0, 120);
  const cleanSubject = String(subject || '').trim().slice(0, 120);

  if (!cleanTopic) {
    const err = new Error('Topic is required');
    err.statusCode = 400;
    throw err;
  }

  const prompt = [
    'Create a bright, clean, friendly educational illustration for students.',
    cleanSubject ? `Subject: ${cleanSubject}.` : '',
    `Visualize the concept of "${cleanTopic}" clearly and memorably.`,
    'Style: flat vector-like educational illustration, large simple shapes, high contrast, uncluttered.',
    'Important: absolutely no text, no letters, no numbers, no words in the image.',
  ]
    .filter(Boolean)
    .join(' ');

  // No configured provider at all: keep the precise 503 (quiz generation
  // has the same contract). This is the ONLY hard failure for visual aids.
  if (!aiService.isConfigured()) {
    const err = new Error('AI image generation is not configured on this server. Set AI_API_KEY (and optionally AI_IMAGE_MODEL) in the backend environment.');
    err.statusCode = 503;
    throw err;
  }

  let result;
  try {
    result = await aiService.generateImage({ prompt });
  } catch (aiError) {
    // Paid image APIs are unavailable on free keys (OpenRouter image
    // models return 402 Insufficient credits; others may 404/429/time
    // out). Instead of failing the feature, fall back to a labelled SVG
    // concept diagram generated locally (structure from the free text
    // AI, deterministic rendering). The client shows an explanatory
    // note so students know they received a diagram, not a photo.
    console.warn(
      'AI image generation unavailable, falling back to SVG concept diagram:',
      aiError.aiCategory || 'unknown',
      aiError.message
    );
    try {
      result = await aiService.generateSvgVisualAid({ topic: cleanTopic, subject: cleanSubject });
    } catch (fallbackError) {
      console.error('SVG visual aid fallback also failed:', fallbackError.message);
      throw toClientError(fallbackError, aiService.isConfigured());
    }
    return res.json({
      success: true,
      data: {
        imageUrl: result.imageUrl,
        topic: cleanTopic,
        subject: cleanSubject || null,
        visualAidType: 'diagram',
        provider: result.provider,
        model: result.model,
        note: 'Photo-style illustration needs paid image credits on this provider, so a labelled concept diagram was generated for this topic instead.',
      },
    });
  }

  res.json({
    success: true,
    data: {
      imageUrl: result.imageUrl,
      topic: cleanTopic,
      subject: cleanSubject || null,
      visualAidType: 'image',
      provider: result.provider,
      model: result.model,
    },
  });
});

module.exports = { generateVisualAid };
