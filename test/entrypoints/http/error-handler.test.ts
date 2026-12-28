import express, { type Express } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ConflictError,
  type DomainError,
  type ErrorReason,
  NotFoundError,
  ValidationError,
} from '../../../src/domain/errors.js';
import { errorHandler } from '../../../src/entrypoints/http/middleware/error-handler.js';
import { healthRouter } from '../../../src/entrypoints/http/routes/health.js';

function appThrowing(makeError: () => unknown): Express {
  const app = express();
  app.use(express.json());
  app.use(healthRouter());
  app.get('/boom', () => {
    throw makeError();
  });
  app.post('/echo', (req, res) => {
    res.json(req.body);
  });
  app.use(errorHandler);
  return app;
}

async function errorBodyFor(err: DomainError) {
  const res = await request(appThrowing(() => err)).get('/boom');
  return { status: res.status, body: res.body as unknown, text: res.text };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('errorHandler with domain errors', () => {
  it('sends only the mapped wording and never the internal message', async () => {
    const res = await errorBodyFor(
      new ConflictError('card_not_changeable', 'cms ref CMSREF-SECRET-1 refused', { bankStatus: 'expired' }),
    );
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'card_not_changeable',
        message: 'This card has expired and cannot be changed. Please contact WC Bank.',
      },
    });
    expect(res.text).not.toContain('CMSREF-SECRET-1');
  });

  it.each([
    ['blocked', 'This card is blocked and cannot be changed. Please contact WC Bank.'],
    ['expired', 'This card has expired and cannot be changed. Please contact WC Bank.'],
    ['canceled', 'This card has been canceled and cannot be changed. Please contact WC Bank.'],
  ] as const)('describes a %s card by its own status', async (bankStatus, message) => {
    const res = await errorBodyFor(new ConflictError('card_not_changeable', 'x', { bankStatus }));
    expect(res.body).toEqual({ error: { code: 'card_not_changeable', message } });
  });

  it('uses the general wording when a card cannot be changed and its status is not known', async () => {
    const res = await errorBodyFor(new ConflictError('card_not_changeable', 'x'));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'card_not_changeable',
        message: 'This card cannot be changed right now. Please contact WC Bank.',
      },
    });
  });

  it('answers a missing card with a not-found body', async () => {
    const res = await errorBodyFor(new NotFoundError('card_not_found', 'no card card-999 for cust-002'));
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'card_not_found', message: 'We could not find that card.' } });
    expect(res.text).not.toContain('card-999');
  });

  it.each([
    ['change_rejected', 'change_rejected', 'The card system did not accept this change. Your card is unchanged.'],
    [
      'lock_in_progress',
      'change_in_progress',
      'Your lock is still being applied. You can unlock the card once it takes effect.',
    ],
    [
      'controls_in_progress',
      'change_in_progress',
      'Your earlier spending controls change is still being applied. Please try again once it takes effect.',
    ],
    [
      'earlier_change_unconfirmed',
      'earlier_change_unconfirmed',
      'We are still confirming an earlier change to this card. Please try again in a minute.',
    ],
  ] as const)('answers %s with 409 and its fixed wording', async (reason, code, message) => {
    const res = await errorBodyFor(new ConflictError(reason, 'internal text'));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code, message } });
  });

  it.each([
    ['invalid_body', 'body'],
    ['invalid_limit', 'perTransactionLimit'],
    ['limit_zero', 'perTransactionLimit'],
    ['limit_below_minimum', 'perTransactionLimit'],
    ['limit_above_maximum', 'perTransactionLimit'],
  ] as const)('gives %s a field even when the error names none', async (reason, field) => {
    const res = await errorBodyFor(new ValidationError(reason, 'x'));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: { code: 'invalid_request', field } });
  });

  it('uses the field the error names when there is one', async () => {
    const res = await errorBodyFor(new ValidationError('invalid_body', 'x', { field: 'perTransactionLimit' }));
    expect(res.body).toMatchObject({ error: { field: 'perTransactionLimit' } });
  });

  it.each([
    ['online', 'Online transactions must be on or off.'],
    ['overseas', 'Overseas transactions must be on or off.'],
    ['atm', 'ATM withdrawals must be on or off.'],
  ] as const)('names the %s toggle by its label', async (field, message) => {
    const res = await errorBodyFor(new ValidationError('invalid_toggle', 'x', { field }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'invalid_request', message, field } });
  });

  it('words each limit rule by the field label', async () => {
    const zero = await errorBodyFor(new ValidationError('limit_zero', 'x'));
    const below = await errorBodyFor(new ValidationError('limit_below_minimum', 'x'));
    const format = await errorBodyFor(new ValidationError('invalid_limit', 'x'));
    expect(zero.body).toMatchObject({
      error: { message: 'Per-transaction limit cannot be ₱0. Choose no limit or an amount of at least ₱1.00.' },
    });
    expect(below.body).toMatchObject({ error: { message: 'Per-transaction limit must be at least ₱1.00.' } });
    expect(format.body).toMatchObject({
      error: {
        message: 'Per-transaction limit must be an amount in pesos with at most two decimal places, such as "2500.50".',
      },
    });
  });

  it.each([
    [5_000_000, '₱50,000.00'],
    [2_000_050, '₱20,000.50'],
    [99_999, '₱999.99'],
    [12_345_678_900, '₱123,456,789.00'],
  ])('names the card maximum %i centavos as %s', async (maxLimit, shown) => {
    const res = await errorBodyFor(new ValidationError('limit_above_maximum', 'x', { maxLimit }));
    expect(res.body).toMatchObject({
      error: { message: `Per-transaction limit cannot be more than ${shown} for this card.` },
    });
  });

  it('answers a reason missing from the wording table with 500 and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await errorBodyFor(new ConflictError('not_a_reason' as ErrorReason, 'internal CMSREF-SECRET-1'));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'internal_error', message: 'Something went wrong. Please try again later.' },
    });
    expect(res.text).not.toContain('CMSREF-SECRET-1');
    expect(log).toHaveBeenCalledWith({
      name: 'ConflictError',
      reason: 'not_a_reason',
      message: 'internal CMSREF-SECRET-1',
    });
  });
});

