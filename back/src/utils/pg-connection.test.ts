import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReleaseFence from './release-fence';

let currentConfig: Record<string, unknown>;

vi.mock('../config', () => ({
  config: () => currentConfig,
}));

describe('buildPgConnectionConfig', () => {
  it('defaults max to DB_DEFAULT_POOL_MAX when postgres.pool_max is absent', async () => {
    currentConfig = {
      postgres: {
        host: 'localhost',
        port: 5432,
        user: 'user',
        password: 'password',
        database: 'db',
      },
    };
    const { buildPgConnectionConfig, DB_DEFAULT_POOL_MAX } = await import('./pg-connection');
    expect(buildPgConnectionConfig().max).toBe(DB_DEFAULT_POOL_MAX);
  });

  it('uses postgres.pool_max when provided', async () => {
    currentConfig = {
      postgres: {
        host: 'localhost',
        port: 5432,
        user: 'user',
        password: 'password',
        database: 'db',
        pool_max: 42,
      },
    };
    const { buildPgConnectionConfig } = await import('./pg-connection');
    expect(buildPgConnectionConfig().max).toBe(42);
  });

  it('turns JIT off on the main and the control connections', async () => {
    currentConfig = { postgres: { host: 'localhost', port: 5432, user: 'user', password: 'password', database: 'db' } };
    const { buildPgConnectionConfig, buildPgControlConnectionConfig } = await import('./pg-connection');
    expect(buildPgConnectionConfig().options).toBe('-c jit=off');
    expect(buildPgControlConnectionConfig().options).toBe('-c jit=off');
  });

  it('throws when postgres config is missing', async () => {
    currentConfig = {};
    const { buildPgConnectionConfig } = await import('./pg-connection');
    expect(() => buildPgConnectionConfig()).toThrow('Missing postgres config');
  });
});

describe('a connection refused by the release fence', () => {
  const older = { version: '0.261127.0', committedAt: 1_764_250_000 };
  const newer = { version: '0.261130.0', committedAt: 1_764_500_000 };

  const load = async () => {
    vi.resetModules();
    vi.doMock('./platform-version', () => ({ imageRelease: () => older }));
    vi.doMock('./release-fence', async (importOriginal) => {
      const actual = await importOriginal<typeof ReleaseFence>();
      return { ...actual, assertNotFenced: () => Promise.reject(new actual.ReleaseFencedError(older, newer)) };
    });
    return import('./pg-connection');
  };

  const client = { query: vi.fn() };

  beforeEach(() => {
    vi.spyOn(process, 'kill').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock('./platform-version');
    vi.doUnmock('./release-fence');
  });

  it('should only be refused while the process boots, the boot reporting its own failure', async () => {
    const { checkReleaseOnConnect, isProcessFenced } = await load();
    const logger = { logFromError: vi.fn() };

    await expect(checkReleaseOnConnect(client, logger)).rejects.toThrow('newer than this process');

    expect(logger.logFromError).not.toHaveBeenCalled();
    expect(process.kill).not.toHaveBeenCalled();
    expect(isProcessFenced()).toBe(false);
  });

  it('should stop a running process once, and mark it fenced', async () => {
    const { checkReleaseOnConnect, isProcessFenced, markProcessRunning } = await load();
    const logger = { logFromError: vi.fn() };
    markProcessRunning();

    await expect(checkReleaseOnConnect(client, logger)).rejects.toThrow('newer than this process');
    await expect(checkReleaseOnConnect(client, logger)).rejects.toThrow('newer than this process');

    expect(logger.logFromError).toHaveBeenCalledTimes(1);
    expect(process.kill).toHaveBeenCalledTimes(1);
    expect(process.kill).toHaveBeenCalledWith(process.pid, 'SIGTERM');
    expect(isProcessFenced()).toBe(true);
  });
});

describe('a pooled client whose connection is lost while it is checked out', () => {
  it('should not throw the error where nothing catches it', async () => {
    vi.resetModules();
    const { onPoolClientConnect } = await import('./pg-connection');
    const client = Object.assign(new EventEmitter(), { query: vi.fn() });

    await onPoolClientConnect(client, { logFromError: vi.fn() });

    expect(() => client.emit('error', new Error('Connection terminated unexpectedly'))).not.toThrow();
  });
});
