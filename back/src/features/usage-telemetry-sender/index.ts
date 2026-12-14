import { AggregationTemporalityPreference, OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { ATTR_SERVICE_INSTANCE_ID } from '@opentelemetry/semantic-conventions/incubating';
import { config } from '../../config';
import { workerStaleAfterSeconds } from '../../worker-heartbeat';
import { dbEngine } from '../../engines/db';
import { registerEngine } from '../../engines/engines-manager';
import { createPostgresUsageStorage, DAILY_SERIES, isUsageTelemetryEnabled } from '../../services/usage-telemetry';
import { SENDER_TICK_INTERVAL_MS, usageExportIntervalMs } from '../../services/usage-telemetry/usage-schedule';
import { createLogger } from '../../utils/logger';
import { ensureInstanceIdentity } from '../../utils/platform-identity';
import { platformVersion } from '../../utils/platform-version';
import { isEnterpriseEdition } from '../edition';
import { probeTelemetryEndpoint } from './telemetry-probe';
import { normalizeTelemetryTags } from './telemetry-tags';
import { buildResourceMetrics, sendMetrics } from './usage-export';
import { readInventory } from './usage-inventory';
import { readLabelledInventory } from './usage-labelled-gauges';
import { runExportTick, seriesReader } from './usage-sender';

/**
 * The one sender of the anonymous usage telemetry
 * (https://filigran.io/docs/opencrq/administer/telemetry/), imported only by the entry points of
 * the processes that run jobs, like the job scheduler: the `http` process counts and never sends.
 * A lease keeps an install to one export per interval whatever the number of senders. A timer, not
 * a job: jobs belong to a tenant, and telemetry covers the platform.
 *
 * It is fully separate from the operator-observability pipeline in `tracing.ts`, and sends aggregate
 * cross-tenant figures only: no names, no content, no per-tenant or per-user breakdown.
 */
const SENDER_KEY = 'usage-telemetry-sender';
const { logTrace, logFromError } = createLogger({ feature: SENDER_KEY });

// Product slug is `ocrq`, like the oaev and one collectors.
const PRODUCTION_ENDPOINT = 'https://telemetry.ocrq.filigran.io/v1/metrics';
const STAGING_ENDPOINT = 'https://telemetry.ocrq.staging.filigran.io/v1/metrics';

const tick = async (): Promise<void> => {
  const { usage } = config().telemetry ?? {};
  // Only an explicit NODE_ENV=production targets the production collector: anything else
  // (development, test, unset ad-hoc runs) goes to staging so non-production data can never pollute the fleet analytics.
  const endpoint = process.env.NODE_ENV === 'production' ? PRODUCTION_ENDPOINT : STAGING_ENDPOINT;
  const storage = createPostgresUsageStorage(dbEngine.db);

  const result = await runExportTick({
    storage,
    intervalMs: usageExportIntervalMs(config().inDev),
    probe: () => probeTelemetryEndpoint(endpoint),
    readInventory: async () => {
      const onError = (error: unknown, gauge: string) => logFromError(error, 'Telemetry count failed, leaving it out of the export', { gauge });
      return [
        ...await readInventory(dbEngine.db, onError, { workerStaleAfterSeconds: workerStaleAfterSeconds() }),
        ...await readLabelledInventory(dbEngine.db, onError),
      ];
    },
    readSeries: seriesReader(storage, dbEngine.db),
    catalogue: DAILY_SERIES,
    now: () => new Date(),
    onBookkeepingError: (error) => logFromError(error, 'Usage telemetry bookkeeping failed'),
    onSeriesError: (error, series) => logFromError(error, 'Telemetry series failed, leaving it out of the export', { series }),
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
          // This process's own edition: XTM One's grant reaches it only from the process manager
          // that runs it beside the `http` process, so a `worker` started on its own counts only an
          // installed Filigran license, which every process reads itself.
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
        timer = setInterval(run, SENDER_TICK_INTERVAL_MS);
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
