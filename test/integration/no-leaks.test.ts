import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardService } from '../../src/domain/card-service.js';
import { createApp } from '../../src/entrypoints/http/app.js';
import { SystemClock } from '../../src/infrastructure/clock/system-clock.js';
import { CmsClient } from '../../src/infrastructure/cms/cms-client.js';
import { CmsStub } from '../../src/infrastructure/cms/cms-stub.js';
import { ConsoleLogger } from '../../src/infrastructure/logging/console-logger.js';
import { loadFixtures, SEED_FIXTURES } from '../../src/infrastructure/seed.js';
import { InMemoryCardRepository } from '../../src/infrastructure/storage/in-memory-card-repository.js';
import { FAKED_TIMERS, TimedServer, type Reply } from '../support/timed-http.js';

const START = new Date('2026-12-28T09:00:00.000Z');
const SPEAKS = 0.9;
const SILENT = 0.05;
const CUSTOMERS = ['cust-001', 'cust-002', 'cust-999'];
const VALID_CONTROLS = { online: true, overseas: false, atm: true, perTransactionLimit: '2500.50' };
const INVALID_CONTROLS = [
  { online: true, overseas: true, atm: true, perTransactionLimit: '0.50' },
  { online: true, overseas: true, atm: true, perTransactionLimit: '0' },
  { online: true, overseas: true, atm: true, perTransactionLimit: '999999.00' },
  { online: 'yes', overseas: true, atm: true, perTransactionLimit: null },
  { online: true },
];

let server: TimedServer | undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: [...FAKED_TIMERS] });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function captureConsole(): string[] {
  const lines: string[] = [];
  const keep = (...args: unknown[]): void => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'warn').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
  return lines;
}

function leaksIn(text: string): string[] {
  const found: string[] = [];
  for (const { record } of SEED_FIXTURES) {
    if (text.includes(record.cmsReference)) found.push(`CMS reference ${record.cmsReference}`);
  }
  if (/CMS-[0-9A-F]{4}-\d{4}/.test(text)) found.push('a CMS reference pattern');
  const digitRun = /\d{13,}/.exec(text);
  if (digitRun !== null) found.push(`a run of ${digitRun[0].length} digits`);
  const unmasked = text.replace(/\*\*\*\* \*\*\*\* \*\*\*\* \d{4}/g, '');
  for (const { record } of SEED_FIXTURES) {
    if (unmasked.includes(record.lastFour)) found.push(`last four ${record.lastFour} outside the masked form`);
  }
  return found;
}

describe('responses and log lines', () => {
  it('never carry a CMS reference or an unmasked card number, on any endpoint, card or outcome', async () => {
    const lines = captureConsole();
    const scripted: number[] = [];
    let mode = SPEAKS;
    const random = (): number => scripted.shift() ?? mode;
    const clock = new SystemClock();
    const logger = new ConsoleLogger(clock);
    const stub = new CmsStub({
      clock,
      random,
      minLatencyMs: 1000,
      maxLatencyMs: 1000,
      noAnswerRate: 0.1,
      maxApplyDelayMs: 60_000,
    });
    const cms = new CmsClient({ vendor: stub, timeoutMs: 5000, clock, logger });
    const repository = new InMemoryCardRepository();
    loadFixtures(SEED_FIXTURES, { repository, cms: stub });
    const cards = new CardService({ repository, cms, clock, logger, delayedAfterMs: 60_000 });
    server = await TimedServer.listen(createApp({ clock, cards }));
    const live = server;
    const replies: Reply[] = [];
    const call = async (method: 'get' | 'post' | 'put', path: string, customerId: string | null, body?: unknown) => {
      const reply = await live.complete(method, path, customerId, body);
      replies.push(reply);
      return reply;
    };
    const everyEndpoint = async (cardId: string, customerId: string): Promise<void> => {
      await call('get', `/cards/${cardId}`, customerId);
      await call('post', `/cards/${cardId}/lock`, customerId);
      await call('post', `/cards/${cardId}/unlock`, customerId);
      await call('put', `/cards/${cardId}/controls`, customerId, VALID_CONTROLS);
      for (const body of INVALID_CONTROLS) await call('put', `/cards/${cardId}/controls`, customerId, body);
    };

    scripted.push(0, SILENT, 0, SPEAKS);
    const rejected = await call('post', '/cards/card-101/lock', 'cust-002');
    expect(rejected.status).toBe(409);

    for (const { record } of SEED_FIXTURES) {
      for (const customerId of CUSTOMERS) await everyEndpoint(record.id, customerId);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    for (const { record } of SEED_FIXTURES) await everyEndpoint(record.id, record.customerId);

    mode = SILENT;
    for (const { record } of SEED_FIXTURES) await everyEndpoint(record.id, record.customerId);
    mode = SPEAKS;

    vi.spyOn(stub, 'readCard').mockRejectedValueOnce(new Error('vendor connection reset'));
    const failed = await call('get', '/cards/card-001', 'cust-001');
    expect(failed.status).toBe(500);

    await call('get', '/cards/card-001', null);
    await call('get', '/cards/card-404', 'cust-001');
    await call('get', '/no-such-route', null);
    await call('get', '/health', null);

    const statuses = new Set(replies.map((reply) => reply.status));
    expect([...statuses].sort((a, b) => a - b)).toEqual([200, 202, 400, 401, 404, 409, 500]);
    const texts = replies.map((reply) => reply.text);
    expect(texts.some((text) => text.includes('"state":"unknown"'))).toBe(true);
    expect(texts.some((text) => text.includes('"fresh":false'))).toBe(true);
    expect(texts.some((text) => text.includes('**** **** **** 4242'))).toBe(true);
    expect(lines.some((line) => line.includes('"event":"cms_no_answer"'))).toBe(true);
    expect(lines.some((line) => line.includes('"event":"change_settled"'))).toBe(true);
    expect(lines.some((line) => line.includes('vendor connection reset'))).toBe(true);

    const leaks = [...texts, ...lines].flatMap((text) => leaksIn(text).map((leak) => `${leak} in: ${text}`));
    expect(leaks).toEqual([]);
  });

  it('flags a CMS reference, a long digit run and an unmasked last four', () => {
    const { record } = SEED_FIXTURES[0]!;
    expect(leaksIn(`ref ${record.cmsReference}`)).not.toEqual([]);
    expect(leaksIn('4111111111114242')).not.toEqual([]);
    expect(leaksIn(`ends in ${record.lastFour}`)).not.toEqual([]);
    expect(leaksIn(`**** **** **** ${record.lastFour}`)).toEqual([]);
  });
});
