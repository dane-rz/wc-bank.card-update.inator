import type { Express } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/entrypoints/http/app.js';
import { CUSTOMER_ID_HEADER } from '../../../src/entrypoints/http/middleware/authenticated-customer.js';
import { SEED_FIXTURES } from '../../../src/infrastructure/seed.js';
import { buildTestCards, type TestCards } from '../../support/fixtures.js';

const OWNER = 'cust-001';
const OTHER = 'cust-002';
const PENDING_LOCK_MESSAGE =
  'Your lock request was accepted and usually takes effect within about a minute. New transactions are not blocked until then.';
const ALL_ON = { online: true, overseas: true, atm: true, perTransactionLimit: null };

interface ControlsJson {
  online: boolean;
  overseas: boolean;
  atm: boolean;
  perTransactionLimit: string | null;
}

interface ResponseJson {
  card: {
    fresh: boolean;
    confirmed: { lock: string; bankStatus: string; controls: ControlsJson } | null;
    changes: { kind: string; state: string; requestedAt: string | null; message: string; requested?: ControlsJson }[];
  };
  change: { kind: string; state: string; message: string };
  notice?: string;
  error: { code: string; message: string; field?: string };
}

function bodyOf(res: { body: unknown }): ResponseJson {
  return res.body as ResponseJson;
}

interface Harness {
  app: Express;
  cards: TestCards;
}

function harness(): Harness {
  const cards = buildTestCards();
  return { app: createApp({ clock: cards.clock, cards: cards.service }), cards };
}

function as(customerId: string, app: Express) {
  return {
    get: (path: string) => request(app).get(path).set(CUSTOMER_ID_HEADER, customerId),
    post: (path: string) => request(app).post(path).set(CUSTOMER_ID_HEADER, customerId),
    put: (path: string, body: unknown) =>
      request(app)
        .put(path)
        .set(CUSTOMER_ID_HEADER, customerId)
        .set('content-type', 'application/json')
        .send(JSON.stringify(body)),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /cards/:cardId', () => {
  it('shows the confirmed values in their own part of the response, with amounts as two-decimal strings', async () => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).get('/cards/card-002');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      card: {
        id: 'card-002',
        type: 'debit',
        maskedNumber: '**** **** **** 7531',
        maxPerTransactionLimit: '20000.00',
        canBeChanged: true,
        fresh: true,
        confirmedAt: cards.clock.now().toISOString(),
        confirmed: {
          lock: 'unlocked',
          bankStatus: 'active',
          controls: { online: true, overseas: false, atm: false, perTransactionLimit: '5000.00' },
        },
        changes: [],
      },
    });
  });

  it('lists a pending lock as a change while the confirmed lock stays unlocked', async () => {
    const { app, cards } = harness();
    cards.cms.setPending(cards.ref('card-001'), { lock: { value: 'locked', acceptedAt: cards.clock.now() } });
    const res = await as(OWNER, app).get('/cards/card-001');
    expect(bodyOf(res).card.confirmed?.lock).toBe('unlocked');
    expect(bodyOf(res).card.changes).toEqual([
      { kind: 'lock', state: 'pending', requestedAt: null, message: PENDING_LOCK_MESSAGE },
    ]);
  });

  it('marks a view as not fresh, with nothing confirmed and a notice, when the first read gets no answer', async () => {
    const { app, cards } = harness();
    cards.cms.nextRead('no_answer');
    const res = await as(OWNER, app).get('/cards/card-001');
    expect(res.status).toBe(200);
    expect(bodyOf(res).card).toMatchObject({ fresh: false, confirmedAt: null, confirmed: null, canBeChanged: null });
    expect(bodyOf(res).notice).toBe(
      'We could not reach the card system just now. Nothing has been confirmed for this card yet. Any changes shown are as last known.',
    );
  });

  it('shows the last confirmed values, an unknown lock, and a notice with all three parts when the read gets no answer', async () => {
    const { app, cards } = harness();
    cards.cms.nextLock('no_answer');
    await as(OWNER, app).post('/cards/card-001/lock');
    const confirmedAt = cards.clock.now().toISOString();
    const shownAt = new Date(Date.parse(confirmedAt) + 8 * 60 * 60 * 1000).toISOString();
    cards.clock.advance(90_000);
    cards.cms.nextRead('no_answer');
    const res = await as(OWNER, app).get('/cards/card-001');
    expect(bodyOf(res).card).toMatchObject({ fresh: false, confirmedAt, confirmed: { lock: 'unlocked' } });
    expect(bodyOf(res).card.changes).toMatchObject([{ kind: 'lock', state: 'unknown' }]);
    expect(bodyOf(res).notice).toContain('could not reach the card system');
    expect(bodyOf(res).notice).toContain(
      `last confirmed on ${shownAt.slice(0, 10)} at ${shownAt.slice(11, 16)} Philippine time`,
    );
    expect(bodyOf(res).notice).toContain('Any changes shown are as last known.');
  });

  it.each([
    ['card-101', 'blocked'],
    ['card-102', 'expired'],
    ['card-103', 'canceled'],
  ])('shows %s with its bank-side status %s and as not changeable', async (cardId, bankStatus) => {
    const { app } = harness();
    const res = await as(OTHER, app).get(`/cards/${cardId}`);
    expect(bodyOf(res).card).toMatchObject({ canBeChanged: false, confirmed: { bankStatus, lock: 'unlocked' } });
  });

  it('never puts a CMS reference in a response', async () => {
    const { app, cards } = harness();
    const texts: string[] = [];
    for (const fixture of SEED_FIXTURES) {
      const client = as(fixture.record.customerId, app);
      texts.push((await client.get(`/cards/${fixture.record.id}`)).text);
      texts.push((await client.post(`/cards/${fixture.record.id}/lock`)).text);
      texts.push((await client.put(`/cards/${fixture.record.id}/controls`, ALL_ON)).text);
    }
    for (const fixture of SEED_FIXTURES) {
      for (const text of texts) expect(text).not.toContain(cards.ref(fixture.record.id));
    }
  });
});

