import { runPlatformSeed } from '@app/module';
import type { Mock } from 'vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as LoggerModule from '../../utils/logger';
import type { Engine } from '../engines-manager';
import { probeConnection } from './db-connection-probe';
import { ensureDefaultPlatformRolesAndGroups } from './default-platform-roles-and-groups';
import { ensureInitialTenant } from './initial-tenant';

const registered = vi.hoisted(() => ({ start: null as Engine['start'] | null }));
type PoolOn = (event: string, listener: (error: Error) => void) => void;
// Plain arrays: both fill once, at module load, and the suite clears mock call records before each test.
const createdPools = vi.hoisted(() => [] as Array<{ on: Mock<PoolOn> }>);
const instrumentedPools = vi.hoisted(() => [] as Array<unknown>);
const logs = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), fromError: vi.fn() }));

const INITIAL_TENANT = { id: '01a043da-ff47-72c2-aaa4-7da56d85c83e', name: 'Default' };

vi.mock('pg', () => ({
  Pool: class {
    on = vi.fn<PoolOn>();
    end = vi.fn();
    constructor() {
      createdPools.push(this);
    }
  },
}));

vi.mock('drizzle-orm/node-postgres', () => ({ drizzle: vi.fn(() => ({})) }));

vi.mock('@app/module', () => ({
  createServices: vi.fn(() => ({ withOrigin: () => ({ tenants: {}, platformGroups: {} }) })),
  platformGroupsService: {},
  reconcilePlatformSeedUsers: vi.fn(),
  runMigration: vi.fn(),
  runPlatformSeed: vi.fn(),
  schema: {},
  seed: vi.fn(),
  tenantsService: {},
}));

vi.mock('@app/utils', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  withSessionLock: async (_pool: unknown, _key: string, callback: () => Promise<unknown>) => callback(),
}));

vi.mock('../../config', () => ({
  config: () => ({
    platform_seed: {
      enabled: true,
      admin: { email: 'admin@example.com', password: 'password' },
      large_estate: { enabled: false },
      hndl_demo: { enabled: false },
    },
    initial_tenant: INITIAL_TENANT,
  }),
  pmConfig: { telemetry: undefined },
  getProcessName: () => 'test',
}));

vi.mock('../../utils/logger', async (importOriginal) => ({
  levelOfError: (await importOriginal<typeof LoggerModule>()).levelOfError,
  createLogger: () => ({ logTrace: vi.fn(), logFromError: logs.fromError, logFromFatalError: vi.fn(), logWarnFromError: logs.warn, logErrorFromError: logs.error }),
}));

vi.mock('../../utils/pg-connection', () => ({
  buildPgConnectionConfig: () => ({}),
  buildPgControlConnectionConfig: () => ({}),
  checkReleaseOnConnect: () => Promise.resolve(),
  processRelease: undefined,
}));

vi.mock('../engines-manager', () => ({
  registerEngine: (engine: Engine & { api?: object }) => {
    registered.start = engine.start;
    return { ...engine.api };
  },
}));

vi.mock('./db-connection-probe', () => ({ probeConnection: vi.fn().mockResolvedValue('17') }));

vi.mock('./db-metrics', () => ({
  computePoolName: () => 'pool',
  instrumentPoolAcquisition: (pool: unknown) => instrumentedPools.push(pool),
  recordReconnectionAttempt: vi.fn(),
  registerDbPoolMetrics: vi.fn(),
}));

vi.mock('./db-reset', () => ({
  findSeedSkipReason: vi.fn().mockResolvedValue(null),
  resetDatabaseIfVersionChanged: vi.fn().mockResolvedValue({ preserved: [] }),
  restorePreservedMetadata: vi.fn(),
  storeCurrentVersion: vi.fn(),
  storeSeededBoot: vi.fn(),
}));

vi.mock('./default-platform-roles-and-groups', () => ({ ensureDefaultPlatformRolesAndGroups: vi.fn() }));

vi.mock('./initial-tenant', () => ({ ensureInitialTenant: vi.fn() }));

vi.mock('./xtm-one-seed-accounts', () => ({ xtmOneSeedDirectoryFromConfig: () => null }));

await import('./db-engine');

describe('db engine pools', () => {
  it('instruments the acquisitions of both pools, which is what feeds a slow call its database profile', () => {
    expect(createdPools).toHaveLength(2);
    expect(instrumentedPools).toHaveLength(2);
    createdPools.forEach((pool, index) => expect(instrumentedPools[index]).toBe(pool));
  });
});

