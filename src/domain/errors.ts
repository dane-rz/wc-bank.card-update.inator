export type DomainErrorKind = 'not_found' | 'validation' | 'conflict' | 'unavailable';

export abstract class DomainError extends Error {
  abstract readonly kind: DomainErrorKind;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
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
