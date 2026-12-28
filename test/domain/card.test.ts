import { describe, it, expect } from 'vitest';
import {
  emptyCardState,
  isDelayed,
  maskedNumber,
  sameControls,
  type ChangeRecord,
  type Controls,
} from '../../src/domain/card.js';

const DELAYED_AFTER_MS = 60_000;
const acceptedAt = new Date('2030-01-01T00:00:00.000Z');

function pendingLock(overrides: Partial<Pick<ChangeRecord, 'state' | 'acceptedAt'>> = {}): ChangeRecord {
  return {
    kind: 'status',
    requested: 'locked',
    state: 'pending',
    requestedAt: acceptedAt,
    acceptedAt,
    ...overrides,
  };
}

function at(msAfterAccepted: number): Date {
  return new Date(acceptedAt.getTime() + msAfterAccepted);
}

describe('emptyCardState', () => {
  it('starts with no confirmed values and no open changes', () => {
    expect(emptyCardState()).toEqual({ confirmed: null, status: null, controls: null });
  });

  it('returns a new object each time', () => {
    expect(emptyCardState()).not.toBe(emptyCardState());
  });
});

describe('isDelayed', () => {
  it('is false for a pending change exactly at the threshold', () => {
    expect(isDelayed(pendingLock(), at(DELAYED_AFTER_MS), DELAYED_AFTER_MS)).toBe(false);
  });

  it('is true for a pending change past the threshold', () => {
    expect(isDelayed(pendingLock(), at(DELAYED_AFTER_MS + 1), DELAYED_AFTER_MS)).toBe(true);
  });

  it('is false for a pending change with no accepted time', () => {
    expect(isDelayed(pendingLock({ acceptedAt: null }), at(10 * DELAYED_AFTER_MS), DELAYED_AFTER_MS)).toBe(false);
  });

  it('is false for an unknown change however old it is', () => {
    expect(isDelayed(pendingLock({ state: 'unknown' }), at(10 * DELAYED_AFTER_MS), DELAYED_AFTER_MS)).toBe(false);
  });
});

describe('maskedNumber', () => {
  it('shows only the last four digits', () => {
    expect(maskedNumber('4242')).toBe('**** **** **** 4242');
  });
});

describe('sameControls', () => {
  const base: Controls = { online: true, overseas: false, atm: true, perTransactionLimit: 500000 };

  it('is true when all four values match', () => {
    expect(sameControls(base, { ...base })).toBe(true);
  });

  it.each([
    ['online', { online: false }],
    ['overseas', { overseas: true }],
    ['atm', { atm: false }],
    ['limit', { perTransactionLimit: 500001 }],
    ['limit removed', { perTransactionLimit: null }],
  ] as const)('is false when %s differs', (_name, change) => {
    expect(sameControls(base, { ...base, ...change })).toBe(false);
  });

  it('treats two "no limit" values as equal', () => {
    expect(sameControls({ ...base, perTransactionLimit: null }, { ...base, perTransactionLimit: null })).toBe(true);
  });
});
