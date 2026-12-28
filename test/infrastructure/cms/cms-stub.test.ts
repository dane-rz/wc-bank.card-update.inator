import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { Controls } from '../../../src/domain/card.js';
import { SystemClock } from '../../../src/infrastructure/clock/system-clock.js';
import { CmsStub } from '../../../src/infrastructure/cms/cms-stub.js';
import type { CmsSeedState } from '../../../src/infrastructure/seed.js';

const START = new Date('2026-12-28T00:00:00.000Z');
const REF = 'CMS-TEST-0001';
const BLOCKED_REF = 'CMS-TEST-0002';

const ALL_ON: Controls = { online: true, overseas: true, atm: true, perTransactionLimit: null };
const TIGHT: Controls = { online: true, overseas: false, atm: false, perTransactionLimit: 500_000 };
const LOOSE: Controls = { online: false, overseas: true, atm: true, perTransactionLimit: 100 };

// Latency draws: 0 -> 1000 ms, 0.5 -> 2000 ms, 1 -> 3000 ms (just under: 0.9995 -> 2999 ms).
const FAST = 0;
const MID = 0.5;
const SLOW = 0.9995;
const SPEAKS = 0.9;
const SILENT = 0.05;
const TAKEN = 0.2;
const NOT_TAKEN = 0.8;
// Apply delay draws: 0.5 -> 30 s after acceptance.
const APPLY_HALF = 0.5;

function scriptedRandom(...draws: number[]): { random: () => number; remaining: () => number } {
  const queue = [...draws];
  return {
    random: () => {
      const next = queue.shift();
      if (next === undefined) throw new Error('scripted random source ran out of draws');
      return next;
    },
    remaining: () => queue.length,
  };
}

function stubWith(
  draws: number[],
  seeds: Record<string, CmsSeedState> = {
    [REF]: { bankStatus: 'active', lock: 'unlocked', controls: ALL_ON },
  },
): { stub: CmsStub; remaining: () => number } {
  const { random, remaining } = scriptedRandom(...draws);
  const stub = new CmsStub({
    clock: new SystemClock(),
    random,
    minLatencyMs: 1000,
    maxLatencyMs: 3000,
    noAnswerRate: 0.1,
    maxApplyDelayMs: 60_000,
  });
  for (const [reference, state] of Object.entries(seeds)) stub.seed(reference, state);
  return { stub, remaining };
}

function watch<T>(promise: Promise<T>): { settled: () => boolean; value: () => T } {
  let done = false;
  let result: T | undefined;
  void promise.then((value) => {
    done = true;
    result = value;
  });
  return {
    settled: () => done,
    value: () => {
      if (!done) throw new Error('promise has not settled');
      return result as T;
    },
  };
}

