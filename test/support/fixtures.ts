import type { CardState } from '../../src/domain/card.js';
import { CardService } from '../../src/domain/card-service.js';
import { loadFixtures, SEED_FIXTURES, type CardFixture } from '../../src/infrastructure/seed.js';
import { InMemoryCardRepository } from '../../src/infrastructure/storage/in-memory-card-repository.js';
import { CaptureLogger } from './capture-logger.js';
import { FakeClock } from './fake-clock.js';
import { FakeCms } from './fake-cms.js';

export const DELAYED_AFTER_MS = 60_000;
const SEEDED_CUSTOMER = 'cust-001';

export interface TestCards {
  repository: InMemoryCardRepository;
  cms: FakeCms;
  clock: FakeClock;
  logger: CaptureLogger;
  service: CardService;
  ref: (cardId: string) => string;
}

export function buildTestCards(fixtures: readonly CardFixture[] = SEED_FIXTURES): TestCards {
  const clock = new FakeClock();
  const repository = new InMemoryCardRepository();
  const cms = new FakeCms(clock);
  const logger = new CaptureLogger();
  loadFixtures(fixtures, { repository, cms });
  const service = new CardService({ repository, cms, clock, logger, delayedAfterMs: DELAYED_AFTER_MS });
  const ref = (cardId: string): string => {
    const fixture = fixtures.find((candidate) => candidate.record.id === cardId);
    if (fixture === undefined) throw new Error(`no fixture for ${cardId}`);
    return fixture.record.cmsReference;
  };
  return { repository, cms, clock, logger, service, ref };
}

export function storedState(cards: TestCards, cardId: string, customerId = SEEDED_CUSTOMER): CardState {
  const stored = cards.repository.findOwned(customerId, cardId);
  if (stored === undefined) throw new Error(`no stored card ${cardId}`);
  return stored.state;
}

export function hold(cards: TestCards, cardId: string, patch: Partial<CardState>, customerId = SEEDED_CUSTOMER): void {
  cards.repository.saveState(cardId, { ...storedState(cards, cardId, customerId), ...patch });
}
