import express, { type Express } from 'express';
import type { Clock } from '../../domain/ports/clock.js';
import { errorHandler } from './middleware/error-handler.js';
import { healthRouter } from './routes/health.js';

export interface AppDeps {
  clock: Clock;
}

export function createApp(_deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use(healthRouter());
  app.use((_req, res) => {
    res.status(404).json({ error: { message: 'The requested resource was not found.' } });
  });
  app.use(errorHandler);
  return app;
}
