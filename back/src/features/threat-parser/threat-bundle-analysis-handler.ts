import type { JobHandler } from '@app/module';
import { allServiceDefinitions, createServices } from '@app/module';
import type { ThreatBundlePayload } from './stored-bundle';
import { dbEngine } from '../../engines/db';
import { createLogger } from '../../utils/logger';
import { bundleMarkingRefs, bundleOrigin, bundleSourceKind, fileReaderOrigin, readStoredBundle } from './stored-bundle';

const { logTrace } = createLogger({ feature: 'threats' });

/**
 * Downloads a previously-uploaded STIX bundle from RustFS, parses it, and upserts one
 * `threat_analyses` row (+ child collections) per threat found. The job's own
 * status (`succeeded`/`failed`/`dlq`) is the sole tracking mechanism: nothing is persisted on
 * the `threats` side beyond the analyses themselves.
 */
export const threatBundleAnalysisHandler: JobHandler<ThreatBundlePayload> = async (ctx) => {
  if (ctx.signal.aborted) {
    return;
  }

  logTrace('Downloading STIX bundle from RustFS', { jobId: ctx.jobId, storedFileId: ctx.payload.storedFileId });
  const parsed = await readStoredBundle(ctx.payload, ctx.tenantId);

  const allServices = createServices([...allServiceDefinitions], dbEngine.db);
  const services = allServices.withOrigin(bundleOrigin(ctx.payload, ctx.tenantId));
  // Recorded before the threats exist, so no reader can fetch the file while they are being created.
  await allServices.withOrigin(fileReaderOrigin(ctx.payload, ctx.tenantId)).fileStorage.setFileMarkings(ctx.payload.storedFileId, bundleMarkingRefs(parsed));
  const moved: Array<string> = [];
  const harvestLabelMoved: Array<string> = [];
  let result;
  try {
    result = await services.threatAnalyses.ingestBundle(parsed, ctx.tenantId, bundleSourceKind(ctx.payload), {
      onProbabilitiesChanged: (stixId) => moved.push(stixId),
      onHarvestLabelMoved: (stixId) => harvestLabelMoved.push(stixId),
    });
  } finally {
    // The mirror holds campaigns under these threats, which read their percentages, and the threats
    // these campaigns are attributed to, which read their harvest label. Marked even when the
    // ingestion failed midway: a retry finds the ones already rescored unchanged and names none.
    await services.openctiConnector.markAttributedChildren(ctx.tenantId, moved);
    await services.openctiConnector.markThreatsPending(ctx.tenantId, harvestLabelMoved);
  }
  logTrace('STIX bundle analysis complete', { jobId: ctx.jobId, created: result.created, updated: result.updated, unchanged: result.unchanged });
};