describe('missing and foreign cards', () => {
  const routes = [
    ['GET /cards/:id', (c: ReturnType<typeof as>, id: string) => c.get(`/cards/${id}`)],
    ['POST lock', (c: ReturnType<typeof as>, id: string) => c.post(`/cards/${id}/lock`)],
    ['POST unlock', (c: ReturnType<typeof as>, id: string) => c.post(`/cards/${id}/unlock`)],
    ['PUT controls', (c: ReturnType<typeof as>, id: string) => c.put(`/cards/${id}/controls`, ALL_ON)],
  ] as const;

  it.each(routes)(
    '%s answers byte-identical 404 bodies and calls the card system for neither',
    async (_label, call) => {
      const { app, cards } = harness();
      const missing = await call(as(OWNER, app), 'card-999');
      const foreign = await call(as(OTHER, app), 'card-001');
      expect(missing.status).toBe(404);
      expect(foreign.status).toBe(404);
      expect(missing.text).toBe(foreign.text);
      expect(missing.body).toEqual({ error: { code: 'card_not_found', message: 'We could not find that card.' } });
      expect(cards.cms.calls).toEqual([]);
    },
  );

  it.each(routes)(
    '%s answers a card ID that cannot be decoded with the same 404 body as a missing card, logging nothing',
    async (_label, call) => {
      const { app, cards } = harness();
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const missing = await call(as(OWNER, app), 'card-999');
      const undecodable = await call(as(OWNER, app), '%E0%A4%A');
      expect(undecodable.status).toBe(404);
      expect(undecodable.text).toBe(missing.text);
      expect(errorLog).not.toHaveBeenCalled();
      expect(cards.cms.calls).toEqual([]);
    },
  );

  it.each([
    ['get', '/cards/%E0%A4%A'],
    ['post', '/cards/%E0%A4%A/lock'],
  ] as const)('answers %s %s without the customer header with the same 401 as a missing card', async (method, path) => {
    const { app, cards } = harness();
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const missing = await request(app)[method](path.replace('%E0%A4%A', 'card-999'));
    const undecodable = await request(app)[method](path);
    expect(undecodable.status).toBe(401);
    expect(undecodable.text).toBe(missing.text);
    expect(undecodable.body).toEqual({ error: { code: 'not_signed_in', message: 'Please sign in to continue.' } });
    expect(errorLog).not.toHaveBeenCalled();
    expect(cards.cms.calls).toEqual([]);
  });
});

