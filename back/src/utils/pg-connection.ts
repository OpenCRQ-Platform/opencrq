import type { ClientBase } from 'pg';
import type { Logger } from './logger';
import type { ImageRelease } from './platform-version';
import { config } from '../config';
import { imageRelease } from './platform-version';
import { applicationNameFor, assertNotFenced, ReleaseFencedError } from './release-fence';

/** The release this process runs, read once: the one its connections are named by and the one it claims the database for. */
export const processRelease: ImageRelease | undefined = imageRelease();

export const DB_CONNECT_TIMEOUT_MS = 5_000;
export const DB_DEFAULT_POOL_MAX = 20;

/**
 * The job runtime's own bookkeeping pool: claiming, renewing a lease, recording an outcome. Small
 * because those statements are single-row and short, and separate because a lease renewal queueing
 * behind the handlers' own reads is how a healthy run loses its job to another worker.
 */
export const DB_CONTROL_POOL_MAX = 5;

export const buildPgConnectionConfig = () => {
  const cfg = config().postgres;
  if (!cfg) {
    throw new Error('Missing postgres config');
  }
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
    max: cfg.pool_max ?? DB_DEFAULT_POOL_MAX,
    application_name: applicationNameFor(processRelease),
  };
};

export const buildPgControlConnectionConfig = () => ({ ...buildPgConnectionConfig(), max: DB_CONTROL_POOL_MAX });

// PostgreSQL's admin_shutdown: a backend terminated by another session or by the server shutting down.
const ADMIN_SHUTDOWN = '57P01';

/**
 * The server ended the connection: a newer release taking the database over, an operator, or a
 * shutdown. Whoever reconnects decides whether the database is gone, and logs that as an error.
 */
export const isTerminatedByServer = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === ADMIN_SHUTDOWN;

let fenced = false;

export const isProcessFenced = (): boolean => fenced;

/**
 * Run on every new connection, before anything uses it. Once a newer release has taken over the
 * database, every connection this process opened has been terminated and every new one is refused,
 * so the process stops, through the same path as on a SIGTERM.
 */
export const checkReleaseOnConnect = async (client: ClientBase, logger: Pick<Logger, 'logFromError'>): Promise<void> => {
  if (processRelease === undefined) {
    return;
  }
  try {
    await assertNotFenced(client, processRelease);
  } catch (error) {
    if (error instanceof ReleaseFencedError && !fenced) {
      fenced = true;
      logger.logFromError(error, 'A newer release has taken over the database, stopping', { recorded: error.recorded.version });
      process.kill(process.pid, 'SIGTERM');
    }
    throw error;
  }
};
