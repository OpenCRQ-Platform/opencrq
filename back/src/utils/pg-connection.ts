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

/**
 * The security views inline a subquery per policy, so a read of a few thousand rows plans above
 * PostgreSQL's JIT cost thresholds and then compiles hundreds of expressions before it runs:
 * measured at 1.5 s of compilation for 0.1 s of execution on the dashboard's targeting read.
 * No statement of this application runs long enough to earn that back.
 */
const JIT_OFF = '-c jit=off';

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
    options: JIT_OFF,
  };
};

export const buildPgControlConnectionConfig = () => ({ ...buildPgConnectionConfig(), max: DB_CONTROL_POOL_MAX });

let running = false;
let fenced = false;

/** Called once the engines have started: a refusal before that is the boot's own failure to report. */
export const markProcessRunning = (): void => {
  running = true;
};

export const isProcessFenced = (): boolean => fenced;

/**
 * Run on every new connection, before anything uses it. Once a newer release has taken over the
 * database, every connection this process opened has been terminated and every new one is refused,
 * so a running process stops, through the same path as on a SIGTERM. A process still booting only
 * has the connection refused: it is a stale image, which the boot reports as its start error.
 */
export const checkReleaseOnConnect = async (client: Pick<ClientBase, 'query'>, logger: Pick<Logger, 'logFromError'>): Promise<void> => {
  if (processRelease === undefined) {
    return;
  }
  try {
    await assertNotFenced(client, processRelease);
  } catch (error) {
    if (error instanceof ReleaseFencedError && running && !fenced) {
      fenced = true;
      logger.logFromError(error, 'A newer release has taken over the database, stopping', { recorded: error.recorded.version });
      process.kill(process.pid, 'SIGTERM');
    }
    throw error;
  }
};

type PoolClientEvents = Pick<ClientBase, 'query'> & { on: (event: 'error', listener: (error: Error) => void) => unknown };

const ignoreCheckedOutClientError = () => {};

/**
 * A pool's `onConnect`. pg-pool listens for a client's errors only while it sits idle in the pool,
 * so a connection lost under a client checked out between two statements (a transaction, a session
 * lock) would throw where nothing catches it, and end the process. The statement that next uses it
 * fails instead, and its caller logs that.
 */
export const onPoolClientConnect = (client: PoolClientEvents, logger: Pick<Logger, 'logFromError'>): Promise<void> => {
  client.on('error', ignoreCheckedOutClientError);
  return checkReleaseOnConnect(client, logger);
};
