import type { CheckVerdict, MisconfigurationKind, OpenaevCheckName } from '@app/module';
import { TLS_PQC_CHECK_KINDS } from '@app/module';
import { uuidv7 } from 'uuidv7';
import type { TestServices } from '../setup/test-context';

/** One run of a check on one asset, as a test states it: its verdict on the measured layer and the defects it reported. */
export interface CheckRunInput {
  supportingAssetId: string,
  openaevAssetId: string,
  checkName: OpenaevCheckName,
  injectId: string,
  simulationId: string | null,
  openaevScenarioId: string | null,
  verdict: CheckVerdict,
  checkedAt: Date,
  /** The defects it reported; a failed run reports at least the key exchange the layer counts. */
  misconfigurationKinds?: ReadonlyArray<MisconfigurationKind>,
  port?: number,
}

/**
 * Writes each run as the sync writes it for the checks it names: the key exchange the layer counts,
 * failed on a failed run and passed otherwise, and each defect it reports, failed. A skipped run writes
 * nothing, as a run that did not test the asset.
 */
export const recordCheckRuns = async (
  services: ReturnType<TestServices['withOrigin']>,
  input: { connectorId: string, verdicts: ReadonlyArray<CheckRunInput> },
): Promise<void> => {
  const rows = input.verdicts.filter((run) => run.verdict !== 'skipped').flatMap((run) => {
    const port = run.port ?? 443;
    const failed = new Set<MisconfigurationKind>((run.misconfigurationKinds ?? []).filter((kind) => kind !== 'no_hybrid_key_exchange'));
    if (run.verdict === 'failed') {
      failed.add('no_hybrid_key_exchange');
    }
    return TLS_PQC_CHECK_KINDS.filter((kind) => kind === 'no_hybrid_key_exchange' || failed.has(kind)).map((kind) => ({
      id: uuidv7(),
      supportingAssetId: run.supportingAssetId,
      cveId: null,
      mitreTechniqueId: null,
      expectationType: null,
      misconfigurationCheck: run.checkName,
      misconfigurationKind: kind,
      misconfigurationPort: port,
      isExposed: failed.has(kind),
      securityPlatformType: null,
      evaluatedAt: run.checkedAt,
      sourceScenarioId: null,
      sourceScenarioName: null,
      sourceSimulationId: run.simulationId,
      sourceInjectId: run.injectId,
      openaevScenarioId: run.openaevScenarioId,
      connectorId: input.connectorId,
      sourceFindingId: `${run.openaevAssetId}:${run.checkName}:${kind}:${port}`,
      externalReference: null,
      scope: `${run.checkName}:${run.openaevAssetId}:${port}`,
      reason: failed.has(kind) ? `host:${port}: ${kind}` : null,
    }));
  });
  if (rows.length > 0) {
    await services.supportingAssets.bulkUpsertEvidence(rows);
  }
};
