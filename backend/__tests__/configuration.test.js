/**
 * Pure unit tests for centralized configuration and certificate eligibility.
 * No MongoDB connection and no AI/network calls are required here.
 */
const performanceConfig = require('../config/performanceConfig');
const certificateService = require('../services/certificateService');

describe('centralized performance configuration', () => {
  test('recommendation cutoff defaults to 60 when unset', () => {
    expect(performanceConfig.RECOMMENDATION_CUTOFF_PERCENT).toBe(60);
  });

  test('certificate pass percent defaults to 80 independently of the recommendation cutoff', () => {
    expect(performanceConfig.CERTIFICATE_PASS_PERCENT).toBe(80);
  });

  test('topic classification requires evidence before labelling', () => {
    expect(performanceConfig.classifyTopic(90, 1, 1)).toBe('insufficient-data');
    expect(performanceConfig.classifyTopic(90, 3, 1)).toBe('strong');
    expect(performanceConfig.classifyTopic(65, 3, 1)).toBe('moderate');
    expect(performanceConfig.classifyTopic(40, 3, 1)).toBe('weak');
  });
});

describe('certificate eligibility (exact marks ratio, strictly greater)', () => {
  test('below/at cutoff does not qualify', () => {
    expect(certificateService.isCertificateEligible(7, 10)).toBe(false); // 70%
    expect(certificateService.isCertificateEligible(8, 10)).toBe(false); // exactly 80%
    expect(certificateService.isCertificateEligible(4, 5)).toBe(false); // exactly 80%
  });

  test('above cutoff qualifies', () => {
    expect(certificateService.isCertificateEligible(8001, 10000)).toBe(true);
    expect(certificateService.isCertificateEligible(9, 10)).toBe(true);
  });

  test('invalid marks never qualify', () => {
    expect(certificateService.isCertificateEligible(0, 0)).toBe(false);
    expect(certificateService.isCertificateEligible(NaN, 10)).toBe(false);
  });

  test('admin per-difficulty settings are honored when difficulty is known', () => {
    const settings = { easyPassPercent: 70, mediumPassPercent: 80, hardPassPercent: 90 };
    expect(certificateService.getConfiguredPassPercent(settings, 'easy')).toBe(70);
    expect(certificateService.getConfiguredPassPercent(settings, 'medium')).toBe(80);
    expect(certificateService.getConfiguredPassPercent(settings, 'hard')).toBe(90);
  });

  test('generic display falls back to strictest configured level', () => {
    const settings = { easyPassPercent: 70, mediumPassPercent: 80, hardPassPercent: 90 };
    expect(certificateService.getConfiguredPassPercent(settings)).toBe(70);
  });

  test('env default is used when admin settings are absent', () => {
    expect(certificateService.getConfiguredPassPercent({})).toBe(80);
  });
});
