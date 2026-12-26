import type { AssetCategory } from './constants';
import type { AssetObservation } from './types';
import { identityFamilyOf } from './identity-families';
import { tier1Value } from './matchers/machine';

/** The key a connector observation is found under by a push's `sameAs`: the connector family and its own id. */
export const sameAsKey = (source: string, sourceAssetId: string) => `${source}::${sourceAssetId}`;

/** One pushed asset of a batch, with what its `sameAs` found on file. */
export interface PushedRecords {
  /** The key its own observation is stored under. */
  pushedId: string,
  /** The asset the push wrote its observation on. */
  assetId: string,
  /** The connector records it names (`sameAsKey`) and the assets holding them. */
  records: ReadonlyArray<{ key: string, assetId: string }>,
}

/** Assets one pushed asset proves to be one: those holding the records it names, and its own. */
export interface SameAsGroup {
  pushedId: string,
  assetIds: Array<string>,
  recordKeys: Array<string>,
}

export type SameAsRefusalReason
  /** Another asset of the batch names, or was written on, one of them. */
  = 'named_by_another_push'
  /** One of them holds the observation of another XTM One asset. */
    | 'holds_another_pushed_asset'
    | 'different_family'
    | 'different_hardware_uuid'
    | 'different_cloud_resource_id'
  /** Another write moved a record or removed an asset before the group was locked. */
    | 'changed_meanwhile';

/**
 * The groups a batch proves, decided over the whole batch so the order of its assets never matters.
 * A group needs records on two assets: one named asset alone is what a push already joins.
 */
export const planSameAsGroups = (batch: ReadonlyArray<PushedRecords>): { groups: Array<SameAsGroup>, refused: Array<SameAsGroup> } => {
  const claims = new Map<string, Set<string>>();
  for (const { pushedId, assetId, records } of batch) {
    for (const id of [assetId, ...records.map((r) => r.assetId)]) {
      claims.set(id, (claims.get(id) ?? new Set()).add(pushedId));
    }
  }
  const groups: Array<SameAsGroup> = [];
  const refused: Array<SameAsGroup> = [];
  for (const { pushedId, assetId, records } of batch) {
    const namedAssetIds = new Set(records.map((r) => r.assetId));
    if (namedAssetIds.size < 2) {
      continue;
    }
    const assetIds = [...new Set([assetId, ...namedAssetIds])];
    const isClaimedTwice = assetIds.some((id) => (claims.get(id)?.size ?? 0) > 1);
    (isClaimedTwice ? refused : groups).push({ pushedId, assetIds, recordKeys: records.map((r) => r.key) });
  }
  return { groups, refused };
};

/** An asset of a group as it is on file once locked. */
export interface SameAsAsset {
  id: string,
  categoryId: AssetCategory,
  observations: ReadonlyArray<AssetObservation>,
}

const someAssetsDiffer = (assets: ReadonlyArray<SameAsAsset>, valueOf: (observation: AssetObservation) => string | null): boolean => {
  const valuesByAsset = assets.map((asset) => asset.observations.flatMap((o) => valueOf(o)?.toLowerCase() ?? []));
  return valuesByAsset.some((a, i) => valuesByAsset.slice(i + 1).some((b) => a.some((x) => b.some((y) => x !== y))));
};

/**
 * Why the assets of a group must stay apart although one push names them all, or null. A merge cannot
 * be undone, so a different board or cloud resource outweighs the push. A different Defender machine
 * id does not: a re-enrolled computer gets a new one.
 */
export const sameAsRefusal = (group: SameAsGroup, assets: ReadonlyArray<SameAsAsset>): SameAsRefusalReason | null => {
  const recordKeys = new Set(group.recordKeys);
  const isProof = (o: AssetObservation) => (o.origin === 'xtm_one'
    ? o.sourceAssetId === group.pushedId
    : o.origin === 'connector' && o.source !== null && recordKeys.has(sameAsKey(o.source, o.sourceAssetId)));
  if (assets.length < group.assetIds.length || assets.some((asset) => !asset.observations.some(isProof))) {
    return 'changed_meanwhile';
  }
  if (assets.some((asset) => asset.observations.some((o) => o.origin === 'xtm_one' && o.sourceAssetId !== group.pushedId))) {
    return 'holds_another_pushed_asset';
  }
  if (new Set(assets.map((asset) => identityFamilyOf(asset.categoryId))).size > 1) {
    return 'different_family';
  }
  if (someAssetsDiffer(assets, (o) => tier1Value(o, 'hardwareUuid'))) {
    return 'different_hardware_uuid';
  }
  return someAssetsDiffer(assets, (o) => tier1Value(o, 'cloudResourceId')) ? 'different_cloud_resource_id' : null;
};
