import { describe, it, expect } from 'vitest';
import { InMemoryCardRepository } from '../../src/infrastructure/storage/in-memory-card-repository.js';
import { SEED_FIXTURES, loadFixtures, type CmsSeedState } from '../../src/infrastructure/seed.js';

function recordingCms() {
  const seeded: { cmsReference: string; state: CmsSeedState }[] = [];
  return {
    seeded,
    seed(cmsReference: string, state: CmsSeedState) {
      seeded.push({ cmsReference, state });
    },
  };
}

function cmsStateOf(cardId: string) {
  return SEED_FIXTURES.find((f) => f.record.id === cardId)?.cms;
}

describe('loadFixtures', () => {
  it('loads every seed card into the repository and seeds the CMS once per card', () => {
    const repository = new InMemoryCardRepository();
    const cms = recordingCms();

    loadFixtures(SEED_FIXTURES, { repository, cms });

    expect(SEED_FIXTURES).toHaveLength(6);
    for (const fixture of SEED_FIXTURES) {
      expect(repository.findOwned(fixture.record.customerId, fixture.record.id)?.record).toEqual(fixture.record);
    }
    expect(cms.seeded).toEqual(SEED_FIXTURES.map((f) => ({ cmsReference: f.record.cmsReference, state: f.cms })));
  });
});

describe('SEED_FIXTURES', () => {
  it('gives two customers their own cards', () => {
    const byCustomer = (id: string) =>
      SEED_FIXTURES.filter((f) => f.record.customerId === id)
        .map((f) => f.record.id)
        .sort();

    expect(byCustomer('cust-001')).toEqual(['card-001', 'card-002', 'card-003']);
    expect(byCustomer('cust-002')).toEqual(['card-101', 'card-102', 'card-103']);
  });

  it('covers a credit and a debit card, a customer-locked card and every non-active bank status', () => {
    const types = new Set(SEED_FIXTURES.filter((f) => f.record.customerId === 'cust-001').map((f) => f.record.type));
    expect(types).toEqual(new Set(['credit', 'debit']));
    expect(cmsStateOf('card-003')).toMatchObject({ bankStatus: 'active', lock: 'locked' });
    expect(cmsStateOf('card-101')?.bankStatus).toBe('blocked');
    expect(cmsStateOf('card-102')?.bankStatus).toBe('expired');
    expect(cmsStateOf('card-103')?.bankStatus).toBe('canceled');
  });

  it('includes a card with overseas and ATM off and a 5,000.00 peso limit', () => {
    expect(cmsStateOf('card-002')?.controls).toEqual({
      online: true,
      overseas: false,
      atm: false,
      perTransactionLimit: 500_000,
    });
  });

  it('keeps every seeded limit within its card maximum and at least one peso', () => {
    for (const { record, cms } of SEED_FIXTURES) {
      expect(Number.isSafeInteger(record.maxPerTransactionLimit)).toBe(true);
      const limit = cms.controls.perTransactionLimit;
      if (limit !== null) {
        expect(Number.isSafeInteger(limit)).toBe(true);
        expect(limit).toBeGreaterThanOrEqual(100);
        expect(limit).toBeLessThanOrEqual(record.maxPerTransactionLimit);
      }
    }
  });

  it('uses distinct card IDs, CMS references and last four digits', () => {
    const distinct = (values: string[]) => new Set(values).size === values.length;

    expect(distinct(SEED_FIXTURES.map((f) => f.record.id))).toBe(true);
    expect(distinct(SEED_FIXTURES.map((f) => f.record.cmsReference))).toBe(true);
    expect(distinct(SEED_FIXTURES.map((f) => f.record.lastFour))).toBe(true);
  });

  it('uses last four digits that cannot be mistaken for other values in responses or logs', () => {
    const others = SEED_FIXTURES.flatMap((f) => [f.record.id, f.record.cmsReference, f.record.customerId]);
    for (const { record } of SEED_FIXTURES) {
      expect(record.lastFour).toMatch(/^\d{4}$/);
      expect(record.lastFour.startsWith('0')).toBe(false);
      expect(record.lastFour.startsWith('20')).toBe(false);
      for (const other of others) {
        expect(other).not.toContain(record.lastFour);
      }
    }
  });

  it('uses a distinctive CMS reference form that leak checks can search for', () => {
    for (const { record } of SEED_FIXTURES) {
      expect(record.cmsReference).toMatch(/^CMS-7F3A-\d{4}$/);
      expect(record.cmsReference).not.toContain(record.id);
    }
  });
});
