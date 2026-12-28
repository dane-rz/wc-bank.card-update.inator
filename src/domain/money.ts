import { ValidationError } from './errors.js';

export type Centavos = number;

export const MIN_LIMIT_CENTAVOS: Centavos = 100;

export function formatPesos(c: Centavos): string {
  const pesos = Math.trunc(c / 100);
  const centavos = c % 100;
  return `${pesos}.${String(centavos).padStart(2, '0')}`;
}

export function checkLimitWithoutCard(limit: Centavos | null): void {
  if (limit === null) return;
  if (limit === 0) {
    throw new ValidationError('limit_zero', 'per-transaction limit is zero');
  }
  if (limit < MIN_LIMIT_CENTAVOS) {
    throw new ValidationError('limit_below_minimum', `per-transaction limit ${limit} centavos is below the minimum`);
  }
}

export function checkLimitAgainstMaximum(limit: Centavos | null, max: Centavos): void {
  if (limit === null || limit <= max) return;
  throw new ValidationError(
    'limit_above_maximum',
    `per-transaction limit ${limit} centavos is above the card maximum ${max}`,
    { maxLimit: max },
  );
}
