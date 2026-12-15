import type { AssetObservation } from './types';
import { buildAssetIdentityIndex } from './asset-identity';

/** One asset as the dedupe job sees it: its observations, and what ranks it as a survivor. */
export interface DedupeAsset {
  id: string,
  createdAt: Date,
  /** A connector observes it: such an asset outranks one only XTM One or a person reports. */
  connectorObserved: boolean,
  observations: Array<AssetObservation>,
}

/** A set of assets the identity resolution now says are one: the survivor and the rest. */
export interface DedupeGroup {
  survivorId: string,
  duplicateIds: Array<string>,
}

/** Survivor first: the oldest connector-observed asset, then the oldest of the rest; the id breaks a tie. */
const rank = (a: DedupeAsset, b: DedupeAsset): number => (
  Number(b.connectorObserved) - Number(a.connectorObserved)
  || a.createdAt.getTime() - b.createdAt.getTime()
  || a.id.localeCompare(b.id)
);

/**
 * Re-runs the identity resolution of a sync over every asset of a tenant (opencrq #767), in survivor
 * order: each asset's observations are resolved against the assets ranked before it, then
 * registered. An asset whose observation resolves onto an earlier one joins its group; one that
 * resolves onto two groups joins them, the better-ranked survivor kept. Pure: the job reads, plans,
 * then merges, and the dry run stops after the plan.
 */
export const planAssetDedupe = (assets: ReadonlyArray<DedupeAsset>): Array<DedupeGroup> => {
  const ordered = [...assets].sort(rank);
  const position = new Map(ordered.map((asset, i) => [asset.id, i]));
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== undefined && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    parent.set(id, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) {
      return;
    }
    const [keep, drop] = position.get(ra)! <= position.get(rb)! ? [ra, rb] : [rb, ra];
    parent.set(drop, keep);
  };

  const index = buildAssetIdentityIndex([]);
  for (const asset of ordered) {
    parent.set(asset.id, asset.id);
    for (const observation of asset.observations) {
      const match = index.resolve(observation);
      if (match !== undefined && match !== asset.id) {
        union(match, asset.id);
      }
    }
    for (const observation of asset.observations) {
      index.register(asset.id, observation);
    }
  }

  const groups = new Map<string, Array<string>>();
  for (const asset of ordered) {
    const root = find(asset.id);
    if (root !== asset.id) {
      groups.set(root, [...(groups.get(root) ?? []), asset.id]);
    }
  }
  return [...groups.entries()].map(([survivorId, duplicateIds]) => ({ survivorId, duplicateIds }));
};
