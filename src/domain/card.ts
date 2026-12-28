import type { Centavos } from './money.js';

export type CardType = 'credit' | 'debit';

export type LockState = 'locked' | 'unlocked';

export type BankStatus = 'active' | 'blocked' | 'expired' | 'canceled';

export interface Controls {
  online: boolean;
  overseas: boolean;
  atm: boolean;
  perTransactionLimit: Centavos | null;
}

export interface CardRecord {
  id: string;
  customerId: string;
  cmsReference: string;
  type: CardType;
  lastFour: string;
  maxPerTransactionLimit: Centavos;
}

export interface ConfirmedValues {
  lock: LockState;
  bankStatus: BankStatus;
  controls: Controls;
  confirmedAt: Date;
}

type ChangeRecordState = 'pending' | 'unknown';

interface ChangeRecordBase {
  state: ChangeRecordState;
  requestedAt: Date | null;
  acceptedAt: Date | null;
}

export interface StatusChangeRecord extends ChangeRecordBase {
  kind: 'status';
  requested: LockState;
}

export interface ControlsChangeRecord extends ChangeRecordBase {
  kind: 'controls';
  requested: Controls;
}

export type ChangeRecord = StatusChangeRecord | ControlsChangeRecord;

export interface CardState {
  confirmed: ConfirmedValues | null;
  status: StatusChangeRecord | null;
  controls: ControlsChangeRecord | null;
}

export function emptyCardState(): CardState {
  return { confirmed: null, status: null, controls: null };
}

export function isDelayed(record: ChangeRecord, now: Date, delayedAfterMs: number): boolean {
  if (record.state !== 'pending' || record.acceptedAt === null) return false;
  return now.getTime() - record.acceptedAt.getTime() > delayedAfterMs;
}

export function maskedNumber(lastFour: string): string {
  return `**** **** **** ${lastFour}`;
}

export function sameControls(a: Controls, b: Controls): boolean {
  return (
    a.online === b.online &&
    a.overseas === b.overseas &&
    a.atm === b.atm &&
    a.perTransactionLimit === b.perTransactionLimit
  );
}
