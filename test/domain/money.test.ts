import { describe, it, expect } from 'vitest';
import { ValidationError } from '../../src/domain/errors.js';
import {
  MIN_LIMIT_CENTAVOS,
  checkLimitAgainstMaximum,
  checkLimitWithoutCard,
  formatPesos,
} from '../../src/domain/money.js';

describe('formatPesos', () => {
  it('formats pesos and centavos with two decimal places', () => {
    expect(formatPesos(250050)).toBe('2500.50');
  });

  it('formats the smallest allowed limit as one peso', () => {
    expect(formatPesos(MIN_LIMIT_CENTAVOS)).toBe('1.00');
  });

  it('pads a single-digit centavo amount', () => {
    expect(formatPesos(5)).toBe('0.05');
  });

  it('formats zero and whole pesos', () => {
    expect(formatPesos(0)).toBe('0.00');
    expect(formatPesos(5000000)).toBe('50000.00');
  });

  it('stays exact for large amounts', () => {
    expect(formatPesos(999999999999)).toBe('9999999999.99');
  });
});

describe('checkLimitWithoutCard', () => {
  it('accepts no limit', () => {
    expect(() => checkLimitWithoutCard(null)).not.toThrow();
  });

  it('accepts exactly one peso and more', () => {
    expect(() => checkLimitWithoutCard(100)).not.toThrow();
    expect(() => checkLimitWithoutCard(250050)).not.toThrow();
  });

  it('refuses zero with its own reason', () => {
    expect(() => checkLimitWithoutCard(0)).toThrow(
      expect.objectContaining({ kind: 'validation', reason: 'limit_zero' }),
    );
  });

  it.each([1, 50, 99])('refuses %i centavos as below the minimum', (limit) => {
    expect(() => checkLimitWithoutCard(limit)).toThrow(
      expect.objectContaining({ kind: 'validation', reason: 'limit_below_minimum' }),
    );
  });

  it('throws a ValidationError', () => {
    expect(() => checkLimitWithoutCard(50)).toThrow(ValidationError);
  });
});

describe('checkLimitAgainstMaximum', () => {
  it('accepts no limit', () => {
    expect(() => checkLimitAgainstMaximum(null, 5000000)).not.toThrow();
  });

  it('accepts a limit equal to the maximum', () => {
    expect(() => checkLimitAgainstMaximum(5000000, 5000000)).not.toThrow();
  });

  it('refuses a limit one centavo above the maximum and reports the maximum', () => {
    expect(() => checkLimitAgainstMaximum(5000001, 5000000)).toThrow(
      expect.objectContaining({ kind: 'validation', reason: 'limit_above_maximum', details: { maxLimit: 5000000 } }),
    );
  });
});
