import type { BankStatus } from '../../domain/card.js';
import type { ChangeKind, ChangeOutcome, OpenChangeView } from '../../domain/card-service.js';
import type { DomainError, ErrorDetails, ErrorReason, RequestField } from '../../domain/errors.js';
import { formatPesos, type Centavos } from '../../domain/money.js';

export interface ErrorWording {
  status: number;
  code: string;
  message: string;
  field?: RequestField;
}

export const NOT_SIGNED_IN = { code: 'not_signed_in', message: 'Please sign in to continue.' } as const;

export const INTERNAL_ERROR = {
  code: 'internal_error',
  message: 'Something went wrong. Please try again later.',
} as const;

export const ROUTE_NOT_FOUND = { code: 'not_found', message: 'The requested resource was not found.' } as const;

export const MALFORMED_JSON = { code: 'invalid_request', message: 'The request body is not valid JSON.' } as const;

export const UNREADABLE_REQUEST = { code: 'invalid_request', message: 'The request could not be read.' } as const;

export const BODY_ERRORS_BY_STATUS: Readonly<Record<number, { code: string; message: string }>> = {
  413: { code: 'body_too_large', message: 'The request body is too large.' },
  415: { code: 'unsupported_encoding', message: "The request body's character encoding is not supported." },
};

const TOGGLE_LABELS: Record<'online' | 'overseas' | 'atm', string> = {
  online: 'Online transactions',
  overseas: 'Overseas transactions',
  atm: 'ATM withdrawals',
};

const NOT_CHANGEABLE_MESSAGES: Partial<Record<BankStatus, string>> = {
  blocked: 'This card is blocked and cannot be changed. Please contact WC Bank.',
  expired: 'This card has expired and cannot be changed. Please contact WC Bank.',
  canceled: 'This card has been canceled and cannot be changed. Please contact WC Bank.',
};

const NOT_CHANGEABLE_FALLBACK = 'This card cannot be changed right now. Please contact WC Bank.';

function pesosWithSeparators(c: Centavos): string {
  const [whole = '', fraction = ''] = formatPesos(c).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `₱${grouped}.${fraction}`;
}

function invalidRequest(message: string, field: RequestField): ErrorWording {
  return { status: 400, code: 'invalid_request', message, field };
}

function toggleMessage(field: RequestField | undefined): ErrorWording {
  if (field === 'online' || field === 'overseas' || field === 'atm') {
    return invalidRequest(`${TOGGLE_LABELS[field]} must be on or off.`, field);
  }
  return invalidRequest('Each spending control must be on or off.', 'body');
}

function aboveMaximumMessage(maxLimit: Centavos | undefined): string {
  if (maxLimit === undefined) return 'Per-transaction limit is more than this card allows.';
  return `Per-transaction limit cannot be more than ${pesosWithSeparators(maxLimit)} for this card.`;
}

const WORDING: Record<ErrorReason, (details: ErrorDetails) => ErrorWording> = {
  invalid_body: (d) =>
    invalidRequest(
      'Please include Online transactions, Overseas transactions, ATM withdrawals and Per-transaction limit.',
      d.field ?? 'body',
    ),
  invalid_toggle: (d) => toggleMessage(d.field),
  invalid_limit: (d) =>
    invalidRequest(
      'Per-transaction limit must be an amount in pesos with at most two decimal places, such as "2500.50".',
      d.field ?? 'perTransactionLimit',
    ),
  limit_zero: (d) =>
    invalidRequest(
      'Per-transaction limit cannot be ₱0. Choose no limit or an amount of at least ₱1.00.',
      d.field ?? 'perTransactionLimit',
    ),
  limit_below_minimum: (d) =>
    invalidRequest('Per-transaction limit must be at least ₱1.00.', d.field ?? 'perTransactionLimit'),
  limit_above_maximum: (d) => invalidRequest(aboveMaximumMessage(d.maxLimit), d.field ?? 'perTransactionLimit'),
  card_not_found: () => ({ status: 404, code: 'card_not_found', message: 'We could not find that card.' }),
  card_not_changeable: (d) => ({
    status: 409,
    code: 'card_not_changeable',
    message: (d.bankStatus && NOT_CHANGEABLE_MESSAGES[d.bankStatus]) ?? NOT_CHANGEABLE_FALLBACK,
  }),
  change_rejected: () => ({
    status: 409,
    code: 'change_rejected',
    message: 'The card system did not accept this change. Your card is unchanged.',
  }),
  lock_in_progress: () => ({
    status: 409,
    code: 'change_in_progress',
    message: 'Your lock is still being applied. You can unlock the card once it takes effect.',
  }),
  controls_in_progress: () => ({
    status: 409,
    code: 'change_in_progress',
    message: 'Your earlier spending controls change is still being applied. Please try again once it takes effect.',
  }),
  earlier_change_unconfirmed: () => ({
    status: 409,
    code: 'earlier_change_unconfirmed',
    message: 'We are still confirming an earlier change to this card. Please try again in a minute.',
  }),
};

