import { AsyncLocalStorage } from 'node:async_hooks';

export const SLOWEST_STATEMENTS_KEPT = 3;
// Long enough to reach the table a secured read names after spelling its column list twice.
export const STATEMENT_TEXT_MAX_LENGTH = 2_500;

interface TimedStatement {
  sql: string,
  ms: number,
}

interface Pending {
  startedAt: bigint,
}

interface PendingStatement extends Pending {
  sql: string,
}

/** What one call spent on the database, accumulated in place while it runs. */
export interface DbCallProfile {
  statements: number,
  statementMs: number,
  poolWaitMs: number,
  planWaitMs: number,
  /** Wall-clock time with at least one statement or wait in flight, up to the last time none was. */
  wallMs: number,
  wallSince: bigint,
  /** Finished statements only, ordered slowest first, never longer than `SLOWEST_STATEMENTS_KEPT`. */
  slowest: Array<TimedStatement>,
  /**
   * Started and not yet finished: a procedure that throws ends its call while sibling statements
   * still run. The summary counts their time so far.
   */
  pendingStatements: Set<PendingStatement>,
  pendingPoolWaits: Set<Pending>,
  pendingPlanWaits: Set<Pending>,
}

const storage = new AsyncLocalStorage<DbCallProfile>();

const elapsedMs = (startedAt: bigint, now: bigint = process.hrtime.bigint()): number => Number(now - startedAt) / 1e6;

const shorten = (sql: string): string => sql.replace(/\s+/g, ' ').trim().slice(0, STATEMENT_TEXT_MAX_LENGTH);

const inFlight = (profile: DbCallProfile): number => profile.pendingStatements.size + profile.pendingPoolWaits.size + profile.pendingPlanWaits.size;

const sumElapsed = (pending: Set<Pending>, now: bigint): number => [...pending].reduce((total, { startedAt }) => total + elapsedMs(startedAt, now), 0);

export const createDbCallProfile = (): DbCallProfile => ({
  statements: 0,
  statementMs: 0,
  poolWaitMs: 0,
  planWaitMs: 0,
  wallMs: 0,
  wallSince: 0n,
  slowest: [],
  pendingStatements: new Set(),
  pendingPoolWaits: new Set(),
  pendingPlanWaits: new Set(),
});

export const runWithDbCallProfile = <T>(profile: DbCallProfile, fn: () => Promise<T>): Promise<T> => storage.run(profile, fn);

/** Runs `fn` attributed to no call, for database work a call does not wait on as one of its own. */
export const outsideDbCallProfile = <T>(fn: () => T): T => storage.exit(fn);

export const currentDbCallProfile = (): DbCallProfile | undefined => storage.getStore();

export const recordStatement = (profile: DbCallProfile, sql: string, ms: number): void => {
  profile.statements += 1;
  profile.statementMs += ms;
  const { slowest } = profile;
  if (slowest.length === SLOWEST_STATEMENTS_KEPT && ms <= slowest[slowest.length - 1].ms) {
    return;
  }
  // Shortened only once a statement makes the top, so the common case costs no string work.
  const entry = { sql: shorten(sql), ms };
  const at = slowest.findIndex((kept) => ms > kept.ms);
  slowest.splice(at === -1 ? slowest.length : at, 0, entry);
  slowest.length = Math.min(slowest.length, SLOWEST_STATEMENTS_KEPT);
};

const track = <T extends Pending>(profile: DbCallProfile, pending: Set<T>, item: T, settle: (ms: number) => void): () => void => {
  if (inFlight(profile) === 0) {
    profile.wallSince = item.startedAt;
  }
  pending.add(item);
  return () => {
    if (!pending.delete(item)) {
      return;
    }
    const now = process.hrtime.bigint();
    settle(elapsedMs(item.startedAt, now));
    if (inFlight(profile) === 0) {
      profile.wallMs += elapsedMs(profile.wallSince, now);
    }
  };
};

/** Starts timing a wait for a pool connection; the returned function ends it, once. */
export const startPoolWait = (profile: DbCallProfile): () => void =>
  track(profile, profile.pendingPoolWaits, { startedAt: process.hrtime.bigint() }, (ms) => {
    profile.poolWaitMs += ms;
  });

/** Starts timing a wait for the plans the data-change index needs; the returned function ends it, once. */
export const startPlanWait = (profile: DbCallProfile): () => void =>
  track(profile, profile.pendingPlanWaits, { startedAt: process.hrtime.bigint() }, (ms) => {
    profile.planWaitMs += ms;
  });

/** Starts timing a statement; the returned function ends it, once. */
export const startStatement = (profile: DbCallProfile, sql: string): () => void =>
  track(profile, profile.pendingStatements, { startedAt: process.hrtime.bigint(), sql }, (ms) => recordStatement(profile, sql, ms));

/**
 * The profile as of now. Work still running is counted with its time so far, in every figure, and
 * `unfinished` says how much of it there is.
 */
export const summarizeDbCallProfile = (profile: DbCallProfile, now: bigint = process.hrtime.bigint()) => {
  const running = [...profile.pendingStatements].map(({ sql, startedAt }) => ({ sql: shorten(sql), ms: elapsedMs(startedAt, now) }));
  // Stable: a finished statement stays ahead of a running one it ties with.
  const slowest = [...profile.slowest, ...running].sort((a, b) => b.ms - a.ms).slice(0, SLOWEST_STATEMENTS_KEPT);
  return {
    statements: profile.statements + running.length,
    statementMs: Math.round(profile.statementMs + running.reduce((total, { ms }) => total + ms, 0)),
    poolWaitMs: Math.round(profile.poolWaitMs + sumElapsed(profile.pendingPoolWaits, now)),
    planWaitMs: Math.round(profile.planWaitMs + sumElapsed(profile.pendingPlanWaits, now)),
    wallMs: Math.round(profile.wallMs + (inFlight(profile) > 0 ? elapsedMs(profile.wallSince, now) : 0)),
    unfinished: inFlight(profile),
    slowest: slowest.map(({ sql, ms }) => ({ sql, ms: Math.round(ms) })),
  };
};
