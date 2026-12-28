import type { LogFields, Logger } from '../../src/domain/ports/logger.js';

export interface LogEntry {
  level: 'info' | 'warn';
  event: string;
  fields: LogFields;
}

export class CaptureLogger implements Logger {
  readonly entries: LogEntry[] = [];

  info(event: string, fields: LogFields): void {
    this.entries.push({ level: 'info', event, fields });
  }

  warn(event: string, fields: LogFields): void {
    this.entries.push({ level: 'warn', event, fields });
  }

  events(event: string): LogFields[] {
    return this.entries.filter((entry) => entry.event === event).map((entry) => entry.fields);
  }
}
