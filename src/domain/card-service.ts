import {
  isDelayed,
  maskedNumber,
  type CardRecord,
  type CardState,
  type CardType,
  type ChangeRecord,
  type ConfirmedValues,
  type Controls,
  type LockState,
} from './card.js';
import { CardQueue } from './card-queue.js';
import { ConflictError, NotFoundError } from './errors.js';
import { checkLimitAgainstMaximum, checkLimitWithoutCard, type Centavos } from './money.js';
import type { CardRepository } from './ports/card-repository.js';
import type { Clock } from './ports/clock.js';
import type { CardManagementSystem, CmsCardSnapshot, CmsCardTarget, CmsChangeResult } from './ports/cms.js';
import type { Logger } from './ports/logger.js';
import { settle } from './settle.js';

export interface CardServiceDeps {
  repository: CardRepository;
  cms: CardManagementSystem;
  clock: Clock;
  logger: Logger;
  delayedAfterMs: number;
}

export type ChangeKind = 'lock' | 'unlock' | 'controls';

export interface OpenChangeView {
  kind: ChangeKind;
  state: 'pending' | 'delayed' | 'unknown';
  requestedAt: Date | null;
  requested?: Controls;
}

export interface CardView {
  id: string;
  type: CardType;
  maskedNumber: string;
  maxPerTransactionLimit: Centavos;
  canBeChanged: boolean | null;
  fresh: boolean;
  confirmedAt: Date | null;
  confirmed: Omit<ConfirmedValues, 'confirmedAt'> | null;
  changes: OpenChangeView[];
}

export type ChangeNote = 'already_in_effect' | 'already_in_progress' | 'unlock_canceled';

export interface ChangeOutcome {
  change: {
    kind: ChangeKind;
    state: 'applied' | 'pending' | 'delayed' | 'unknown';
    note: ChangeNote | null;
  };
  view: CardView;
  lockedForControls: boolean;
}

interface ReadBack {
  state: CardState;
  fresh: boolean;
  snapshot: CmsCardSnapshot | null;
}

type RequestedChange = { kind: 'status'; requested: LockState } | { kind: 'controls'; requested: Controls };

export class CardService {
  private readonly queue = new CardQueue();

  constructor(private readonly deps: CardServiceDeps) {}

  async view(customerId: string, cardId: string): Promise<CardView> {
    const record = this.ownedRecord(customerId, cardId);
    return this.queue.run(record.id, async () => {
      const read = await this.readBack(record);
      return this.toView(record, read.state, read.fresh);
    });
  }

  async lock(customerId: string, cardId: string): Promise<ChangeOutcome> {
    const record = this.ownedRecord(customerId, cardId);
    return this.queue.run(record.id, async () => {
      const read = await this.readBack(record);
      const open = read.state.status;
      this.checkBankStatus(read);
      if (open?.requested === 'locked' && open.state === 'pending') {
        return this.withoutSending(record, read, 'lock', open, 'already_in_progress');
      }
      if (read.snapshot?.lock === 'locked' && open === null) {
        return this.withoutSending(record, read, 'lock', null, 'already_in_effect');
      }
      const unlockPendingAtCms = read.snapshot?.pendingLock?.value === 'unlocked';
      const outcome = await this.send(record, read, 'lock', { kind: 'status', requested: 'locked' }, false);
      if (unlockPendingAtCms && outcome.change.state === 'applied') outcome.change.note = 'unlock_canceled';
      return outcome;
    });
  }

  async unlock(customerId: string, cardId: string): Promise<ChangeOutcome> {
    const record = this.ownedRecord(customerId, cardId);
    return this.queue.run(record.id, async () => {
      const read = await this.readBack(record);
      const open = read.state.status;
      this.checkBankStatus(read);
      this.refuseWhileUnconfirmed(read);
      if (open?.requested === 'locked' && open.state === 'pending') {
        throw new ConflictError('lock_in_progress', 'a lock is pending');
      }
      if (open?.requested === 'unlocked' && open.state === 'pending') {
        return this.withoutSending(record, read, 'unlock', open, 'already_in_progress');
      }
      if (read.snapshot?.lock === 'unlocked' && open === null) {
        return this.withoutSending(record, read, 'unlock', null, 'already_in_effect');
      }
      return this.send(record, read, 'unlock', { kind: 'status', requested: 'unlocked' }, false);
    });
  }

  async updateControls(customerId: string, cardId: string, controls: Controls): Promise<ChangeOutcome> {
    checkLimitWithoutCard(controls.perTransactionLimit);
    const record = this.ownedRecord(customerId, cardId);
    const requested: Controls = { ...controls };
    return this.queue.run(record.id, async () => {
      const read = await this.readBack(record);
      this.checkBankStatus(read);
      this.refuseWhileUnconfirmed(read);
      if (read.state.controls?.state === 'pending') {
        throw new ConflictError('controls_in_progress', 'a controls change is pending');
      }
      checkLimitAgainstMaximum(requested.perTransactionLimit, record.maxPerTransactionLimit);
      const lockedForControls = (read.snapshot?.lock ?? read.state.confirmed?.lock) === 'locked';
      return this.send(record, read, 'controls', { kind: 'controls', requested }, lockedForControls);
    });
  }

  private ownedRecord(customerId: string, cardId: string): CardRecord {
    const stored = this.deps.repository.findOwned(customerId, cardId);
    if (stored === undefined) {
      throw new NotFoundError('card_not_found', 'card not found for this customer');
    }
    return stored.record;
  }

