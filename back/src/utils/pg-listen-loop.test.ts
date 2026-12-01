import { EventEmitter } from 'node:events';
import * as winston from 'winston';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as PgConnection from './pg-connection';
import { createLogger } from './logger';
import { startPgListenLoop } from './pg-listen-loop';

const failures: { connect?: Error, listening?: Error, connectAttempts: number } = { connectAttempts: 1 };
let connects = 0;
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

// One connection per test: the failure also stops the loop, as the process stopping would.
vi.mock('pg', () => ({
  Client: class extends EventEmitter {
    connect() {
      if (failures.connect) {
        connects += 1;
        if (connects >= failures.connectAttempts) {
          controller.abort();
        }
        return Promise.reject(failures.connect);
      }
      return Promise.resolve();
    }
    query() {
      const failure = failures.listening;
      if (failure) {
        setImmediate(() => {
          this.emit('error', failure);
          controller.abort();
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
  delete failures.connect;
  delete failures.listening;
  failures.connectAttempts = 1;
  connects = 0;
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

const runOnce = async () => {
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

describe('a LISTEN connection lost, through the real logger', () => {
  it('should warn when the server terminates it while it listens', async () => {
    failures.listening = Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });

    await runOnce();

    expect(emitted).toContainEqual({ level: 'warn', message: 'LISTEN client error' });
    expect(emitted.filter(({ level }) => level === 'error')).toEqual([]);
  });

  it('should warn when the connection drops without a code', async () => {
    failures.listening = new Error('Connection terminated unexpectedly');

    await runOnce();

    expect(emitted).toContainEqual({ level: 'warn', message: 'LISTEN client error' });
    expect(emitted.filter(({ level }) => level === 'error')).toEqual([]);
  });

  it('should log an error once reconnecting keeps failing, whatever the message', async () => {
    failures.connect = new Error('Connection terminated unexpectedly');
    failures.connectAttempts = 2;

    await runOnce();

    expect(emitted.filter(({ message }) => message === 'LISTEN listener loop error')).toEqual([
      { level: 'warn', message: 'LISTEN listener loop error' },
      { level: 'error', message: 'LISTEN listener loop error' },
    ]);
  });

  it('should log an error when the database cannot be reached', async () => {
    failures.connect = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

    await runOnce();

    expect(emitted).toContainEqual({ level: 'error', message: 'LISTEN listener loop error' });
  });
});
