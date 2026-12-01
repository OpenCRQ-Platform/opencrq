import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient, PoolConfig } from 'pg';
import { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createDbCallProfile, runWithDbCallProfile, summarizeDbCallProfile } from '../../utils/db-call-profile';
import { instrumentPoolAcquisition } from './db-metrics';

const STATEMENT_MS = 20;
const FAILING_STATEMENT = 'select fail';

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
    const answer = sleep(STATEMENT_MS).then(() => {
      if (config === FAILING_STATEMENT) {
        throw new Error('statement refused');
      }
      return { rows: [] };
    });
    if (typeof done === 'function') {
      answer.then((result) => done(undefined, result), (error: unknown) => done(error));
      return undefined;
    }
    return answer;
  }
}

const pools: Array<Pool> = [];

const createPool = (max: number, connectionTimeoutMillis?: number) => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test double, implements the subset of pg.Client that pg-pool calls
  const pool = new Pool({ max, connectionTimeoutMillis, Client: FakeClient as unknown as PoolConfig['Client'] });
  instrumentPoolAcquisition(pool);
  pools.push(pool);
  return pool;
};

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

describe('instrumentPoolAcquisition, inside a profiled call', () => {
  it('times the statement and the wait of a pool.query() made inside a profiled call', async () => {
    const pool = createPool(2);
    const profile = createDbCallProfile();

    await runWithDbCallProfile(profile, () => pool.query('select from implicit'));

    expect(profile.statements).toBe(1);
    expect(profile.statementMs).toBeGreaterThanOrEqual(STATEMENT_MS - 1);
    expect(profile.poolWaitMs).toBeGreaterThan(0);
    expect(profile.slowest.map(({ sql }) => sql)).toEqual(['select from implicit']);
  });

  it('counts concurrent statements once on the wall clock, where their durations add up', async () => {
    const pool = createPool(2);
    const profile = createDbCallProfile();

    await runWithDbCallProfile(profile, () => Promise.all([pool.query('select left'), pool.query('select right')]));

    const summary = summarizeDbCallProfile(profile);
    expect(summary.statementMs).toBeGreaterThanOrEqual(2 * STATEMENT_MS - 2);
    expect(summary.wallMs).toBeGreaterThanOrEqual(STATEMENT_MS - 1);
    expect(summary.wallMs).toBeLessThan(summary.statementMs + summary.poolWaitMs);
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
    expect(profile.poolWaitMs).toBeGreaterThan(0);
    expect(summarizeDbCallProfile(profile).unfinished).toBe(0);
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
      late = pool.query('select queued');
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
    expect(summarizeDbCallProfile(profile).unfinished).toBe(0);
  });

  it('ends the wait of an acquisition that times out, in either form', async () => {
    const TIMEOUT_MS = 30;
    const pool = createPool(1, TIMEOUT_MS);
    const holder = await pool.connect();
    const leasing = createDbCallProfile();
    const querying = createDbCallProfile();

    await runWithDbCallProfile(leasing, () => expect(pool.connect()).rejects.toThrow());
    await runWithDbCallProfile(querying, () => expect(pool.query('select never run')).rejects.toThrow());
    holder.release();

    [leasing, querying].forEach((profile) => {
      expect(summarizeDbCallProfile(profile)).toMatchObject({ statements: 0, unfinished: 0 });
      expect(profile.poolWaitMs).toBeGreaterThanOrEqual(TIMEOUT_MS - 5);
    });
  });

  it('counts a statement that fails, in either form', async () => {
    const pool = createPool(2);
    const profile = createDbCallProfile();

    await runWithDbCallProfile(profile, async () => {
      await expect(pool.query(FAILING_STATEMENT)).rejects.toThrow('statement refused');
      const client = await pool.connect();
      await expect(client.query(FAILING_STATEMENT)).rejects.toThrow('statement refused');
      client.release();
    });

    expect(summarizeDbCallProfile(profile)).toMatchObject({ statements: 2, unfinished: 0 });
  });

  it('keeps the lease a waiter took in the handover, for statements it issues after it', async () => {
    const pool = createPool(1);
    const holder = createDbCallProfile();
    const waiter = createDbCallProfile();

    const holding = await runWithDbCallProfile(holder, () => pool.connect());
    const waiting = runWithDbCallProfile(waiter, () => new Promise<void>((resolve, reject) => {
      pool.connect((err, client, release) => {
        if (err || !client) {
          reject(err ?? new Error('no client'));
          return;
        }
        setTimeout(() => {
          client.query('select after handover', () => {
            release();
            resolve();
          });
        }, 5);
      });
    }));
    await sleep(5);
    holding.release();
    await waiting;

    expect(holder.statements).toBe(0);
    expect(waiter.slowest.map(({ sql }) => sql)).toEqual(['select after handover']);
  });
});
