import type { Pool, PoolClient } from 'pg';

const isBegin = (query: unknown): boolean => {
  const text = typeof query === 'object' && query !== null && 'text' in query ? query.text : query;
  return typeof text === 'string' && /^\s*begin\b/i.test(text);
};

/*
 * drizzle runs a transaction's `begin` outside the try/finally that gives the connection back, so a
 * `begin` failing on a terminated connection keeps it lent for good, and `pool.end()` waits on it
 * forever. The connection is released here, as broken, instead.
 */
const releasingOnFailedBegin = (client: PoolClient): PoolClient => new Proxy(client, {
  get: (target, property) => {
    if (property !== 'query') {
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
    return (...args: Array<unknown>) => {
      const result: unknown = (target.query as (...queryArgs: Array<unknown>) => unknown)(...args);
      if (!isBegin(args[0]) || !(result instanceof Promise)) {
        return result;
      }
      return result.catch((error: unknown) => {
        target.release(error instanceof Error ? error : true);
        throw error;
      });
    };
  },
});

/** The pool to hand to `drizzle()`: its transactions never leave a connection lent after a failed `begin`. */
export const poolReleasingFailedBegin = (pool: Pool): Pool => new Proxy(pool, {
  get: (target, property) => {
    if (property === 'connect') {
      return (...args: Array<unknown>) => {
        const connect = target.connect as (...connectArgs: Array<unknown>) => unknown;
        const result = connect.apply(target, args);
        return args.length === 0 && result instanceof Promise ? result.then((client: PoolClient) => releasingOnFailedBegin(client)) : result;
      };
    }
    const value: unknown = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
