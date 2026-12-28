/**
 * Unit tests for topic-grounded quiz relevance validation.
 * No MongoDB or real network calls.
 */
const aiService = require('../services/aiService');

describe('topic relevance validation', () => {
  const originalIsConfigured = aiService.isConfigured;
  const originalChatCompletion = aiService.chatCompletion;
  const originalTimeout = aiService.timeout;

  afterEach(() => {
    aiService.isConfigured = originalIsConfigured;
    aiService.chatCompletion = originalChatCompletion;
    aiService.timeout = originalTimeout;
  });

  test('fails open when AI is not configured (keeps structurally valid questions)', async () => {
    aiService.isConfigured = () => false;
    const questions = [
      { question: 'What is chlorophyll?', options: ['A pigment','A root','A stem','A fruit'], correctAnswer: 'A pigment', topic: 'Photosynthesis' },
    ];
    const result = await aiService.validateQuestionsTopicRelevance(questions, {
      subject: 'Biology',
      topics: ['Photosynthesis'],
      topicDescription: '',
      sourceContent: '',
    });
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected).toHaveLength(0);
  });

  test('rejects off-topic questions when validator marks them irrelevant', async () => {
    aiService.isConfigured = () => true;
    aiService.timeout = 5000;
    aiService.chatCompletion = async () => ({
      content: JSON.stringify({
        results: [
          { index: 0, relevant: true, reason: 'About photosynthesis' },
          { index: 1, relevant: false, reason: 'About astronomy, not photosynthesis' },
        ],
      }),
    });

    const questions = [
      { question: 'What is the role of chlorophyll in photosynthesis?', options: ['Absorbs light','Absorbs water','Produces soil','Makes seeds'], correctAnswer: 'Absorbs light', topic: 'Photosynthesis' },
      { question: 'Which planet is closest to the Sun?', options: ['Mercury','Venus','Earth','Mars'], correctAnswer: 'Mercury', topic: 'Photosynthesis' },
    ];

    const result = await aiService.validateQuestionsTopicRelevance(questions, {
      subject: 'Biology',
      topics: ['Photosynthesis'],
    });

    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0].question).toMatch(/chlorophyll/i);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].index).toBe(1);
  });

  test('fails open when validator call throws', async () => {
    aiService.isConfigured = () => true;
    aiService.timeout = 5000;
    aiService.chatCompletion = async () => { throw new Error('timeout'); };
    const questions = [
      { question: 'What is photosynthesis?', options: ['A','B','C','D'], correctAnswer: 'A', topic: 'Photosynthesis' },
    ];
    const result = await aiService.validateQuestionsTopicRelevance(questions, {
      subject: 'Biology',
      topics: ['Photosynthesis'],
    });
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected).toHaveLength(0);
  });
});
