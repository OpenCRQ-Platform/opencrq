import type { JobContext, JobHandler } from '@app/module';
import { allServiceDefinitions, createServices, isRetentionShorterThanScreens } from '@app/module';
import { config } from '../../config';
import { JOB_RUN_RETENTION_DAYS } from '../../config-schema';
import { dbEngine } from '../../engines/db';
import { createLogger } from '../../utils/logger';

const { logErrorFromError, logTrace, logWarn } = createLogger({ feature: 'jobs-retention' });

const DAY_MS = 24 * 60 * 60 * 1000;

const servicesOf = (ctx: JobContext) => createServices([...allServiceDefinitions], dbEngine.db)
  .withOrigin({ type: 'job', tenantId: ctx.tenantId, jobKind: ctx.kind, interactive: ctx.interactive });

type Services = ReturnType<typeof servicesOf>;

/**
 * Before the CVEs: a CVE whose last finding goes here can leave in the same run. A failure is handed
 * back rather than thrown, so the CVE purge still runs.
 */
const purgeFindings = async (services: Services, tenantId: string, signal: AbortSignal): Promise<{ error: unknown } | null> => {
  try {
    const silentSince = async (): Promise<Date | null> => {
      const { findingRetentionDays } = await services.crqIndicatorSettings.getCrqIndicatorSettings();
      return findingRetentionDays === null ? null : new Date(Date.now() - findingRetentionDays * DAY_MS);
    };
    const { findingRetentionDays } = await services.crqIndicatorSettings.getCrqIndicatorSettings();
    if (findingRetentionDays !== null && isRetentionShorterThanScreens(findingRetentionDays)) {
      logWarn('Findings are purged sooner than the screens look back: the remediation pace, the activity of findings, the monthly tests and the posture history lose the oldest ones', {
        tenantId,
        findingRetentionDays,
      });
    }
    const findingsPurged = await services.supportingAssets.purgeUnobservedFindings({ silentSince, signal });
    logTrace(findingsPurged.turnedOff ? 'Finding purge turned off' : 'Unobserved findings purged', { tenantId, ...findingsPurged });
    return null;
  } catch (error) {
    logErrorFromError(error, 'Unobserved findings purge failed', { tenantId });
    return { error };
  }
};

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

  const services = servicesOf(ctx);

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
  const purgeFailure = await purgeFindings(services, ctx.tenantId, ctx.signal);

  if (!ctx.signal.aborted) {
    const cvesPurged = await services.cve.purgeOutOfScope(ctx.signal);
    logTrace('CVEs out of scope purged', { tenantId: ctx.tenantId, cvesPurged });
  }
  if (purgeFailure !== null) {
    throw purgeFailure.error;
  }
};