export function errorWording(err: DomainError): ErrorWording | undefined {
  const entry = Object.hasOwn(WORDING, err.reason) ? WORDING[err.reason] : undefined;
  return entry?.(err.details);
}

type OpenState = OpenChangeView['state'];
type StatusKind = Exclude<ChangeKind, 'controls'>;

const OPEN_CHANGE_MESSAGES: Record<ChangeKind, Record<OpenState, string>> = {
  lock: {
    pending:
      'Your lock request was accepted and usually takes effect within about a minute. New transactions are not blocked until then.',
    delayed:
      'Your lock request is taking longer than usual and is not in effect yet. New transactions are not blocked until it takes effect.',
    unknown:
      'We could not confirm your lock request yet. It may still take effect; check the card again shortly. Until it is confirmed, new transactions may not be blocked.',
  },
  unlock: {
    pending:
      'Your unlock request was accepted and usually takes effect within about a minute. New transactions stay blocked until then.',
    delayed:
      'Your unlock request is taking longer than usual and is not in effect yet. New transactions stay blocked until it takes effect.',
    unknown: 'We could not confirm your unlock request yet. It may still take effect; check the card again shortly.',
  },
  controls: {
    pending: 'Your spending controls change was accepted and usually takes effect within about a minute.',
    delayed: 'Your spending controls change is taking longer than usual and is not in effect yet.',
    unknown:
      'We could not confirm your spending controls change yet. It may still take effect; check the card again shortly.',
  },
};

const IN_PROGRESS_MESSAGES: Record<StatusKind, Record<Exclude<OpenState, 'unknown'>, string>> = {
  lock: {
    pending: 'Your lock request is already being applied. New transactions are not blocked until it takes effect.',
    delayed:
      'Your lock request is already being applied but is taking longer than usual. New transactions are not blocked until it takes effect.',
  },
  unlock: {
    pending: 'Your unlock request is already being applied. New transactions stay blocked until it takes effect.',
    delayed:
      'Your unlock request is already being applied but is taking longer than usual. New transactions stay blocked until it takes effect.',
  },
};

const APPLIED_MESSAGES: Record<StatusKind, Record<'applied' | 'already_in_effect', string>> = {
  lock: {
    applied: 'Your card is locked. New transactions are blocked.',
    already_in_effect: 'Your card is already locked. New transactions are blocked.',
  },
  unlock: {
    applied: 'Your card is unlocked. New transactions are no longer blocked by the lock.',
    already_in_effect: 'Your card is already unlocked.',
  },
};

const UNLOCK_CANCELED = 'Your card is locked and your unlock request was canceled. New transactions are blocked.';
const CONTROLS_APPLIED = 'Your spending controls are saved and active.';
const CONTROLS_APPLIED_WHILE_LOCKED = 'Your spending controls are saved and active once the card is unlocked.';

export function openChangeMessage(kind: ChangeKind, state: OpenState): string {
  return OPEN_CHANGE_MESSAGES[kind][state];
}

export function outcomeMessage(change: ChangeOutcome['change'], lockedForControls: boolean): string {
  const { kind, state, note } = change;
  if (state === 'applied') {
    if (kind === 'controls') return lockedForControls ? CONTROLS_APPLIED_WHILE_LOCKED : CONTROLS_APPLIED;
    if (kind === 'lock' && note === 'unlock_canceled') return UNLOCK_CANCELED;
    return APPLIED_MESSAGES[kind][note === 'already_in_effect' ? 'already_in_effect' : 'applied'];
  }
  if (note === 'already_in_progress' && kind !== 'controls' && state !== 'unknown') {
    return IN_PROGRESS_MESSAGES[kind][state];
  }
  return openChangeMessage(kind, state);
}

const PHILIPPINE_OFFSET_MS = 8 * 60 * 60 * 1000;

function confirmedTime(at: Date): string {
  const iso = new Date(at.getTime() + PHILIPPINE_OFFSET_MS).toISOString();
  return `${iso.slice(0, 10)} at ${iso.slice(11, 16)} Philippine time`;
}

export function staleNotice(confirmedAt: Date | null): string {
  const confirmed =
    confirmedAt === null
      ? 'Nothing has been confirmed for this card yet.'
      : `The values shown were last confirmed on ${confirmedTime(confirmedAt)}.`;
  return `We could not reach the card system just now. ${confirmed} Any changes shown are as last known.`;
}
