import type { Pool, PoolClient } from 'pg';
import type { DbCallProfile } from '../../utils/db-call-profile';
import { currentDbCallProfile, startPoolWait, startStatement } from '../../utils/db-call-profile';

type ConnectCallback = Parameters<Pool['connect']>[0];

interface PoolConnect {
  (): Promise<PoolClient>,
  (callback: ConnectCallback): void,
}

// A connection's statements belong to whoever leased it. `pg-pool` runs a queued waiter's
// callback inline inside the `release()` of the call handing the connection over, so the async
// context a statement is issued in can be that other call's: the profile is captured when
// `connect` is called, on the caller's side, and carried by the lease.
const leases = new WeakMap<PoolClient, DbCallProfile>();
const timedClients = new WeakSet<PoolClient>();

const statementText = (config: unknown): string | undefined => {
  if (typeof config === 'string') {
    return config;
  }
  // A submittable (a cursor, a stream) runs on its own schedule, past the callback this times.
  if (config !== null && typeof config === 'object' && 'text' in config && typeof config.text === 'string' && !('submit' in config)) {
    return config.text;
  }
  return undefined;
};

const timeStatements = (client: PoolClient): void => {
  if (timedClients.has(client)) {
    return;
  }
  timedClients.add(client);
  const originalQuery = client.query.bind(client) as (...args: Array<unknown>) => unknown;
  const timedQuery = (...args: Array<unknown>): unknown => {
    const profile = leases.get(client);
    const sql = statementText(args[0]);
    if (!profile || sql === undefined) {
      return originalQuery(...args);
    }
    const record = startStatement(profile, sql);
    const callback = args[args.length - 1];
    if (typeof callback === 'function') {
      // `pool.query()` takes this form, from inside the connect callback.
      args[args.length - 1] = (...results: Array<unknown>) => {
        record();
        return callback(...results);
      };
      return originalQuery(...args);
    }
    const pending = originalQuery(...args);
    if (pending instanceof Promise) {
      pending.then(record, record);
    }
    return pending;
  };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- reassigning an overloaded method to one variadic implementation that forwards every argument unchanged
  client.query = timedQuery as PoolClient['query'];
};

const lease = (client: PoolClient, profile: DbCallProfile): PoolClient => {
  timeStatements(client);
  leases.set(client, profile);
  const originalRelease = client.release.bind(client);
  client.release = (err?: Error | boolean) => {
    // Before delegating: the release hands the connection to the next waiter inline, and that
    // waiter's lease must not be the one cleared.
    leases.delete(client);
    originalRelease(err);
  };
  return client;
};

/**
 * Attributes each statement run on the pool, and each wait for one of its connections, to the
 * `DbCallProfile` of the call that leased the connection. Outside a profiled call the pool is
 * left as it was, so a job run pays nothing. The wait includes opening a connection when the pool
 * has to.
 */
export const instrumentCallProfiling = (pool: Pool): void => {
  const originalConnect: PoolConnect = pool.connect.bind(pool);

  const profiledConnect = (callback?: ConnectCallback) => {
    const profile = currentDbCallProfile();
    if (!profile) {
      return callback ? originalConnect(callback) : originalConnect();
    }
    const endWait = startPoolWait(profile);

    if (callback) {
      originalConnect((err, client, done) => {
        endWait();
        if (err || !client) {
          callback(err, client, done);
          return;
        }
        const leased = lease(client, profile);
        callback(undefined, leased, leased.release);
      });
      return undefined;
    }

    return originalConnect().then((client) => {
      endWait();
      return lease(client, profile);
    }, (err: unknown) => {
      endWait();
      throw err;
    });
  };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- reassigning an overloaded method to a single implementation function; both call signatures above match `Pool['connect']` exactly
  pool.connect = profiledConnect as Pool['connect'];
};
