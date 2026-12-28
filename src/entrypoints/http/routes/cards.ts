import { Router, type ErrorRequestHandler, type Request, type Response } from 'express';
import type { Controls } from '../../../domain/card.js';
import type { CardService, CardView, ChangeOutcome, OpenChangeView } from '../../../domain/card-service.js';
import { NotFoundError } from '../../../domain/errors.js';
import { formatPesos, type Centavos } from '../../../domain/money.js';
import { authenticatedCustomer, customerIdOf } from '../middleware/authenticated-customer.js';
import { parseControlsBody } from '../parse-controls.js';
import { openChangeMessage, outcomeMessage, staleNotice } from '../wording.js';

function presentLimit(limit: Centavos | null): string | null {
  return limit === null ? null : formatPesos(limit);
}

function presentControls(controls: Controls) {
  return {
    online: controls.online,
    overseas: controls.overseas,
    atm: controls.atm,
    perTransactionLimit: presentLimit(controls.perTransactionLimit),
  };
}

function presentChange(change: OpenChangeView) {
  return {
    kind: change.kind,
    state: change.state,
    requestedAt: change.requestedAt?.toISOString() ?? null,
    message: openChangeMessage(change.kind, change.state),
    ...(change.requested === undefined ? {} : { requested: presentControls(change.requested) }),
  };
}

function presentCard(view: CardView) {
  return {
    id: view.id,
    type: view.type,
    maskedNumber: view.maskedNumber,
    maxPerTransactionLimit: formatPesos(view.maxPerTransactionLimit),
    canBeChanged: view.canBeChanged,
    fresh: view.fresh,
    confirmedAt: view.confirmedAt?.toISOString() ?? null,
    confirmed:
      view.confirmed === null
        ? null
        : {
            lock: view.confirmed.lock,
            bankStatus: view.confirmed.bankStatus,
            controls: presentControls(view.confirmed.controls),
          },
    changes: view.changes.map(presentChange),
  };
}

function withNotice(view: CardView) {
  return view.fresh ? {} : { notice: staleNotice(view.confirmedAt) };
}

function cardIdOf(req: Request): string {
  const cardId = req.params['cardId'];
  if (typeof cardId !== 'string') throw new Error('card route has no cardId parameter');
  return cardId;
}

function isUndecodableParam(err: unknown): boolean {
  return err instanceof URIError && (err as { status?: unknown }).status === 400;
}

// Express fails to decode the card ID while matching the route, before the route's own middleware runs.
const undecodableCardIdAsNotFound: ErrorRequestHandler = (err, req, res, next) => {
  if (!isUndecodableParam(err)) {
    next(err);
    return;
  }
  authenticatedCustomer(req, res, () => {
    next(new NotFoundError('card_not_found', 'card ID could not be decoded'));
  });
};

function sendOutcome(res: Response, outcome: ChangeOutcome): void {
  const { change } = outcome;
  res.status(change.state === 'applied' ? 200 : 202).json({
    change: { kind: change.kind, state: change.state, message: outcomeMessage(change, outcome.lockedForControls) },
    card: presentCard(outcome.view),
    ...withNotice(outcome.view),
  });
}

export function cardsRouter(service: CardService): Router {
  const router = Router();

  router.get('/cards/:cardId', authenticatedCustomer, async (req, res) => {
    const view = await service.view(customerIdOf(res), cardIdOf(req));
    res.status(200).json({ card: presentCard(view), ...withNotice(view) });
  });

  router.post('/cards/:cardId/lock', authenticatedCustomer, async (req, res) => {
    sendOutcome(res, await service.lock(customerIdOf(res), cardIdOf(req)));
  });

  router.post('/cards/:cardId/unlock', authenticatedCustomer, async (req, res) => {
    sendOutcome(res, await service.unlock(customerIdOf(res), cardIdOf(req)));
  });

  router.put('/cards/:cardId/controls', authenticatedCustomer, async (req, res) => {
    const controls = parseControlsBody(req.body);
    sendOutcome(res, await service.updateControls(customerIdOf(res), cardIdOf(req), controls));
  });

  router.use(undecodableCardIdAsNotFound);

  return router;
}
