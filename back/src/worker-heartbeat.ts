import { config } from './config';
import { WORKER_HEARTBEAT_STALE_AFTER_MS } from './config-schema';

/** How long a worker's heartbeat counts as recent, shared by everything that asks whether a worker is alive. */
export const workerStaleAfterSeconds = (): number =>
  (config().jobs?.heartbeat_stale_after_ms ?? WORKER_HEARTBEAT_STALE_AFTER_MS) / 1000;
