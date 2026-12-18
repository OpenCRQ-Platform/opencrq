import { t } from '@lingui/core/macro';
import type { ExpectationType, MisconfigurationKind } from '@app/module/client';
import { getExpectationTypeLabel } from '../../utils';
import { checkDisplayName } from '../finding-detail/misconfiguration-vocabulary';
import { assetNameDisplay } from '../../utils/asset-name-utils';
import { EMPTY_VALUE } from '../../utils/empty-value';

interface FindingTitleSource {
  cveId: string | null,
  mitreTechniqueExternalId: string | null,
  expectationType: ExpectationType | null,
  misconfigurationKind?: MisconfigurationKind | null,
  misconfigurationDetail?: string | null,
  /** A compliance check's definition name: it carries no kind. */
  checkTitle?: string | null,
  sourceScenarioName: string | null,
  assetName?: string | null,
  assetDerivedName?: string | null,
}

/** A finding is a pair, so its title names both halves whenever the asset half is known. */
export const getFindingTitle = (finding: FindingTitleSource): string => {
  const asset = assetNameDisplay({ name: finding.assetName ?? null, derivedName: finding.assetDerivedName ?? null });
  if (finding.cveId) {
    const cveId = finding.cveId;
    if (asset.kind === 'unnamed') {
      return cveId;
    }
    const assetName = asset.text;
    return t`${cveId} on ${assetName}`;
  }

  if (finding.misconfigurationKind || finding.checkTitle) {
    const misconfiguration = checkDisplayName({ checkTitle: finding.checkTitle ?? null, kind: finding.misconfigurationKind ?? null, detail: finding.misconfigurationDetail ?? null });
    if (asset.kind === 'unnamed') {
      return misconfiguration;
    }
    const assetName = asset.text;
    return t`${misconfiguration} on ${assetName}`;
  }

  if (finding.mitreTechniqueExternalId && finding.expectationType && finding.sourceScenarioName) {
    const expectationType = getExpectationTypeLabel(finding.expectationType);
    const techniqueId = finding.mitreTechniqueExternalId;
    const scenarioName = finding.sourceScenarioName;
    return t`${expectationType} of ${techniqueId} on ${scenarioName}`;
  }

  return finding.mitreTechniqueExternalId ?? EMPTY_VALUE;
};
