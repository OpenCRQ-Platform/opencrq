import type { Logger } from './logger';

const FINAL_CLEANUP_DEADLINE_MS = 30_000;

interface FinalCleanup {
  metricsServer: { closeAllConnections: () => void, close: (callback: () => void) => unknown } | undefined,
  stopTelemetry: (signal: AbortSignal) => Promise<void>,
  logger: Pick<Logger, 'logError' | 'logFromError'>,
  forceExit: () => void,
}

/**
 * Closes what the process manager still serves once every child has exited, forcing its exit if
 * that has not settled within the deadline. The deadline is cleared once the cleanup settles, so a
 * process manager waiting to be stopped after a release takeover stays up past it.
 */
export const runFinalCleanup = async ({ metricsServer, stopTelemetry, logger, forceExit }: FinalCleanup): Promise<void> => {
  const controller = new AbortController();
  const deadline = setTimeout(() => {
    controller.abort();
    logger.logError('Force process exit');
    forceExit();
  }, FINAL_CLEANUP_DEADLINE_MS).unref();
  try {
    if (metricsServer) {
      // A scraper's idle keep-alive otherwise holds `close()` until the deadline, and
      // `stopTelemetry` never runs.
      metricsServer.closeAllConnections();
      await new Promise<void>((resolve) => {
        metricsServer.close(() => resolve());
      });
    }
    try {
      await stopTelemetry(controller.signal);
    } catch (e) {
      logger.logFromError(e, 'Error during final telemetry stop');
    }
  } finally {
    clearTimeout(deadline);
  }
};
