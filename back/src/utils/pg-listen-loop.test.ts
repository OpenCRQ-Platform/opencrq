import { EventEmitter } from 'node:events';
import * as winston from 'winston';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as PgConnection from './pg-connection';
import { createLogger } from './logger';
import { startPgListenLoop } from './pg-listen-loop';

/** One connection attempt: its connect fails, or it listens and then loses the connection. */
type Attempt = { connect: Error } | { whileListening: Error };

let attempts: Array<Attempt> = [];
let controller: AbortController;

vi.mock('../config', () => ({
  config: () => ({}),
  pmConfig: { telemetry: undefined },
  getProcessName: vi.fn(() => 'test'),
}));

vi.mock('./pg-connection', async (importOriginal) => ({
  ...await importOriginal<typeof PgConnection>(),
  buildPgConnectionConfig: () => ({}),
  checkReleaseOnConnect: () => Promise.resolve(),
}));

// Each client plays the next attempt, and the last one stops the loop, as the process stopping would.
vi.mock('pg', () => ({
  Client: class extends EventEmitter {
    private readonly attempt = attempts.shift();
    private readonly last = attempts.length === 0;
    connect() {
      if (this.attempt && 'connect' in this.attempt) {
        if (this.last) {
          controller.abort();
        }
        return Promise.reject(this.attempt.connect);
      }
      return Promise.resolve();
    }
    query() {
      if (this.attempt && 'whileListening' in this.attempt) {
        const failure = this.attempt.whileListening;
        setImmediate(() => {
          this.emit('error', failure);
          if (this.last) {
            controller.abort();
          }
        });
      }
      return Promise.resolve();
    }
    end() {
      return Promise.resolve();
    }
  },
}));

const emitted: Array<{ level: string, message: string }> = [];

beforeEach(() => {
  controller = new AbortController();
  attempts = [];
  emitted.length = 0;
  vi.spyOn(winston.transports.Console.prototype, 'log').mockImplementation((...args: Array<unknown>) => {
    const [info, next] = args;
    if (typeof info === 'object' && info !== null && 'level' in info && 'message' in info) {
      emitted.push({ level: String(info.level), message: String(info.message) });
    }
    if (typeof next === 'function') {
      next();
    }
  });
});

const run = async (...played: Array<Attempt>) => {
  attempts = played;
  await startPgListenLoop({
    channel: 'data_changed',
    signal: controller.signal,
    parse: (payload) => payload,
    onNotify: () => {},
    reconnectDelayMs: 1,
    logger: createLogger({ feature: 'listen-test' }),
  });
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
};

const terminated = () => Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });
const dropped = () => new Error('Connection terminated unexpectedly');
const refused = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
const loopErrors = () => emitted.filter(({ message }) => message === 'LISTEN listener loop error');

describe('a LISTEN connection lost, through the real logger', () => {
  it('should warn when the server terminates it while it listens', async () => {
    await run({ whileListening: terminated() });

    expect(emitted).toContainEqual({ level: 'warn', message: 'LISTEN client error' });
    expect(emitted.filter(({ level }) => level === 'error')).toEqual([]);
  });

  it('should warn when the connection drops without a code', async () => {
    await run({ whileListening: dropped() });

    expect(emitted).toContainEqual({ level: 'warn', message: 'LISTEN client error' });
    expect(emitted.filter(({ level }) => level === 'error')).toEqual([]);
  });

  it('should log an error once reconnecting keeps failing, whatever the message', async () => {
    await run({ connect: dropped() }, { connect: dropped() });

    expect(loopErrors()).toEqual([
      { level: 'warn', message: 'LISTEN listener loop error' },
      { level: 'error', message: 'LISTEN listener loop error' },
    ]);
  });

  it('should count the failures again from a connection that listened', async () => {
    await run({ connect: dropped() }, { whileListening: terminated() }, { connect: dropped() });

    expect(loopErrors()).toEqual([
      { level: 'warn', message: 'LISTEN listener loop error' },
      { level: 'warn', message: 'LISTEN listener loop error' },
    ]);
  });

  it('should log an error when the database cannot be reached', async () => {
    await run({ connect: refused() });

    expect(loopErrors()).toEqual([{ level: 'error', message: 'LISTEN listener loop error' }]);
  });
});
