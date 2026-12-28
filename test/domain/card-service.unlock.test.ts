import { describe, it, expect } from 'vitest';
import type { Controls } from '../../src/domain/card.js';
import { buildTestCards, hold, storedState, type TestCards } from '../support/fixtures.js';

const CUSTOMER = 'cust-001';
const OTHER_CUSTOMER = 'cust-002';
const OTHER_CONTROLS: Controls = { online: false, overseas: true, atm: true, perTransactionLimit: null };

function holdUnknownControls(cards: TestCards, cardId: string, customerId = CUSTOMER): void {
  hold(
    cards,
    cardId,
    {
      controls: {
        kind: 'controls',
        requested: OTHER_CONTROLS,
        state: 'unknown',
        requestedAt: cards.clock.now(),
        acceptedAt: null,
      },
    },
    customerId,
  );
}

describe('CardService.unlock', () => {
  it('answers pending when the card system accepts the unlock', async () => {
    const cards = buildTestCards();

    const outcome = await cards.service.unlock(CUSTOMER, 'card-003');

    expect(outcome.change).toEqual({ kind: 'unlock', state: 'pending', note: null });
    expect(outcome.view.confirmed?.lock).toBe('locked');
    expect(cards.cms.calls).toEqual([
      { op: 'readCard', cardId: 'card-003', value: null },
      { op: 'requestLockState', cardId: 'card-003', value: 'unlocked' },
    ]);
  });

  describe('after an earlier lock got no answer', () => {
    it('reads before sending and refuses when the read finds that lock pending', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('taken_silent');
      await cards.service.lock(CUSTOMER, 'card-001');

      await expect(cards.service.unlock(CUSTOMER, 'card-001')).rejects.toMatchObject({ reason: 'lock_in_progress' });

      expect(cards.cms.calls.map((call) => call.op)).toEqual(['readCard', 'requestLockState', 'readCard']);
    });

    it('reads before sending and answers already in effect when that lock never reached the card system', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('no_answer');
      await cards.service.lock(CUSTOMER, 'card-001');

      const outcome = await cards.service.unlock(CUSTOMER, 'card-001');

      expect(outcome.change).toEqual({ kind: 'unlock', state: 'applied', note: 'already_in_effect' });
      expect(cards.cms.calls.map((call) => call.op)).toEqual(['readCard', 'requestLockState', 'readCard']);
      expect(cards.logger.events('change_settled')).toEqual([
        {
          cardId: 'card-001',
          kind: 'status',
          from: 'unknown',
          to: 'did_not_take_effect',
          why: 'value_not_pending_or_applied_at_cms',
        },
      ]);
    });

    it('refuses with earlier change still being confirmed when the read also gets no answer', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('no_answer');
      await cards.service.lock(CUSTOMER, 'card-001');
      cards.cms.nextRead('no_answer');

      await expect(cards.service.unlock(CUSTOMER, 'card-001')).rejects.toMatchObject({
        reason: 'earlier_change_unconfirmed',
      });
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });
  });

  it('decides a queued unlock on the state the lock before it left', async () => {
    const cards = buildTestCards();
    cards.cms.nextRead('no_answer', 'no_answer');
    cards.cms.nextLock('no_answer');

    const lock = cards.service.lock(CUSTOMER, 'card-001');
    const unlock = cards.service.unlock(CUSTOMER, 'card-001');

    await expect(lock).resolves.toMatchObject({ change: { state: 'unknown' } });
    await expect(unlock).rejects.toMatchObject({ reason: 'earlier_change_unconfirmed' });
    expect(cards.cms.calls.map((call) => call.op)).toEqual(['readCard', 'requestLockState', 'readCard']);
  });

  it('refuses with earlier change still being confirmed when a controls change is unknown and the read gets no answer', async () => {
    const cards = buildTestCards();
    await cards.service.view(CUSTOMER, 'card-003');
    holdUnknownControls(cards, 'card-003');
    cards.cms.nextRead('no_answer');

    await expect(cards.service.unlock(CUSTOMER, 'card-003')).rejects.toMatchObject({
      reason: 'earlier_change_unconfirmed',
    });
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  describe('when the card system answers nothing at all', () => {
    it('ends unknown on a card last confirmed locked with nothing open', async () => {
      const cards = buildTestCards();
      await cards.service.view(CUSTOMER, 'card-003');
      cards.cms.nextRead('no_answer');
      cards.cms.nextLock('no_answer');

      const outcome = await cards.service.unlock(CUSTOMER, 'card-003');

      expect(outcome.change).toEqual({ kind: 'unlock', state: 'unknown', note: null });
      expect(cards.logger.events('change_unknown')).toEqual([{ cardId: 'card-003', kind: 'status' }]);
    });

    it('sends the unlock on a card last confirmed unlocked, since only a good read can say already in effect', async () => {
      const cards = buildTestCards();
      await cards.service.view(CUSTOMER, 'card-001');
      cards.cms.nextRead('no_answer');
      cards.cms.nextLock('no_answer');

      const outcome = await cards.service.unlock(CUSTOMER, 'card-001');

      expect(outcome.change.state).toBe('unknown');
      expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-001', value: 'unlocked' }]);
    });
  });

  it('answers already in effect for a card the read shows unlocked, sending nothing', async () => {
    const cards = buildTestCards();

    const outcome = await cards.service.unlock(CUSTOMER, 'card-001');

    expect(outcome.change).toEqual({ kind: 'unlock', state: 'applied', note: 'already_in_effect' });
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  it('keeps the spending controls through a lock and an unlock, sending only lock-state requests', async () => {
    const cards = buildTestCards();
    const controlsBefore = cards.cms.snapshot(cards.ref('card-002')).controls;

    await cards.service.lock(CUSTOMER, 'card-002');
    cards.cms.applyPending(cards.ref('card-002'));
    await cards.service.unlock(CUSTOMER, 'card-002');
    cards.cms.applyPending(cards.ref('card-002'));
    const view = await cards.service.view(CUSTOMER, 'card-002');

    expect(cards.cms.changeCalls()).toEqual([
      { op: 'requestLockState', cardId: 'card-002', value: 'locked' },
      { op: 'requestLockState', cardId: 'card-002', value: 'unlocked' },
    ]);
    expect(view.confirmed?.lock).toBe('unlocked');
    expect(view.confirmed?.controls).toEqual({
      online: true,
      overseas: false,
      atm: false,
      perTransactionLimit: 500_000,
    });
    expect(view.confirmed?.controls).toEqual(controlsBefore);
  });

  it('refuses with lock still being applied while a lock is pending, sending nothing', async () => {
    const cards = buildTestCards();
    await cards.service.lock(CUSTOMER, 'card-001');

    await expect(cards.service.unlock(CUSTOMER, 'card-001')).rejects.toMatchObject({ reason: 'lock_in_progress' });
    expect(cards.cms.changeCalls()).toHaveLength(1);
  });

  it('answers already in progress while an unlock is pending, sending nothing', async () => {
    const cards = buildTestCards();
    cards.cms.setPending(cards.ref('card-003'), { lock: { value: 'unlocked', acceptedAt: cards.clock.now() } });

    const outcome = await cards.service.unlock(CUSTOMER, 'card-003');

    expect(outcome.change).toEqual({ kind: 'unlock', state: 'pending', note: 'already_in_progress' });
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  describe('the order of the rules', () => {
    it('refuses for an unconfirmed earlier change before answering already in progress', async () => {
      const cards = buildTestCards();
      await cards.service.unlock(CUSTOMER, 'card-003');
      holdUnknownControls(cards, 'card-003');
      cards.cms.nextRead('no_answer');

      await expect(cards.service.unlock(CUSTOMER, 'card-003')).rejects.toMatchObject({
        reason: 'earlier_change_unconfirmed',
      });
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });

    it('refuses for an unconfirmed earlier change before refusing for a pending lock', async () => {
      const cards = buildTestCards();
      await cards.service.lock(CUSTOMER, 'card-001');
      holdUnknownControls(cards, 'card-001');
      cards.cms.nextRead('no_answer');

      await expect(cards.service.unlock(CUSTOMER, 'card-001')).rejects.toMatchObject({
        reason: 'earlier_change_unconfirmed',
      });
    });

    it('refuses for the bank-side status before refusing for an unconfirmed earlier change', async () => {
      const cards = buildTestCards();
      await cards.service.view(OTHER_CUSTOMER, 'card-101');
      holdUnknownControls(cards, 'card-101', OTHER_CUSTOMER);
      cards.cms.nextRead('no_answer');

      await expect(cards.service.unlock(OTHER_CUSTOMER, 'card-101')).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus: 'blocked' },
      });
    });
  });

  describe('a card that cannot be changed', () => {
    it.each([
      ['card-101', 'blocked'],
      ['card-102', 'expired'],
      ['card-103', 'canceled'],
    ] as const)('refuses %s as %s and sends nothing', async (cardId, bankStatus) => {
      const cards = buildTestCards();

      await expect(cards.service.unlock(OTHER_CUSTOMER, cardId)).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus },
      });
      expect(cards.cms.changeCalls()).toEqual([]);
    });

    it('sends nothing on a card the last confirmed values show blocked when the read gets no answer', async () => {
      const cards = buildTestCards();
      await cards.service.view(OTHER_CUSTOMER, 'card-101');
      cards.cms.nextRead('no_answer');

      await expect(cards.service.unlock(OTHER_CUSTOMER, 'card-101')).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus: 'blocked' },
      });
      expect(cards.cms.changeCalls()).toEqual([]);
    });

    it('with nothing confirmed and no answer to the read, sends the unlock and refuses when the card system says blocked', async () => {
      const cards = buildTestCards();
      cards.cms.nextRead('no_answer');

      await expect(cards.service.unlock(OTHER_CUSTOMER, 'card-101')).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus: 'blocked' },
      });
      expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-101', value: 'unlocked' }]);
      expect(storedState(cards, 'card-101', OTHER_CUSTOMER)).toEqual({ confirmed: null, status: null, controls: null });
      expect(cards.cms.snapshot(cards.ref('card-101')).bankStatus).toBe('blocked');
    });
  });

  it('refuses with change_rejected and leaves the stored state as it was', async () => {
    const cards = buildTestCards();
    await cards.service.view(CUSTOMER, 'card-003');
    cards.cms.nextLock({ rejected: { kind: 'other' } });

    await expect(cards.service.unlock(CUSTOMER, 'card-003')).rejects.toMatchObject({ reason: 'change_rejected' });

    expect(storedState(cards, 'card-003').status).toBeNull();
    expect(storedState(cards, 'card-003').confirmed?.lock).toBe('locked');
  });

  it('refuses a missing card and another customer card alike, calling nothing', async () => {
    const cards = buildTestCards();

    await expect(cards.service.unlock(CUSTOMER, 'card-999')).rejects.toMatchObject({ reason: 'card_not_found' });
    await expect(cards.service.unlock(CUSTOMER, 'card-101')).rejects.toMatchObject({ reason: 'card_not_found' });
    expect(cards.cms.calls).toEqual([]);
  });
});