  // The stored state is shared with the repository: treat it as read-only and replace it only
  // through saveState.
  private async readBack(record: CardRecord): Promise<ReadBack> {
    const stored = this.deps.repository.findOwned(record.customerId, record.id);
    if (stored === undefined) {
      throw new NotFoundError('card_not_found', 'card disappeared from the repository');
    }
    const result = await this.deps.cms.readCard(target(record));
    if (result.kind === 'no_answer') {
      return { state: stored.state, fresh: false, snapshot: null };
    }
    const state = settle(stored.state, result.card, this.deps.clock.now(), this.deps.logger, record.id);
    this.deps.repository.saveState(record.id, state);
    return { state, fresh: true, snapshot: result.card };
  }

  // With no read and no confirmed values the change is sent and the card system decides.
  private checkBankStatus(read: ReadBack): void {
    const bankStatus = read.snapshot?.bankStatus ?? read.state.confirmed?.bankStatus;
    if (bankStatus === undefined || bankStatus === 'active') return;
    throw new ConflictError('card_not_changeable', 'card is not active at the bank', { bankStatus });
  }

  private refuseWhileUnconfirmed(read: ReadBack): void {
    if (read.fresh) return;
    if (read.state.status?.state === 'unknown' || read.state.controls?.state === 'unknown') {
      throw new ConflictError('earlier_change_unconfirmed', 'read got no answer while a change is unknown');
    }
  }

  private async send(
    record: CardRecord,
    read: ReadBack,
    kind: ChangeKind,
    change: RequestedChange,
    lockedForControls: boolean,
  ): Promise<ChangeOutcome> {
    const sentAt = this.deps.clock.now();
    const result =
      change.kind === 'status'
        ? await this.deps.cms.requestLockState(target(record), change.requested)
        : await this.deps.cms.requestControls(target(record), change.requested);
    const state = this.recordResult(record, read.state, change, result, sentAt);
    const open = change.kind === 'status' ? state.status : state.controls;
    let changeState: ChangeOutcome['change']['state'];
    if (result.kind === 'no_answer') changeState = 'unknown';
    else if (open === null) changeState = 'applied';
    else changeState = this.openChangeView(open, this.deps.clock.now()).state;
    return {
      change: { kind, state: changeState, note: null },
      view: this.toView(record, state, read.fresh),
      lockedForControls,
    };
  }

  private recordResult(
    record: CardRecord,
    state: CardState,
    change: RequestedChange,
    result: CmsChangeResult,
    sentAt: Date,
  ): CardState {
    if (result.kind === 'rejected') {
      if (result.reason.kind === 'bank_status') {
        throw new ConflictError('card_not_changeable', 'card system refused the change for its bank-side status', {
          bankStatus: result.reason.bankStatus,
        });
      }
      throw new ConflictError('change_rejected', 'card system refused the change');
    }

    let next: CardState;
    if (result.kind === 'answered' && result.state === 'applied') {
      next = withApplied(state, change);
    } else {
      const open =
        result.kind === 'answered'
          ? { state: 'pending' as const, requestedAt: sentAt, acceptedAt: result.acceptedAt ?? sentAt }
          : { state: 'unknown' as const, requestedAt: sentAt, acceptedAt: null };
      next =
        change.kind === 'status'
          ? { ...state, status: { kind: 'status', requested: change.requested, ...open } }
          : { ...state, controls: { kind: 'controls', requested: { ...change.requested }, ...open } };
      if (result.kind === 'no_answer') {
        this.deps.logger.info('change_unknown', { cardId: record.id, kind: change.kind });
      }
    }
    this.deps.repository.saveState(record.id, next);
    return next;
  }

  private withoutSending(
    record: CardRecord,
    read: ReadBack,
    kind: ChangeKind,
    open: ChangeRecord | null,
    note: 'already_in_effect' | 'already_in_progress',
  ): ChangeOutcome {
    const state = open === null ? 'applied' : this.openChangeView(open, this.deps.clock.now()).state;
    return {
      change: { kind, state, note },
      view: this.toView(record, read.state, read.fresh),
      lockedForControls: false,
    };
  }

  private toView(record: CardRecord, state: CardState, fresh: boolean): CardView {
    const now = this.deps.clock.now();
    const confirmed = state.confirmed;
    const changes: OpenChangeView[] = [];
    if (state.status !== null) changes.push(this.openChangeView(state.status, now));
    if (state.controls !== null) changes.push(this.openChangeView(state.controls, now));
    return {
      id: record.id,
      type: record.type,
      maskedNumber: maskedNumber(record.lastFour),
      maxPerTransactionLimit: record.maxPerTransactionLimit,
      canBeChanged: confirmed === null ? null : confirmed.bankStatus === 'active',
      fresh,
      confirmedAt: confirmed?.confirmedAt ?? null,
      confirmed:
        confirmed === null
          ? null
          : { lock: confirmed.lock, bankStatus: confirmed.bankStatus, controls: { ...confirmed.controls } },
      changes,
    };
  }

  private openChangeView(record: ChangeRecord, now: Date): OpenChangeView {
    const state =
      record.state === 'unknown' ? 'unknown' : isDelayed(record, now, this.deps.delayedAfterMs) ? 'delayed' : 'pending';
    if (record.kind === 'status') {
      return { kind: record.requested === 'locked' ? 'lock' : 'unlock', state, requestedAt: record.requestedAt };
    }
    return { kind: 'controls', state, requestedAt: record.requestedAt, requested: { ...record.requested } };
  }
}

function target(record: CardRecord): CmsCardTarget {
  return { cardId: record.id, cmsReference: record.cmsReference };
}

function withApplied(state: CardState, change: RequestedChange): CardState {
  const confirmed = state.confirmed;
  if (change.kind === 'status') {
    return { ...state, status: null, confirmed: confirmed === null ? null : { ...confirmed, lock: change.requested } };
  }
  return {
    ...state,
    controls: null,
    confirmed: confirmed === null ? null : { ...confirmed, controls: { ...change.requested } },
  };
}
