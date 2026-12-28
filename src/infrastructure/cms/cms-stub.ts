import { sameControls, type BankStatus, type Controls, type LockState } from '../../domain/card.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { CmsCardSnapshot } from '../../domain/ports/cms.js';
import type { CmsSeedState, CmsSeedTarget } from '../seed.js';
import type { CmsVendor, VendorChangeAnswer, VendorReadAnswer } from './cms-vendor.js';

export interface CmsStubOptions {
  clock: Clock;
  random: () => number;
  minLatencyMs: number;
  maxLatencyMs: number;
  noAnswerRate: number;
  maxApplyDelayMs: number;
}

interface StubPending<T> {
  value: T;
  acceptedAt: Date;
  applyAt: number;
}

interface StubCard {
  bankStatus: BankStatus;
  lock: LockState;
  controls: Controls;
  pendingLock: StubPending<LockState> | null;
  pendingControls: StubPending<Controls> | null;
}

type StubChange = { kind: 'lock'; value: LockState } | { kind: 'controls'; value: Controls };

const TAKEN_BEFORE_SILENCE_RATE = 0.5;

export class CmsStub implements CmsVendor, CmsSeedTarget {
  private readonly cards = new Map<string, StubCard>();

  constructor(private readonly options: CmsStubOptions) {}

  seed(cmsReference: string, state: CmsSeedState): void {
    this.cards.set(cmsReference, {
      bankStatus: state.bankStatus,
      lock: state.lock,
      controls: { ...state.controls },
      pendingLock: null,
      pendingControls: null,
    });
  }

  async readCard(cmsReference: string): Promise<VendorReadAnswer> {
    const card = this.cardFor(cmsReference);
    const latency = this.drawLatency();
    if (this.drawSilence()) return silence();
    await sleep(latency);
    this.promote(card);
    return { kind: 'answered', card: snapshotOf(card) };
  }

  requestLockState(cmsReference: string, lock: LockState): Promise<VendorChangeAnswer> {
    return this.change(cmsReference, { kind: 'lock', value: lock });
  }

  requestControls(cmsReference: string, controls: Controls): Promise<VendorChangeAnswer> {
    return this.change(cmsReference, { kind: 'controls', value: { ...controls } });
  }

  private async change(cmsReference: string, change: StubChange): Promise<VendorChangeAnswer> {
    const card = this.cardFor(cmsReference);
    const latency = this.drawLatency();
    if (this.drawSilence()) {
      if (this.options.random() < TAKEN_BEFORE_SILENCE_RATE) {
        setTimeout(() => {
          this.take(card, change);
        }, latency);
      }
      return silence();
    }
    await sleep(latency);
    return this.take(card, change);
  }

  private take(card: StubCard, change: StubChange): VendorChangeAnswer {
    this.promote(card);
    if (card.bankStatus !== 'active') {
      return { kind: 'rejected', reason: { kind: 'bank_status', bankStatus: card.bankStatus } };
    }
    const acceptedAt = this.options.clock.now();
    if (change.kind === 'lock') {
      if (change.value === card.lock) {
        card.pendingLock = null;
        return { kind: 'answered', state: 'applied', acceptedAt };
      }
      card.pendingLock = { value: change.value, acceptedAt, applyAt: this.drawApplyAt(acceptedAt) };
    } else {
      if (sameControls(change.value, card.controls)) {
        card.pendingControls = null;
        return { kind: 'answered', state: 'applied', acceptedAt };
      }
      card.pendingControls = {
        value: change.value,
        acceptedAt,
        applyAt: this.drawApplyAt(acceptedAt),
      };
    }
    return { kind: 'answered', state: 'pending', acceptedAt };
  }

  private promote(card: StubCard): void {
    const now = this.options.clock.now().getTime();
    if (card.pendingLock !== null && card.pendingLock.applyAt <= now) {
      card.lock = card.pendingLock.value;
      card.pendingLock = null;
    }
    if (card.pendingControls !== null && card.pendingControls.applyAt <= now) {
      card.controls = card.pendingControls.value;
      card.pendingControls = null;
    }
  }

  private cardFor(cmsReference: string): StubCard {
    const card = this.cards.get(cmsReference);
    if (card === undefined) throw new Error('CMS stub has no card for the given reference');
    return card;
  }

  private drawLatency(): number {
    const { minLatencyMs, maxLatencyMs, random } = this.options;
    return minLatencyMs + random() * (maxLatencyMs - minLatencyMs);
  }

  private drawSilence(): boolean {
    return this.options.random() < this.options.noAnswerRate;
  }

  private drawApplyAt(acceptedAt: Date): number {
    return acceptedAt.getTime() + this.options.random() * this.options.maxApplyDelayMs;
  }
}

function snapshotOf(card: StubCard): CmsCardSnapshot {
  return {
    bankStatus: card.bankStatus,
    lock: card.lock,
    controls: { ...card.controls },
    pendingLock:
      card.pendingLock === null ? null : { value: card.pendingLock.value, acceptedAt: card.pendingLock.acceptedAt },
    pendingControls:
      card.pendingControls === null
        ? null
        : { value: { ...card.pendingControls.value }, acceptedAt: card.pendingControls.acceptedAt },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function silence<T>(): Promise<T> {
  return new Promise<T>(() => {});
}
