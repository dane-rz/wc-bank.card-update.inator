import { sameControls, type BankStatus, type Controls, type LockState } from '../../src/domain/card.js';
import type { Clock } from '../../src/domain/ports/clock.js';
import type {
  CardManagementSystem,
  CmsCardSnapshot,
  CmsCardTarget,
  CmsChangeResult,
  CmsPending,
  CmsReadResult,
  CmsRejectReason,
} from '../../src/domain/ports/cms.js';
import type { CmsSeedState, CmsSeedTarget } from '../../src/infrastructure/seed.js';

export type FakeOperation = 'readCard' | 'requestLockState' | 'requestControls';

export interface FakeCall {
  op: FakeOperation;
  cardId: string;
  value: LockState | Controls | null;
}

export type ReadScript = 'answered' | 'no_answer' | Error;

export type ChangeScript =
  'model' | 'pending' | 'applied' | 'no_answer' | 'taken_silent' | { rejected: CmsRejectReason } | Error;

interface FakeCard {
  bankStatus: BankStatus;
  lock: LockState;
  controls: Controls;
  pendingLock: CmsPending<LockState> | null;
  pendingControls: CmsPending<Controls> | null;
}

type Kind = 'lock' | 'controls';

export class FakeCms implements CardManagementSystem, CmsSeedTarget {
  readonly calls: FakeCall[] = [];
  private readonly cards = new Map<string, FakeCard>();
  private readonly readScripts: ReadScript[] = [];
  private readonly lockScripts: ChangeScript[] = [];
  private readonly controlsScripts: ChangeScript[] = [];
  private lockGate: Promise<void> | null = null;

  constructor(private readonly clock: Clock) {}

  seed(cmsReference: string, state: CmsSeedState): void {
    this.cards.set(cmsReference, {
      bankStatus: state.bankStatus,
      lock: state.lock,
      controls: { ...state.controls },
      pendingLock: null,
      pendingControls: null,
    });
  }

  nextRead(...scripts: ReadScript[]): void {
    this.readScripts.push(...scripts);
  }

  nextLock(...scripts: ChangeScript[]): void {
    this.lockScripts.push(...scripts);
  }

  nextControls(...scripts: ChangeScript[]): void {
    this.controlsScripts.push(...scripts);
  }

  holdNextLock(): () => void {
    let release!: () => void;
    this.lockGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  setPending(cmsReference: string, pending: { lock?: CmsPending<LockState>; controls?: CmsPending<Controls> }): void {
    const card = this.card(cmsReference);
    if (pending.lock !== undefined) card.pendingLock = { ...pending.lock };
    if (pending.controls !== undefined) {
      card.pendingControls = { value: { ...pending.controls.value }, acceptedAt: pending.controls.acceptedAt };
    }
  }

  applyPending(cmsReference: string): void {
    const card = this.card(cmsReference);
    if (card.pendingLock !== null) card.lock = card.pendingLock.value;
    if (card.pendingControls !== null) card.controls = { ...card.pendingControls.value };
    card.pendingLock = null;
    card.pendingControls = null;
  }

  setBankStatus(cmsReference: string, bankStatus: BankStatus): void {
    this.card(cmsReference).bankStatus = bankStatus;
  }

  snapshot(cmsReference: string): CmsCardSnapshot {
    const card = this.card(cmsReference);
    return {
      bankStatus: card.bankStatus,
      lock: card.lock,
      controls: { ...card.controls },
      pendingLock: card.pendingLock === null ? null : { ...card.pendingLock },
      pendingControls:
        card.pendingControls === null
          ? null
          : { value: { ...card.pendingControls.value }, acceptedAt: card.pendingControls.acceptedAt },
    };
  }

  changeCalls(): FakeCall[] {
    return this.calls.filter((call) => call.op !== 'readCard');
  }

  readCard(target: CmsCardTarget): Promise<CmsReadResult> {
    this.calls.push({ op: 'readCard', cardId: target.cardId, value: null });
    const script = this.readScripts.shift() ?? 'answered';
    if (script instanceof Error) return Promise.reject(script);
    if (script === 'no_answer') return Promise.resolve({ kind: 'no_answer' });
    return Promise.resolve({ kind: 'answered', card: this.snapshot(target.cmsReference) });
  }

  requestLockState(target: CmsCardTarget, lock: LockState): Promise<CmsChangeResult> {
    this.calls.push({ op: 'requestLockState', cardId: target.cardId, value: lock });
    const script = this.lockScripts.shift() ?? 'model';
    const gate = this.lockGate;
    this.lockGate = null;
    if (gate === null) return this.change(target.cmsReference, 'lock', lock, script);
    return gate.then(() => this.change(target.cmsReference, 'lock', lock, script));
  }

  requestControls(target: CmsCardTarget, controls: Controls): Promise<CmsChangeResult> {
    this.calls.push({ op: 'requestControls', cardId: target.cardId, value: { ...controls } });
    return this.change(target.cmsReference, 'controls', { ...controls }, this.controlsScripts.shift() ?? 'model');
  }

  private change(
    cmsReference: string,
    kind: Kind,
    value: LockState | Controls,
    script: ChangeScript,
  ): Promise<CmsChangeResult> {
    if (script instanceof Error) return Promise.reject(script);
    if (script === 'no_answer') return Promise.resolve({ kind: 'no_answer' });
    if (typeof script === 'object') return Promise.resolve({ kind: 'rejected', reason: script.rejected });
    const card = this.card(cmsReference);
    const now = this.clock.now();
    if (script === 'pending') {
      this.setPendingValue(card, kind, value, now);
      return Promise.resolve({ kind: 'answered', state: 'pending', acceptedAt: now });
    }
    if (script === 'applied') {
      this.setAppliedValue(card, kind, value);
      return Promise.resolve({ kind: 'answered', state: 'applied', acceptedAt: now });
    }
    const result = this.model(card, kind, value, now);
    return Promise.resolve(script === 'taken_silent' ? { kind: 'no_answer' } : result);
  }

  private model(card: FakeCard, kind: Kind, value: LockState | Controls, now: Date): CmsChangeResult {
    if (card.bankStatus !== 'active') {
      return { kind: 'rejected', reason: { kind: 'bank_status', bankStatus: card.bankStatus } };
    }
    if (this.equalsApplied(card, kind, value)) {
      this.setAppliedValue(card, kind, value);
      return { kind: 'answered', state: 'applied', acceptedAt: now };
    }
    this.setPendingValue(card, kind, value, now);
    return { kind: 'answered', state: 'pending', acceptedAt: now };
  }

  private equalsApplied(card: FakeCard, kind: Kind, value: LockState | Controls): boolean {
    if (kind === 'lock') return card.lock === value;
    return sameControls(card.controls, value as Controls);
  }

  private setPendingValue(card: FakeCard, kind: Kind, value: LockState | Controls, now: Date): void {
    if (kind === 'lock') card.pendingLock = { value: value as LockState, acceptedAt: now };
    else card.pendingControls = { value: { ...(value as Controls) }, acceptedAt: now };
  }

  private setAppliedValue(card: FakeCard, kind: Kind, value: LockState | Controls): void {
    if (kind === 'lock') {
      card.lock = value as LockState;
      card.pendingLock = null;
    } else {
      card.controls = { ...(value as Controls) };
      card.pendingControls = null;
    }
  }

  private card(cmsReference: string): FakeCard {
    const card = this.cards.get(cmsReference);
    if (card === undefined) throw new Error(`fake CMS has no card ${cmsReference}`);
    return card;
  }
}
