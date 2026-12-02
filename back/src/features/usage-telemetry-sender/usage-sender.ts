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
  onBookkeepingError: (error: unknown) => void,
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

/** A write that only keeps the books: its failure is reported, never allowed to replace the tick's own outcome or error. */
const bookkeeping = async ({ onBookkeepingError }: TickDeps, write: () => Promise<void>): Promise<void> => {
  try {
    await write();
  } catch (error) {
    onBookkeepingError(error);
  }
};

/**
 * One tick of the sender. Only the process that takes the lease goes on, and the lease is never
 * released: the next export is a full interval away, however many processes tick.
 *
 * A step failing after the lease loses that interval, and is recorded as a `failed` attempt so the
 * status still says the sender ran. The purge comes last and cannot fail the tick.
 */
export const runExportTick = async (deps: TickDeps): Promise<TickResult> => {
  if (!(await deps.storage.takeLease(deps.intervalMs))) {
    return 'not-leader';
  }
  try {
    return await exportAndRecord(deps);
  } catch (error) {
    await bookkeeping(deps, () => deps.storage.recordAttempt('failed', deps.now()));
    throw error;
  } finally {
    await bookkeeping(deps, () => deps.storage.deleteDaysBeyond(RETAINED_DAYS));
  }
};

/** A counter reads its stored days, a read-back series runs its own query. */
export const seriesReader = (storage: UsageTelemetryStorage, db: DrizzleDB) => (series: DailySeries) =>
  series.kind === 'counter' ? storage.readDays(series.name, EXPORTED_DAYS) : series.read(db);
