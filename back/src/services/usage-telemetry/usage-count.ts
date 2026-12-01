import { config } from '../../config';
import { dbEngine } from '../../engines/db';
import { createLogger } from '../../utils/logger';
import { createCount } from './create-count';
import { createPostgresUsageStorage } from './usage-storage-postgres';

const { logFromError } = createLogger({ feature: 'usage-telemetry' });

/**
 * The operator's opt-out, read from the global configuration only: a process entry cannot carry
 * `telemetry.usage` (the boot refuses it), so every process answers alike.
 */
export const isUsageTelemetryEnabled = (): boolean => config().telemetry?.usage.enabled !== false;

/**
 * Adds one to a series' row of the current UTC day, from whichever process records the event.
 * Call it once the business write has committed, never inside its transaction, and do not await it.
 */
export const count = createCount({
  isEnabled: isUsageTelemetryEnabled,
  storage: () => createPostgresUsageStorage(dbEngine.db),
  onError: (error, series) => logFromError(error, 'Usage telemetry counter not incremented', { series }),
});
