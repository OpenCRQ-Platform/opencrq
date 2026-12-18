import type { AssetCriticality, ExpectationType } from '@app/module/client';
import type { FindingTableRow, FindingTableSource } from '../findings-home/findings-table-utils';
import { toFindingTableRow } from '../findings-home/findings-table-utils';

export interface UniqueTechniqueFindingAssetSource extends FindingTableSource {
  assetCriticality: AssetCriticality,
  assetPlatforms: Array<string>,
}

export type MeasuredVerdict = 'held' | 'got_through';

/** What the finding's test got on its asset for each attack, none for one it never heard back on. */
export type AttackResults = Record<ExpectationType, MeasuredVerdict | null>;

export interface UniqueTechniqueFindingAssetRow extends FindingTableRow {
  assetCriticality: AssetCriticality,
  assetPlatforms: Array<string>,
  /** Undefined while they load. */
  results: AttackResults | undefined,
}

export const toUniqueTechniqueFindingAssetRow = (
  finding: UniqueTechniqueFindingAssetSource,
  results: AttackResults | undefined,
  now: Date = new Date(),
): UniqueTechniqueFindingAssetRow => ({
  ...toFindingTableRow(finding, now),
  assetCriticality: finding.assetCriticality,
  assetPlatforms: finding.assetPlatforms,
  results,
});
