import type { Controls, LockState } from '../../domain/card.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { CardManagementSystem, CmsCardTarget, CmsChangeResult, CmsReadResult } from '../../domain/ports/cms.js';
import type { Logger } from '../../domain/ports/logger.js';
import type { CmsVendor } from './cms-vendor.js';

export interface CmsClientOptions {
  vendor: CmsVendor;
  timeoutMs: number;
  clock: Clock;
  logger: Logger;
}

type Operation = 'read_card' | 'request_lock_state' | 'request_controls';

const NO_ANSWER = Symbol('no_answer');

export class CmsClient implements CardManagementSystem {
  constructor(private readonly options: CmsClientOptions) {}

  async readCard(target: CmsCardTarget): Promise<CmsReadResult> {
    const answer = await this.call('read_card', target.cardId, () => this.options.vendor.readCard(target.cmsReference));
    return answer === NO_ANSWER ? { kind: 'no_answer' } : answer;
  }

  async requestLockState(target: CmsCardTarget, lock: LockState): Promise<CmsChangeResult> {
    const answer = await this.call('request_lock_state', target.cardId, () =>
      this.options.vendor.requestLockState(target.cmsReference, lock),
    );
    return answer === NO_ANSWER ? { kind: 'no_answer' } : answer;
  }

  async requestControls(target: CmsCardTarget, controls: Controls): Promise<CmsChangeResult> {
    const answer = await this.call('request_controls', target.cardId, () =>
      this.options.vendor.requestControls(target.cmsReference, controls),
    );
    return answer === NO_ANSWER ? { kind: 'no_answer' } : answer;
  }

  private async call<A extends { kind: 'answered' | 'rejected'; state?: string }>(
    operation: Operation,
    cardId: string,
    send: () => Promise<A>,
  ): Promise<A | typeof NO_ANSWER> {
    const { clock, logger, timeoutMs } = this.options;
    const startedAt = clock.now().getTime();
    const durationMs = (): number => clock.now().getTime() - startedAt;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const vendorAnswer = send();
      const timedOut = new Promise<typeof NO_ANSWER>((resolve) => {
        timer = setTimeout(() => resolve(NO_ANSWER), timeoutMs);
      });
      const answer = await Promise.race([vendorAnswer, timedOut]);
      if (answer === NO_ANSWER) {
        logger.info('cms_call', { operation, cardId, durationMs: durationMs(), result: 'no_answer' });
        logger.warn('cms_no_answer', { operation, cardId, timeoutMs });
        return NO_ANSWER;
      }
      const result = answer.kind === 'answered' && answer.state !== undefined ? answer.state : answer.kind;
      logger.info('cms_call', { operation, cardId, durationMs: durationMs(), result });
      return answer;
    } catch (err) {
      logger.warn('cms_call', { operation, cardId, durationMs: durationMs(), result: 'error' });
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}
