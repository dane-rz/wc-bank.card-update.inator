import type { Controls, LockState } from '../../domain/card.js';
import type { CmsChangeResult, CmsReadResult } from '../../domain/ports/cms.js';

export type VendorReadAnswer = Exclude<CmsReadResult, { kind: 'no_answer' }>;

export type VendorChangeAnswer = Exclude<CmsChangeResult, { kind: 'no_answer' }>;

export interface CmsVendor {
  readCard(cmsReference: string): Promise<VendorReadAnswer>;
  requestLockState(cmsReference: string, lock: LockState): Promise<VendorChangeAnswer>;
  requestControls(cmsReference: string, controls: Controls): Promise<VendorChangeAnswer>;
}
