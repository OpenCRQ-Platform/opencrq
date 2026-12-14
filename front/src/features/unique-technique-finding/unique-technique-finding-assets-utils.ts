import type { AssetCriticality, DeclaredCriticality } from '@app/module/client';
import type { FindingTableRow, FindingTableSource } from '../findings-home/findings-table-utils';
import { toFindingTableRow } from '../findings-home/findings-table-utils';

export interface UniqueTechniqueFindingAssetSource extends FindingTableSource {
  supportingAssetId: string,
  assetCriticality: AssetCriticality,
  assetDerivedCriticality: DeclaredCriticality | null,
  assetPlatforms: Array<string>,
}

export interface UniqueTechniqueFindingAssetRow extends FindingTableRow {
  supportingAssetId: string,
  assetCriticality: AssetCriticality,
  assetDerivedCriticality: DeclaredCriticality | null,
  assetPlatforms: Array<string>,
}

export const toUniqueTechniqueFindingAssetRow = (
  finding: UniqueTechniqueFindingAssetSource,
  now: Date = new Date(),
): UniqueTechniqueFindingAssetRow => ({
  ...toFindingTableRow(finding, now),
  supportingAssetId: finding.supportingAssetId,
  assetCriticality: finding.assetCriticality,
  assetDerivedCriticality: finding.assetDerivedCriticality,
  assetPlatforms: finding.assetPlatforms,
});
