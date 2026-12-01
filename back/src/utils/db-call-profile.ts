import { AsyncLocalStorage } from 'node:async_hooks';

export const SLOWEST_STATEMENTS_KEPT = 3;
// Long enough to reach the first `from` past a secured view's full column list.
export const STATEMENT_TEXT_MAX_LENGTH = 2_000;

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
  /** Finished statements only, ordered slowest first, never longer than `SLOWEST_STATEMENTS_KEPT`. */
  slowest: Array<TimedStatement>,
  /**
   * Started and not yet finished. A call can end before its database work does: a procedure that
   * throws while sibling statements run, or a statement plan the data-change index stops waiting
   * for at its deadline. The summary counts their time so far.
   */
  pendingStatements: Set<PendingStatement>,
  pendingWaits: Set<Pending>,
}

const storage = new AsyncLocalStorage<DbCallProfile>();

const elapsedMs = (startedAt: bigint, now: bigint = process.hrtime.bigint()): number => Number(now - startedAt) / 1e6;

const shorten = (sql: string): string => sql.replace(/\s+/g, ' ').trim().slice(0, STATEMENT_TEXT_MAX_LENGTH);

export const createDbCallProfile = (): DbCallProfile => ({
  statements: 0,
  statementMs: 0,
  poolWaitMs: 0,
  slowest: [],
  pendingStatements: new Set(),
  pendingWaits: new Set(),
});

export const runWithDbCallProfile = <T>(profile: DbCallProfile, fn: () => Promise<T>): Promise<T> => storage.run(profile, fn);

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

/** Starts timing a wait for a pool connection; the returned function ends it, once. */
export const startPoolWait = (profile: DbCallProfile): () => void => {
  const pending = { startedAt: process.hrtime.bigint() };
  profile.pendingWaits.add(pending);
  return () => {
    if (profile.pendingWaits.delete(pending)) {
      profile.poolWaitMs += elapsedMs(pending.startedAt);
    }
  };
};

/** Starts timing a statement; the returned function ends it, once. */
export const startStatement = (profile: DbCallProfile, sql: string): () => void => {
  const pending = { startedAt: process.hrtime.bigint(), sql };
  profile.pendingStatements.add(pending);
  return () => {
    if (profile.pendingStatements.delete(pending)) {
      recordStatement(profile, sql, elapsedMs(pending.startedAt));
    }
  };
};

/**
 * The profile as of now. Work still running is counted with its time so far, in every figure, and
 * `unfinished` says how much of it there is.
 */
export const summarizeDbCallProfile = (profile: DbCallProfile, now: bigint = process.hrtime.bigint()) => {
  const running = [...profile.pendingStatements].map(({ sql, startedAt }) => ({ sql: shorten(sql), ms: elapsedMs(startedAt, now) }));
  const waiting = [...profile.pendingWaits].reduce((total, { startedAt }) => total + elapsedMs(startedAt, now), 0);
  // Stable: a finished statement stays ahead of a running one it ties with.
  const slowest = [...profile.slowest, ...running].sort((a, b) => b.ms - a.ms).slice(0, SLOWEST_STATEMENTS_KEPT);
  return {
    statements: profile.statements + running.length,
    statementMs: Math.round(profile.statementMs + running.reduce((total, { ms }) => total + ms, 0)),
    poolWaitMs: Math.round(profile.poolWaitMs + waiting),
    unfinished: running.length + profile.pendingWaits.size,
    slowest: slowest.map(({ sql, ms }) => ({ sql, ms: Math.round(ms) })),
  };
};
