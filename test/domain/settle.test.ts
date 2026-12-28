import { describe, it, expect } from 'vitest';
import {
  emptyCardState,
  type CardState,
  type Controls,
  type ControlsChangeRecord,
  type StatusChangeRecord,
} from '../../src/domain/card.js';
import type { CmsCardSnapshot } from '../../src/domain/ports/cms.js';
import { settle } from '../../src/domain/settle.js';
import { CaptureLogger } from '../support/capture-logger.js';

const NOW = new Date('2026-12-28T09:10:00.000Z');
const SENT = new Date('2026-12-28T09:00:00.000Z');
const ACCEPTED = new Date('2026-12-28T09:00:02.000Z');
const CMS_ACCEPTED = new Date('2026-12-28T09:00:03.000Z');
const CARD_ID = 'card-001';

const APPLIED_CONTROLS: Controls = { online: true, overseas: true, atm: true, perTransactionLimit: null };
const NEW_CONTROLS: Controls = { online: true, overseas: false, atm: false, perTransactionLimit: 500_000 };
const OTHER_CONTROLS: Controls = { online: false, overseas: false, atm: false, perTransactionLimit: 100 };

function snapshot(overrides: Partial<CmsCardSnapshot> = {}): CmsCardSnapshot {
  return {
    bankStatus: 'active',
    lock: 'unlocked',
    controls: APPLIED_CONTROLS,
    pendingLock: null,
    pendingControls: null,
    ...overrides,
  };
}

function lockRecord(overrides: Partial<StatusChangeRecord> = {}): StatusChangeRecord {
  return {
    kind: 'status',
    requested: 'locked',
    state: 'pending',
    requestedAt: SENT,
    acceptedAt: ACCEPTED,
    ...overrides,
  };
}

function controlsRecord(overrides: Partial<ControlsChangeRecord> = {}): ControlsChangeRecord {
  return {
    kind: 'controls',
    requested: NEW_CONTROLS,
    state: 'pending',
    requestedAt: SENT,
    acceptedAt: ACCEPTED,
    ...overrides,
  };
}

