import { describe, it, expect } from 'vitest';
import { CardQueue } from '../../src/domain/card-queue.js';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('CardQueue', () => {
  it('runs tasks for the same card one at a time, in order', async () => {
    const queue = new CardQueue();
    const order: string[] = [];
    const gate = deferred();

    const first = queue.run('card-001', async () => {
      order.push('first started');
      await gate.promise;
      order.push('first finished');
      return 1;
    });
    const second = queue.run('card-001', () => {
      order.push('second started');
      return Promise.resolve(2);
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['first started']);

    gate.resolve();
    await expect(first).resolves.toBe(1);
    await expect(second).resolves.toBe(2);
    expect(order).toEqual(['first started', 'first finished', 'second started']);
  });

  it('runs tasks for different cards without waiting for each other', async () => {
    const queue = new CardQueue();
    const gate = deferred();
    const blocked = queue.run('card-001', () => gate.promise);

    await expect(queue.run('card-002', () => Promise.resolve('other card'))).resolves.toBe('other card');

    gate.resolve();
    await blocked;
  });

  it('rejects only the caller of a failing task, and the next task for that card still runs', async () => {
    const queue = new CardQueue();
    const failing = queue.run('card-001', () => Promise.reject(new Error('task failed')));
    const next = queue.run('card-001', () => Promise.resolve('next ran'));

    await expect(failing).rejects.toThrow('task failed');
    await expect(next).resolves.toBe('next ran');
  });

  it('treats a task that throws before returning a promise as a failed task', async () => {
    const queue = new CardQueue();
    const failing = queue.run('card-001', () => {
      throw new Error('thrown at once');
    });
    const next = queue.run('card-001', () => Promise.resolve('next ran'));

    await expect(failing).rejects.toThrow('thrown at once');
    await expect(next).resolves.toBe('next ran');
  });

  it('forgets a card once its last task has finished', async () => {
    const queue = new CardQueue();
    const gate = deferred();
    const task = queue.run('card-001', () => gate.promise);
    expect(queue.isBusy('card-001')).toBe(true);

    gate.resolve();
    await task;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queue.isBusy('card-001')).toBe(false);
  });
});