describe('startDbEngine', () => {
  it('creates the initial tenant, then the default platform roles and groups, after the platform seed', async () => {
    await registered.start?.(new AbortController().signal);

    expect(runPlatformSeed).toHaveBeenCalledTimes(1);
    expect(ensureInitialTenant).toHaveBeenCalledTimes(1);
    expect(ensureInitialTenant).toHaveBeenCalledWith(expect.anything(), INITIAL_TENANT, expect.anything());
    expect(vi.mocked(runPlatformSeed).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(ensureInitialTenant).mock.invocationCallOrder[0] ?? 0);
    expect(ensureDefaultPlatformRolesAndGroups).toHaveBeenCalledTimes(1);
    expect(vi.mocked(ensureInitialTenant).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(ensureDefaultPlatformRolesAndGroups).mock.invocationCallOrder[0] ?? 0);
  });
});

describe('a pool reconnecting after a lost connection', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should warn on the first failure, and log an error once the database stays unreachable', async () => {
    await registered.start?.(new AbortController().signal);
    vi.useFakeTimers();
    const dropped = new Error('Connection terminated unexpectedly');
    vi.mocked(probeConnection).mockRejectedValueOnce(dropped).mockRejectedValueOnce(dropped).mockResolvedValue('17');
    const onError = createdPools[0]?.on.mock.calls.find(([event]) => event === 'error')?.[1];

    onError?.(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(logs.warn).toHaveBeenCalledWith(dropped, 'Could not reconnect to the database. Retrying in 5 seconds...', expect.objectContaining({ failures: 1 }));
    expect(logs.error).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(logs.error).toHaveBeenCalledWith(dropped, 'Could not reconnect to the database. Retrying in 5 seconds...', expect.objectContaining({ failures: 2 }));
  });
});

describe('a pool reconnecting while the engine stops', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should stop probing and logging once the engine is stopping, and start no reconnection after it', async () => {
    const started = await registered.start?.(new AbortController().signal);
    vi.useFakeTimers();
    const dropped = new Error('Connection terminated unexpectedly');
    vi.mocked(probeConnection).mockClear();
    vi.mocked(probeConnection).mockRejectedValue(dropped);
    logs.warn.mockClear();
    logs.error.mockClear();
    // The shared pool's loop is left sleeping by the previous suite, so this one drives the control pool's.
    const onError = createdPools[1]?.on.mock.calls.find(([event]) => event === 'error')?.[1];

    onError?.(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(probeConnection).toHaveBeenCalledTimes(1);

    const stopped = typeof started === 'object' ? started.stop?.() : undefined;
    await vi.advanceTimersByTimeAsync(20_000);
    await stopped;

    expect(probeConnection).toHaveBeenCalledTimes(1);
    expect(logs.error).not.toHaveBeenCalled();
    expect(logs.warn).toHaveBeenCalledTimes(1);

    onError?.(new Error('another failure'));
    await vi.advanceTimersByTimeAsync(0);
    expect(probeConnection).toHaveBeenCalledTimes(1);

    vi.mocked(probeConnection).mockResolvedValue('17');
  });

  it('should neither log nor probe again when the probe pending at stop fails on the ended pool', async () => {
    const started = await registered.start?.(new AbortController().signal);
    vi.useFakeTimers();
    let failProbe: (error: Error) => void = () => undefined;
    vi.mocked(probeConnection).mockClear();
    vi.mocked(probeConnection).mockImplementationOnce(() => new Promise<string>((_resolve, reject) => {
      failProbe = reject;
    }));
    logs.warn.mockClear();
    logs.error.mockClear();
    const onError = createdPools[1]?.on.mock.calls.find(([event]) => event === 'error')?.[1];

    onError?.(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(probeConnection).toHaveBeenCalledTimes(1);

    const stopped = typeof started === 'object' ? started.stop?.() : undefined;
    await stopped;
    failProbe(new Error('Cannot use a pool after calling end on the pool'));
    await vi.advanceTimersByTimeAsync(20_000);

    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
    expect(probeConnection).toHaveBeenCalledTimes(1);
  });

  it('should neither log nor probe when a pool raises an error once the engine has stopped', async () => {
    const started = await registered.start?.(new AbortController().signal);
    vi.useFakeTimers();
    await (typeof started === 'object' ? started.stop?.() : undefined);
    vi.mocked(probeConnection).mockClear();
    logs.warn.mockClear();
    logs.error.mockClear();
    logs.fromError.mockClear();

    for (const pool of createdPools) {
      const onError = pool.on.mock.calls.find(([event]) => event === 'error')?.[1];
      onError?.(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
    }
    await vi.advanceTimersByTimeAsync(0);

    expect(logs.fromError).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
    expect(probeConnection).not.toHaveBeenCalled();
  });
});
