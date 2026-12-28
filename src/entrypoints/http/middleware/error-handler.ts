import type { ErrorRequestHandler } from 'express';
import { DomainError } from '../../../domain/errors.js';
import { BODY_ERRORS_BY_STATUS, errorWording, INTERNAL_ERROR, MALFORMED_JSON, UNREADABLE_REQUEST } from '../wording.js';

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
    const wording = errorWording(err);
    if (wording === undefined) {
      console.error({ name: err.name, reason: err.reason, message: err.message });
      res.status(500).json({ error: INTERNAL_ERROR });
      return;
    }
    const { status, ...body } = wording;
    res.status(status).json({ error: body });
    return;
  }
  if (isMalformedJson(err)) {
    res.status(400).json({ error: MALFORMED_JSON });
    return;
  }
  const clientStatus = exposedClientStatus(err);
  if (clientStatus !== undefined) {
    res.status(clientStatus).json({ error: BODY_ERRORS_BY_STATUS[clientStatus] ?? UNREADABLE_REQUEST });
    return;
  }
  const { name, message, stack } = err instanceof Error ? err : new Error(String(err));
  console.error({ name, message, stack });
  res.status(500).json({ error: INTERNAL_ERROR });
};
