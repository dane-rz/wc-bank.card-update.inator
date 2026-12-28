import express, { type Express } from 'express';
import type { CardService } from '../../domain/card-service.js';
import type { Clock } from '../../domain/ports/clock.js';
import { errorHandler } from './middleware/error-handler.js';
import { cardsRouter } from './routes/cards.js';
import { healthRouter } from './routes/health.js';
import { ROUTE_NOT_FOUND } from './wording.js';

export interface AppDeps {
  clock: Clock;
  cards: CardService;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use(healthRouter());
  app.use(cardsRouter(deps.cards));
  app.use((_req, res) => {
    res.status(404).json({ error: ROUTE_NOT_FOUND });
  });
  app.use(errorHandler);
  return app;
}
