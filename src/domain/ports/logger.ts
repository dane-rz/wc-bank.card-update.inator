export type LogFields = Record<string, string | number | boolean | null>;

export interface Logger {
  info(event: string, fields: LogFields): void;
  warn(event: string, fields: LogFields): void;
}
