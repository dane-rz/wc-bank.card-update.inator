import type { Controls } from '../../domain/card.js';
import { ValidationError } from '../../domain/errors.js';
import type { Centavos } from '../../domain/money.js';

const TOGGLES = ['online', 'overseas', 'atm'] as const;
const REQUIRED_KEYS = [...TOGGLES, 'perTransactionLimit'] as const;
const LIMIT_PATTERN = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLimit(value: unknown): Centavos | null {
  if (value === null) return null;
  const match = typeof value === 'string' ? LIMIT_PATTERN.exec(value) : null;
  if (match === null) {
    throw new ValidationError('invalid_limit', 'per-transaction limit is not a peso amount string', {
      field: 'perTransactionLimit',
    });
  }
  const [, whole = '', fraction = ''] = match;
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function parseControlsBody(body: unknown): Controls {
  if (!isPlainObject(body) || REQUIRED_KEYS.some((key) => !Object.hasOwn(body, key))) {
    throw new ValidationError('invalid_body', 'controls body is not an object with all four controls', {
      field: 'body',
    });
  }
  for (const field of TOGGLES) {
    if (typeof body[field] !== 'boolean') {
      throw new ValidationError('invalid_toggle', `${field} is not a boolean`, { field });
    }
  }
  return {
    online: body['online'] as boolean,
    overseas: body['overseas'] as boolean,
    atm: body['atm'] as boolean,
    perTransactionLimit: parseLimit(body['perTransactionLimit']),
  };
}
