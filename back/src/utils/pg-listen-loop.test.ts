import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from './logger';
import type * as PgConnection from './pg-connection';
import { startPgListenLoop } from './pg-listen-loop';

const failures: { connect?: Error, listen?: Error } = {};
let controller: AbortController;

vi.mock('../config', () => ({ config: () => ({}) }));

vi.mock('./pg-connection', async (importOriginal) => ({
  ...await importOriginal<typeof PgConnection>(),
  buildPgConnectionConfig: () => ({}),
  checkReleaseOnConnect: () => Promise.resolve(),
}));

// One connection attempt per test: the failure stops the loop, as the process stopping would.
vi.mock('pg', () => ({
  Client: class {
    on() {}
    off() {}
    connect() {
      return this.failWith(failures.connect);
    }
    query() {
      return this.failWith(failures.listen);
    }
    end() {
      return Promise.resolve();
    }
    private failWith(failure: Error | undefined) {
      if (!failure) {
        return Promise.resolve();
      }
      controller.abort();
      return Promise.reject(failure);
    }
  },
}));

const fakeLogger = (): Logger => {
  const logger: Logger = {
    logTrace: vi.fn(),
    logTraceFromError: vi.fn(),
    logWarn: vi.fn(),
    logWarnFromError: vi.fn(),
    logError: vi.fn(),
    logFromError: vi.fn(),
    logFatalError: vi.fn<Logger['logFatalError']>(),
    logFromFatalError: vi.fn<Logger['logFromFatalError']>(),
    enrich: () => logger,
  };
  return logger;
};

const runOnce = async (logger: Logger) => startPgListenLoop({
  channel: 'data_changed',
  signal: controller.signal,
  parse: (payload) => payload,
  onNotify: () => {},
  logger,
});

describe('a LISTEN connection lost while the loop awaits it', () => {
  beforeEach(() => {
    controller = new AbortController();
    delete failures.connect;
    delete failures.listen;
  });

  it('should log a warning when the server terminated it', async () => {
    failures.listen = Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });
    const logger = fakeLogger();

    await runOnce(logger);

    expect(logger.logWarnFromError).toHaveBeenCalledWith(failures.listen, 'LISTEN listener loop error');
    expect(logger.logFromError).not.toHaveBeenCalled();
  });

  it('should log an error when the database cannot be reached', async () => {
    failures.connect = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const logger = fakeLogger();

    await runOnce(logger);

    expect(logger.logFromError).toHaveBeenCalledWith(failures.connect, 'LISTEN listener loop error');
    expect(logger.logWarnFromError).not.toHaveBeenCalled();
  });
});
