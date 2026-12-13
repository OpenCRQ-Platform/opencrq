import type { EvidenceSourceOrigin } from './constants';
import { TESTED_MISCONFIGURATION_CHECK } from './constants';

/**
 * What the source walked, worded for a reader: the person who added the finding by hand, the asset
 * as the source names it, the scenario by its name, else the scope as the source stored it. A
 * `tls-pqc` scope names its OpenAEV asset and port, and the port is read apart.
 */
export const observationScope = (
  observation: { origin: EvidenceSourceOrigin, scope: string, createdByName: string | null, scopeAssetName: string | null },
  finding: { sourceScenarioId: string | null, sourceScenarioName: string | null },
): string | null => {
  if (observation.origin === 'manual') {
    return observation.createdByName;
  }
  if (observation.scopeAssetName !== null) {
    return observation.scopeAssetName;
  }
  if (observation.scope !== '' && observation.scope === finding.sourceScenarioId && finding.sourceScenarioName !== null) {
    return finding.sourceScenarioName;
  }
  if (observation.scope.startsWith(`${TESTED_MISCONFIGURATION_CHECK}:`)) {
    return observation.scope.split(':')[1] ?? null;
  }
  return observation.scope === '' ? null : observation.scope;
};