function at(msAfterStart: number): Date {
  return new Date(START.getTime() + msAfterStart);
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CmsStub latency and silence', () => {
  it('answers a read only after the drawn latency', async () => {
    const { stub, remaining } = stubWith([MID, SPEAKS]);

    const read = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(1999);
    expect(read.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(read.value()).toEqual({
      kind: 'answered',
      card: {
        bankStatus: 'active',
        lock: 'unlocked',
        controls: ALL_ON,
        pendingLock: null,
        pendingControls: null,
      },
    });
    expect(remaining()).toBe(0);
  });

  it('keeps every latency between one and three seconds', async () => {
    const { stub } = stubWith([FAST, SPEAKS, SLOW, SPEAKS]);

    const fast = watch(stub.readCard(REF));
    const slow = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(999);
    expect(fast.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(fast.settled()).toBe(true);
    await vi.advanceTimersByTimeAsync(1998);
    expect(slow.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(slow.settled()).toBe(true);
  });

  it('never answers a silent read', async () => {
    const { stub } = stubWith([MID, SILENT]);

    const read = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(read.settled()).toBe(false);
  });

  it('takes a silent change that was received, at the moment it would have answered', async () => {
    const { stub, remaining } = stubWith([MID, SILENT, TAKEN, APPLY_HALF, FAST, SPEAKS]);

    const lock = watch(stub.requestLockState(REF, 'locked'));
    await vi.advanceTimersByTimeAsync(2000);
    const read = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(1000);

    expect(lock.settled()).toBe(false);
    expect(read.value()).toMatchObject({
      card: { lock: 'unlocked', pendingLock: { value: 'locked', acceptedAt: at(2000) } },
    });
    expect(remaining()).toBe(0);
  });

  it('drops a silent change that was never received', async () => {
    const { stub, remaining } = stubWith([MID, SILENT, NOT_TAKEN, FAST, SPEAKS]);

    const lock = watch(stub.requestLockState(REF, 'locked'));
    await vi.advanceTimersByTimeAsync(2000);
    const read = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(1000);

    expect(lock.settled()).toBe(false);
    expect(read.value()).toMatchObject({ card: { lock: 'unlocked', pendingLock: null } });
    expect(remaining()).toBe(0);
  });
});

describe('CmsStub change timing', () => {
  it('takes a change when its call answers, not when it is sent', async () => {
    // Both calls draw when sent; the lock's apply delay is drawn when it answers.
    const { stub, remaining } = stubWith([SLOW, SPEAKS, FAST, SPEAKS, APPLY_HALF]);

    const lock = watch(stub.requestLockState(REF, 'locked'));
    const read = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(1000);
    expect(read.value()).toMatchObject({ card: { pendingLock: null } });
    await vi.advanceTimersByTimeAsync(1999);

    expect(lock.value()).toEqual({ kind: 'answered', state: 'pending', acceptedAt: at(2999) });
    expect(remaining()).toBe(0);
  });

  it('turns a pending change into an applied one once the clock passes its apply time', async () => {
    const { stub } = stubWith([FAST, SPEAKS, APPLY_HALF, FAST, SPEAKS, FAST, SPEAKS]);

    await expectSettles(stub.requestLockState(REF, 'locked'), 1000);
    // Accepted at 1 s, applies at 31 s.
    await vi.advanceTimersByTimeAsync(28_999);
    const before = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(1000);
    expect(before.value()).toMatchObject({
      card: { lock: 'unlocked', pendingLock: { value: 'locked', acceptedAt: at(1000) } },
    });

    const after = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(1000);
    expect(after.value()).toMatchObject({ card: { lock: 'locked', pendingLock: null } });
  });

  it('only applies a pending change when a later call answers', async () => {
    const { stub } = stubWith([FAST, SPEAKS, APPLY_HALF, MID, SPEAKS]);

    await expectSettles(stub.requestLockState(REF, 'locked'), 1000);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    // Sent long after the apply time; the change shows as applied in this answer.
    const read = watch(stub.readCard(REF));
    await vi.advanceTimersByTimeAsync(2000);

    expect(read.value()).toMatchObject({ card: { lock: 'locked', pendingLock: null } });
  });
});

describe('CmsStub rules for changes', () => {
  it('rejects a change on a card whose bank-side status is not active', async () => {
    const { stub, remaining } = stubWith([FAST, SPEAKS, FAST, SPEAKS, FAST, SPEAKS], {
      [BLOCKED_REF]: { bankStatus: 'blocked', lock: 'unlocked', controls: ALL_ON },
    });

    const lock = await expectSettles(stub.requestLockState(BLOCKED_REF, 'locked'), 1000);
    const controls = await expectSettles(stub.requestControls(BLOCKED_REF, TIGHT), 1000);
    const read = await expectSettles(stub.readCard(BLOCKED_REF), 1000);

    const rejection = { kind: 'rejected', reason: { kind: 'bank_status', bankStatus: 'blocked' } };
    expect(lock).toEqual(rejection);
    expect(controls).toEqual(rejection);
    expect(read).toMatchObject({
      card: { bankStatus: 'blocked', lock: 'unlocked', pendingLock: null, pendingControls: null },
    });
    expect(remaining()).toBe(0);
  });

  it('applies at once a change equal to the applied value when nothing is pending', async () => {
    const { stub, remaining } = stubWith([FAST, SPEAKS, FAST, SPEAKS]);

    const unlock = await expectSettles(stub.requestLockState(REF, 'unlocked'), 1000);
    const controls = await expectSettles(stub.requestControls(REF, { ...ALL_ON }), 1000);

    expect(unlock).toEqual({ kind: 'answered', state: 'applied', acceptedAt: at(1000) });
    expect(controls).toEqual({ kind: 'answered', state: 'applied', acceptedAt: at(2000) });
    expect(remaining()).toBe(0);
  });

  it('replaces a pending change with a newer one of the same kind', async () => {
    const { stub } = stubWith([FAST, SPEAKS, APPLY_HALF, FAST, SPEAKS, APPLY_HALF, FAST, SPEAKS]);

    await expectSettles(stub.requestControls(REF, TIGHT), 1000);
    await expectSettles(stub.requestControls(REF, LOOSE), 1000);
    const read = await expectSettles(stub.readCard(REF), 1000);

    expect(read).toMatchObject({
      card: { controls: ALL_ON, pendingControls: { value: LOOSE, acceptedAt: at(2000) } },
    });
  });

  it('cancels a pending change when a change equal to the applied value arrives', async () => {
    const { stub } = stubWith([FAST, SPEAKS, APPLY_HALF, FAST, SPEAKS, FAST, SPEAKS]);

    await expectSettles(stub.requestLockState(REF, 'locked'), 1000);
    const unlock = await expectSettles(stub.requestLockState(REF, 'unlocked'), 1000);
    await vi.advanceTimersByTimeAsync(60_000);
    const read = await expectSettles(stub.readCard(REF), 1000);

    expect(unlock).toEqual({ kind: 'answered', state: 'applied', acceptedAt: at(2000) });
    expect(read).toMatchObject({ card: { lock: 'unlocked', pendingLock: null } });
  });

  it('keeps one kind of pending change when the other kind changes', async () => {
    const { stub } = stubWith([FAST, SPEAKS, APPLY_HALF, FAST, SPEAKS, APPLY_HALF, FAST, SPEAKS]);

    await expectSettles(stub.requestControls(REF, TIGHT), 1000);
    await expectSettles(stub.requestLockState(REF, 'locked'), 1000);
    const read = await expectSettles(stub.readCard(REF), 1000);

    expect(read).toMatchObject({
      card: {
        pendingControls: { value: TIGHT, acceptedAt: at(1000) },
        pendingLock: { value: 'locked', acceptedAt: at(2000) },
      },
    });
  });

  it('keeps spending controls through a lock and an unlock', async () => {
    // Every apply draw is 0, so each pending change applies at the next answer.
    const { stub } = stubWith([FAST, SPEAKS, 0, FAST, SPEAKS, 0, FAST, SPEAKS, 0, FAST, SPEAKS]);

    await expectSettles(stub.requestControls(REF, TIGHT), 1000);
    await expectSettles(stub.requestLockState(REF, 'locked'), 1000);
    await expectSettles(stub.requestLockState(REF, 'unlocked'), 1000);
    const read = await expectSettles(stub.readCard(REF), 1000);

    expect(read).toEqual({
      kind: 'answered',
      card: {
        bankStatus: 'active',
        lock: 'unlocked',
        controls: TIGHT,
        pendingLock: null,
        pendingControls: null,
      },
    });
  });

  it('does not let a caller change stored values through the objects it passed or received', async () => {
    const { stub } = stubWith([FAST, SPEAKS, 0, FAST, SPEAKS, FAST, SPEAKS]);
    const sent = { ...TIGHT };

    await expectSettles(stub.requestControls(REF, sent), 1000);
    sent.atm = true;
    const first = await expectSettles(stub.readCard(REF), 1000);
    if (first.kind === 'answered') first.card.controls.online = false;
    const second = await expectSettles(stub.readCard(REF), 1000);

    expect(second).toMatchObject({ card: { controls: TIGHT } });
  });

  it('treats an unknown CMS reference as an unexpected error', async () => {
    const { stub } = stubWith([]);

    await expect(stub.readCard('CMS-TEST-9999')).rejects.toThrow(Error);
    await expect(stub.requestLockState('CMS-TEST-9999', 'locked')).rejects.toThrow(Error);
    await expect(stub.requestControls('CMS-TEST-9999', TIGHT)).rejects.toThrow(Error);
  });
});

describe('CmsStub determinism', () => {
  async function scenario(): Promise<unknown[]> {
    const { stub } = stubWith([MID, SPEAKS, APPLY_HALF, SLOW, SILENT, TAKEN, APPLY_HALF, FAST, SPEAKS, FAST, SPEAKS]);
    const results: unknown[] = [];
    results.push(await expectSettles(stub.requestLockState(REF, 'locked'), 2000));
    const silent = watch(stub.requestControls(REF, TIGHT));
    await vi.advanceTimersByTimeAsync(3000);
    results.push(silent.settled());
    results.push(await expectSettles(stub.readCard(REF), 1000));
    await vi.advanceTimersByTimeAsync(60_000);
    results.push(await expectSettles(stub.readCard(REF), 1000));
    return results;
  }

  it('gives the same results for the same random draws', async () => {
    const first = await scenario();
    vi.setSystemTime(START);
    const second = await scenario();

    expect(second).toEqual(first);
  });
});

async function expectSettles<T>(promise: Promise<T>, latencyMs: number): Promise<T> {
  const watched = watch(promise);
  await vi.advanceTimersByTimeAsync(latencyMs);
  return watched.value();
}