describe('POST /cards/:cardId/lock', () => {
  it('answers 202 pending when the card system accepts the lock, with the card still confirmed unlocked', async () => {
    const { app } = harness();
    const res = await as(OWNER, app).post('/cards/card-001/lock');
    expect(res.status).toBe(202);
    expect(bodyOf(res).change).toEqual({ kind: 'lock', state: 'pending', message: PENDING_LOCK_MESSAGE });
    expect(bodyOf(res).change.message).not.toMatch(/all charges/i);
    expect(bodyOf(res).card.confirmed?.lock).toBe('unlocked');
    expect(bodyOf(res).card.changes).toMatchObject([{ kind: 'lock', state: 'pending' }]);
    expect(bodyOf(res).card.changes[0]?.requestedAt).toEqual(expect.any(String));
    expect(bodyOf(res).notice).toBeUndefined();
  });

  it('answers 202 unknown, never a failure, when the lock gets no answer', async () => {
    const { app, cards } = harness();
    cards.cms.nextLock('no_answer');
    const res = await as(OWNER, app).post('/cards/card-001/lock');
    expect(res.status).toBe(202);
    expect(bodyOf(res).change).toMatchObject({ kind: 'lock', state: 'unknown' });
    expect(bodyOf(res).change.message.toLowerCase()).not.toContain('fail');
  });

  it('answers 200 applied with the already-locked wording for a locked card, sending nothing', async () => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).post('/cards/card-003/lock');
    expect(res.status).toBe(200);
    expect(bodyOf(res).change).toEqual({
      kind: 'lock',
      state: 'applied',
      message: 'Your card is already locked. New transactions are blocked.',
    });
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  it('answers a repeated lock as already in progress, sending one lock', async () => {
    const { app, cards } = harness();
    await as(OWNER, app).post('/cards/card-001/lock');
    const res = await as(OWNER, app).post('/cards/card-001/lock');
    expect(res.status).toBe(202);
    expect(bodyOf(res).change.state).toBe('pending');
    expect(bodyOf(res).change.message).toMatch(/^Your lock request is already being applied\./);
    expect(cards.cms.changeCalls()).toHaveLength(1);
  });

  it('answers 200 and says the unlock was canceled when a lock overtakes a pending unlock', async () => {
    const { app } = harness();
    await as(OWNER, app).post('/cards/card-003/unlock');
    const res = await as(OWNER, app).post('/cards/card-003/lock');
    expect(res.status).toBe(200);
    expect(bodyOf(res).change.message).toBe(
      'Your card is locked and your unlock request was canceled. New transactions are blocked.',
    );
    expect(bodyOf(res).card.changes).toEqual([]);
  });

  it('adds the notice to a change response when its read gets no answer', async () => {
    const { app, cards } = harness();
    cards.cms.nextRead('no_answer');
    const res = await as(OWNER, app).post('/cards/card-001/lock');
    expect(res.status).toBe(202);
    expect(bodyOf(res).card.fresh).toBe(false);
    expect(bodyOf(res).notice).toContain('could not reach the card system');
  });
});

