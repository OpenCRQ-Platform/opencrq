import type { DrizzleDB } from '@app/module';
import type { DailySeries, ExportOutcome, UsageTelemetryStorage } from '../../services/usage-telemetry';
import type { DailySeriesExport } from './usage-export';
import type { InventoryCount } from './usage-inventory';
import { EXPORTED_DAYS, RETAINED_DAYS } from '../../services/usage-telemetry';

export interface TickDeps {
  storage: UsageTelemetryStorage,
  /** How long the lease lasts: an install exports once per interval, whatever its processes and pods. */
  intervalMs: number,
  probe: () => Promise<boolean>,
  readInventory: () => Promise<Array<InventoryCount>>,
  readSeries: (series: DailySeries) => Promise<DailySeriesExport['days']>,
  send: (inventory: Array<InventoryCount>, series: Array<DailySeriesExport>) => Promise<boolean>,
  catalogue: ReadonlyArray<DailySeries>,
  now: () => Date,
  onPurgeError: (error: unknown) => void,
  /** A series whose read failed is left out of the export, as a failed count is. */
  onSeriesError: (error: unknown, seriesName: string) => void,
}

export type TickResult = ExportOutcome | 'not-leader';

const exportAndRecord = async ({ storage, probe, readInventory, readSeries, send, catalogue, now, onSeriesError }: TickDeps): Promise<ExportOutcome> => {
  if (!(await probe())) {
    await storage.recordAttempt('unreachable', now());
    return 'unreachable';
  }
  const inventory = await readInventory();
  const read = await Promise.all(catalogue.map(async (entry): Promise<DailySeriesExport | undefined> => {
    try {
      return { name: entry.name, description: entry.description, labelName: entry.labelName, days: await readSeries(entry) };
    } catch (error) {
      onSeriesError(error, entry.name);
      return undefined;
    }
  }));
  const series = read.filter((entry) => entry !== undefined);
  const outcome: ExportOutcome = await send(inventory, series) ? 'sent' : 'unreachable';
  await storage.recordAttempt(outcome, now());
  return outcome;
};

/**
 * One tick of the sender. Only the process that takes the lease goes on, and the lease is never
 * released: the next export is a full interval away, however many processes tick.
 *
 * The purge comes last and cannot fail the tick: a lost interval is the price of any step failing
 * after the lease, and housekeeping must not be the one that spends it.
 */
export const runExportTick = async (deps: TickDeps): Promise<TickResult> => {
  if (!(await deps.storage.takeLease(deps.intervalMs))) {
    return 'not-leader';
  }
  try {
    return await exportAndRecord(deps);
  } finally {
    try {
      await deps.storage.deleteDaysBeyond(RETAINED_DAYS);
    } catch (error) {
      deps.onPurgeError(error);
    }
  }
};

/** A counter reads its stored days, a read-back series runs its own query. */
export const seriesReader = (storage: UsageTelemetryStorage, db: DrizzleDB) => (series: DailySeries) =>
  series.kind === 'counter' ? storage.readDays(series.name, EXPORTED_DAYS) : series.read(db);
