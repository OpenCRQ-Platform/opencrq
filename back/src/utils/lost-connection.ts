import { hasCause } from './error-cause';

// PostgreSQL's admin_shutdown.
const ADMIN_SHUTDOWN = '57P01';

// node-postgres gives these no code: a connection that ended under the client, and a statement sent on it afterwards.
const LOST_CONNECTION_MESSAGES = new Set([
  'Connection terminated unexpectedly',
  'Client has encountered a connection error and is not queryable',
]);

/**
 * A database connection lost under the process: ended by the server (a newer release taking the
 * database over, an operator, a shutdown) or dropped. Losing one is not the database being gone:
 * whoever reconnects decides that, and a reconnection that fails for another reason is an error.
 */
export const isLostConnection = (error: unknown): boolean => hasCause(error, (cause) => (
  ('code' in cause && cause.code === ADMIN_SHUTDOWN) || LOST_CONNECTION_MESSAGES.has(cause.message)
));
