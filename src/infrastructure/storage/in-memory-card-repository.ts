import { emptyCardState, type CardRecord, type CardState } from '../../domain/card.js';
import type { CardRepository, StoredCard } from '../../domain/ports/card-repository.js';

export class InMemoryCardRepository implements CardRepository {
  private readonly cards = new Map<string, StoredCard>();

  add(record: CardRecord): void {
    if (this.cards.has(record.id)) {
      throw new Error(`card ${record.id} is already stored`);
    }
    this.cards.set(record.id, { record, state: emptyCardState() });
  }

  findOwned(customerId: string, cardId: string): StoredCard | undefined {
    const card = this.cards.get(cardId);
    if (card === undefined || card.record.customerId !== customerId) return undefined;
    return card;
  }

  saveState(cardId: string, state: CardState): void {
    const card = this.cards.get(cardId);
    if (card === undefined) {
      throw new Error(`card ${cardId} is not stored`);
    }
    this.cards.set(cardId, { record: card.record, state });
  }
}
