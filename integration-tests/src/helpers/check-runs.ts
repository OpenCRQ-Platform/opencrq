import type { CheckVerdict, MisconfigurationKind, OpenaevCheckName } from '@app/module';
import { TLS_PQC_CHECK_KINDS } from '@app/module';
import type { TestServices } from '../setup/test-context';
import { fileObservations, tlsPqcMessage } from './finding-messages';

/** The page a check run's observations link to, built from its inject as a test states it. */
export const checkRunLink = (injectId: string): string => `https://openaev.test/injects/${injectId}`;

/** One run of a check on one asset, as a test states it: its verdict on the measured layer and the defects it reported. */
export interface CheckRunInput {
  supportingAssetId: string,
  openaevAssetId: string,
  checkName: OpenaevCheckName,
  injectId: string,
  simulationId: string | null,
  verdict: CheckVerdict,
  checkedAt: Date,
  /** The defects it reported; a failed run reports at least the key exchange the layer counts. */
  misconfigurationKinds?: ReadonlyArray<MisconfigurationKind>,
  port?: number,
}

/**
 * Sends each run as the sync sends it for the checks it names: the key exchange the layer counts,
 * failed on a failed run and passed otherwise, and each defect it reports, failed. A skipped run sends
 * nothing, as a run that did not test the asset. One call per run, oldest first, as the sync does:
 * two runs of a check in one call are two messages for one id, and only the later would stand. Each
 * run is also recorded in `openaev_check_runs`, which sets a scan raised by its inject apart from patching.
 */
export const recordCheckRuns = async (
  services: ReturnType<TestServices['withOrigin']>,
  input: { connectorId: string, verdicts: ReadonlyArray<CheckRunInput> },
): Promise<void> => {
  const runs = input.verdicts.filter((run) => run.verdict !== 'skipped').toSorted((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime());
  for (const run of runs) {
    const port = run.port ?? 443;
    const failed = new Set<MisconfigurationKind>((run.misconfigurationKinds ?? []).filter((kind) => kind !== 'no_hybrid_key_exchange'));
    if (run.verdict === 'failed') {
      failed.add('no_hybrid_key_exchange');
    }
    await fileObservations(services, input.connectorId, TLS_PQC_CHECK_KINDS.filter((kind) => kind === 'no_hybrid_key_exchange' || failed.has(kind)).map((kind) => tlsPqcMessage({
      id: `${run.openaevAssetId}:${run.checkName}:${kind}:${port}`,
      assetId: run.supportingAssetId,
      observedAt: run.checkedAt,
      scope: `${run.checkName}:${run.openaevAssetId}:${port}`,
      evidence: failed.has(kind) ? `host:${port}: ${kind}` : null,
      provenance: { link: checkRunLink(run.injectId) },
      kind,
      port,
      failed: failed.has(kind),
    })));
  }
  await services.openaevConnector.recordCheckRuns({
    connectorId: input.connectorId,
    runs: runs.map((run) => ({ supportingAssetId: run.supportingAssetId, injectId: run.injectId, simulationId: run.simulationId })),
  });
};
