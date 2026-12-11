import { createServices, platformGroupsService, reconcilePlatformSeedUsers, runMigration, runPlatformSeed, schema, seed, tenantsService } from '@app/module';
import { fromError, newError, withSessionLock } from '@app/utils';
import type { Logger as StatementObserver } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { ClientBase } from 'pg';
import { Pool } from 'pg';
import type { PreservedMetadata, SeedSkipReason } from './db-reset';
import type { DatabaseStatistics } from './db-table-metrics';
import { config } from '../../config';
import { seedDefaultThreatsLoad } from '../../features/default-threats/default-threats-dataset';
import { sleep } from '../../utils';
import { createLogger } from '../../utils/logger';
import { reconnectFailureLevel } from '../../utils/reconnect-failure';
import { buildPgConnectionConfig, buildPgControlConnectionConfig, onPoolClientConnect, processRelease } from '../../utils/pg-connection';
import { registerEngine } from '../engines-manager';
import { imageLacksCommitTime, imageVersion } from '../../utils/platform-version';
import { claimDatabase, DB_INITIALIZATION_LOCK, ReleaseFencedError } from '../../utils/release-fence';
import { probeConnection } from './db-connection-probe';
import { computePoolName, instrumentPoolAcquisition, recordReconnectionAttempt, registerDbPoolMetrics } from './db-metrics';
import { readDatabaseStatistics, registerDbTableMetrics } from './db-table-metrics';
import { findSeedSkipReason, resetDatabaseIfVersionChanged, restorePreservedMetadata, storeCurrentVersion, storeSeededBoot } from './db-reset';
import { ensureDefaultPlatformRolesAndGroups } from './default-platform-roles-and-groups';
import { poolReleasingFailedBegin } from './failed-begin-release';
import { ensureInitialTenant } from './initial-tenant';
import { xtmOneSeedDirectoryFromConfig } from './xtm-one-seed-accounts';

const DB_ENGINE_KEY = 'db';
const logger = createLogger({ engine: DB_ENGINE_KEY });
const { logTrace, logWarn, logWarnFromError, logError, logFromError, logErrorFromError, logFromFatalError } = logger;

const reconnecting = new Set<Pool>();
let stopping = false;

const onConnect = (client: ClientBase) => onPoolClientConnect(client, logger);

const postgresConfig = { ...buildPgConnectionConfig(), onConnect };

const pool = new Pool(postgresConfig);
const SHARED_POOL_NAME = computePoolName(pool);
registerDbPoolMetrics(pool, SHARED_POOL_NAME);
instrumentPoolAcquisition(pool, SHARED_POOL_NAME);

/*
 * The statements that decide whether a run still owns its job never queue behind the run's own
 * reads: a lease renewal that cannot get a client within `connectionTimeoutMillis` reads as a lost
 * lease, and three of those in a row send a healthy job to the dead-letter queue. Unobserved by
 * design, so the bookkeeping of an observed run stays out of its read set.
 */
const controlPool = new Pool({ ...buildPgControlConnectionConfig(), onConnect });
const CONTROL_POOL_NAME = `${computePoolName(controlPool)}#control`;
registerDbPoolMetrics(controlPool, CONTROL_POOL_NAME);
instrumentPoolAcquisition(controlPool, CONTROL_POOL_NAME);

let statementObserver: StatementObserver | null = null;
let tableMetricsRegistered = false;

const drizzleDB = drizzle(poolReleasingFailedBegin(pool), { schema, logger: { logQuery: (query, params) => statementObserver?.logQuery(query, params) } });
const controlDB = drizzle(poolReleasingFailedBegin(controlPool), { schema });

const waitForDatabase = async (maxRetries = 30, delayMs = 1_000) => {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await probeConnection(pool);
    } catch (e) {
      // A newer release's database stays newer: retrying would only delay the exit.
      if (e instanceof ReleaseFencedError) {
        throw e;
      }
      lastErr = e;
      logTrace(`Database not ready (attempt ${attempt}/${maxRetries}). Retrying in ${delayMs}ms...`);
      await sleep(delayMs);
    }
  }
  throw fromError(lastErr, `Database not ready after ${maxRetries} attempts`);
};

