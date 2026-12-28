import { describe, it, expect } from 'vitest';
import {
  ConflictError,
  DomainError,
  NotFoundError,
  UnavailableError,
  ValidationError,
} from '../../src/domain/errors.js';

describe('DomainError', () => {
  it('carries a fixed reason and keeps the message internal text', () => {
    const err = new NotFoundError('card_not_found', 'no card card-999 for cust-001');
    expect(err.reason).toBe('card_not_found');
    expect(err.message).toBe('no card card-999 for cust-001');
    expect(err.details).toEqual({});
  });

  it('carries the details it was given', () => {
    const err = new ConflictError('card_not_changeable', 'card is expired', { bankStatus: 'expired' });
    expect(err.details).toEqual({ bankStatus: 'expired' });
  });

  it.each([
    [new NotFoundError('card_not_found', 'x'), 'not_found', 'NotFoundError'],
    [new ValidationError('limit_zero', 'x', { field: 'perTransactionLimit' }), 'validation', 'ValidationError'],
    [new ConflictError('lock_in_progress', 'x'), 'conflict', 'ConflictError'],
    [new UnavailableError('change_rejected', 'x'), 'unavailable', 'UnavailableError'],
  ] as const)('keeps its kind and class name (%#)', (err, kind, name) => {
    expect(err).toBeInstanceOf(DomainError);
    expect(err).toBeInstanceOf(Error);
    expect(err.kind).toBe(kind);
    expect(err.name).toBe(name);
  });
});
