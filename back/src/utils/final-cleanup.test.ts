import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runFinalCleanup } from './final-cleanup';

const logger = () => ({ logError: vi.fn(), logFromError: vi.fn() });

describe('the process manager\'s final cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should leave the process manager up once the cleanup has settled, however long it waits after', async () => {
    const log = logger();
    const forceExit = vi.fn();

    await runFinalCleanup({ metricsServer: undefined, stopTelemetry: () => Promise.resolve(), logger: log, forceExit, isWaitingToBeStopped: () => true });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(forceExit).not.toHaveBeenCalled();
    expect(log.logError).not.toHaveBeenCalled();
  });

  it('should force the exit, with an error, when stopping telemetry outlives the deadline', async () => {
    const log = logger();
    const forceExit = vi.fn();
    let aborted = false;

    void runFinalCleanup({
      metricsServer: undefined,
      stopTelemetry: (signal) => new Promise<void>(() => {
        signal.addEventListener('abort', () => {
          aborted = true;
        });
      }),
      logger: log,
      forceExit,
      isWaitingToBeStopped: () => false,
    });
    await vi.advanceTimersByTimeAsync(30_000);

    expect(forceExit).toHaveBeenCalledTimes(1);
    expect(log.logError).toHaveBeenCalledWith('Force process exit');
    expect(aborted).toBe(true);
  });

  it('should abort a hung cleanup without forcing the exit, with an error, while waiting to be stopped', async () => {
    const log = logger();
    const forceExit = vi.fn();
    let aborted = false;

    void runFinalCleanup({
      metricsServer: undefined,
      stopTelemetry: (signal) => new Promise<void>(() => {
        signal.addEventListener('abort', () => {
          aborted = true;
        });
      }),
      logger: log,
      forceExit,
      isWaitingToBeStopped: () => true,
    });
    await vi.advanceTimersByTimeAsync(30_000);

    expect(forceExit).not.toHaveBeenCalled();
    expect(log.logError).toHaveBeenCalledWith('Final cleanup did not finish within its deadline, waiting to be stopped');
    expect(aborted).toBe(true);
  });

  it('should close the metrics server\'s connections before stopping telemetry', async () => {
    const calls: Array<string> = [];

    await runFinalCleanup({
      metricsServer: {
        closeAllConnections: () => calls.push('closeAllConnections'),
        close: (callback) => {
          calls.push('close');
          callback();
        },
      },
      stopTelemetry: () => {
        calls.push('stopTelemetry');
        return Promise.resolve();
      },
      logger: logger(),
      forceExit: vi.fn(),
      isWaitingToBeStopped: () => false,
    });

    expect(calls).toEqual(['closeAllConnections', 'close', 'stopTelemetry']);
  });
});