function withRecords(records: Partial<Pick<CardState, 'status' | 'controls'>>): CardState {
  return { ...emptyCardState(), ...records };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

function run(state: CardState, read: CmsCardSnapshot): { result: CardState; logger: CaptureLogger } {
  const logger = new CaptureLogger();
  const result = settle(deepFreeze(state), deepFreeze(read), NOW, logger, CARD_ID);
  return { result, logger };
}

describe('settle: confirmed values', () => {
  it('takes the confirmed values from the read-back and stamps them with the read time', () => {
    const { result } = run(emptyCardState(), snapshot({ lock: 'locked', bankStatus: 'blocked' }));
    expect(result.confirmed).toEqual({
      lock: 'locked',
      bankStatus: 'blocked',
      controls: APPLIED_CONTROLS,
      confirmedAt: NOW,
    });
  });

  it('copies the controls rather than sharing them with the read-back', () => {
    const read = snapshot();
    const { result } = run(emptyCardState(), read);
    expect(result.confirmed?.controls).not.toBe(read.controls);
  });

  it('leaves the stored state untouched', () => {
    const state = withRecords({ status: lockRecord({ state: 'unknown' }), controls: controlsRecord() });
    const before = structuredClone(state);
    run(state, snapshot({ lock: 'locked', controls: NEW_CONTROLS }));
    expect(state).toEqual(before);
  });
});

describe('settle: the service holds an open record', () => {
  it('keeps a pending lock pending while the card system still reports it pending', () => {
    const { result, logger } = run(
      withRecords({ status: lockRecord() }),
      snapshot({ pendingLock: { value: 'locked', acceptedAt: CMS_ACCEPTED } }),
    );
    expect(result.status).toEqual(lockRecord({ acceptedAt: CMS_ACCEPTED }));
    expect(logger.events('change_settled')).toEqual([]);
  });

  it('turns an unknown lock into a pending one when the card system reports it pending', () => {
    const { result, logger } = run(
      withRecords({ status: lockRecord({ state: 'unknown', acceptedAt: null }) }),
      snapshot({ pendingLock: { value: 'locked', acceptedAt: CMS_ACCEPTED } }),
    );
    expect(result.status).toEqual(lockRecord({ state: 'pending', acceptedAt: CMS_ACCEPTED }));
    expect(logger.events('change_settled')).toEqual([]);
  });

  it('settles a lock as applied when the card is locked and nothing is pending, and logs it', () => {
    const { result, logger } = run(withRecords({ status: lockRecord() }), snapshot({ lock: 'locked' }));
    expect(result.status).toBeNull();
    expect(logger.events('change_settled')).toEqual([
      { cardId: CARD_ID, kind: 'status', from: 'pending', to: 'applied', why: 'value_applied_at_cms' },
    ]);
  });

  it('settles an unknown lock as applied when the card is locked', () => {
    const { result, logger } = run(
      withRecords({ status: lockRecord({ state: 'unknown', acceptedAt: null }) }),
      snapshot({ lock: 'locked' }),
    );
    expect(result.status).toBeNull();
    expect(logger.events('change_settled')).toEqual([
      { cardId: CARD_ID, kind: 'status', from: 'unknown', to: 'applied', why: 'value_applied_at_cms' },
    ]);
  });

  it('settles an unknown lock as not taken effect when the card system shows neither it applied nor pending', () => {
    const { result, logger } = run(
      withRecords({ status: lockRecord({ state: 'unknown', acceptedAt: null }) }),
      snapshot({ lock: 'unlocked' }),
    );
    expect(result.status).toBeNull();
    expect(logger.events('change_settled')).toEqual([
      {
        cardId: CARD_ID,
        kind: 'status',
        from: 'unknown',
        to: 'did_not_take_effect',
        why: 'value_not_pending_or_applied_at_cms',
      },
    ]);
  });

  it('makes a pending unlock the open change when an unknown lock never reached the card system', () => {
    const { result, logger } = run(
      withRecords({ status: lockRecord({ state: 'unknown', acceptedAt: null }) }),
      snapshot({ lock: 'locked', pendingLock: { value: 'unlocked', acceptedAt: CMS_ACCEPTED } }),
    );
    expect(result.status).toEqual({
      kind: 'status',
      requested: 'unlocked',
      state: 'pending',
      requestedAt: null,
      acceptedAt: CMS_ACCEPTED,
    });
    expect(logger.events('change_settled')).toEqual([
      {
        cardId: CARD_ID,
        kind: 'status',
        from: 'unknown',
        to: 'did_not_take_effect',
        why: 'other_value_pending_at_cms',
      },
    ]);
  });

  it('settles controls by comparing all four values', () => {
    const { result, logger } = run(
      withRecords({ controls: controlsRecord() }),
      snapshot({ controls: { ...NEW_CONTROLS } }),
    );
    expect(result.controls).toBeNull();
    expect(logger.events('change_settled')).toEqual([
      { cardId: CARD_ID, kind: 'controls', from: 'pending', to: 'applied', why: 'value_applied_at_cms' },
    ]);
  });

  it('settles controls as not taken effect when only some of the four values match', () => {
    const { result, logger } = run(
      withRecords({ controls: controlsRecord({ state: 'unknown' }) }),
      snapshot({ controls: { ...NEW_CONTROLS, perTransactionLimit: null } }),
    );
    expect(result.controls).toBeNull();
    expect(logger.events('change_settled')[0]).toMatchObject({ kind: 'controls', to: 'did_not_take_effect' });
  });

  it('keeps a pending controls change pending, as a copy of the reported value', () => {
    const read = snapshot({ pendingControls: { value: { ...NEW_CONTROLS }, acceptedAt: CMS_ACCEPTED } });
    const { result } = run(withRecords({ controls: controlsRecord() }), read);
    expect(result.controls).toEqual(controlsRecord({ acceptedAt: CMS_ACCEPTED }));
    expect(result.controls?.requested).not.toBe(read.pendingControls?.value);
  });

  it('settles each kind on its own', () => {
    const { result, logger } = run(
      withRecords({ status: lockRecord(), controls: controlsRecord() }),
      snapshot({ lock: 'locked', pendingControls: { value: NEW_CONTROLS, acceptedAt: CMS_ACCEPTED } }),
    );
    expect(result.status).toBeNull();
    expect(result.controls?.state).toBe('pending');
    expect(logger.events('change_settled')).toHaveLength(1);
  });
});

describe('settle: accepted time of a pending value', () => {
  it('uses the card system accepted time when it gives one', () => {
    const { result } = run(emptyCardState(), snapshot({ pendingLock: { value: 'locked', acceptedAt: CMS_ACCEPTED } }));
    expect(result.status).toEqual({
      kind: 'status',
      requested: 'locked',
      state: 'pending',
      requestedAt: null,
      acceptedAt: CMS_ACCEPTED,
    });
  });

  it('uses the read time for a pending value first seen without an accepted time', () => {
    const { result } = run(emptyCardState(), snapshot({ pendingLock: { value: 'locked', acceptedAt: null } }));
    expect(result.status?.acceptedAt).toEqual(NOW);
    expect(result.status?.requestedAt).toBeNull();
  });

  it('keeps the accepted time of a record that already holds the same pending value', () => {
    const { result } = run(
      withRecords({ status: lockRecord({ requestedAt: null, acceptedAt: ACCEPTED }) }),
      snapshot({ pendingLock: { value: 'locked', acceptedAt: null } }),
    );
    expect(result.status?.acceptedAt).toEqual(ACCEPTED);
  });

  it('uses the send time of an unknown record holding the same value when no accepted time is known', () => {
    const { result } = run(
      withRecords({ status: lockRecord({ state: 'unknown', acceptedAt: null }) }),
      snapshot({ pendingLock: { value: 'locked', acceptedAt: null } }),
    );
    expect(result.status).toEqual(lockRecord({ acceptedAt: SENT }));
  });

  it('uses the earliest time the service held for that kind when the pending value is a different one', () => {
    const { result } = run(
      withRecords({ status: lockRecord({ state: 'unknown', requestedAt: SENT, acceptedAt: null }) }),
      snapshot({ lock: 'locked', pendingLock: { value: 'unlocked', acceptedAt: null } }),
    );
    expect(result.status).toEqual({
      kind: 'status',
      requested: 'unlocked',
      state: 'pending',
      requestedAt: null,
      acceptedAt: SENT,
    });
  });
});

describe('settle: logging', () => {
  it('never logs the requested values', () => {
    const { logger } = run(
      withRecords({ controls: controlsRecord({ requested: OTHER_CONTROLS }) }),
      snapshot({ controls: NEW_CONTROLS }),
    );
    const logged = JSON.stringify(logger.entries);
    expect(logged).not.toContain('perTransactionLimit');
    expect(logged).not.toContain('500000');
  });
});
