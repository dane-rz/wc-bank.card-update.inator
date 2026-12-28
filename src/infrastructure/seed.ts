import type { BankStatus, CardRecord, Controls, LockState } from '../domain/card.js';
import type { InMemoryCardRepository } from './storage/in-memory-card-repository.js';

export interface CmsSeedState {
  bankStatus: BankStatus;
  lock: LockState;
  controls: Controls;
}

export interface CardFixture {
  record: CardRecord;
  cms: CmsSeedState;
}

export interface CmsSeedTarget {
  seed(cmsReference: string, state: CmsSeedState): void;
}

export function loadFixtures(
  fixtures: readonly CardFixture[],
  targets: { repository: InMemoryCardRepository; cms: CmsSeedTarget },
): void {
  for (const fixture of fixtures) {
    targets.repository.add(fixture.record);
    targets.cms.seed(fixture.record.cmsReference, fixture.cms);
  }
}

const ALL_ON: Controls = { online: true, overseas: true, atm: true, perTransactionLimit: null };

export const SEED_FIXTURES: readonly CardFixture[] = [
  {
    record: {
      id: 'card-001',
      customerId: 'cust-001',
      cmsReference: 'CMS-7F3A-0001',
      type: 'credit',
      lastFour: '4242',
      maxPerTransactionLimit: 5_000_000,
    },
    cms: { bankStatus: 'active', lock: 'unlocked', controls: ALL_ON },
  },
  {
    record: {
      id: 'card-002',
      customerId: 'cust-001',
      cmsReference: 'CMS-7F3A-0002',
      type: 'debit',
      lastFour: '7531',
      maxPerTransactionLimit: 2_000_000,
    },
    cms: {
      bankStatus: 'active',
      lock: 'unlocked',
      controls: { online: true, overseas: false, atm: false, perTransactionLimit: 500_000 },
    },
  },
  {
    record: {
      id: 'card-003',
      customerId: 'cust-001',
      cmsReference: 'CMS-7F3A-0003',
      type: 'credit',
      lastFour: '8642',
      maxPerTransactionLimit: 3_000_000,
    },
    cms: { bankStatus: 'active', lock: 'locked', controls: ALL_ON },
  },
  {
    record: {
      id: 'card-101',
      customerId: 'cust-002',
      cmsReference: 'CMS-7F3A-0101',
      type: 'credit',
      lastFour: '9753',
      maxPerTransactionLimit: 5_000_000,
    },
    cms: { bankStatus: 'blocked', lock: 'unlocked', controls: ALL_ON },
  },
  {
    record: {
      id: 'card-102',
      customerId: 'cust-002',
      cmsReference: 'CMS-7F3A-0102',
      type: 'credit',
      lastFour: '3197',
      maxPerTransactionLimit: 5_000_000,
    },
    cms: { bankStatus: 'expired', lock: 'unlocked', controls: ALL_ON },
  },
  {
    record: {
      id: 'card-103',
      customerId: 'cust-002',
      cmsReference: 'CMS-7F3A-0103',
      type: 'debit',
      lastFour: '6428',
      maxPerTransactionLimit: 5_000_000,
    },
    cms: { bankStatus: 'canceled', lock: 'unlocked', controls: ALL_ON },
  },
];
