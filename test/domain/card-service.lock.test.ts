import { describe, it, expect } from 'vitest';
import { buildTestCards, DELAYED_AFTER_MS, hold, storedState } from '../support/fixtures.js';

const CUSTOMER = 'cust-001';
const OTHER_CUSTOMER = 'cust-002';

describe('CardService.lock', () => {
  it('answers pending when the card system accepts the lock, and the card is still shown unlocked', async () => {
    const cards = buildTestCards();
    const sentAt = cards.clock.now();

    const outcome = await cards.service.lock(CUSTOMER, 'card-001');

    expect(outcome.change).toEqual({ kind: 'lock', state: 'pending', note: null });
    expect(outcome.view.confirmed?.lock).toBe('unlocked');
    expect(outcome.view.changes).toEqual([{ kind: 'lock', state: 'pending', requestedAt: sentAt }]);
    expect(outcome.lockedForControls).toBe(false);
    expect(cards.cms.calls).toEqual([
      { op: 'readCard', cardId: 'card-001', value: null },
      { op: 'requestLockState', cardId: 'card-001', value: 'locked' },
    ]);
    expect(storedState(cards, 'card-001').status).toEqual({
      kind: 'status',
      requested: 'locked',
      state: 'pending',
      requestedAt: sentAt,
      acceptedAt: sentAt,
    });
  });

  it('answers unknown, not a failure, when the lock gets no answer', async () => {
    const cards = buildTestCards();
    cards.cms.nextLock('no_answer');

    const outcome = await cards.service.lock(CUSTOMER, 'card-001');

    expect(outcome.change).toEqual({ kind: 'lock', state: 'unknown', note: null });
    expect(outcome.view.changes).toEqual([{ kind: 'lock', state: 'unknown', requestedAt: cards.clock.now() }]);
    expect(storedState(cards, 'card-001').status).toMatchObject({ state: 'unknown', acceptedAt: null });
    expect(cards.logger.events('change_unknown')).toEqual([{ cardId: 'card-001', kind: 'status' }]);
  });

  it('applies at once and updates the confirmed lock without moving the confirmed time', async () => {
    const cards = buildTestCards();
    const confirmedAt = cards.clock.now();
    cards.cms.nextLock('applied');

    const outcome = await cards.service.lock(CUSTOMER, 'card-001');

    expect(outcome.change).toEqual({ kind: 'lock', state: 'applied', note: null });
    expect(outcome.view.confirmed?.lock).toBe('locked');
    expect(outcome.view.confirmedAt).toEqual(confirmedAt);
    expect(outcome.view.changes).toEqual([]);
    expect(storedState(cards, 'card-001').status).toBeNull();
  });

  it('applies at once on a card never read, leaving nothing confirmed', async () => {
    const cards = buildTestCards();
    cards.cms.nextRead('no_answer');
    cards.cms.nextLock('applied');

    const outcome = await cards.service.lock(CUSTOMER, 'card-001');

    expect(outcome.change.state).toBe('applied');
    expect(outcome.view.confirmed).toBeNull();
    expect(outcome.view.confirmedAt).toBeNull();
  });

  describe('after an earlier lock got no answer', () => {
    it('sends no second lock when the read finds the first one pending', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('taken_silent');
      await cards.service.lock(CUSTOMER, 'card-001');

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'pending', note: 'already_in_progress' });
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });

    it('sends no second lock when the read finds the first one applied', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('taken_silent');
      await cards.service.lock(CUSTOMER, 'card-001');
      cards.cms.applyPending(cards.ref('card-001'));

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'applied', note: 'already_in_effect' });
      expect(outcome.view.confirmed?.lock).toBe('locked');
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });

    it('still sends the lock when the read also gets no answer, keeping one record for the newest lock', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('no_answer');
      await cards.service.lock(CUSTOMER, 'card-001');
      cards.clock.advance(10_000);
      cards.cms.nextRead('no_answer');
      cards.cms.nextLock('no_answer');

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change.state).toBe('unknown');
      expect(cards.cms.changeCalls()).toHaveLength(2);
      expect(outcome.view.changes).toEqual([{ kind: 'lock', state: 'unknown', requestedAt: cards.clock.now() }]);
    });
  });

  it('sends the lock while an unlock is unknown and the read gets no answer, replacing the unlock record', async () => {
    const cards = buildTestCards();
    await cards.service.view(CUSTOMER, 'card-003');
    hold(cards, 'card-003', {
      status: {
        kind: 'status',
        requested: 'unlocked',
        state: 'unknown',
        requestedAt: cards.clock.now(),
        acceptedAt: null,
      },
    });
    cards.cms.nextRead('no_answer');

    const outcome = await cards.service.lock(CUSTOMER, 'card-003');

    expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-003', value: 'locked' }]);
    expect(outcome.change).toEqual({ kind: 'lock', state: 'applied', note: null });
    expect(storedState(cards, 'card-003').status).toBeNull();
  });

  it('sends the lock while a controls change is unknown and the read gets no answer', async () => {
    const cards = buildTestCards();
    await cards.service.view(CUSTOMER, 'card-001');
    hold(cards, 'card-001', {
      controls: {
        kind: 'controls',
        requested: { online: false, overseas: true, atm: true, perTransactionLimit: null },
        state: 'unknown',
        requestedAt: cards.clock.now(),
        acceptedAt: null,
      },
    });
    cards.cms.nextRead('no_answer');

    const outcome = await cards.service.lock(CUSTOMER, 'card-001');

    expect(outcome.change.state).toBe('pending');
    expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-001', value: 'locked' }]);
    expect(storedState(cards, 'card-001').controls?.state).toBe('unknown');
  });

  describe('when the card system answers nothing at all', () => {
    it('ends unknown on an unlocked card with nothing open', async () => {
      const cards = buildTestCards();
      cards.cms.nextRead('no_answer');
      cards.cms.nextLock('no_answer');

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change.state).toBe('unknown');
      expect(outcome.view.fresh).toBe(false);
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });

    it('sends the lock and ends unknown on a card last confirmed locked', async () => {
      const cards = buildTestCards();
      await cards.service.view(CUSTOMER, 'card-003');
      cards.cms.nextRead('no_answer');
      cards.cms.nextLock('no_answer');

      const outcome = await cards.service.lock(CUSTOMER, 'card-003');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'unknown', note: null });
      expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-003', value: 'locked' }]);
    });
  });

  it('answers already in effect for a card the read shows locked, sending nothing', async () => {
    const cards = buildTestCards();

    const outcome = await cards.service.lock(CUSTOMER, 'card-003');

    expect(outcome.change).toEqual({ kind: 'lock', state: 'applied', note: 'already_in_effect' });
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  describe('while an unlock is pending', () => {
    it('sends the lock at once; on a card still locked it is applied and the unlock is canceled', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-003'), { lock: { value: 'unlocked', acceptedAt: cards.clock.now() } });

      const outcome = await cards.service.lock(CUSTOMER, 'card-003');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'applied', note: 'unlock_canceled' });
      expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-003', value: 'locked' }]);
      expect(outcome.view.confirmed?.lock).toBe('locked');
      expect(outcome.view.changes).toEqual([]);
      expect(cards.cms.snapshot(cards.ref('card-003')).pendingLock).toBeNull();
    });

    it('does not mention a canceled unlock when this read did not show the unlock pending', async () => {
      const cards = buildTestCards();
      await cards.service.view(CUSTOMER, 'card-003');
      hold(cards, 'card-003', {
        status: {
          kind: 'status',
          requested: 'unlocked',
          state: 'pending',
          requestedAt: cards.clock.now(),
          acceptedAt: cards.clock.now(),
        },
      });
      cards.cms.nextRead('no_answer');

      const outcome = await cards.service.lock(CUSTOMER, 'card-003');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'applied', note: null });
    });
  });

  describe('while a lock is pending', () => {
    it('answers already in progress and sends nothing', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'pending', note: 'already_in_progress' });
      expect(cards.cms.changeCalls()).toEqual([]);
    });

    it('answers already in progress with the delayed state once the lock is delayed', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });
      cards.clock.advance(DELAYED_AFTER_MS + 1);

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'delayed', note: 'already_in_progress' });
      expect(cards.cms.changeCalls()).toEqual([]);
    });

    it('answers already in progress from the held record when the read gets no answer', async () => {
      const cards = buildTestCards();
      await cards.service.lock(CUSTOMER, 'card-001');
      cards.cms.nextRead('no_answer');

      const outcome = await cards.service.lock(CUSTOMER, 'card-001');

      expect(outcome.change).toEqual({ kind: 'lock', state: 'pending', note: 'already_in_progress' });
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });
  });

  describe('a card that cannot be changed', () => {
    it.each([
      ['card-101', 'blocked'],
      ['card-102', 'expired'],
      ['card-103', 'canceled'],
    ] as const)('refuses %s as %s and sends nothing', async (cardId, bankStatus) => {
      const cards = buildTestCards();

      await expect(cards.service.lock(OTHER_CUSTOMER, cardId)).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus },
      });
      expect(cards.cms.changeCalls()).toEqual([]);
    });

    it('refuses from the last confirmed status when the read gets no answer', async () => {
      const cards = buildTestCards();
      await cards.service.view(OTHER_CUSTOMER, 'card-101');
      cards.cms.nextRead('no_answer');

      await expect(cards.service.lock(OTHER_CUSTOMER, 'card-101')).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus: 'blocked' },
      });
      expect(cards.cms.changeCalls()).toEqual([]);
    });

    it('refuses for the bank-side status before answering already in progress', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-101'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });

      await expect(cards.service.lock(OTHER_CUSTOMER, 'card-101')).rejects.toMatchObject({
        reason: 'card_not_changeable',
      });
    });
  });

  describe('a change the card system refuses', () => {
    it('refuses with change_rejected and leaves the stored state as it was', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock({ rejected: { kind: 'other' } });

      await expect(cards.service.lock(CUSTOMER, 'card-001')).rejects.toMatchObject({ reason: 'change_rejected' });

      const state = storedState(cards, 'card-001');
      expect(state.status).toBeNull();
      expect(state.confirmed?.lock).toBe('unlocked');
    });

    it('keeps an earlier unknown record when the new lock is refused', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('no_answer');
      await cards.service.lock(CUSTOMER, 'card-001');
      const before = storedState(cards, 'card-001');
      cards.cms.nextRead('no_answer');
      cards.cms.nextLock({ rejected: { kind: 'other' } });

      await expect(cards.service.lock(CUSTOMER, 'card-001')).rejects.toMatchObject({ reason: 'change_rejected' });

      expect(storedState(cards, 'card-001')).toBe(before);
    });

    it('refuses with card_not_changeable when the card system gives the bank-side status', async () => {
      const cards = buildTestCards();
      cards.cms.nextRead('no_answer');

      await expect(cards.service.lock(OTHER_CUSTOMER, 'card-101')).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus: 'blocked' },
      });
      expect(cards.cms.changeCalls()).toHaveLength(1);
      expect(storedState(cards, 'card-101', OTHER_CUSTOMER)).toEqual({ confirmed: null, status: null, controls: null });
    });
  });

  it('sends exactly one lock for two simultaneous lock requests', async () => {
    const cards = buildTestCards();

    const [first, second] = await Promise.all([
      cards.service.lock(CUSTOMER, 'card-001'),
      cards.service.lock(CUSTOMER, 'card-001'),
    ]);

    expect(cards.cms.changeCalls()).toEqual([{ op: 'requestLockState', cardId: 'card-001', value: 'locked' }]);
    expect(first.change).toEqual({ kind: 'lock', state: 'pending', note: null });
    expect(second.change).toEqual({ kind: 'lock', state: 'pending', note: 'already_in_progress' });
  });

  it('refuses a missing card and another customer card alike, calling nothing', async () => {
    const cards = buildTestCards();

    await expect(cards.service.lock(CUSTOMER, 'card-999')).rejects.toMatchObject({ reason: 'card_not_found' });
    await expect(cards.service.lock(CUSTOMER, 'card-101')).rejects.toMatchObject({ reason: 'card_not_found' });
    expect(cards.cms.calls).toEqual([]);
  });
});
