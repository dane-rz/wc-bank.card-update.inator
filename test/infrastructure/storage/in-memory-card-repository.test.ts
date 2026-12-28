import { describe, it, expect } from 'vitest';
import { emptyCardState, type CardRecord, type CardState } from '../../../src/domain/card.js';
import { InMemoryCardRepository } from '../../../src/infrastructure/storage/in-memory-card-repository.js';

const record: CardRecord = {
  id: 'card-001',
  customerId: 'cust-001',
  cmsReference: 'CMS-TEST-0001',
  type: 'credit',
  lastFour: '4242',
  maxPerTransactionLimit: 5_000_000,
};

function repositoryWithOneCard(): InMemoryCardRepository {
  const repository = new InMemoryCardRepository();
  repository.add(record);
  return repository;
}

describe('InMemoryCardRepository', () => {
  it('finds a card for the customer who owns it, starting with an empty state', () => {
    const found = repositoryWithOneCard().findOwned('cust-001', 'card-001');

    expect(found).toEqual({ record, state: emptyCardState() });
  });

  it('returns nothing for a card that does not exist', () => {
    expect(repositoryWithOneCard().findOwned('cust-001', 'card-999')).toBeUndefined();
  });

  it('returns nothing for a card owned by another customer', () => {
    expect(repositoryWithOneCard().findOwned('cust-002', 'card-001')).toBeUndefined();
  });

  it('returns the saved state on the next lookup', () => {
    const repository = repositoryWithOneCard();
    const state: CardState = {
      confirmed: {
        lock: 'locked',
        bankStatus: 'active',
        controls: { online: true, overseas: false, atm: false, perTransactionLimit: 500_000 },
        confirmedAt: new Date('2026-12-28T00:00:00.000Z'),
      },
      status: null,
      controls: null,
    };

    repository.saveState('card-001', state);

    expect(repository.findOwned('cust-001', 'card-001')).toEqual({ record, state });
  });

  it('refuses to save the state of a card it does not hold', () => {
    expect(() => repositoryWithOneCard().saveState('card-999', emptyCardState())).toThrow();
  });

  it('refuses to add the same card twice', () => {
    expect(() => repositoryWithOneCard().add(record)).toThrow();
  });
});
