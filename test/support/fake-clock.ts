import type { Clock } from '../../src/domain/ports/clock.js';

export class FakeClock implements Clock {
  private time: number;

  constructor(start: Date = new Date('2026-12-28T09:00:00.000Z')) {
    this.time = start.getTime();
  }

  now(): Date {
    return new Date(this.time);
  }

  advance(ms: number): void {
    this.time += ms;
  }
}
