import { describe, it, expect } from 'vitest';
import type { Controls } from '../../src/domain/card.js';
import { buildTestCards, hold, storedState } from '../support/fixtures.js';

const CUSTOMER = 'cust-001';
const OTHER_CUSTOMER = 'cust-002';
const ONLINE_OFF: Controls = { online: false, overseas: true, atm: true, perTransactionLimit: 250_050 };
const CARD_002_SEEDED: Controls = { online: true, overseas: false, atm: false, perTransactionLimit: 500_000 };

function withLimit(limit: number | null): Controls {
  return { ...CARD_002_SEEDED, perTransactionLimit: limit };
}

describe('CardService.updateControls', () => {
  it('answers pending when the card system accepts the controls, sending all four values', async () => {
    const cards = buildTestCards();
    const sentAt = cards.clock.now();

    const outcome = await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);

    expect(outcome.change).toEqual({ kind: 'controls', state: 'pending', note: null });
    expect(outcome.lockedForControls).toBe(false);
    expect(outcome.view.confirmed?.controls.online).toBe(true);
    expect(outcome.view.changes).toEqual([
      { kind: 'controls', state: 'pending', requestedAt: sentAt, requested: ONLINE_OFF },
    ]);
    expect(cards.cms.calls).toEqual([
      { op: 'readCard', cardId: 'card-001', value: null },
      { op: 'requestControls', cardId: 'card-001', value: ONLINE_OFF },
    ]);
  });

  it('applies at once and updates the confirmed controls without moving the confirmed time', async () => {
    const cards = buildTestCards();
    const confirmedAt = cards.clock.now();
    cards.cms.nextControls('applied');

    const outcome = await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);

    expect(outcome.change.state).toBe('applied');
    expect(outcome.view.confirmed?.controls).toEqual(ONLINE_OFF);
    expect(outcome.view.confirmedAt).toEqual(confirmedAt);
    expect(storedState(cards, 'card-001').controls).toBeNull();
  });

  it('answers unknown when the controls get no answer, and logs it', async () => {
    const cards = buildTestCards();
    cards.cms.nextControls('no_answer');

    const outcome = await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);

    expect(outcome.change).toEqual({ kind: 'controls', state: 'unknown', note: null });
    expect(storedState(cards, 'card-001').controls).toMatchObject({ state: 'unknown', requested: ONLINE_OFF });
    expect(cards.logger.events('change_unknown')).toEqual([{ cardId: 'card-001', kind: 'controls' }]);
  });

  it('ends unknown when the card system answers nothing at all on a card with nothing open', async () => {
    const cards = buildTestCards();
    cards.cms.nextRead('no_answer');
    cards.cms.nextControls('no_answer');

    const outcome = await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);

    expect(outcome.change.state).toBe('unknown');
    expect(cards.cms.changeCalls()).toHaveLength(1);
  });

  describe('after an earlier lock got no answer', () => {
    it('reads before sending and sends the controls when the read finds that lock pending', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('taken_silent');
      await cards.service.lock(CUSTOMER, 'card-001');

      const outcome = await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);

      expect(outcome.change.state).toBe('pending');
      expect(cards.cms.calls.map((call) => call.op)).toEqual([
        'readCard',
        'requestLockState',
        'readCard',
        'requestControls',
      ]);
      expect(outcome.view.changes.map((change) => change.kind)).toEqual(['lock', 'controls']);
    });

    it('refuses with earlier change still being confirmed when the read also gets no answer, sending nothing', async () => {
      const cards = buildTestCards();
      cards.cms.nextLock('no_answer');
      await cards.service.lock(CUSTOMER, 'card-001');
      cards.cms.nextRead('no_answer');

      await expect(cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF)).rejects.toMatchObject({
        reason: 'earlier_change_unconfirmed',
      });
      expect(cards.cms.changeCalls()).toHaveLength(1);
    });
  });

  describe('on a locked card', () => {
    it('reports the change as applying to a locked card, and keeps it through the unlock', async () => {
      const cards = buildTestCards();
      cards.cms.nextControls('applied');

      const outcome = await cards.service.updateControls(CUSTOMER, 'card-003', ONLINE_OFF);
      await cards.service.unlock(CUSTOMER, 'card-003');
      cards.cms.applyPending(cards.ref('card-003'));
      const view = await cards.service.view(CUSTOMER, 'card-003');

      expect(outcome.change.state).toBe('applied');
      expect(outcome.lockedForControls).toBe(true);
      expect(view.confirmed?.lock).toBe('unlocked');
      expect(view.confirmed?.controls.online).toBe(false);
    });

    it('takes the lock from the last confirmed values when the read gets no answer', async () => {
      const cards = buildTestCards();
      await cards.service.view(CUSTOMER, 'card-003');
      cards.cms.nextRead('no_answer');

      const outcome = await cards.service.updateControls(CUSTOMER, 'card-003', ONLINE_OFF);

      expect(outcome.lockedForControls).toBe(true);
    });
  });

  describe('limit rules', () => {
    it.each([
      ['₱0.50', 50, 'limit_below_minimum'],
      ['₱0.99', 99, 'limit_below_minimum'],
      ['₱0', 0, 'limit_zero'],
    ] as const)('refuses %s before reading the card, calling nothing', async (_label, limit, reason) => {
      const cards = buildTestCards();

      await expect(cards.service.updateControls(CUSTOMER, 'card-002', withLimit(limit))).rejects.toMatchObject({
        reason,
      });
      expect(cards.cms.calls).toEqual([]);
      expect(storedState(cards, 'card-002')).toEqual({ confirmed: null, status: null, controls: null });
    });

    it('checks the limit rules that need no card data before the card lookup', async () => {
      const cards = buildTestCards();

      await expect(cards.service.updateControls(CUSTOMER, 'card-999', withLimit(0))).rejects.toMatchObject({
        reason: 'limit_zero',
      });
    });

    it('refuses a limit above the card maximum after the read, sending nothing', async () => {
      const cards = buildTestCards();

      await expect(cards.service.updateControls(CUSTOMER, 'card-002', withLimit(2_000_001))).rejects.toMatchObject({
        reason: 'limit_above_maximum',
        details: { maxLimit: 2_000_000 },
      });
      expect(cards.cms.changeCalls()).toEqual([]);
      expect(storedState(cards, 'card-002').confirmed?.controls).toEqual(CARD_002_SEEDED);
    });

    it('accepts a limit equal to the card maximum and ₱1.00', async () => {
      const cards = buildTestCards();

      await cards.service.updateControls(CUSTOMER, 'card-002', withLimit(2_000_000));
      cards.cms.applyPending(cards.ref('card-002'));
      await cards.service.updateControls(CUSTOMER, 'card-002', withLimit(100));

      expect(cards.cms.changeCalls().map((call) => call.value)).toEqual([withLimit(2_000_000), withLimit(100)]);
    });

    it('accepts no limit and sends it as no limit', async () => {
      const cards = buildTestCards();

      const outcome = await cards.service.updateControls(CUSTOMER, 'card-002', withLimit(null));

      expect(cards.cms.changeCalls()).toEqual([{ op: 'requestControls', cardId: 'card-002', value: withLimit(null) }]);
      expect(outcome.view.changes[0]?.requested?.perTransactionLimit).toBeNull();
    });
  });

  it('sends the controls while a lock is pending', async () => {
    const cards = buildTestCards();
    await cards.service.lock(CUSTOMER, 'card-001');

    const outcome = await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);

    expect(outcome.change.state).toBe('pending');
    expect(cards.cms.changeCalls().map((call) => call.op)).toEqual(['requestLockState', 'requestControls']);
  });

  it('refuses with change already in progress while a controls change is pending, leaving it as it was', async () => {
    const cards = buildTestCards();
    await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);
    const pendingBefore = storedState(cards, 'card-001').controls;

    await expect(
      cards.service.updateControls(CUSTOMER, 'card-001', { ...ONLINE_OFF, atm: false }),
    ).rejects.toMatchObject({ reason: 'controls_in_progress' });

    expect(cards.cms.changeCalls()).toHaveLength(1);
    expect(storedState(cards, 'card-001').controls).toEqual(pendingBefore);
    expect(cards.cms.snapshot(cards.ref('card-001')).pendingControls?.value).toEqual(ONLINE_OFF);
  });

  describe('the order of the rules', () => {
    it('refuses for an unconfirmed earlier change before refusing for a pending controls change', async () => {
      const cards = buildTestCards();
      await cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF);
      hold(cards, 'card-001', {
        status: {
          kind: 'status',
          requested: 'locked',
          state: 'unknown',
          requestedAt: cards.clock.now(),
          acceptedAt: null,
        },
      });
      cards.cms.nextRead('no_answer');

      await expect(cards.service.updateControls(CUSTOMER, 'card-001', ONLINE_OFF)).rejects.toMatchObject({
        reason: 'earlier_change_unconfirmed',
      });
    });

    it('refuses for a pending controls change before checking the card maximum', async () => {
      const cards = buildTestCards();
      await cards.service.updateControls(CUSTOMER, 'card-002', withLimit(null));

      await expect(cards.service.updateControls(CUSTOMER, 'card-002', withLimit(2_000_001))).rejects.toMatchObject({
        reason: 'controls_in_progress',
      });
    });

    it('refuses for the bank-side status before checking the card maximum', async () => {
      const cards = buildTestCards();

      await expect(
        cards.service.updateControls(OTHER_CUSTOMER, 'card-101', { ...ONLINE_OFF, perTransactionLimit: 9_000_000 }),
      ).rejects.toMatchObject({ reason: 'card_not_changeable' });
    });

    it('refuses a ₱0 limit before checking the bank-side status', async () => {
      const cards = buildTestCards();

      await expect(
        cards.service.updateControls(OTHER_CUSTOMER, 'card-101', { ...ONLINE_OFF, perTransactionLimit: 0 }),
      ).rejects.toMatchObject({ reason: 'limit_zero' });
      expect(cards.cms.calls).toEqual([]);
    });
  });

  describe('a card that cannot be changed', () => {
    it.each([
      ['card-101', 'blocked'],
      ['card-102', 'expired'],
      ['card-103', 'canceled'],
    ] as const)('refuses %s as %s and sends nothing', async (cardId, bankStatus) => {
      const cards = buildTestCards();

      await expect(cards.service.updateControls(OTHER_CUSTOMER, cardId, ONLINE_OFF)).rejects.toMatchObject({
        reason: 'card_not_changeable',
        details: { bankStatus },
      });
      expect(cards.cms.changeCalls()).toEqual([]);
    });
  });

  it('refuses with change_rejected and leaves the stored state as it was', async () => {
    const cards = buildTestCards();
    cards.cms.nextControls({ rejected: { kind: 'other' } });

    await expect(cards.service.updateControls(CUSTOMER, 'card-002', withLimit(null))).rejects.toMatchObject({
      reason: 'change_rejected',
    });

    expect(storedState(cards, 'card-002').controls).toBeNull();
    expect(storedState(cards, 'card-002').confirmed?.controls).toEqual(CARD_002_SEEDED);
  });

  it('copies the requested controls, so a later change to the caller object has no effect', async () => {
    const cards = buildTestCards();
    const requested = { ...ONLINE_OFF };

    await cards.service.updateControls(CUSTOMER, 'card-001', requested);
    requested.online = true;

    expect(storedState(cards, 'card-001').controls?.requested.online).toBe(false);
  });

  it('refuses a missing card and another customer card alike, calling nothing', async () => {
    const cards = buildTestCards();

    await expect(cards.service.updateControls(CUSTOMER, 'card-999', ONLINE_OFF)).rejects.toMatchObject({
      reason: 'card_not_found',
    });
    await expect(cards.service.updateControls(CUSTOMER, 'card-101', ONLINE_OFF)).rejects.toMatchObject({
      reason: 'card_not_found',
    });
    expect(cards.cms.calls).toEqual([]);
  });
});
