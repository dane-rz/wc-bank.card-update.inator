import type { BankStatus, Controls, LockState } from '../card.js';

export interface CmsCardTarget {
  cardId: string;
  cmsReference: string;
}

export interface CmsPending<T> {
  value: T;
  acceptedAt: Date | null;
}

export interface CmsCardSnapshot {
  bankStatus: BankStatus;
  lock: LockState;
  controls: Controls;
  pendingLock: CmsPending<LockState> | null;
  pendingControls: CmsPending<Controls> | null;
}

export type CmsReadResult = { kind: 'answered'; card: CmsCardSnapshot } | { kind: 'no_answer' };

export type CmsRejectReason = { kind: 'bank_status'; bankStatus: BankStatus } | { kind: 'other' };

export type CmsChangeResult =
  | { kind: 'answered'; state: 'pending' | 'applied'; acceptedAt: Date | null }
  | { kind: 'rejected'; reason: CmsRejectReason }
  | { kind: 'no_answer' };

// Assumed vendor behavior, not yet confirmed: a new change replaces a pending change of the
// same kind, and a change equal to the applied value is APPLIED at once and cancels any
// pending change of that kind.
export interface CardManagementSystem {
  readCard(target: CmsCardTarget): Promise<CmsReadResult>;
  requestLockState(target: CmsCardTarget, lock: LockState): Promise<CmsChangeResult>;
  requestControls(target: CmsCardTarget, controls: Controls): Promise<CmsChangeResult>;
}
