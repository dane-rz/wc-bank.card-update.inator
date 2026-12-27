import type { NextFunction, Request, Response } from 'express';

export const CUSTOMER_ID_HEADER = 'x-customer-id';

export function authenticatedCustomer(req: Request, res: Response, next: NextFunction): void {
  const customerId = req.header(CUSTOMER_ID_HEADER)?.trim();
  if (!customerId) {
    res.status(401).json({ error: { message: 'Please sign in to continue.' } });
    return;
  }
  res.locals['customerId'] = customerId;
  next();
}

export function customerIdOf(res: Response): string {
  const customerId: unknown = res.locals['customerId'];
  if (typeof customerId !== 'string') {
    throw new Error('authenticatedCustomer middleware did not run');
  }
  return customerId;
}
