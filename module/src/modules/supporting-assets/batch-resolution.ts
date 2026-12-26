import type { AssetCategory } from './constants';
import type { AssetObservation } from './types';
import { buildAssetIdentityIndex } from './asset-identity';
import { identityFamilyOf } from './identity-families';
import { joinByHostname } from './matchers/hostname-join';

/** An observation on file, with the category its asset has now. */
export interface StoredObservation {
  assetId: string,
  assetCategoryId: AssetCategory,
  observation: AssetObservation,
}

export interface BatchObservation {
  observation: AssetObservation,
  /** The asset this very observation is already on file under. */
  storedAssetId?: string,
  /** The asset the reporter names as the same one, which no tier has to find. */
  sameAsAssetId?: string,
}

const observationKey = (o: AssetObservation) => `${o.connectorId}::${o.sourceAssetId}`;

/**
 * The asset each observation of a batch belongs to, in the order given; `newAssetId` supplies the id
 * of one that matches nothing. Identifiers are matched first, one observation after the other. The
 * name tier then runs once over everything on file and in the batch, so what a hostname joins never
 * depends on which observation came first. It only places assets the batch would create: two assets
 * already on file are never merged here.
 */
export const resolveBatchAssets = (
  stored: ReadonlyArray<StoredObservation>,
  batch: ReadonlyArray<BatchObservation>,
  newAssetId: () => string,
): Array<string> => {
  const assetFamilyById = new Map(stored.map((s) => [s.assetId, identityFamilyOf(s.assetCategoryId)]));
  // An asset a person moved to another family keeps the old family's observations on file, so moving
  // it back restores them, but those must not pull that family's reports onto it.
  const isOfAssetFamily = (assetId: string, observation: AssetObservation) => {
    const family = assetFamilyById.get(assetId);
    return family === undefined || family === identityFamilyOf(observation.reportedCategoryId);
  };
  const matchable = stored.filter((s) => isOfAssetFamily(s.assetId, s.observation));

  const index = buildAssetIdentityIndex(matchable);
  const assetIds = batch.map(({ observation, storedAssetId, sameAsAssetId }) => {
    const assetId = storedAssetId ?? sameAsAssetId ?? index.match(observation)?.assetId ?? newAssetId();
    if (storedAssetId === undefined) {
      index.register(assetId, observation);
    }
    return assetId;
  });

  // A report without properties leaves the stored ones in place.
  const rewrittenKeys = new Set(batch.flatMap((b) => (b.observation.properties === undefined ? [] : [observationKey(b.observation)])));
  const observationsByAssetId = new Map<string, Array<AssetObservation>>();
  for (const { assetId, observation } of [
    ...matchable.filter((s) => !rewrittenKeys.has(observationKey(s.observation))),
    ...batch.map((b, i) => ({ assetId: assetIds[i], observation: b.observation })).filter((b) => isOfAssetFamily(b.assetId, b.observation)),
  ]) {
    observationsByAssetId.set(assetId, [...(observationsByAssetId.get(assetId) ?? []), observation]);
  }

  const existing = new Set([...assetFamilyById.keys(), ...batch.flatMap((b) => [b.storedAssetId ?? [], b.sameAsAssetId ?? []].flat())]);
  const placedOn = new Map<string, string>();
  for (const joined of joinByHostname([...observationsByAssetId].map(([id, observations]) => ({ id, observations })))) {
    const target = joined.find((id) => existing.has(id)) ?? joined[0];
    for (const id of joined) {
      if (!existing.has(id)) {
        placedOn.set(id, target);
      }
    }
  }
  return assetIds.map((id) => placedOn.get(id) ?? id);
};
