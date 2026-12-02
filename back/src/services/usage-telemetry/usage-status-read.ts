import type { DrizzleDB } from '@app/module';
import type { UsageTelemetryStatus } from './usage-status';
import { config } from '../../config';
import { isUsageTelemetryEnabled } from './usage-count';
import { usageExportIntervalMs } from './usage-schedule';
import { usageTelemetryStatusOf } from './usage-status';
import { createPostgresUsageStorage } from './usage-storage-postgres';

/** The state any `http` process serves, whichever pod answers: the sender's attempts live in the database. */
export const readUsageTelemetryStatus = async (db: DrizzleDB): Promise<UsageTelemetryStatus> =>
  usageTelemetryStatusOf({
    enabled: isUsageTelemetryEnabled(),
    stored: await createPostgresUsageStorage(db).readStatus(),
    now: new Date(),
    intervalMs: usageExportIntervalMs(config().inDev),
  });
