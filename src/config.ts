export interface StubConfig {
  minLatencyMs: number;
  maxLatencyMs: number;
  noAnswerRate: number;
  maxApplyDelayMs: number;
}

export interface Config {
  port: number;
  cmsTimeoutMs: number;
  delayedAfterMs: number;
  stub: StubConfig;
}

const DEFAULT_PORT = 3000;

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${value}"`);
  }
  return port;
}

function parseMilliseconds(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number): number {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const ms = Number(value);
  if (!Number.isSafeInteger(ms) || ms < min) {
    throw new Error(`${name} must be a whole number of milliseconds, ${min} or more, got "${value}"`);
  }
  return ms;
}

function parseRate(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new Error(`${name} must be a number from 0 to 1, got "${value}"`);
  }
  return rate;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const minLatencyMs = parseMilliseconds(env, 'CMS_STUB_MIN_LATENCY_MS', 1000, 0);
  const maxLatencyMs = parseMilliseconds(env, 'CMS_STUB_MAX_LATENCY_MS', 3000, 0);
  if (minLatencyMs > maxLatencyMs) {
    throw new Error(
      `CMS_STUB_MIN_LATENCY_MS (${minLatencyMs}) must not be more than CMS_STUB_MAX_LATENCY_MS (${maxLatencyMs})`,
    );
  }
  return {
    port: parsePort(env['PORT']),
    cmsTimeoutMs: parseMilliseconds(env, 'CMS_TIMEOUT_MS', 5000, 1),
    delayedAfterMs: parseMilliseconds(env, 'DELAYED_AFTER_MS', 60000, 0),
    stub: {
      minLatencyMs,
      maxLatencyMs,
      noAnswerRate: parseRate(env, 'CMS_STUB_NO_ANSWER_RATE', 0.1),
      maxApplyDelayMs: parseMilliseconds(env, 'CMS_STUB_MAX_APPLY_DELAY_MS', 60000, 0),
    },
  };
}
