import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('uses the defaults when nothing is set', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      cmsTimeoutMs: 5000,
      delayedAfterMs: 60000,
      stub: { minLatencyMs: 1000, maxLatencyMs: 3000, noAnswerRate: 0.1, maxApplyDelayMs: 60000 },
    });
  });

  it('treats blank values as not set', () => {
    expect(loadConfig({ PORT: ' ', CMS_TIMEOUT_MS: '', CMS_STUB_NO_ANSWER_RATE: '  ' })).toEqual(loadConfig({}));
  });

  it('reads every setting from the environment', () => {
    expect(
      loadConfig({
        PORT: '3100',
        CMS_TIMEOUT_MS: '2000',
        DELAYED_AFTER_MS: '30000',
        CMS_STUB_MIN_LATENCY_MS: '0',
        CMS_STUB_MAX_LATENCY_MS: '500',
        CMS_STUB_NO_ANSWER_RATE: '0',
        CMS_STUB_MAX_APPLY_DELAY_MS: '1000',
      }),
    ).toEqual({
      port: 3100,
      cmsTimeoutMs: 2000,
      delayedAfterMs: 30000,
      stub: { minLatencyMs: 0, maxLatencyMs: 500, noAnswerRate: 0, maxApplyDelayMs: 1000 },
    });
  });

  it('accepts a no-answer rate of exactly 0 and exactly 1', () => {
    expect(loadConfig({ CMS_STUB_NO_ANSWER_RATE: '0' }).stub.noAnswerRate).toBe(0);
    expect(loadConfig({ CMS_STUB_NO_ANSWER_RATE: '1' }).stub.noAnswerRate).toBe(1);
    expect(loadConfig({ CMS_STUB_NO_ANSWER_RATE: '0.25' }).stub.noAnswerRate).toBe(0.25);
  });

  it('accepts equal minimum and maximum latency', () => {
    expect(loadConfig({ CMS_STUB_MIN_LATENCY_MS: '2000', CMS_STUB_MAX_LATENCY_MS: '2000' }).stub).toMatchObject({
      minLatencyMs: 2000,
      maxLatencyMs: 2000,
    });
  });

  it.each(['0', '65536', '3.5', 'abc'])('rejects the port %s', (value) => {
    expect(() => loadConfig({ PORT: value })).toThrow(/PORT/);
  });

  it.each([
    ['CMS_TIMEOUT_MS', '0'],
    ['CMS_TIMEOUT_MS', '-1'],
    ['CMS_TIMEOUT_MS', '1.5'],
    ['CMS_TIMEOUT_MS', 'soon'],
    ['DELAYED_AFTER_MS', '-1'],
    ['DELAYED_AFTER_MS', '60s'],
    ['CMS_STUB_MIN_LATENCY_MS', '-5'],
    ['CMS_STUB_MAX_LATENCY_MS', '2.5'],
    ['CMS_STUB_MAX_APPLY_DELAY_MS', 'Infinity'],
  ])('rejects %s=%s', (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(new RegExp(name));
  });

  it.each(['-0.1', '1.01', '10', 'NaN', 'often'])('rejects the no-answer rate %s', (value) => {
    expect(() => loadConfig({ CMS_STUB_NO_ANSWER_RATE: value })).toThrow(/CMS_STUB_NO_ANSWER_RATE/);
  });

  it('rejects a minimum latency above the maximum latency', () => {
    expect(() => loadConfig({ CMS_STUB_MIN_LATENCY_MS: '3001' })).toThrow(/CMS_STUB_MIN_LATENCY_MS/);
    expect(() => loadConfig({ CMS_STUB_MIN_LATENCY_MS: '500', CMS_STUB_MAX_LATENCY_MS: '400' })).toThrow(
      /must not be more than/,
    );
  });
});
