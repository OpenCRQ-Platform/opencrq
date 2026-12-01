import { AggregationTemporalityPreference, OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { ATTR_SERVICE_INSTANCE_ID } from '@opentelemetry/semantic-conventions/incubating';
import { config } from '../../config';
import { dbEngine } from '../../engines/db';
import { registerEngine } from '../../engines/engines-manager';
import { createPostgresUsageStorage, DAILY_SERIES, isUsageTelemetryEnabled } from '../../services/usage-telemetry';
import { createLogger } from '../../utils/logger';
import { ensureInstanceIdentity } from '../../utils/platform-identity';
import { platformVersion } from '../../utils/platform-version';
import { isEnterpriseEdition } from '../edition';
import { probeTelemetryEndpoint } from './telemetry-probe';
import { normalizeTelemetryTags } from './telemetry-tags';
import { buildResourceMetrics, sendMetrics } from './usage-export';
import { readInventory } from './usage-inventory';
import { runExportTick, seriesReader } from './usage-sender';

/**
 * The one sender of the anonymous usage telemetry (docs/deployment/usage-telemetry.md), imported only
 * by the entry points of the processes that run jobs, like the job scheduler: the `http` process
 * counts and never sends. A lease keeps an install to one export per interval whatever the number of
 * senders. A timer, not a job: jobs belong to a tenant, and telemetry covers the platform.
 *
 * It is fully separate from the operator-observability pipeline in `tracing.ts`, and sends aggregate
 * cross-tenant figures only: no names, no content, no per-tenant or per-user breakdown.
 */
const SENDER_KEY = 'usage-telemetry-sender';
const { logTrace, logFromError } = createLogger({ feature: SENDER_KEY });

// Product slug is `ocrq`, like the oaev and one collectors.
const PRODUCTION_ENDPOINT = 'https://telemetry.ocrq.filigran.io/v1/metrics';
const STAGING_ENDPOINT = 'https://telemetry.ocrq.staging.filigran.io/v1/metrics';

const HOUR_MS = 60 * 60 * 1000;
// The dev window is deliberately NOT tighter than hours: the staging collector persists one object per
// export per instance, and a minutes-long dev cadence floods it when many long-lived dev/CI instances export at once.
const PROD_EXPORT_INTERVAL_MS = 6 * HOUR_MS;
const DEV_EXPORT_INTERVAL_MS = 3 * HOUR_MS;

/**
 * Far shorter than the lease, so that the first tick after it expires goes on and a worker restarted
 * more often than the interval still sends. The first tick comes one period after the start, not at
 * it: the edition reaches a worker from the process that registers with XTM One, and an export
 * before that would report Community Edition.
 */
const TICK_INTERVAL_MS = 5 * 60 * 1000;

const tick = async (): Promise<void> => {
  const { usage } = config().telemetry ?? {};
  // Only an explicit NODE_ENV=production targets the production collector: anything else
  // (development, test, unset ad-hoc runs) goes to staging so non-production data can never pollute the fleet analytics.
  const endpoint = process.env.NODE_ENV === 'production' ? PRODUCTION_ENDPOINT : STAGING_ENDPOINT;
  const storage = createPostgresUsageStorage(dbEngine.db);

  const result = await runExportTick({
    storage,
    intervalMs: config().inDev ? DEV_EXPORT_INTERVAL_MS : PROD_EXPORT_INTERVAL_MS,
    probe: () => probeTelemetryEndpoint(endpoint),
    readInventory: () => readInventory(dbEngine.db, (error, gauge) => logFromError(error, 'Telemetry count failed, leaving it out of the export', { gauge })),
    readSeries: seriesReader(storage, dbEngine.db),
    catalogue: DAILY_SERIES,
    now: () => new Date(),
    onBookkeepingError: (error) => logFromError(error, 'Usage telemetry bookkeeping failed'),
    send: async (inventory, series) => {
      const { instanceId, instanceCreation } = await ensureInstanceIdentity(dbEngine.db);
      const attributes: Record<string, string> = {
        [ATTR_SERVICE_NAME]: 'opencrq-telemetry',
        [ATTR_SERVICE_VERSION]: platformVersion(),
        [ATTR_SERVICE_INSTANCE_ID]: instanceId,
        'service.instance.creation': instanceCreation,
      };
      const tags = normalizeTelemetryTags(usage?.tags);
      if (tags.length > 0) {
        // Shared Filigran contract: ONE comma-separated resource attribute, landed
        // as a `tags` column on every metric row by the analytics warehouse.
        attributes['filigran.telemetry.tags'] = tags.join(',');
      }
      const exporter = new OTLPMetricExporter({ url: endpoint, temporalityPreference: AggregationTemporalityPreference.DELTA });
      try {
        return await sendMetrics(exporter, buildResourceMetrics({
          resource: resourceFromAttributes(attributes),
          isEnterpriseEdition: isEnterpriseEdition(),
          inventory,
          series,
        }));
      } finally {
        await exporter.shutdown();
      }
    },
  });

  if (result !== 'not-leader') {
    // One line per export, without its content.
    logTrace('Anonymous usage telemetry export attempted', { endpoint, outcome: result });
  }
};

registerEngine({
  key: SENDER_KEY,
  start: () => {
    if (!isUsageTelemetryEnabled()) {
      logTrace('Anonymous usage telemetry is disabled by TELEMETRY__USAGE__ENABLED=false, nothing is counted or sent');
      return {};
    }

    let timer: NodeJS.Timeout | undefined;
    let running = false;
    const run = () => {
      if (running) {
        return;
      }
      running = true;
      tick()
        .catch((error) => logFromError(error, 'Anonymous usage telemetry export failed'))
        .finally(() => {
          running = false;
        });
    };

    return {
      onEnginesStarted: () => {
        timer = setInterval(run, TICK_INTERVAL_MS);
        timer.unref();
      },
      stop: () => {
        if (timer) {
          clearInterval(timer);
          timer = undefined;
        }
      },
    };
  },
});
