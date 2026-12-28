import type { BankStatus } from './card.js';
import type { Centavos } from './money.js';

export type DomainErrorKind = 'not_found' | 'validation' | 'conflict' | 'unavailable';

export type ErrorReason =
  | 'invalid_body'
  | 'invalid_toggle'
  | 'invalid_limit'
  | 'limit_zero'
  | 'limit_below_minimum'
  | 'limit_above_maximum'
  | 'card_not_found'
  | 'card_not_changeable'
  | 'change_rejected'
  | 'lock_in_progress'
  | 'controls_in_progress'
  | 'earlier_change_unconfirmed';

export type RequestField = 'body' | 'online' | 'overseas' | 'atm' | 'perTransactionLimit';

export interface ErrorDetails {
  field?: RequestField;
  bankStatus?: BankStatus;
  maxLimit?: Centavos;
}

export abstract class DomainError extends Error {
  abstract readonly kind: DomainErrorKind;
  readonly reason: ErrorReason;
  readonly details: ErrorDetails;

  constructor(reason: ErrorReason, internalMessage: string, details: ErrorDetails = {}) {
    super(internalMessage);
    this.name = new.target.name;
    this.reason = reason;
    this.details = details;
  }
}

export class NotFoundError extends DomainError {
  readonly kind = 'not_found';
}

export class ValidationError extends DomainError {
  readonly kind = 'validation';
}

export class ConflictError extends DomainError {
  readonly kind = 'conflict';
}

export class UnavailableError extends DomainError {
  readonly kind = 'unavailable';
}
