import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  authenticatedCustomer,
  CUSTOMER_ID_HEADER,
  customerIdOf,
} from '../../../src/entrypoints/http/middleware/authenticated-customer.js';
import { errorHandler } from '../../../src/entrypoints/http/middleware/error-handler.js';

function appWithSignIn(): Express {
  const app = express();
  app.get('/me', authenticatedCustomer, (_req, res) => {
    res.json({ customerId: customerIdOf(res) });
  });
  app.use(errorHandler);
  return app;
}

describe('authenticatedCustomer', () => {
  it('answers 401 with a code when the customer header is missing', async () => {
    const res = await request(appWithSignIn()).get('/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'not_signed_in', message: 'Please sign in to continue.' } });
  });

  it('answers 401 when the customer header is blank', async () => {
    const res = await request(appWithSignIn()).get('/me').set(CUSTOMER_ID_HEADER, '   ');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'not_signed_in', message: 'Please sign in to continue.' } });
  });

  it('passes the signed-in customer to the route', async () => {
    const res = await request(appWithSignIn()).get('/me').set(CUSTOMER_ID_HEADER, ' cust-001 ');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ customerId: 'cust-001' });
  });
});
