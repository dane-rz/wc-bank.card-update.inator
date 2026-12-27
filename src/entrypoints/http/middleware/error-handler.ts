import type { ErrorRequestHandler } from 'express';
import { DomainError, type DomainErrorKind } from '../../../domain/errors.js';

const STATUS_BY_KIND: Record<DomainErrorKind, number> = {
  not_found: 404,
  validation: 400,
  conflict: 409,
  unavailable: 503,
};

const MESSAGE_BY_CLIENT_STATUS: Record<number, string> = {
  413: 'The request body is too large.',
  415: "The request body's character encoding is not supported.",
};

function isMalformedJson(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { type?: unknown }).type === 'entity.parse.failed';
}

function exposedClientStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, statusCode, expose } = err as { status?: unknown; statusCode?: unknown; expose?: unknown };
  const code = typeof status === 'number' ? status : statusCode;
  if (expose !== true || typeof code !== 'number' || code < 400 || code > 499) return undefined;
  return code;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof DomainError) {
    res.status(STATUS_BY_KIND[err.kind]).json({ error: { message: err.message } });
    return;
  }
  if (isMalformedJson(err)) {
    res.status(400).json({ error: { message: 'The request body is not valid JSON.' } });
    return;
  }
  const clientStatus = exposedClientStatus(err);
  if (clientStatus !== undefined) {
    const message = MESSAGE_BY_CLIENT_STATUS[clientStatus] ?? 'The request could not be read.';
    res.status(clientStatus).json({ error: { message } });
    return;
  }
  const { name, message, stack } = err instanceof Error ? err : new Error(String(err));
  console.error({ name, message, stack });
  res.status(500).json({ error: { message: 'Something went wrong. Please try again later.' } });
};
