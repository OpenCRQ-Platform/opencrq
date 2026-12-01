import type { ClientBase, Pool } from 'pg';
import type { ImageRelease } from './platform-version';

/*
 * Two releases writing to one database can corrupt it even without a schema change, since a release
 * can change how a column is filled. A newer release therefore records itself in the database before
 * it migrates and ends every connection of an older one; an older one refuses every connection it
 * opens afterwards, so it stops writing even when nothing stops its pod.
 */

const APPLICATION_NAME = 'opencrq';
const RELEASE_KEY = 'release_fence';
const APPLICATION_NAME_PATTERN = new RegExp(`^${APPLICATION_NAME}:([0-9]{1,15}):(.+)$`);

/** The session lock a release holds while it resets and migrates the database. */
export const DB_INITIALIZATION_LOCK = 'db_initialization';
// PostgreSQL error code for "undefined_table": a database no release has migrated yet.
const UNDEFINED_TABLE = '42P01';
const isUndefinedTable = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === UNDEFINED_TABLE;

/** Names every connection of a release with the date of its commit, which the newer release terminates by. */
export const applicationNameFor = (release: ImageRelease | undefined): string => (
  release === undefined ? APPLICATION_NAME : `${APPLICATION_NAME}:${release.committedAt}:${release.version}`
);

const releaseOf = (applicationName: string): ImageRelease | null => {
  const match = APPLICATION_NAME_PATTERN.exec(applicationName);
  return match ? { committedAt: Number(match[1]), version: match[2] } : null;
};

export class ReleaseFencedError extends Error {
  constructor(readonly release: ImageRelease, readonly recorded: ImageRelease) {
    super(`The database belongs to release ${recorded.version}, newer than this process's ${release.version}`);
    this.name = 'ReleaseFencedError';
  }
}

// Deep enough for a query error wrapping the connection's refusal, bounded against a cyclic cause.
const MAX_CAUSE_DEPTH = 5;

export const isCausedByReleaseFence = (error: unknown): boolean => {
  let current = error;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current instanceof Error; depth++) {
    if (current instanceof ReleaseFencedError) {
      return true;
    }
    current = current.cause;
  }
  return false;
};

/** The exit code of a process that stopped because a newer release took over the database. */
export const RELEASE_FENCED_EXIT_CODE = 75;

const parseRecorded = (value: string): ImageRelease | null => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === 'object' && parsed !== null && 'version' in parsed && 'committedAt' in parsed
      && typeof parsed.version === 'string' && typeof parsed.committedAt === 'number') {
      return { version: parsed.version, committedAt: parsed.committedAt };
    }
  } catch {
    // An unreadable record fences nobody; the next claim overwrites it.
  }
  return null;
};

/** The release recorded in the database: null when none is, undefined when no release has migrated it yet. */
export const readRecordedRelease = async (client: Pick<ClientBase, 'query'>): Promise<ImageRelease | null | undefined> => {
  try {
    const { rows } = await client.query<{ value: string }>('SELECT value FROM platform_metadata WHERE key = $1', [RELEASE_KEY]);
    return rows[0] ? parseRecorded(rows[0].value) : null;
  } catch (error) {
    if (isUndefinedTable(error)) {
      return undefined;
    }
    throw error;
  }
};

// The release holding the session lock of `DB_INITIALIZATION_LOCK` (`withSessionLock`), if any.
const INITIALIZING_APPLICATION_NAME = `(SELECT a.application_name
  FROM pg_locks l
  JOIN pg_stat_activity a ON a.pid = l.pid
  CROSS JOIN (SELECT hashtext($1)::bigint AS key) k
  WHERE l.locktype = 'advisory' AND l.granted AND l.objsubid = 1
    AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
    AND l.classid = ((k.key >> 32) & 4294967295)::oid
    AND l.objid = (k.key & 4294967295)::oid
  LIMIT 1)`;

const readInitializingAndRecorded = async (client: Pick<ClientBase, 'query'>): Promise<{ initializing: ImageRelease | null, recorded: ImageRelease | null }> => {
  try {
    const { rows } = await client.query<{ initializing: string | null, recorded: string | null }>(
      `SELECT ${INITIALIZING_APPLICATION_NAME} AS initializing,
         (SELECT value FROM platform_metadata WHERE key = $2) AS recorded`,
      [DB_INITIALIZATION_LOCK, RELEASE_KEY],
    );
    const row = rows[0];
    return {
      initializing: row?.initializing ? releaseOf(row.initializing) : null,
      recorded: row?.recorded ? parseRecorded(row.recorded) : null,
    };
  } catch (error) {
    if (!isUndefinedTable(error)) {
      throw error;
    }
  }
  const { rows } = await client.query<{ initializing: string | null }>(`SELECT ${INITIALIZING_APPLICATION_NAME} AS initializing`, [DB_INITIALIZATION_LOCK]);
  return { initializing: rows[0]?.initializing ? releaseOf(rows[0].initializing) : null, recorded: null };
};

/**
 * Refuses a connection of a release older than the one recorded, or than the one initializing the
 * database, which records itself only once its migrations are done.
 */
export const assertNotFenced = async (client: Pick<ClientBase, 'query'>, release: ImageRelease): Promise<void> => {
  const { initializing, recorded } = await readInitializingAndRecorded(client);
  for (const newer of [initializing, recorded]) {
    if (newer && newer.committedAt > release.committedAt) {
      throw new ReleaseFencedError(release, newer);
    }
  }
};

export interface ClaimedDatabase {
  terminated: number,
  /** Older connections of roles the claiming one is no member of, which PostgreSQL does not let it terminate. */
  unreachable: number,
}

/**
 * Terminates the connections of every older release, rolling back their transactions in flight, and
 * with `record`, records `release` as the database's. Throws `ReleaseFencedError` when a newer release
 * is recorded. On a database no release has migrated yet, there is nothing to record, but still
 * connections to end.
 */
export const claimDatabase = async (pool: Pool, release: ImageRelease, { record }: { record: boolean }): Promise<ClaimedDatabase> => {
  const recorded = await readRecordedRelease(pool);
  if (recorded && recorded.committedAt > release.committedAt) {
    throw new ReleaseFencedError(release, recorded);
  }
  if (record && (recorded === null || (recorded !== undefined && recorded.version !== release.version))) {
    await pool.query(
      `INSERT INTO platform_metadata (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [RELEASE_KEY, JSON.stringify({ version: release.version, committedAt: release.committedAt })],
    );
  }
  // The CASEs keep the cast off other applications' names and the termination off other roles'
  // connections, since AND sets no evaluation order and terminating those is an error, not a no-op.
  const { rows } = await pool.query<ClaimedDatabase>(
    `WITH older AS (
       SELECT pid, pg_has_role(usesysid, 'MEMBER') AS reachable
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND pid <> pg_backend_pid()
         AND CASE WHEN application_name ~ $1 THEN split_part(application_name, ':', 2)::bigint < $2 ELSE false END
     )
     SELECT count(*) FILTER (WHERE CASE WHEN reachable THEN pg_terminate_backend(pid) ELSE false END)::int AS terminated,
       count(*) FILTER (WHERE NOT reachable)::int AS unreachable
     FROM older`,
    [APPLICATION_NAME_PATTERN.source, release.committedAt],
  );
  return { terminated: rows[0]?.terminated ?? 0, unreachable: rows[0]?.unreachable ?? 0 };
};
