import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '../../engines/engines-manager';

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(),
  runExportTick: vi.fn(),
  registered: [] as Array<Engine>,
}));

vi.mock('../../config', () => ({ config: () => ({ inDev: false, telemetry: { usage: { enabled: true, tags: '' } } }) }));
vi.mock('../../utils/logger', () => ({ createLogger: () => ({ logTrace: vi.fn(), logFromError: vi.fn() }) }));
vi.mock('../../engines/db', () => ({ dbEngine: {} }));
vi.mock('../../engines/engines-manager', () => ({
  registerEngine: (engine: Engine) => {
    mocks.registered.push(engine);
  },
}));
vi.mock('../edition', () => ({ isEnterpriseEdition: () => false }));
vi.mock('../../utils/platform-identity', () => ({ ensureInstanceIdentity: () => Promise.resolve({}) }));
vi.mock('../../services/usage-telemetry', () => ({
  DAILY_SERIES: [],
  createPostgresUsageStorage: () => ({}),
  isUsageTelemetryEnabled: mocks.enabled,
}));
vi.mock('./usage-sender', () => ({ runExportTick: mocks.runExportTick, seriesReader: () => () => [] }));
vi.mock('./usage-inventory', () => ({ readInventory: () => Promise.resolve([]) }));
vi.mock('./usage-labelled-gauges', () => ({ readLabelledInventory: () => Promise.resolve([]) }));

const TICK_MS = 5 * 60 * 1000;

const startSender = async () => {
  vi.resetModules();
  mocks.registered.length = 0;
  await import('./index');
  const [engine] = mocks.registered;
  const handler = await engine.start(new AbortController().signal);
  handler.onEnginesStarted?.();
  return handler;
};

describe('usage telemetry sender', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.enabled.mockReset().mockReturnValue(true);
    mocks.runExportTick.mockReset().mockResolvedValue('sent');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts no timer, and so never contacts the collector, when the operator turned the usage telemetry off', async () => {
    mocks.enabled.mockReturnValue(false);

    const handler = await startSender();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);

    expect(handler.onEnginesStarted).toBeUndefined();
    expect(mocks.runExportTick).not.toHaveBeenCalled();
  });

  it('ticks every few minutes, much more often than the lease lasts, and not at the start', async () => {
    const handler = await startSender();
    expect(mocks.runExportTick).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(TICK_MS);
    await vi.advanceTimersByTimeAsync(TICK_MS);

    expect(mocks.runExportTick).toHaveBeenCalledTimes(2);
    await handler.stop?.();
  });

  it('does not start a tick while the previous one is still running', async () => {
    mocks.runExportTick.mockReturnValue(new Promise(() => {}));
    const handler = await startSender();

    await vi.advanceTimersByTimeAsync(3 * TICK_MS);

    expect(mocks.runExportTick).toHaveBeenCalledOnce();
    await handler.stop?.();
  });

  it('keeps ticking after a failed export', async () => {
    mocks.runExportTick.mockRejectedValueOnce(new Error('db down')).mockResolvedValue('sent');
    const handler = await startSender();

    await vi.advanceTimersByTimeAsync(2 * TICK_MS);

    expect(mocks.runExportTick).toHaveBeenCalledTimes(2);
    await handler.stop?.();
  });

  it('stops ticking when the engines stop', async () => {
    const handler = await startSender();

    await handler.stop?.();
    await vi.advanceTimersByTimeAsync(TICK_MS);

    expect(mocks.runExportTick).not.toHaveBeenCalled();
  });
});
