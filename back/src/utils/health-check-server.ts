import { createServer } from 'node:http';
import type { HealthStatus } from './health-check';
import type { Logger } from './logger';

export interface ChildHealth {
  status: HealthStatus,
  lastHeartbeat: number,
}

export const LIVENESS_PATH = '/health/live';

interface HealthCheckServerOptions {
  children: ReadonlyMap<string, ChildHealth>,
  heartbeatTimeoutMs: number,
  isWaitingToBeStopped: () => boolean,
  logger: Pick<Logger, 'logTrace'>,
}

/**
 * Readiness is served on `/health/ready` and on every other path but the liveness one, `/health`
 * included, which deployments already probe: 200 only while every child runs and has heartbeated
 * within the timeout. Liveness answers the same, except while the process manager waits to be
 * stopped after a newer release took the database over: a restart then would start the older image
 * again, which the release fence refuses at boot.
 */
export const createHealthCheckServer = ({ children, heartbeatTimeoutMs, isWaitingToBeStopped, logger }: HealthCheckServerOptions) => {
  const isHealthy = (): boolean => {
    if (children.size === 0) {
      return false;
    }

    const now = Date.now();
    for (const [processName, health] of children) {
      if (health.status !== 'RUNNING') {
        logger.logTrace('Unhealthy child status', { processName, status: health.status });
        return false;
      }
      if (now - health.lastHeartbeat > heartbeatTimeoutMs) {
        logger.logTrace('Child heartbeat timeout', { processName, lastHeartbeat: health.lastHeartbeat });
        return false;
      }
    }
    return true;
  };

  return createServer((req, res) => {
    const healthy = isHealthy();
    const childrenHealthStates = Array.from(children.entries()).map(([processName, health]) => ({
      processName,
      status: health.status,
      lastHeartbeat: new Date(health.lastHeartbeat),
    }));

    res.setHeader('Content-Type', 'application/json');
    // Not `new URL()`: it throws on a target the HTTP parser accepts (`//[`), and a throw here is
    // an uncaught exception that stops the process manager.
    const path = (req.url ?? '/').split('?', 1)[0];
    if (path === LIVENESS_PATH || path === `${LIVENESS_PATH}/`) {
      const waitingToBeStopped = isWaitingToBeStopped();
      const live = healthy || waitingToBeStopped;
      res.statusCode = live ? 200 : 503;
      res.end(JSON.stringify({ live, waitingToBeStopped, childrenHealthStates }));
      return;
    }

    res.statusCode = healthy ? 200 : 503;
    res.end(JSON.stringify({ healthy, childrenHealthStates }));
  });
};
