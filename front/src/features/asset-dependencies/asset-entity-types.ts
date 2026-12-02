import type { SecurityNeedLevel } from '@app/module/client';
import type { DependencyGraphPayloadAsset, UpDownStrengthCounts } from './dependency-graph-utils';

export const PRIMARY_ASSET_TYPE = 'primary-asset';
export const SUPPORTING_ASSET_TYPE = 'supporting-asset';

/** A primary asset as every graph hands it to the registries. */
export interface PrimaryAssetEntity {
  id: string,
  name: string,
  /** The highest of its security needs, `null` while none is set. */
  overallLevel: SecurityNeedLevel | null,
  /** Its Critical and Important links to other primary assets, where the graph reads them. */
  strengthCounts?: UpDownStrengthCounts,
  /** Where the graph reads it: `null` for none set. */
  businessFunction?: string | null,
  /** How many assets fall when it fails, on the graph that counts them. */
  dependentCount?: number,
}

/** `impact` is the asset's share of a scenario's loss, on the Targets graph alone; `dependentCount` as on a primary asset. */
export type SupportingAssetEntity = DependencyGraphPayloadAsset & { impact?: number, dependentCount?: number };
