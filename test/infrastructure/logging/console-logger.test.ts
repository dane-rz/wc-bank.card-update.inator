import { afterEach, describe, it, expect, vi } from 'vitest';
import type { Clock } from '../../../src/domain/ports/clock.js';
import { ConsoleLogger } from '../../../src/infrastructure/logging/console-logger.js';

const fixedClock: Clock = { now: () => new Date('2026-12-28T01:02:03.004Z') };

afterEach(() => {
  vi.restoreAllMocks();
});

function onlyLine(spy: { mock: { calls: unknown[][] } }): unknown {
  expect(spy.mock.calls).toHaveLength(1);
  const args = spy.mock.calls[0] ?? [];
  expect(args).toHaveLength(1);
  expect(typeof args[0]).toBe('string');
  const text = args[0] as string;
  expect(text).not.toContain('\n');
  return JSON.parse(text);
}

describe('ConsoleLogger', () => {
  it('writes an info event as one JSON line on standard output', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    new ConsoleLogger(fixedClock).info('cms_call', { operation: 'read', cardId: 'card-001', durationMs: 12 });

    expect(warn).not.toHaveBeenCalled();
    expect(onlyLine(log)).toEqual({
      time: '2026-12-28T01:02:03.004Z',
      level: 'info',
      event: 'cms_call',
      operation: 'read',
      cardId: 'card-001',
      durationMs: 12,
    });
  });

  it('writes a warning as one JSON line on the warning stream', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    new ConsoleLogger(fixedClock).warn('cms_no_answer', { cardId: 'card-002', timedOut: true, result: null });

    expect(log).not.toHaveBeenCalled();
    expect(onlyLine(warn)).toEqual({
      time: '2026-12-28T01:02:03.004Z',
      level: 'warn',
      event: 'cms_no_answer',
      cardId: 'card-002',
      timedOut: true,
      result: null,
    });
  });

  it('keeps text with quotes and line breaks on a single parseable line', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    new ConsoleLogger(fixedClock).info('change_settled', { why: 'said "no"\nthen stopped' });

    expect(onlyLine(log)).toMatchObject({ why: 'said "no"\nthen stopped' });
  });
});
