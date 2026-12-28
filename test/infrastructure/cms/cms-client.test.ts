import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { Controls, LockState } from '../../../src/domain/card.js';
import type { CmsCardSnapshot } from '../../../src/domain/ports/cms.js';
import { SystemClock } from '../../../src/infrastructure/clock/system-clock.js';
import { CmsClient } from '../../../src/infrastructure/cms/cms-client.js';
import { CmsStub } from '../../../src/infrastructure/cms/cms-stub.js';
import type { CmsVendor, VendorChangeAnswer, VendorReadAnswer } from '../../../src/infrastructure/cms/cms-vendor.js';
import { CaptureLogger } from '../../support/capture-logger.js';

const START = new Date('2026-12-28T00:00:00.000Z');
const TARGET = { cardId: 'card-001', cmsReference: 'CMS-SECRET-7F3A' };
const TIMEOUT_MS = 5000;
const CONTROLS: Controls = { online: true, overseas: false, atm: false, perTransactionLimit: 123_456 };
const SNAPSHOT: CmsCardSnapshot = {
  bankStatus: 'active',
  lock: 'unlocked',
  controls: CONTROLS,
  pendingLock: null,
  pendingControls: null,
};

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class ScriptedVendor implements CmsVendor {
  readonly calls: { op: string; args: unknown[] }[] = [];
  read = deferred<VendorReadAnswer>();
  change = deferred<VendorChangeAnswer>();
  throwNow: Error | null = null;

  readCard(cmsReference: string): Promise<VendorReadAnswer> {
    this.calls.push({ op: 'readCard', args: [cmsReference] });
    if (this.throwNow !== null) throw this.throwNow;
    return this.read.promise;
  }
  requestLockState(cmsReference: string, lock: LockState): Promise<VendorChangeAnswer> {
    this.calls.push({ op: 'requestLockState', args: [cmsReference, lock] });
    if (this.throwNow !== null) throw this.throwNow;
    return this.change.promise;
  }
  requestControls(cmsReference: string, controls: Controls): Promise<VendorChangeAnswer> {
    this.calls.push({ op: 'requestControls', args: [cmsReference, controls] });
    if (this.throwNow !== null) throw this.throwNow;
    return this.change.promise;
  }
}

