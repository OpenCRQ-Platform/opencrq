import { describe, expect, it } from 'vitest';
import { createDbCallProfile, recordStatement, SLOWEST_STATEMENTS_KEPT, startPoolWait, startStatement, STATEMENT_TEXT_MAX_LENGTH, summarizeDbCallProfile } from './db-call-profile';

const MS = 1_000_000n;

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

describe('startStatement and startPoolWait', () => {
  it('record their time once ended, and only once', () => {
    const profile = createDbCallProfile();
    const endStatement = startStatement(profile, 'select 1');
    const endWait = startPoolWait(profile);

    endStatement();
    endStatement();
    endWait();
    endWait();

    expect(profile.statements).toBe(1);
    expect(profile.pendingStatements.size).toBe(0);
    expect(profile.pendingWaits.size).toBe(0);
    expect(profile.slowest.map(({ sql }) => sql)).toEqual(['select 1']);
  });
});

describe('summarizeDbCallProfile', () => {
  it('rounds every duration to the millisecond', () => {
    const profile = createDbCallProfile();
    profile.poolWaitMs = 1.6;
    recordStatement(profile, 'select 1', 2.5);

    expect(summarizeDbCallProfile(profile)).toEqual({ statements: 1, statementMs: 3, poolWaitMs: 2, unfinished: 0, slowest: [{ sql: 'select 1', ms: 3 }] });
  });

  it('describes a call that ran nothing', () => {
    expect(summarizeDbCallProfile(createDbCallProfile())).toEqual({ statements: 0, statementMs: 0, poolWaitMs: 0, unfinished: 0, slowest: [] });
  });

  it('counts work still running with its time so far, in every figure', () => {
    const now = 1_000n * MS;
    const profile = createDbCallProfile();
    recordStatement(profile, 'select finished', 30);
    profile.poolWaitMs = 5;
    profile.pendingStatements.add({ sql: 'explain (generic_plan) select running', startedAt: now - 200n * MS });
    profile.pendingWaits.add({ startedAt: now - 120n * MS });

    expect(summarizeDbCallProfile(profile, now)).toEqual({
      statements: 2,
      statementMs: 230,
      poolWaitMs: 125,
      unfinished: 2,
      slowest: [{ sql: 'explain (generic_plan) select running', ms: 200 }, { sql: 'select finished', ms: 30 }],
    });
  });
});
