import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { EvidenceSourceOrigin, ObservationResult, ObservationStatus } from './constants';

export interface OrderedObservation {
  observedAt: Date,
  status: ObservationStatus,
  result?: ObservationResult | null,
  /** Who holds it: only a connector's observation is closed by a statement. */
  origin?: EvidenceSourceOrigin,
}

/** The closings a statement writes on a connector's observation when its source stops reporting it. */
const SILENCE_CLOSINGS: ReadonlyArray<ObservationStatus> = ['not_reported', 'retired'];

const REPORTS: ReadonlyArray<ObservationStatus> = ['open', 'fixed'];

const closesSilence = (observation: OrderedObservation): boolean =>
  observation.origin === 'connector' && SILENCE_CLOSINGS.includes(observation.status);

// At one instant the worst result stands, a failure over a test that could not tell over a pass, and a
// source still reporting outweighs its closing.
const weightAtOneInstant = (observation: OrderedObservation): number => {
  if (observation.status !== 'open') {
    return 0;
  }
  if (observation.result === 'pass') {
    return 1;
  }
  return observation.result === 'warning' ? 2 : 3;
};

/**
 * Whether a report replaces the closing a statement wrote on a connector's observation: always,
 * whatever its date. The statement is dated by the platform's clock and closed the observation from
 * the source's silence, while a report is dated by the source's own clock, which can lag behind.
 */
export const reopensSilence = (next: OrderedObservation, held: OrderedObservation): boolean =>
  closesSilence(held) && REPORTS.includes(next.status);

/**
 * Whether `next`, received after `held`, replaces it: a later observation does, and one of the same
 * instant unless it weighs less. SQL reads the same rule through `supersedesObservationSql`.
 */
export const supersedesObservation = (next: OrderedObservation, held: OrderedObservation): boolean => {
  if (reopensSilence(next, held)) {
    return true;
  }
  const delta = next.observedAt.getTime() - held.observedAt.getTime();
  return delta > 0 || (delta === 0 && weightAtOneInstant(next) >= weightAtOneInstant(held));
};

/** The observation that stands among several for one id, the later of two equals when they tie. */
export const latestObservation = <T extends OrderedObservation>(observations: ReadonlyArray<T>): T | undefined =>
  observations.reduce<T | undefined>((held, next) => (held === undefined || supersedesObservation(next, held) ? next : held), undefined);

/**
 * What a message does to the observation held for its id. An older one is ignored but still dates
 * the source's last report (`last_reported_at`): the source just listed it, so a statement closing
 * what a read left out must not close it.
 */
export const observationEffect = (next: OrderedObservation, held: OrderedObservation | undefined): 'apply' | 'refresh' =>
  held === undefined || supersedesObservation(next, held) ? 'apply' : 'refresh';

const statusIn = (statuses: ReadonlyArray<ObservationStatus>): SQL => sql.raw(statuses.map((status) => `'${status}'`).join(', '));

const rowOf = (row: string) => {
  const column = (name: string) => sql`${sql.identifier(row)}.${sql.identifier(name)}`;
  return {
    observedAt: column('observed_at'),
    closesSilence: sql`(${column('origin')} = 'connector' AND ${column('status')} IN (${statusIn(SILENCE_CLOSINGS)}))`,
    isReport: sql`(${column('status')} IN (${statusIn(REPORTS)}))`,
    weight: sql`(CASE WHEN ${column('status')} <> 'open' THEN 0 WHEN ${column('result')} = 'pass' THEN 1 WHEN ${column('result')} = 'warning' THEN 2 ELSE 3 END)`,
  };
};

export const reopensSilenceSql = (next: string, held: string): SQL => sql`(${rowOf(held).closesSilence} AND ${rowOf(next).isReport})`;

export const supersedesObservationSql = (next: string, held: string): SQL =>
  sql`(${reopensSilenceSql(next, held)} OR (${rowOf(next).observedAt}, ${rowOf(next).weight}) >= (${rowOf(held).observedAt}, ${rowOf(held).weight}))`;

export const isReportSql = (row: string): SQL => rowOf(row).isReport;

/**
 * The sort key that puts the observation to keep first, among observations of one id with no order of
 * receipt between them: a report outweighs a closing of silence whatever their dates, otherwise the
 * later, then the heavier, as `supersedesObservation` ranks two. `reported` says whether a report is
 * among them.
 */
export const standingOrderSql = (row: string, reported: SQL): SQL =>
  sql`(${rowOf(row).closesSilence} AND ${reported}), ${rowOf(row).observedAt} DESC, ${rowOf(row).weight} DESC`;
