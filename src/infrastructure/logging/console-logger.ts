import type { Clock } from '../../domain/ports/clock.js';
import type { LogFields, Logger } from '../../domain/ports/logger.js';

export class ConsoleLogger implements Logger {
  constructor(private readonly clock: Clock) {}

  info(event: string, fields: LogFields): void {
    console.log(this.line('info', event, fields));
  }

  warn(event: string, fields: LogFields): void {
    console.warn(this.line('warn', event, fields));
  }

  private line(level: 'info' | 'warn', event: string, fields: LogFields): string {
    return JSON.stringify({ time: this.clock.now().toISOString(), level, event, ...fields });
  }
}
