import type { DrizzleDB } from '@app/module';

export interface DayValue {
  /** A UTC day, `YYYY-MM-DD`. */
  day: string,
  value: number,
  /** The value of the series' label (a page, say), absent on a series without one. */
  label?: string,
}

interface DailySeriesBase {
  name: string,
  description: string,
}

/**
 * Every daily series, counted or read back. A fixed list rather than a registry filled at boot: a
 * registry lives in each process, and the features that count load only in `http`, so the worker
 * that sends would never see their series.
 */
export type DailySeries =
  | (DailySeriesBase & { kind: 'counter' })
  | (DailySeriesBase & {
    kind: 'read-back',
    /**
     * Reads the series from rows the business keeps anyway, so it can cover a period telemetry was
     * off. Returns the days among the last `EXPORTED_DAYS` UTC days only: the sender exports what it gets.
     */
    read: (db: DrizzleDB) => Promise<Array<DayValue>>,
  });

export const DAILY_SERIES = [
  {
    name: 'user_sign_ins_by_day',
    kind: 'counter',
    description: 'Sign-ins per UTC day; a session renewal is not one',
  },
  {
    name: 'risk_scenarios_created_by_day',
    kind: 'counter',
    description: 'Risk scenarios created per UTC day',
  },
  {
    name: 'crq_simulations_launched_by_day',
    kind: 'counter',
    description: 'CRQ simulations launched per UTC day; the automatic first simulation of the UI is left out',
  },
  {
    name: 'connector_syncs_launched_by_day',
    kind: 'counter',
    description: 'Connector syncs launched per UTC day, a Sync now folded into a running one included',
  },
] as const satisfies ReadonlyArray<DailySeries>;

export type CounterSeriesName = Extract<(typeof DAILY_SERIES)[number], { kind: 'counter' }>['name'];

/** The days an export carries, and the days a counter row is kept: the export catches a missed one up. */
export const EXPORTED_DAYS = 30;
export const RETAINED_DAYS = 40;
