import type { Logger } from './logger';
import { RELEASE_FENCED_EXIT_CODE } from './release-fence';

/**
 * What the process manager does once a child has exited on its own: a child a newer release fenced
 * makes it wait to be stopped, any other exit makes it exit with a code that is not 0.
 */
export type ChildExitPlan = { fenced: true } | { fenced: false, exitCode: number };

export const planAfterChildExit = (code: number | null): ChildExitPlan => (
  code === RELEASE_FENCED_EXIT_CODE ? { fenced: true } : { fenced: false, exitCode: code || 1 }
);

type StopProcessManager = (onStop?: () => void, onAlreadyStopping?: () => void) => void;

interface ChildExit {
  processName: string,
  script: string,
  code: number | null,
  signal: NodeJS.Signals | null,
}

const HOLD_TICK_MS = 60 * 60 * 1000;

/**
 * Once a newer release has taken the database over, a process manager that exited would be started
 * again by its supervisor (a container's restart policy), and its older image refused at boot. It
 * waits to be stopped instead, its readiness failing while no child runs but its liveness holding,
 * and a timer holds the event loop open until a signal or a fatal error ends the wait.
 */
export const createChildExitHandling = (logger: Pick<Logger, 'logTrace' | 'logWarn' | 'logError' | 'logErrorFromError'>) => {
  let hold: NodeJS.Timeout | undefined;

  const onChildExit = (stopProcessManager: StopProcessManager, { processName, script, code, signal }: ChildExit): void => {
    stopProcessManager(
      () => {
        const plan = planAfterChildExit(code);
        if (plan.fenced) {
          logger.logWarn('A newer release has taken over the database, stopping sibling processes and waiting to be stopped', { processName, script });
          hold = setInterval(() => {}, HOLD_TICK_MS);
        } else {
          logger.logError('Process unexpectedly exited, stopping sibling processes', { processName, script, code, signal });
          process.exitCode = plan.exitCode;
        }
      },
      () => logger.logTrace('Process exited', { processName, script, code, signal }),
    );
  };

  const onStopRequested = (): void => {
    clearInterval(hold);
    hold = undefined;
  };

  // A fatal error stays one whatever its cause, a lost connection's included.
  const onFatalError = (stopProcessManager: StopProcessManager, error: unknown, message: string): void => {
    logger.logErrorFromError(error, message);
    process.exitCode = 1;
    onStopRequested();
    stopProcessManager();
  };

  const isWaitingToBeStopped = (): boolean => hold !== undefined;

  return { onChildExit, onStopRequested, onFatalError, isWaitingToBeStopped };
};
