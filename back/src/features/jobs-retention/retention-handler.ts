import type { JobHandler } from '@app/module';
import { allServiceDefinitions, createServices, isRetentionShorterThanScreens } from '@app/module';
import { config } from '../../config';
import { JOB_RUN_RETENTION_DAYS } from '../../config-schema';
import { dbEngine } from '../../engines/db';
import { createLogger } from '../../utils/logger';

const { logTrace, logWarn } = createLogger({ feature: 'jobs-retention' });

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Clocked, not table-driven: it purges job runs, CRQ runs and the calls pushed sources made by age,
 * the findings no source observes any more and the CVEs that left the tenant's scope, so it runs
 * unobserved.
 */
export const jobsRetentionHandler: JobHandler = async (ctx) => {
  if (ctx.signal.aborted) {
    return;
  }

  const jobsConfig = config().jobs;
  const runRetentionDays = jobsConfig?.run_retention_days ?? JOB_RUN_RETENTION_DAYS;
  const now = Date.now();

  const services = createServices([...allServiceDefinitions], dbEngine.db)
    .withOrigin({ type: 'job', tenantId: ctx.tenantId, jobKind: ctx.kind, interactive: ctx.interactive });

  const purged = await services.jobs.purgeExpiredRuns(ctx.tenantId, {
    runOlderThan: new Date(now - runRetentionDays * DAY_MS),
  });

  logTrace('Job runs purged', { tenantId: ctx.tenantId, ...purged });

  if (ctx.signal.aborted) {
    return;
  }
  const crqRuns = await services.crqIndicators.purgeExpiredRuns(new Date(now));
  logTrace('CRQ runs purged', { tenantId: ctx.tenantId, ...crqRuns });

  if (ctx.signal.aborted) {
    return;
  }
  const activityPurged = await services.findingSources.purgeExpiredActivity(new Date(now), ctx.signal);
  logTrace('Pushed source activity purged', { tenantId: ctx.tenantId, activityPurged });

  if (ctx.signal.aborted) {
    return;
  }
  const { findingRetentionDays } = await services.crqIndicatorSettings.getCrqIndicatorSettings();
  if (findingRetentionDays === null) {
    logTrace('Finding purge turned off', { tenantId: ctx.tenantId });
  } else {
    if (isRetentionShorterThanScreens(findingRetentionDays)) {
      logWarn('Findings are purged sooner than the screens look back: the remediation pace, the activity of findings, the monthly tests and the posture history lose the oldest ones', {
        tenantId: ctx.tenantId,
        findingRetentionDays,
      });
    }
    // Before the CVEs: a CVE whose last finding goes here can leave in the same run.
    const findingsPurged = await services.supportingAssets.purgeUnobservedFindings({
      silentSince: new Date(now - findingRetentionDays * DAY_MS),
      signal: ctx.signal,
    });
    logTrace('Unobserved findings purged', { tenantId: ctx.tenantId, findingRetentionDays, ...findingsPurged });
  }

  if (ctx.signal.aborted) {
    return;
  }
  const cvesPurged = await services.cve.purgeOutOfScope(ctx.signal);
  logTrace('CVEs out of scope purged', { tenantId: ctx.tenantId, cvesPurged });
};
