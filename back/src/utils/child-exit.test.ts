import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChildExitHandling, planAfterChildExit } from './child-exit';
import { RELEASE_FENCED_EXIT_CODE } from './release-fence';

describe('what the process manager does once a child has exited on its own', () => {
  it('should wait to be stopped when a newer release fenced the child', () => {
    expect(planAfterChildExit(RELEASE_FENCED_EXIT_CODE)).toEqual({ fenced: true });
  });

  it('should exit with the child\'s code, never 0, after any other exit', () => {
    expect(planAfterChildExit(3)).toEqual({ fenced: false, exitCode: 3 });
    expect(planAfterChildExit(0)).toEqual({ fenced: false, exitCode: 1 });
    expect(planAfterChildExit(null)).toEqual({ fenced: false, exitCode: 1 });
  });
});

describe('the process manager after a child exited on its own', () => {
  const stopProcessManager = (onStop?: () => void) => onStop?.();
  const logger = () => ({ logTrace: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logErrorFromError: vi.fn() });
  const exitCode = process.exitCode;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    process.exitCode = exitCode;
  });

  it('should hold itself open, warning, until a stop is requested, once a newer release fenced the child', () => {
    const log = logger();
    const childExit = createChildExitHandling(log);

    childExit.onChildExit(stopProcessManager, { processName: 'worker', script: 'index-worker.mjs', code: RELEASE_FENCED_EXIT_CODE, signal: null });

    expect(vi.getTimerCount()).toBe(1);
    expect(log.logWarn).toHaveBeenCalledTimes(1);
    expect(log.logError).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitCode);
    expect(childExit.isWaitingToBeStopped()).toBe(true);

    childExit.onStopRequested();
    expect(vi.getTimerCount()).toBe(0);
    expect(childExit.isWaitingToBeStopped()).toBe(false);
  });

  it('should set a failing exit code, with an error, after any other exit', () => {
    const log = logger();
    const childExit = createChildExitHandling(log);

    childExit.onChildExit(stopProcessManager, { processName: 'worker', script: 'index-worker.mjs', code: 0, signal: null });

    expect(vi.getTimerCount()).toBe(0);
    expect(log.logError).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBe(1);
  });

  it('should end the wait, with an error and a failing exit code, on a fatal error of its own', () => {
    const log = logger();
    const childExit = createChildExitHandling(log);
    const stop = vi.fn(stopProcessManager);
    childExit.onChildExit(stop, { processName: 'worker', script: 'index-worker.mjs', code: RELEASE_FENCED_EXIT_CODE, signal: null });

    const lost = Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });
    childExit.onFatalError(stop, lost, 'Uncaught exception in process manager, stopping');

    expect(vi.getTimerCount()).toBe(0);
    expect(log.logErrorFromError).toHaveBeenCalledWith(lost, 'Uncaught exception in process manager, stopping');
    expect(process.exitCode).toBe(1);
    expect(stop).toHaveBeenCalledTimes(2);
  });
});