describe('refusals with 409', () => {
  it('refuses an unlock while a lock is pending with change_in_progress', async () => {
    const { app, cards } = harness();
    await as(OWNER, app).post('/cards/card-001/lock');
    const res = await as(OWNER, app).post('/cards/card-001/unlock');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'change_in_progress',
        message: 'Your lock is still being applied. You can unlock the card once it takes effect.',
      },
    });
    expect(cards.cms.changeCalls()).toHaveLength(1);
  });

  it('refuses a second controls change while one is pending with change_in_progress', async () => {
    const { app } = harness();
    await as(OWNER, app).put('/cards/card-001/controls', { ...ALL_ON, atm: false });
    const res = await as(OWNER, app).put('/cards/card-001/controls', { ...ALL_ON, online: false });
    expect(res.status).toBe(409);
    expect(bodyOf(res).error.code).toBe('change_in_progress');
  });

  it('refuses with earlier_change_unconfirmed when a change is unknown and the read gets no answer', async () => {
    const { app, cards } = harness();
    cards.cms.nextLock('no_answer');
    await as(OWNER, app).post('/cards/card-001/lock');
    cards.cms.nextRead('no_answer');
    const res = await as(OWNER, app).post('/cards/card-001/unlock');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'earlier_change_unconfirmed',
        message: 'We are still confirming an earlier change to this card. Please try again in a minute.',
      },
    });
  });

  it.each([
    ['card-101', 'This card is blocked and cannot be changed. Please contact WC Bank.'],
    ['card-102', 'This card has expired and cannot be changed. Please contact WC Bank.'],
    ['card-103', 'This card has been canceled and cannot be changed. Please contact WC Bank.'],
  ])('refuses changes to %s with card_not_changeable and its own status wording', async (cardId, message) => {
    const { app, cards } = harness();
    const client = as(OTHER, app);
    for (const res of [
      await client.post(`/cards/${cardId}/lock`),
      await client.post(`/cards/${cardId}/unlock`),
      await client.put(`/cards/${cardId}/controls`, ALL_ON),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: { code: 'card_not_changeable', message } });
    }
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  it('refuses with change_rejected when the card system says no for another reason', async () => {
    const { app, cards } = harness();
    cards.cms.nextLock({ rejected: { kind: 'other' } });
    const res = await as(OWNER, app).post('/cards/card-001/lock');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'change_rejected',
        message: 'The card system did not accept this change. Your card is unchanged.',
      },
    });
    const view = await as(OWNER, app).get('/cards/card-001');
    expect(bodyOf(view).card.changes).toEqual([]);
  });
});

