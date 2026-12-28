import { describe, it, expect } from 'vitest';
import { NotFoundError } from '../../src/domain/errors.js';
import { buildTestCards, DELAYED_AFTER_MS, hold, storedState } from '../support/fixtures.js';

const CUSTOMER = 'cust-001';
const OTHER_CUSTOMER = 'cust-002';

describe('CardService.view', () => {
  it('shows the confirmed values of an active card with no open changes', async () => {
    const cards = buildTestCards();
    const view = await cards.service.view(CUSTOMER, 'card-002');

    expect(view).toEqual({
      id: 'card-002',
      type: 'debit',
      maskedNumber: '**** **** **** 7531',
      maxPerTransactionLimit: 2_000_000,
      canBeChanged: true,
      fresh: true,
      confirmedAt: cards.clock.now(),
      confirmed: {
        lock: 'unlocked',
        bankStatus: 'active',
        controls: { online: true, overseas: false, atm: false, perTransactionLimit: 500_000 },
      },
      changes: [],
    });
    expect(cards.cms.calls).toEqual([{ op: 'readCard', cardId: 'card-002', value: null }]);
  });

  it('shows a pending lock as a separate change while the confirmed lock stays unlocked', async () => {
    const cards = buildTestCards();
    const requestedAt = cards.clock.now();
    hold(cards, 'card-001', {
      status: {
        kind: 'status',
        requested: 'locked',
        state: 'pending',
        requestedAt,
        acceptedAt: requestedAt,
      },
    });
    cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: requestedAt } });
    cards.clock.advance(5_000);

    const view = await cards.service.view(CUSTOMER, 'card-001');

    expect(view.confirmed?.lock).toBe('unlocked');
    expect(view.changes).toEqual([{ kind: 'lock', state: 'pending', requestedAt }]);
  });

  it('lists a pending controls change with the values asked for', async () => {
    const cards = buildTestCards();
    const requested = { online: false, overseas: false, atm: false, perTransactionLimit: null };
    cards.cms.setPending(cards.ref('card-001'), { controls: { value: requested, acceptedAt: cards.clock.now() } });

    const view = await cards.service.view(CUSTOMER, 'card-001');

    expect(view.confirmed?.controls.online).toBe(true);
    expect(view.changes).toEqual([{ kind: 'controls', state: 'pending', requestedAt: null, requested }]);
  });

  it('lists a pending unlock made through another bank channel', async () => {
    const cards = buildTestCards();
    cards.cms.setPending(cards.ref('card-003'), { lock: { value: 'unlocked', acceptedAt: null } });

    const view = await cards.service.view(CUSTOMER, 'card-003');

    expect(view.confirmed?.lock).toBe('locked');
    expect(view.changes).toEqual([{ kind: 'unlock', state: 'pending', requestedAt: null }]);
  });

  describe('when the card system does not answer the read', () => {
    it('shows nothing confirmed and an unknown changeability for a card never read before', async () => {
      const cards = buildTestCards();
      cards.cms.nextRead('no_answer');

      const view = await cards.service.view(CUSTOMER, 'card-001');

      expect(view).toMatchObject({
        fresh: false,
        confirmedAt: null,
        confirmed: null,
        canBeChanged: null,
        changes: [],
      });
    });

    it('shows the last confirmed values and when they were confirmed', async () => {
      const cards = buildTestCards();
      const confirmedAt = cards.clock.now();
      await cards.service.view(CUSTOMER, 'card-002');
      cards.cms.setPending(cards.ref('card-002'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });
      cards.cms.applyPending(cards.ref('card-002'));
      cards.clock.advance(30_000);
      cards.cms.nextRead('no_answer');

      const view = await cards.service.view(CUSTOMER, 'card-002');

      expect(view.fresh).toBe(false);
      expect(view.confirmedAt).toEqual(confirmedAt);
      expect(view.confirmed?.lock).toBe('unlocked');
      expect(view.canBeChanged).toBe(true);
    });

    it('shows an unknown lock as unknown', async () => {
      const cards = buildTestCards();
      const requestedAt = cards.clock.now();
      hold(cards, 'card-001', {
        status: {
          kind: 'status',
          requested: 'locked',
          state: 'unknown',
          requestedAt,
          acceptedAt: null,
        },
      });
      cards.cms.nextRead('no_answer');

      const view = await cards.service.view(CUSTOMER, 'card-001');

      expect(view.fresh).toBe(false);
      expect(view.changes).toEqual([{ kind: 'lock', state: 'unknown', requestedAt }]);
    });

    it('keeps the stored state as it was', async () => {
      const cards = buildTestCards();
      await cards.service.view(CUSTOMER, 'card-001');
      const before = storedState(cards, 'card-001');
      cards.cms.nextRead('no_answer');

      await cards.service.view(CUSTOMER, 'card-001');

      expect(storedState(cards, 'card-001')).toBe(before);
    });
  });

  describe('a delayed change', () => {
    it('shows a lock accepted more than the threshold ago as delayed, and the card not locked', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });
      cards.clock.advance(DELAYED_AFTER_MS + 1);

      const view = await cards.service.view(CUSTOMER, 'card-001');

      expect(view.confirmed?.lock).toBe('unlocked');
      expect(view.changes).toEqual([{ kind: 'lock', state: 'delayed', requestedAt: null }]);
    });

    it('is not delayed exactly at the threshold', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });
      cards.clock.advance(DELAYED_AFTER_MS);

      const view = await cards.service.view(CUSTOMER, 'card-001');

      expect(view.changes[0]?.state).toBe('pending');
    });

    it('keeps the first-seen time of a pending value with no accepted time across reads', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: null } });

      const first = await cards.service.view(CUSTOMER, 'card-001');
      cards.clock.advance(DELAYED_AFTER_MS + 1);
      const second = await cards.service.view(CUSTOMER, 'card-001');

      expect(first.changes[0]?.state).toBe('pending');
      expect(second.changes).toEqual([{ kind: 'lock', state: 'delayed', requestedAt: null }]);
    });

    it('still shows a delayed change as delayed when the next read gets no answer', async () => {
      const cards = buildTestCards();
      cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });
      await cards.service.view(CUSTOMER, 'card-001');
      cards.clock.advance(DELAYED_AFTER_MS + 1);
      cards.cms.nextRead('no_answer');

      const view = await cards.service.view(CUSTOMER, 'card-001');

      expect(view.fresh).toBe(false);
      expect(view.changes[0]?.state).toBe('delayed');
    });
  });

  it('shows the card locked once the pending lock is applied, and logs the settlement', async () => {
    const cards = buildTestCards();
    const requestedAt = cards.clock.now();
    hold(cards, 'card-001', {
      status: {
        kind: 'status',
        requested: 'locked',
        state: 'pending',
        requestedAt,
        acceptedAt: requestedAt,
      },
    });
    cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: requestedAt } });
    await cards.service.view(CUSTOMER, 'card-001');
    cards.cms.applyPending(cards.ref('card-001'));
    cards.clock.advance(40_000);

    const view = await cards.service.view(CUSTOMER, 'card-001');

    expect(view.confirmed?.lock).toBe('locked');
    expect(view.confirmedAt).toEqual(cards.clock.now());
    expect(view.changes).toEqual([]);
    expect(storedState(cards, 'card-001').status).toBeNull();
    expect(cards.logger.events('change_settled')).toEqual([
      { cardId: 'card-001', kind: 'status', from: 'pending', to: 'applied', why: 'value_applied_at_cms' },
    ]);
  });

  it('replaces the stored state after a read instead of changing the object it was given', async () => {
    const cards = buildTestCards();
    const before = storedState(cards, 'card-001');

    await cards.service.view(CUSTOMER, 'card-001');

    expect(before).toEqual({ confirmed: null, status: null, controls: null });
    expect(storedState(cards, 'card-001')).not.toBe(before);
    expect(storedState(cards, 'card-001').confirmed?.lock).toBe('unlocked');
  });

  it('waits for a lock in flight on the same card, then shows it pending and keeps its record', async () => {
    const cards = buildTestCards();
    const requestedAt = cards.clock.now();
    const release = cards.cms.holdNextLock();
    const lock = cards.service.lock(CUSTOMER, 'card-001');
    await new Promise((resolve) => setImmediate(resolve));
    expect(cards.cms.changeCalls()).toHaveLength(1);

    const view = cards.service.view(CUSTOMER, 'card-001');
    await new Promise((resolve) => setImmediate(resolve));
    expect(cards.cms.calls.filter((call) => call.op === 'readCard')).toHaveLength(1);
    release();
    await lock;

    const seen = await view;
    expect(seen.confirmed?.lock).toBe('unlocked');
    expect(seen.changes).toEqual([{ kind: 'lock', state: 'pending', requestedAt }]);
    expect(storedState(cards, 'card-001').status).toMatchObject({ requested: 'locked', state: 'pending', requestedAt });
  });

  it('lets the next view of a card complete after a read that failed unexpectedly', async () => {
    const cards = buildTestCards();
    cards.cms.nextRead(new Error('vendor failure'));

    const failed = cards.service.view(CUSTOMER, 'card-001');
    const next = cards.service.view(CUSTOMER, 'card-001');

    await expect(failed).rejects.toThrow('vendor failure');
    await expect(next).resolves.toMatchObject({ fresh: true });
  });

  it.each([
    ['card-101', 'blocked'],
    ['card-102', 'expired'],
    ['card-103', 'canceled'],
  ] as const)('shows %s with its real bank-side status %s and as not changeable', async (cardId, bankStatus) => {
    const cards = buildTestCards();
    const view = await cards.service.view(OTHER_CUSTOMER, cardId);

    expect(view.confirmed?.bankStatus).toBe(bankStatus);
    expect(view.canBeChanged).toBe(false);
  });

  describe('a card the customer cannot see', () => {
    async function notFound(customerId: string, cardId: string): Promise<NotFoundError> {
      const cards = buildTestCards();
      const error = await cards.service.view(customerId, cardId).then(
        () => {
          throw new Error('expected the view to be refused');
        },
        (err: unknown) => err,
      );
      expect(cards.cms.calls).toEqual([]);
      expect(error).toBeInstanceOf(NotFoundError);
      return error as NotFoundError;
    }

    it('refuses a missing card and another customer card with the same reason and message', async () => {
      const missing = await notFound(CUSTOMER, 'card-999');
      const foreign = await notFound(CUSTOMER, 'card-101');

      expect(missing.reason).toBe('card_not_found');
      expect(foreign.reason).toBe(missing.reason);
      expect(foreign.message).toBe(missing.message);
      expect(foreign.details).toEqual(missing.details);
    });
  });
});
