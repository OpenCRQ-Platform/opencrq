import { levelOfError } from './logger';
import { isCausedByReleaseFence } from './release-fence';

/**
 * The level of a reconnection's `failures`-th consecutive failure. The first can still be the loss
 * itself, a takeover terminating every connection of the older release, so it is classed as any
 * error. From the second on, the database is still unreachable, which is an error whatever the
 * message, since an endpoint that accepts and closes fails a connect as a lost connection does. A
 * refusal by the release fence stays a warning: the process is already stopping.
 */
export const reconnectFailureLevel = (error: unknown, failures: number): 'warn' | 'error' => (
  failures <= 1 || isCausedByReleaseFence(error) ? levelOfError(error) : 'error'
);