describe('PUT /cards/:cardId/controls', () => {
  it('sends "2500.50" as 250050 centavos and shows it back as "2500.50"', async () => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).put('/cards/card-001/controls', { ...ALL_ON, perTransactionLimit: '2500.50' });
    expect(res.status).toBe(202);
    expect(cards.cms.changeCalls()).toEqual([
      { op: 'requestControls', cardId: 'card-001', value: { ...ALL_ON, perTransactionLimit: 250_050 } },
    ]);
    expect(bodyOf(res).card.changes).toMatchObject([
      { kind: 'controls', state: 'pending', requested: { ...ALL_ON, perTransactionLimit: '2500.50' } },
    ]);
    cards.cms.applyPending(cards.ref('card-001'));
    const view = await as(OWNER, app).get('/cards/card-001');
    expect(bodyOf(view).card.confirmed?.controls.perTransactionLimit).toBe('2500.50');
  });

  it.each([
    ['a JSON number', 2500.5],
    ['a third decimal', '10.005'],
    ['a negative amount', '-5'],
    ['text', 'abc'],
    ['a boolean', true],
  ])('refuses %s as the limit with invalid_request, sending nothing', async (_label, limit) => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).put('/cards/card-001/controls', { ...ALL_ON, perTransactionLimit: limit });
    expect(res.status).toBe(400);
    expect(bodyOf(res).error).toMatchObject({ code: 'invalid_request', field: 'perTransactionLimit' });
    expect(bodyOf(res).error.message).toMatch(/^Per-transaction limit /);
    expect(cards.cms.calls).toEqual([]);
  });

  it.each([
    ['0.50', 'Per-transaction limit must be at least ₱1.00.'],
    ['0.99', 'Per-transaction limit must be at least ₱1.00.'],
    ['0', 'Per-transaction limit cannot be ₱0. Choose no limit or an amount of at least ₱1.00.'],
  ])('refuses "%s" with a message naming the label, before reading the card', async (limit, message) => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).put('/cards/card-001/controls', { ...ALL_ON, perTransactionLimit: limit });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'invalid_request', message, field: 'perTransactionLimit' } });
    expect(cards.cms.calls).toEqual([]);
  });

  it('refuses a limit above the card maximum with a message naming the maximum', async () => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).put('/cards/card-002/controls', { ...ALL_ON, perTransactionLimit: '20000.01' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: 'invalid_request',
        message: 'Per-transaction limit cannot be more than ₱20,000.00 for this card.',
        field: 'perTransactionLimit',
      },
    });
    expect(cards.cms.changeCalls()).toEqual([]);
  });

  it('shows no limit as null in the requested change and in the confirmed controls, never "0.00"', async () => {
    const { app, cards } = harness();
    const res = await as(OWNER, app).put('/cards/card-002/controls', { ...ALL_ON, perTransactionLimit: null });
    expect(res.status).toBe(202);
    expect(bodyOf(res).card.changes[0]?.requested?.perTransactionLimit).toBeNull();
    expect(cards.cms.changeCalls()[0]?.value).toEqual(ALL_ON);
    cards.cms.applyPending(cards.ref('card-002'));
    const view = await as(OWNER, app).get('/cards/card-002');
    expect(bodyOf(view).card.confirmed?.controls.perTransactionLimit).toBeNull();
    expect(view.text).not.toContain('"0.00"');
  });

  it('describes controls applied on a locked card as saved and active once the card is unlocked', async () => {
    const { app, cards } = harness();
    cards.cms.nextControls('applied');
    const res = await as(OWNER, app).put('/cards/card-003/controls', { ...ALL_ON, overseas: false });
    expect(res.status).toBe(200);
    expect(bodyOf(res).change).toEqual({
      kind: 'controls',
      state: 'applied',
      message: 'Your spending controls are saved and active once the card is unlocked.',
    });
  });

  it.each([
    ['no body', undefined],
    ['an array', []],
    ['a body missing a control', { online: true, overseas: true, atm: true }],
  ])('refuses %s with invalid_request on the body', async (_label, body) => {
    const { app } = harness();
    const req = as(OWNER, app);
    const res =
      body === undefined
        ? await req.put('/cards/card-001/controls', undefined)
        : await req.put('/cards/card-001/controls', body);
    expect(res.status).toBe(400);
    expect(bodyOf(res).error).toMatchObject({ code: 'invalid_request', field: 'body' });
  });

  it('refuses a control that is not on or off, naming it by its label', async () => {
    const { app } = harness();
    const res = await as(OWNER, app).put('/cards/card-001/controls', { ...ALL_ON, overseas: 'yes' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'invalid_request', message: 'Overseas transactions must be on or off.', field: 'overseas' },
    });
  });
});

describe('sign-in, unknown routes and unexpected errors', () => {
  it.each([
    ['get', '/cards/card-001'],
    ['post', '/cards/card-001/lock'],
    ['post', '/cards/card-001/unlock'],
    ['put', '/cards/card-001/controls'],
  ] as const)('answers %s %s without the customer header with 401 not_signed_in', async (method, path) => {
    const { app, cards } = harness();
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'not_signed_in', message: 'Please sign in to continue.' } });
    expect(cards.cms.calls).toEqual([]);
  });

  it.each(['/nowhere', '/cards', '/cards/card-001/elsewhere'])(
    'answers the unknown route %s without the header with a not_found body',
    async (path) => {
      const { app } = harness();
      const res = await request(app).get(path);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: { code: 'not_found', message: 'The requested resource was not found.' } });
    },
  );

  it('still serves the health check', async () => {
    const { app } = harness();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('answers 500 internal_error when the card system throws, and the next request for that card still completes', async () => {
    const { app, cards } = harness();
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    cards.cms.nextRead(new Error('vendor exploded'));
    const failed = await as(OWNER, app).post('/cards/card-001/lock');
    expect(failed.status).toBe(500);
    expect(failed.body).toEqual({
      error: { code: 'internal_error', message: 'Something went wrong. Please try again later.' },
    });
    expect(failed.text).not.toContain('vendor exploded');
    expect(errorLog).toHaveBeenCalled();
    const next = await as(OWNER, app).post('/cards/card-001/lock');
    expect(next.status).toBe(202);
  });
});
