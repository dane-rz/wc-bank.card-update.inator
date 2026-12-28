import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import request from 'supertest';
import { vi } from 'vitest';

// Only these are faked, so real setImmediate and socket I/O keep running while fake time stands still.
export const FAKED_TIMERS = ['setTimeout', 'clearTimeout', 'Date'] as const;

const REAL_TURNS = 2000;

export interface Reply {
  status: number;
  body: unknown;
  text: string;
}

export interface InFlight {
  done: () => boolean;
  reply: () => Reply;
}

function realTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function realUntil(condition: () => boolean, turns = REAL_TURNS): Promise<boolean> {
  for (let turn = 0; turn < turns; turn += 1) {
    if (condition()) return true;
    await realTurn();
  }
  return condition();
}

export class TimedServer {
  private constructor(
    private readonly server: Server,
    private readonly base: string,
  ) {}

  static async listen(app: Express): Promise<TimedServer> {
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return new TimedServer(server, `http://127.0.0.1:${port}`);
  }

  close(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve, reject) => this.server.close((err) => (err ? reject(err) : resolve())));
  }

  // Resolves once the server is waiting on fake time (a CMS call) or has already answered.
  async start(
    method: 'get' | 'post' | 'put',
    path: string,
    customerId: string | null,
    body?: unknown,
  ): Promise<InFlight> {
    const timersBefore = vi.getTimerCount();
    let test = request(this.base)[method](path);
    if (customerId !== null) test = test.set('x-customer-id', customerId);
    if (body !== undefined) test = test.set('content-type', 'application/json').send(JSON.stringify(body));
    let reply: Reply | undefined;
    let failure: unknown;
    let finished = false;
    test.then(
      (res) => {
        reply = { status: res.status, body: res.body, text: res.text };
        finished = true;
      },
      (err: unknown) => {
        failure = err;
        finished = true;
      },
    );
    const reached = await realUntil(() => finished || vi.getTimerCount() > timersBefore);
    if (!reached) throw new Error(`${method.toUpperCase()} ${path} neither answered nor waited on a CMS call`);
    return {
      done: () => finished,
      reply: () => {
        if (failure !== undefined) {
          throw failure instanceof Error ? failure : new Error(`${method.toUpperCase()} ${path} failed`);
        }
        if (reply === undefined) throw new Error(`${method.toUpperCase()} ${path} has not answered yet`);
        return reply;
      },
    };
  }

  // Answers the request, advancing fake time in small steps only while the server waits on it.
  async complete(
    method: 'get' | 'post' | 'put',
    path: string,
    customerId: string | null,
    body?: unknown,
    stepMs = 250,
    maxMs = 600_000,
  ): Promise<Reply> {
    const inFlight = await this.start(method, path, customerId, body);
    let advanced = 0;
    while (!(await realUntil(inFlight.done, 50))) {
      if (advanced >= maxMs) throw new Error(`${method.toUpperCase()} ${path} did not answer within ${maxMs} ms`);
      await vi.advanceTimersByTimeAsync(stepMs);
      advanced += stepMs;
    }
    return inFlight.reply();
  }
}
