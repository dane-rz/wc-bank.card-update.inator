import type { CardRecord, CardState } from '../card.js';

export interface StoredCard {
  record: CardRecord;
  state: CardState;
}

export interface CardRepository {
  findOwned(customerId: string, cardId: string): StoredCard | undefined;
  saveState(cardId: string, state: CardState): void;
}
