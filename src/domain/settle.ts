import {
  sameControls,
  type CardState,
  type ChangeRecord,
  type Controls,
  type ControlsChangeRecord,
  type LockState,
  type StatusChangeRecord,
} from './card.js';
import type { CmsCardSnapshot, CmsPending } from './ports/cms.js';
import type { Logger } from './ports/logger.js';

type SettledAs = 'applied' | 'did_not_take_effect';

interface KindRules<T> {
  kind: ChangeRecord['kind'];
  same: (a: T, b: T) => boolean;
  copy: (value: T) => T;
}

const STATUS_RULES: KindRules<LockState> = {
  kind: 'status',
  same: (a, b) => a === b,
  copy: (value) => value,
};

const CONTROLS_RULES: KindRules<Controls> = {
  kind: 'controls',
  same: sameControls,
  copy: (value) => ({ ...value }),
};

interface OpenRecord<T> {
  requested: T;
  state: 'pending' | 'unknown';
  requestedAt: Date | null;
  acceptedAt: Date | null;
}

export function settle(state: CardState, snapshot: CmsCardSnapshot, now: Date, log: Logger, cardId: string): CardState {
  const status = settleKind(STATUS_RULES, state.status, snapshot.lock, snapshot.pendingLock, now, log, cardId);
  const controls = settleKind(
    CONTROLS_RULES,
    state.controls,
    snapshot.controls,
    snapshot.pendingControls,
    now,
    log,
    cardId,
  );
  return {
    confirmed: {
      lock: snapshot.lock,
      bankStatus: snapshot.bankStatus,
      controls: { ...snapshot.controls },
      confirmedAt: now,
    },
    status: status === null ? null : ({ kind: 'status', ...status } satisfies StatusChangeRecord),
    controls: controls === null ? null : ({ kind: 'controls', ...controls } satisfies ControlsChangeRecord),
  };
}

function settleKind<T>(
  rules: KindRules<T>,
  held: OpenRecord<T> | null,
  applied: T,
  pending: CmsPending<T> | null,
  now: Date,
  log: Logger,
  cardId: string,
): OpenRecord<T> | null {
  const heldMatchesPending = held !== null && pending !== null && rules.same(held.requested, pending.value);

  if (held !== null && !heldMatchesPending) {
    const to: SettledAs = pending === null && rules.same(held.requested, applied) ? 'applied' : 'did_not_take_effect';
    log.info('change_settled', {
      cardId,
      kind: rules.kind,
      from: held.state,
      to,
      why: settledWhy(to, pending !== null),
    });
  }

  if (pending === null) return null;

  return {
    requested: rules.copy(pending.value),
    state: 'pending',
    requestedAt: heldMatchesPending ? held.requestedAt : null,
    acceptedAt: pending.acceptedAt ?? heldAcceptedTime(held, heldMatchesPending) ?? now,
  };
}

function heldAcceptedTime<T>(held: OpenRecord<T> | null, heldMatchesPending: boolean): Date | null {
  if (held === null) return null;
  if (heldMatchesPending && held.acceptedAt !== null) return held.acceptedAt;
  const times = [held.requestedAt, held.acceptedAt].filter((time): time is Date => time !== null);
  if (times.length === 0) return null;
  return new Date(Math.min(...times.map((time) => time.getTime())));
}

function settledWhy(to: SettledAs, otherValuePending: boolean): string {
  if (to === 'applied') return 'value_applied_at_cms';
  return otherValuePending ? 'other_value_pending_at_cms' : 'value_not_pending_or_applied_at_cms';
}
