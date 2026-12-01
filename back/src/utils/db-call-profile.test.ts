import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDbCallProfile, recordStatement, SLOWEST_STATEMENTS_KEPT, startPlanWait, startPoolWait, startStatement, STATEMENT_TEXT_MAX_LENGTH, summarizeDbCallProfile } from './db-call-profile';

const MS = 1_000_000n;

// Each start and each end samples the clock once.
const atMs = (...instants: Array<number>) => {
  const spy = vi.spyOn(process.hrtime, 'bigint');
  instants.forEach((ms) => spy.mockReturnValueOnce(BigInt(ms) * MS));
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('recordStatement', () => {
  it('counts and sums every statement, and keeps only the slowest, slowest first', () => {
    const profile = createDbCallProfile();
    [5, 40, 1, 30, 50, 2].forEach((ms, index) => recordStatement(profile, `select ${index}`, ms));

    expect(SLOWEST_STATEMENTS_KEPT).toBe(3);
    expect(profile.statements).toBe(6);
    expect(profile.statementMs).toBe(128);
    expect(profile.slowest).toEqual([{ sql: 'select 4', ms: 50 }, { sql: 'select 1', ms: 40 }, { sql: 'select 3', ms: 30 }]);
  });

  it('keeps the first of two statements tied at the bottom of the top', () => {
    const profile = createDbCallProfile();
    ['a', 'b', 'c', 'd'].forEach((sql) => recordStatement(profile, sql, 10));

    expect(profile.slowest.map(({ sql }) => sql)).toEqual(['a', 'b', 'c']);
  });

  it('collapses whitespace and cuts a kept statement to a fixed length', () => {
    const profile = createDbCallProfile();
    recordStatement(profile, `  select\n\t"id"   from ${'x'.repeat(STATEMENT_TEXT_MAX_LENGTH)}  `, 1);

    expect(profile.slowest[0].sql).toHaveLength(STATEMENT_TEXT_MAX_LENGTH);
    expect(profile.slowest[0].sql.startsWith('select "id" from xxx')).toBe(true);
  });
});

describe('startStatement, startPoolWait and startPlanWait', () => {
  it('record their time once ended, and only once', () => {
    atMs(0, 10, 20, 50, 70, 100);
    const profile = createDbCallProfile();
    const endStatement = startStatement(profile, 'select 1');
    const endWait = startPoolWait(profile);
    const endPlanWait = startPlanWait(profile);

    endStatement();
    endStatement();
    endWait();
    endWait();
    endPlanWait();
    endPlanWait();

    expect(profile).toMatchObject({ statements: 1, statementMs: 50, poolWaitMs: 60, planWaitMs: 80, wallMs: 100 });
    expect(profile.pendingStatements.size + profile.pendingPoolWaits.size + profile.pendingPlanWaits.size).toBe(0);
    expect(profile.slowest.map(({ sql }) => sql)).toEqual(['select 1']);
  });

  it('count on the wall clock only the time at least one of them was in flight', () => {
    // A statement from 0 to 30 overlapping a wait from 10 to 40, then nothing until a plan wait from 100 to 120.
    atMs(0, 10, 30, 40, 100, 120);
    const profile = createDbCallProfile();
    const endStatement = startStatement(profile, 'select 1');
    const endWait = startPoolWait(profile);
    endStatement();
    endWait();
    startPlanWait(profile)();

    expect(profile.wallMs).toBe(60);
    expect(profile.statementMs + profile.poolWaitMs + profile.planWaitMs).toBe(80);
  });
});

describe('summarizeDbCallProfile', () => {
  it('rounds every duration to the millisecond', () => {
    const profile = createDbCallProfile();
    profile.poolWaitMs = 1.6;
    recordStatement(profile, 'select 1', 2.5);

    expect(summarizeDbCallProfile(profile)).toEqual({ statements: 1, statementMs: 3, poolWaitMs: 2, planWaitMs: 0, wallMs: 0, unfinished: 0, slowest: [{ sql: 'select 1', ms: 3 }] });
  });

  it('describes a call that ran nothing', () => {
    expect(summarizeDbCallProfile(createDbCallProfile())).toEqual({ statements: 0, statementMs: 0, poolWaitMs: 0, planWaitMs: 0, wallMs: 0, unfinished: 0, slowest: [] });
  });

  it('counts work still running with its time so far, in every figure', () => {
    // A statement finished in 30 ms, then from 800 a statement, from 880 a pool wait and from 900 a plan wait, all running at 1,000.
    atMs(0, 30, 800, 880, 900);
    const profile = createDbCallProfile();
    startStatement(profile, 'select finished')();
    startStatement(profile, 'select running');
    startPoolWait(profile);
    startPlanWait(profile);

    expect(summarizeDbCallProfile(profile, 1_000n * MS)).toEqual({
      statements: 2,
      statementMs: 230,
      poolWaitMs: 120,
      planWaitMs: 100,
      wallMs: 230,
      unfinished: 3,
      slowest: [{ sql: 'select running', ms: 200 }, { sql: 'select finished', ms: 30 }],
    });
  });
});
