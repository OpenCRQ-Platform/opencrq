import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient, PoolConfig } from 'pg';
import { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createDbCallProfile, runWithDbCallProfile, summarizeDbCallProfile } from '../../utils/db-call-profile';
import { instrumentCallProfiling } from './db-call-profiling';

const STATEMENT_MS = 20;

// The connection `pg-pool` builds through its `Client` option: the real pool, queue and handover
// included, with statements that answer after `STATEMENT_MS` instead of reaching a server.
class FakeClient extends EventEmitter {
  _queryable = true;
  _ending = false;

  connect(callback: (err?: Error) => void) {
    setImmediate(() => callback());
  }

  end(callback?: () => void) {
    this._ending = true;
    setImmediate(() => callback?.());
  }

  query(config: unknown, values?: unknown, callback?: unknown) {
    if (config !== null && typeof config === 'object' && 'submit' in config) {
      return config;
    }
    const done = typeof values === 'function' ? values : callback;
    const answer = sleep(STATEMENT_MS).then(() => ({ rows: [] }));
    if (typeof done === 'function') {
      void answer.then((result) => done(undefined, result));
      return undefined;
    }
    return answer;
  }
}

const pools: Array<Pool> = [];

const createPool = (max: number) => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test double, implements the subset of pg.Client that pg-pool calls
  const pool = new Pool({ max, Client: FakeClient as unknown as PoolConfig['Client'] });
  instrumentCallProfiling(pool);
  pools.push(pool);
  return pool;
};

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

describe('instrumentCallProfiling', () => {
  it('times the statement and the wait of a pool.query() made inside a profiled call', async () => {
    const pool = createPool(2);
    const profile = createDbCallProfile();

    await runWithDbCallProfile(profile, () => pool.query('select from implicit'));

    expect(profile.statements).toBe(1);
    expect(profile.statementMs).toBeGreaterThanOrEqual(STATEMENT_MS - 1);
    expect(profile.poolWaitMs).toBeGreaterThan(0);
    expect(profile.slowest.map(({ sql }) => sql)).toEqual(['select from implicit']);
  });

  it('times the statements run on a connection the call leased explicitly, as a transaction does', async () => {
    const pool = createPool(2);
    const profile = createDbCallProfile();

    await runWithDbCallProfile(profile, async () => {
      const client = await pool.connect();
      await client.query({ text: 'select from leased' });
      await client.query('select again');
      client.release();
    });

    expect(profile.statements).toBe(2);
    expect(profile.slowest.map(({ sql }) => sql).sort()).toEqual(['select again', 'select from leased']);
  });

  it('gives each of two overlapping calls only its own statements and its own wait, when one hands the connection to the other', async () => {
    const pool = createPool(1);
    const holder = createDbCallProfile();
    const waiter = createDbCallProfile();
    const HOLD_MS = 60;

    let waiting: Promise<unknown> = Promise.resolve();
    await runWithDbCallProfile(holder, async () => {
      const client = await pool.connect();
      await client.query('select by holder');
      // Queued behind the holder: `pg-pool` will run its acquisition inline inside the holder's
      // `release()`, in the holder's async context.
      waiting = runWithDbCallProfile(waiter, () => pool.query('select by waiter'));
      await sleep(HOLD_MS);
      client.release();
    });
    await waiting;

    expect(holder.statements).toBe(1);
    expect(holder.slowest.map(({ sql }) => sql)).toEqual(['select by holder']);
    expect(holder.poolWaitMs).toBeLessThan(HOLD_MS / 2);
    expect(waiter.statements).toBe(1);
    expect(waiter.slowest.map(({ sql }) => sql)).toEqual(['select by waiter']);
    expect(waiter.poolWaitMs).toBeGreaterThanOrEqual(HOLD_MS - 5);
  });

  it('counts the wait of a call that ended while its statement still queued for a connection', async () => {
    const pool = createPool(1);
    const profile = createDbCallProfile();
    const QUEUED_MS = 40;
    const holder = await pool.connect();

    let late: Promise<unknown> = Promise.resolve();
    await runWithDbCallProfile(profile, () => {
      late = pool.query('explain queued');
      return Promise.resolve();
    });
    await sleep(QUEUED_MS);
    const atLogTime = summarizeDbCallProfile(profile);
    holder.release();
    await late;

    expect(atLogTime.unfinished).toBe(1);
    expect(atLogTime.poolWaitMs).toBeGreaterThanOrEqual(QUEUED_MS - 5);
    expect(atLogTime.statements).toBe(0);
    expect(summarizeDbCallProfile(profile)).toMatchObject({ statements: 1, unfinished: 0 });
  });

  it('stops attributing to a call once it released the connection', async () => {
    const pool = createPool(1);
    const first = createDbCallProfile();
    let leased: PoolClient | undefined;

    await runWithDbCallProfile(first, async () => {
      leased = await pool.connect();
      leased.release();
    });
    await leased?.query('select after release');

    expect(first.statements).toBe(0);
  });

  it('leaves a submittable untimed, since it completes past the call that issued it', async () => {
    const pool = createPool(1);
    const profile = createDbCallProfile();
    const submittable = { text: 'declare cursor', submit: () => undefined };

    await runWithDbCallProfile(profile, async () => {
      const client = await pool.connect();
      expect(client.query(submittable)).toBe(submittable);
      client.release();
    });

    expect(profile.statements).toBe(0);
  });
});