describe('errorHandler with other errors', () => {
  it('answers an unexpected error with 500 and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await request(appThrowing(() => new Error('db exploded'))).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'internal_error', message: 'Something went wrong. Please try again later.' },
    });
    expect(res.text).not.toContain('db exploded');
    expect(log).toHaveBeenCalledOnce();
  });

  it('answers malformed JSON with an invalid_request code', async () => {
    const res = await request(appThrowing(() => undefined))
      .post('/echo')
      .set('content-type', 'application/json')
      .send('{"online": tru');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'invalid_request', message: 'The request body is not valid JSON.' } });
  });

  it('answers an oversized body with a body_too_large code', async () => {
    const res = await request(appThrowing(() => undefined))
      .post('/echo')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ padding: 'x'.repeat(200_000) }));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: { code: 'body_too_large', message: 'The request body is too large.' } });
  });

  it('answers an unsupported character encoding with an unsupported_encoding code', async () => {
    const res = await request(appThrowing(() => undefined))
      .post('/echo')
      .set('content-type', 'application/json; charset=latin1')
      .send('{}');
    expect(res.status).toBe(415);
    expect(res.body).toEqual({
      error: { code: 'unsupported_encoding', message: "The request body's character encoding is not supported." },
    });
  });

  it('answers any other exposed client error with an invalid_request code and the general wording', async () => {
    const res = await request(appThrowing(() => Object.assign(new Error('x'), { status: 400, expose: true }))).get(
      '/boom',
    );
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'invalid_request', message: 'The request could not be read.' } });
  });

  it('still serves the health check', async () => {
    const res = await request(appThrowing(() => undefined)).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