const fenceOlderReleases = async ({ record }: { record: boolean }) => {
  if (processRelease === undefined) {
    return;
  }
  try {
    const claimed = await claimDatabase(pool, processRelease, { record });
    if (claimed.terminated > 0) {
      logWarn('Terminated the database connections of older releases', { terminated: claimed.terminated, release: processRelease.version });
    }
    if (claimed.unreachable > 0) {
      logError('Older releases are connected under another database role, which this one cannot terminate', {
        unreachable: claimed.unreachable, release: processRelease.version,
      });
    }
  } catch (error) {
    logFromFatalError(error, 'Could not take over the database from older releases');
  }
};

const startDbEngine = async () => {
  stopping = false;
  logTrace('Starting database initialization...');
  const serverVersion = await waitForDatabase();
  logTrace('Database is ready.', { postgres: serverVersion ?? 'unknown' });

  if (imageLacksCommitTime()) {
    logWarn('This image carries APP_VERSION without a readable APP_COMMIT_TIME: it neither fences older releases out of the database nor is fenced out by a newer one', {
      version: imageVersion(),
    });
  }

  logTrace('Acquiring database initialization lock...');
  await withSessionLock(pool, DB_INITIALIZATION_LOCK, async () => {
    logTrace('Acquired database initialization lock.');

    // Before the reset, which a transaction of an older release would block, and before the
    // migrations, which it would run against. Recorded only once they are done: a failed migration
    // rolls back, and the older release can then come back once this lock is released.
    await fenceOlderReleases({ record: false });

    const resetEnabled = Boolean(config().platform?.reset_on_version_change);

    let preservedMetadata: PreservedMetadata = [];
    try {
      const { preserved } = await resetDatabaseIfVersionChanged(pool, resetEnabled, logger);
      preservedMetadata = preserved;
    } catch (error) {
      logFromFatalError(error, 'Database reset failed');
    }

    try {
      logTrace('Applying migrations.');
      await runMigration(drizzleDB);
      logTrace('All migrations have been successfully applied.');
    } catch (error) {
      logFromFatalError(error, 'Migration failed');
    }
    await fenceOlderReleases({ record: true });

    // Restore deployment-level metadata (the instance id) wiped
    // by the reset, now that migrations have recreated the table. Runs before
    // seeding so the whole boot sequence observes the restored values.
    if (preservedMetadata.length > 0) {
      await restorePreservedMetadata(pool, preservedMetadata, logger);
    }

    let skipReason: SeedSkipReason | null = null;
    try {
      // Seed data only changes with the app version, or with the code between two starts of the
      // process manager, and both markers are stored after a complete initialization only. When
      // one matches, a reseed converges nothing and its upserts would lock rows under the jobs a
      // sibling process has already started.
      skipReason = await findSeedSkipReason(pool);
      if (skipReason === 'version') {
        logTrace('Database already seeded for this app version, skipping seeding.', { version: imageVersion() });
      } else if (skipReason === 'boot') {
        logTrace('Database already seeded by another process during this boot, skipping seeding.', { bootId: process.env.BOOT_ID });
      } else {
        logTrace('Seeding database...');
        await seed(drizzleDB);
        logTrace('Seeding completed.');
      }
    } catch (error) {
      logFromFatalError(error, 'Seeding failed');
    }

    const platformSeed = config().platform_seed;
    if (platformSeed?.enabled) {
      // A production build defines the constant `false`: there an XTM One account may be a person's.
      const development = typeof __DEVELOPMENT_BUILD__ !== 'undefined' && __DEVELOPMENT_BUILD__;
      const xtmOne = xtmOneSeedDirectoryFromConfig(config().xtm_one, platformSeed.xtm_one_admin, { resetPasswordOnReuse: development });
      logTrace('Running platform seed...');
      try {
        const largeEstate = platformSeed.large_estate;
        await runPlatformSeed(drizzleDB, {
          adminEmail: platformSeed.admin.email,
          adminPassword: platformSeed.admin.password,
          largeEstate: largeEstate.enabled
            ? { assets: largeEstate.assets, findings: largeEstate.findings, mappedAssets: largeEstate.mapped_assets }
            : null,
          hndlDemo: platformSeed.hndl_demo.enabled,
          xtmOneAccounts: xtmOne?.provision ?? null,
          // Loaded before the anchors are priced, else the first boot's sync moves the trend's last point (#3253).
          loadDefaultThreats: seedDefaultThreatsLoad,
        });
        logTrace('Platform seed completed.');
      } catch (error) {
        logFromError(error, 'Platform seed failed, booting without it');
      }
      // A sibling of this boot has already tied them, under this same lock.
      if (development && xtmOne && skipReason !== 'boot') {
        try {
          const rebound = await reconcilePlatformSeedUsers(drizzleDB, { adminPassword: platformSeed.admin.password, xtmOne });
          if (rebound > 0) {
            logTrace('Seeded users tied to the stack\'s XTM One.', { rebound });
          }
        } catch (error) {
          logFromError(error, 'Tying the seeded users to the stack\'s XTM One failed, booting without it');
        }
      }
    }

    // The platform seed skips on users only: a tenant created before it would sit beside the demo tenants.
    await ensureInitialTenant(
      createServices([tenantsService], drizzleDB).withOrigin({ type: 'system' }).tenants,
      config().initial_tenant,
      logger,
    );

    await ensureDefaultPlatformRolesAndGroups(
      createServices([platformGroupsService], drizzleDB).withOrigin({ type: 'system' }).platformGroups,
      logger,
    );

    await storeCurrentVersion(pool, logger);
    await storeSeededBoot(pool, logger);

    logTrace('Database initialization done.');
  }, (elapsedMs) => logTrace('Waiting for database initialization lock held by another worker...', { elapsedMs }));

  logTrace('Released database initialization lock.');

  const reconnect = async (target: Pool, name: string) => {
    if (reconnecting.has(target)) {
      return;
    }
    reconnecting.add(target);
    logTrace('Attempting to reconnect to the database...', { pool: name });

    let failures = 0;
    while (!stopping) {
      recordReconnectionAttempt(target, name);
      try {
        await probeConnection(target);

        logTrace('Database reconnection has been successfully established.', { pool: name });
        reconnecting.delete(target);
        return;
      } catch (e) {
        if (stopping) {
          break;
        }
        failures += 1;
        const log = reconnectFailureLevel(e, failures) === 'warn' ? logWarnFromError : logErrorFromError;
        log(e, 'Could not reconnect to the database. Retrying in 5 seconds...', { pool: name, failures });
        await sleep(5_000);
      }
    }
    reconnecting.delete(target);
  };

  /*
   * An idle client dying takes the whole process down without this: node-postgres raises `'error'`
   * on the Pool itself, and a Pool with no listener for it throws where nothing can catch it.
   */
  const watch = (target: Pool, name: string) => target.on('error', (e) => {
    if (stopping) {
      return;
    }
    logFromError(e, 'A database error occurred. The pool will attempt to reconnect.', { pool: name });
    reconnect(target, name);
  });
  watch(pool, SHARED_POOL_NAME);
  watch(controlPool, CONTROL_POOL_NAME);

  return {
    // Every other engine has stopped by now, so nothing new reaches these pools. A client still held keeps `end()` waiting.
    stop: async () => {
      // An ended pool can only fail a probe, and the loop would log that failure as an outage.
      stopping = true;
      await controlPool.end();
      await pool.end();
    },
    stopsLast: true,
  };
};

export const dbEngine = registerEngine({
  key: DB_ENGINE_KEY,
  start: startDbEngine,
  api: {
    db: drizzleDB,
    controlDb: controlDB,
    pool,
    checkConnection: () => reconnecting.size === 0,
    readTableStatistics: () => readDatabaseStatistics(pool),
  },
  registrationApi: {
    // Every statement the shared instance issues, transactions included, reaches the observer.
    observeStatements: (observer: StatementObserver): void => {
      if (statementObserver !== null) {
        throw newError('The shared database instance already has a statement observer');
      }
      statementObserver = observer;
    },
    // A second registration would add a second set of callbacks to the same instruments.
    registerTableMetrics: (lastReading: () => DatabaseStatistics | null): void => {
      if (tableMetricsRegistered) {
        throw newError('The database table metrics are already registered');
      }
      tableMetricsRegistered = true;
      registerDbTableMetrics(lastReading);
    },
  },
});
