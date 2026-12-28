import { describe, expect, it } from 'vitest';
import { ValidationError, type ErrorDetails, type ErrorReason } from '../../../src/domain/errors.js';
import { parseControlsBody } from '../../../src/entrypoints/http/parse-controls.js';

const VALID = { online: true, overseas: false, atm: true, perTransactionLimit: '2500.50' };

function refusal(body: unknown): { reason: ErrorReason; details: ErrorDetails } {
  try {
    parseControlsBody(body);
  } catch (err) {
    if (err instanceof ValidationError) return { reason: err.reason, details: err.details };
    throw err;
  }
  throw new Error('expected the body to be refused');
}

describe('parseControlsBody', () => {
  it('reads all four controls and converts the limit to centavos', () => {
    expect(parseControlsBody(VALID)).toEqual({
      online: true,
      overseas: false,
      atm: true,
      perTransactionLimit: 250_050,
    });
  });

  it.each([
    ['1', 100],
    ['1.5', 150],
    ['1.05', 105],
    ['0.50', 50],
    ['0', 0],
    ['0.00', 0],
    ['999999999999.99', 99_999_999_999_999],
  ])('converts "%s" to %i centavos', (limit, centavos) => {
    expect(parseControlsBody({ ...VALID, perTransactionLimit: limit }).perTransactionLimit).toBe(centavos);
  });

  it('reads null as no limit', () => {
    expect(parseControlsBody({ ...VALID, perTransactionLimit: null }).perTransactionLimit).toBeNull();
  });

  it.each([
    ['a JSON number', 2500.5],
    ['a whole JSON number', 2500],
    ['a third decimal', '10.005'],
    ['a minus sign', '-5'],
    ['a plus sign', '+5'],
    ['text', 'abc'],
    ['a boolean', true],
    ['an empty string', ''],
    ['a trailing point', '25.'],
    ['a leading point', '.5'],
    ['surrounding spaces', ' 25 '],
    ['a thousands separator', '2,500.00'],
    ['more than twelve whole digits', '1234567890123'],
    ['an object', { amount: '1.00' }],
  ])('refuses %s as the limit', (_label, limit) => {
    expect(refusal({ ...VALID, perTransactionLimit: limit })).toEqual({
      reason: 'invalid_limit',
      details: { field: 'perTransactionLimit' },
    });
  });

  it.each([
    ['no body', undefined],
    ['null', null],
    ['an array', [true, false, true, null]],
    ['a string', 'online'],
  ])('refuses %s as an invalid body', (_label, body) => {
    expect(refusal(body)).toEqual({ reason: 'invalid_body', details: { field: 'body' } });
  });

  it.each(['online', 'overseas', 'atm', 'perTransactionLimit'])('refuses a body without %s', (key) => {
    const body: Record<string, unknown> = { ...VALID };
    delete body[key];
    expect(refusal(body)).toEqual({ reason: 'invalid_body', details: { field: 'body' } });
  });

  it.each(['online', 'overseas', 'atm'] as const)('refuses %s when it is not true or false', (field) => {
    expect(refusal({ ...VALID, [field]: 'yes' })).toEqual({ reason: 'invalid_toggle', details: { field } });
    expect(refusal({ ...VALID, [field]: null })).toEqual({ reason: 'invalid_toggle', details: { field } });
  });

  it('ignores keys other than the four controls', () => {
    expect(parseControlsBody({ ...VALID, extra: 'x' })).toEqual({
      online: true,
      overseas: false,
      atm: true,
      perTransactionLimit: 250_050,
    });
  });
});