function clientWith(vendor: CmsVendor): { client: CmsClient; logger: CaptureLogger } {
  const logger = new CaptureLogger();
  const client = new CmsClient({ vendor, timeoutMs: TIMEOUT_MS, clock: new SystemClock(), logger });
  return { client, logger };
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

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CmsClient answers within the timeout', () => {
  it('passes a read answer through and logs the call with the app card ID', async () => {
    const vendor = new ScriptedVendor();
    const { client, logger } = clientWith(vendor);

    const read = watch(client.readCard(TARGET));
    await vi.advanceTimersByTimeAsync(1500);
    vendor.read.resolve({ kind: 'answered', card: SNAPSHOT });
    await vi.advanceTimersByTimeAsync(0);

    expect(read.value()).toEqual({ kind: 'answered', card: SNAPSHOT });
    expect(vendor.calls).toEqual([{ op: 'readCard', args: ['CMS-SECRET-7F3A'] }]);
    expect(logger.entries).toEqual([
      {
        level: 'info',
        event: 'cms_call',
        fields: { operation: 'read_card', cardId: 'card-001', durationMs: 1500, result: 'answered' },
      },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['pending', { kind: 'answered', state: 'pending', acceptedAt: START }],
    ['applied', { kind: 'answered', state: 'applied', acceptedAt: START }],
    ['rejected', { kind: 'rejected', reason: { kind: 'bank_status', bankStatus: 'blocked' } }],
  ] as const)('passes a change answer through and logs its result: %s', async (result, answer) => {
    const vendor = new ScriptedVendor();
    const { client, logger } = clientWith(vendor);

    const lock = client.requestLockState(TARGET, 'locked');
    vendor.change.resolve(answer);

    expect(await lock).toEqual(answer);
    expect(vendor.calls).toEqual([{ op: 'requestLockState', args: ['CMS-SECRET-7F3A', 'locked'] }]);
    expect(logger.entries).toEqual([
      {
        level: 'info',
        event: 'cms_call',
        fields: { operation: 'request_lock_state', cardId: 'card-001', durationMs: 0, result },
      },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('forwards controls with only the CMS reference', async () => {
    const vendor = new ScriptedVendor();
    const { client } = clientWith(vendor);

    const controls = client.requestControls(TARGET, CONTROLS);
    vendor.change.resolve({ kind: 'answered', state: 'pending', acceptedAt: START });
    await controls;

    expect(vendor.calls).toEqual([{ op: 'requestControls', args: ['CMS-SECRET-7F3A', CONTROLS] }]);
  });
});

describe('CmsClient with no answer', () => {
  it('turns silence into no answer at exactly the timeout', async () => {
    const vendor = new ScriptedVendor();
    const { client, logger } = clientWith(vendor);

    const lock = watch(client.requestLockState(TARGET, 'locked'));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(lock.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(lock.value()).toEqual({ kind: 'no_answer' });
    expect(logger.entries).toEqual([
      {
        level: 'info',
        event: 'cms_call',
        fields: {
          operation: 'request_lock_state',
          cardId: 'card-001',
          durationMs: TIMEOUT_MS,
          result: 'no_answer',
        },
      },
      {
        level: 'warn',
        event: 'cms_no_answer',
        fields: { operation: 'request_lock_state', cardId: 'card-001', timeoutMs: TIMEOUT_MS },
      },
    ]);
  });

  it('ignores an answer that arrives after the timeout', async () => {
    const vendor = new ScriptedVendor();
    const { client, logger } = clientWith(vendor);

    const read = watch(client.readCard(TARGET));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    vendor.read.resolve({ kind: 'answered', card: SNAPSHOT });
    await vi.advanceTimersByTimeAsync(1000);

    expect(read.value()).toEqual({ kind: 'no_answer' });
    expect(logger.entries).toHaveLength(2);
  });

  it('ignores a failure that arrives after the timeout', async () => {
    const vendor = new ScriptedVendor();
    const { client } = clientWith(vendor);

    const read = watch(client.readCard(TARGET));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    vendor.read.reject(new Error('late failure'));
    await vi.advanceTimersByTimeAsync(1000);

    expect(read.value()).toEqual({ kind: 'no_answer' });
  });

  it('reports a silent stub call as no answer', async () => {
    // Latency 2000 ms, then a silence draw below the no-answer rate.
    const draws = [0.5, 0.05];
    const stub = new CmsStub({
      clock: new SystemClock(),
      random: () => draws.shift() ?? 1,
      minLatencyMs: 1000,
      maxLatencyMs: 3000,
      noAnswerRate: 0.1,
      maxApplyDelayMs: 60_000,
    });
    stub.seed(TARGET.cmsReference, {
      bankStatus: 'active',
      lock: 'unlocked',
      controls: CONTROLS,
    });
    const { client } = clientWith(stub);

    const read = watch(client.readCard(TARGET));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);

    expect(read.value()).toEqual({ kind: 'no_answer' });
  });
});

describe('CmsClient with a vendor failure', () => {
  it('rejects with the vendor error when the vendor promise rejects', async () => {
    const vendor = new ScriptedVendor();
    const { client, logger } = clientWith(vendor);
    const failure = new Error('vendor broke');

    const lock = client.requestLockState(TARGET, 'locked');
    vendor.change.reject(failure);

    await expect(lock).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
    expect(logger.entries).toEqual([
      {
        level: 'warn',
        event: 'cms_call',
        fields: { operation: 'request_lock_state', cardId: 'card-001', durationMs: 0, result: 'error' },
      },
    ]);
  });

  it('rejects with the vendor error when the vendor throws at once', async () => {
    const vendor = new ScriptedVendor();
    const failure = new Error('vendor broke at once');
    vendor.throwNow = failure;
    const { client } = clientWith(vendor);

    await expect(client.readCard(TARGET)).rejects.toBe(failure);
    await expect(client.requestControls(TARGET, CONTROLS)).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('CmsClient logs', () => {
  it('never logs the CMS reference or the values requested', async () => {
    const vendor = new ScriptedVendor();
    const { client, logger } = clientWith(vendor);

    const read = client.readCard(TARGET);
    vendor.read.resolve({ kind: 'answered', card: SNAPSHOT });
    await read;
    const controls = client.requestControls(TARGET, CONTROLS);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    await controls;

    const logged = JSON.stringify(logger.entries);
    expect(logged).toContain('card-001');
    expect(logged).not.toContain('CMS-SECRET-7F3A');
    expect(logged).not.toContain('123456');
    expect(logged).not.toContain('perTransactionLimit');
  });
});
