import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardService } from '../../src/domain/card-service.js';
import { createApp } from '../../src/entrypoints/http/app.js';
import { SystemClock } from '../../src/infrastructure/clock/system-clock.js';
import { CmsClient } from '../../src/infrastructure/cms/cms-client.js';
import { CmsStub } from '../../src/infrastructure/cms/cms-stub.js';
import { loadFixtures, SEED_FIXTURES } from '../../src/infrastructure/seed.js';
import { InMemoryCardRepository } from '../../src/infrastructure/storage/in-memory-card-repository.js';
import { CaptureLogger } from '../support/capture-logger.js';
import { FAKED_TIMERS, realUntil, TimedServer, type Reply } from '../support/timed-http.js';

const START = new Date('2026-12-28T09:00:00.000Z');
const OWNER = 'cust-001';
const LATENCY_MS = 1000;
const TIMEOUT_MS = 5000;

// Latency is fixed, so the latency draw's value does not matter.
const LATENCY = 0;
const SPEAKS = 0.9;
const SILENT = 0.05;
const TAKEN = 0.2;
const APPLY_AT_ONCE = 0;
const APPLY_HALF = 0.5;

interface CardJson {
  fresh: boolean;
  confirmed: {
    lock: string;
    bankStatus: string;
    controls: { online: boolean; overseas: boolean; atm: boolean; perTransactionLimit: string | null };
  } | null;
  changes: { kind: string; state: string }[];
}

interface BodyJson {
  change: { kind: string; state: string; message: string };
  card: CardJson;
}

function bodyOf(reply: Reply): BodyJson {
  return reply.body as BodyJson;
}

let server: TimedServer | undefined;

async function build(...draws: number[]) {
  const queue = [...draws];
  const random = (): number => {
    const next = queue.shift();
    if (next === undefined) throw new Error('scripted random source ran out of draws');
    return next;
  };
  const clock = new SystemClock();
  const logger = new CaptureLogger();
  const stub = new CmsStub({
    clock,
    random,
    minLatencyMs: LATENCY_MS,
    maxLatencyMs: LATENCY_MS,
    noAnswerRate: 0.1,
    maxApplyDelayMs: 60_000,
  });
  const cms = new CmsClient({ vendor: stub, timeoutMs: TIMEOUT_MS, clock, logger });
  const repository = new InMemoryCardRepository();
  loadFixtures(SEED_FIXTURES, { repository, cms: stub });
  const cards = new CardService({ repository, cms, clock, logger, delayedAfterMs: 60_000 });
  server = await TimedServer.listen(createApp({ clock, cards }));
  const lockCalls = vi.spyOn(stub, 'requestLockState');
  const controlsCalls = vi.spyOn(stub, 'requestControls');
  return { server, logger, lockCalls, controlsCalls, drawsLeft: () => queue.length };
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: [...FAKED_TIMERS] });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('card service over the CMS stub', () => {
  it('answers unknown within the read-back time plus one client timeout when the lock gets no answer, and never sends a second lock', async () => {
    const run = await build(
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SILENT, TAKEN, APPLY_HALF],
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SPEAKS],
    );

    const lock = await run.server.start('post', '/cards/card-001/lock', OWNER);
    await vi.advanceTimersByTimeAsync(LATENCY_MS + TIMEOUT_MS - 1);
    expect(await realUntil(lock.done, 200)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await realUntil(lock.done)).toBe(true);
    const unknown = lock.reply();
    expect(unknown.status).toBe(202);
    expect(bodyOf(unknown).change).toMatchObject({ kind: 'lock', state: 'unknown' });
    expect(bodyOf(unknown).change.message.toLowerCase()).not.toContain('fail');
    expect(run.lockCalls).toHaveBeenCalledTimes(1);

    const again = await run.server.complete('post', '/cards/card-001/lock', OWNER);
    expect(again.status).toBe(202);
    expect(bodyOf(again).change).toMatchObject({ kind: 'lock', state: 'pending' });
    expect(bodyOf(again).change.message).toContain('already being applied');
    expect(bodyOf(again).card.confirmed?.lock).toBe('unlocked');
    expect(run.lockCalls).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    const view = await run.server.complete('get', '/cards/card-001', OWNER);
    expect(view.status).toBe(200);
    expect(bodyOf(view).card.confirmed?.lock).toBe('locked');
    expect(bodyOf(view).card.changes).toEqual([]);

    const third = await run.server.complete('post', '/cards/card-001/lock', OWNER);
    expect(third.status).toBe(200);
    expect(bodyOf(third).change).toMatchObject({ kind: 'lock', state: 'applied' });
    expect(bodyOf(third).change.message).toContain('already locked');
    expect(run.lockCalls).toHaveBeenCalledTimes(1);
    expect(run.drawsLeft()).toBe(0);
    expect(run.logger.events('cms_no_answer')).toEqual([
      { operation: 'request_lock_state', cardId: 'card-001', timeoutMs: TIMEOUT_MS },
    ]);
  });

  it('shows a lock the card system accepted as locked once the card system has applied it', async () => {
    const run = await build(
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SPEAKS, APPLY_HALF],
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SPEAKS],
    );

    const lock = await run.server.complete('post', '/cards/card-001/lock', OWNER);
    expect(lock.status).toBe(202);
    expect(bodyOf(lock).change).toMatchObject({ kind: 'lock', state: 'pending' });
    expect(bodyOf(lock).card.confirmed?.lock).toBe('unlocked');

    const early = await run.server.complete('get', '/cards/card-001', OWNER);
    expect(bodyOf(early).card.confirmed?.lock).toBe('unlocked');
    expect(bodyOf(early).card.changes).toEqual([expect.objectContaining({ kind: 'lock', state: 'pending' })]);

    await vi.advanceTimersByTimeAsync(30_000);
    const later = await run.server.complete('get', '/cards/card-001', OWNER);
    expect(later.status).toBe(200);
    expect(bodyOf(later).card.fresh).toBe(true);
    expect(bodyOf(later).card.confirmed?.lock).toBe('locked');
    expect(bodyOf(later).card.changes).toEqual([]);
    expect(run.drawsLeft()).toBe(0);
  });

  it('keeps overseas off, ATM off and the 5,000.00 limit through a lock and an unlock', async () => {
    const run = await build(
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SPEAKS, APPLY_AT_ONCE],
      ...[LATENCY, SPEAKS],
      ...[LATENCY, SPEAKS, APPLY_AT_ONCE],
      ...[LATENCY, SPEAKS],
    );
    const expected = { online: true, overseas: false, atm: false, perTransactionLimit: '5000.00' };

    const lock = await run.server.complete('post', '/cards/card-002/lock', OWNER);
    expect(bodyOf(lock).change).toMatchObject({ kind: 'lock', state: 'pending' });

    const unlock = await run.server.complete('post', '/cards/card-002/unlock', OWNER);
    expect(unlock.status).toBe(202);
    expect(bodyOf(unlock).change).toMatchObject({ kind: 'unlock', state: 'pending' });
    expect(bodyOf(unlock).card.confirmed).toMatchObject({ lock: 'locked', controls: expected });

    const view = await run.server.complete('get', '/cards/card-002', OWNER);
    expect(bodyOf(view).card.confirmed).toEqual({ lock: 'unlocked', bankStatus: 'active', controls: expected });
    expect(bodyOf(view).card.changes).toEqual([]);
    expect(run.lockCalls.mock.calls.map((call) => call[1])).toEqual(['locked', 'unlocked']);
    expect(run.controlsCalls).not.toHaveBeenCalled();
    expect(run.drawsLeft()).toBe(0);
  });
});
