import type { Machine } from './matchers/hostname-join';
import type { AssetMatchKey } from './matchers/match';
import type { AssetObservation } from './types';
import { buildAssetIdentityIndex } from './asset-identity';
import { createDisjointSets } from './disjoint-sets';
import { joinByHostname } from './matchers/hostname-join';

/** One asset as the dedupe job sees it: its observations, and what ranks it as a survivor. */
export interface DedupeAsset {
  id: string,
  createdAt: Date,
  /** A connector observes it: such an asset outranks one only XTM One or a person reports. */
  connectorObserved: boolean,
  observations: Array<AssetObservation>,
}

export interface DedupeDuplicate {
  id: string,
  /** What joined it to the group. */
  joinedBy: AssetMatchKey,
}

/** A set of assets the identity resolution now says are one: the survivor and the rest. */
export interface DedupeGroup {
  survivorId: string,
  duplicates: Array<DedupeDuplicate>,
  /** Nothing but a shared hostname holds the group together: a person decides whether it is one machine. */
  nameOnly: boolean,
}

/** Survivor first: the oldest connector-observed asset, then the oldest of the rest; the id breaks a tie. */
export const compareSurvivors = (a: Omit<DedupeAsset, 'observations'>, b: Omit<DedupeAsset, 'observations'>): number => (
  Number(b.connectorObserved) - Number(a.connectorObserved)
  || a.createdAt.getTime() - b.createdAt.getTime()
  || a.id.localeCompare(b.id)
);

/**
 * Re-runs the identity resolution of a sync over every asset of a tenant, in survivor order: each
 * asset's observations are matched against the assets ranked before it, then registered. An asset
 * whose observation matches an earlier one joins its group; one that matches two groups joins them,
 * the better-ranked survivor kept. Pure: the job reads, plans, then merges, and the dry run stops
 * after the plan.
 *
 * The groups an identifier proves come first. The survivors left are then compared by hostname, and
 * what a name alone joins is a group of its own, so an asset can be the survivor of one of each. A
 * name-only group is made of the survivors of the first ones: merge in the order given.
 */
export const planAssetDedupe = (assets: ReadonlyArray<DedupeAsset>): Array<DedupeGroup> => {
  const ordered = [...assets].sort(compareSurvivors);
  const position = new Map(ordered.map((asset, i) => [asset.id, i]));
  const sets = createDisjointSets();
  const joinedBy = new Map<string, AssetMatchKey>();

  const index = buildAssetIdentityIndex([]);
  for (const asset of ordered) {
    for (const observation of asset.observations) {
      const match = index.match(observation);
      if (match === undefined) {
        continue;
      }
      const [a, b] = [sets.find(match.assetId), sets.find(asset.id)];
      if (a !== b) {
        const [keep, drop] = position.get(a)! <= position.get(b)! ? [a, b] : [b, a];
        sets.join(keep, drop);
        joinedBy.set(drop, match.key);
      }
    }
    for (const observation of asset.observations) {
      index.register(asset.id, observation);
    }
  }

  const members = new Map<string, Array<DedupeAsset>>();
  for (const asset of ordered) {
    const root = sets.find(asset.id);
    members.set(root, [...(members.get(root) ?? []), asset]);
  }
  const proven = [...members].flatMap(([survivorId, group]): Array<DedupeGroup> => (group.length === 1 ? [] : [{
    survivorId,
    duplicates: group.flatMap(({ id }) => (id === survivorId ? [] : [{ id, joinedBy: joinedBy.get(id)! }])),
    nameOnly: false,
  }]));

  const machines: Array<Machine> = [...members].map(([id, group]) => ({ id, observations: group.flatMap((asset) => asset.observations) }));
  const byName = joinByHostname(machines).map((ids): DedupeGroup => {
    const [survivorId, ...rest] = [...ids].sort((a, b) => position.get(a)! - position.get(b)!);
    return { survivorId: survivorId, duplicates: rest.map((id) => ({ id, joinedBy: 'hostname' })), nameOnly: true };
  });
  return [...proven, ...byName];
};

/**
 * The groups a run merges: those `survivorIds` names, or, when it names none at all, those an
 * identifier proves. A merge cannot be undone, so a shared hostname is never enough by default.
 */
export const selectDedupeGroups = (groups: ReadonlyArray<DedupeGroup>, survivorIds: ReadonlyArray<string> | undefined): Array<DedupeGroup> =>
  groups.filter((group) => (survivorIds === undefined ? !group.nameOnly : survivorIds.includes(group.survivorId)));
