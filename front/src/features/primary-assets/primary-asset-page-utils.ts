import { compareText } from '@app/utils/text-fold';
import type { ChainedRequirement } from '../asset-dependencies/downstream-impact-utils';
import type { PrimaryGraphLink } from '../asset-dependencies/primary-asset-graph-utils';

/** Direct: the requirement names the asset. Resource: it targets a business resource the asset carries. */
export type RequirementLink = 'direct' | 'resource' | 'through';

export interface PageRequirementRow {
  id: string,
  name: string,
  link: RequirementLink,
  /** The links between the asset and the one the requirement covers, 0 on the asset itself. */
  hops: number,
  /** The dependent the requirement is reached through, `null` on the asset itself. */
  throughAssetId: string | null,
  /** Unlinking the asset would leave the requirement with no target, which it must keep. */
  isLastTarget: boolean,
  entry: ChainedRequirement,
}

export const pageRequirementRows = (entries: ReadonlyArray<ChainedRequirement>): Array<PageRequirementRow> => entries.map((entry) => {
  const { requirement } = entry.node;
  const { reach } = entry;
  const link: RequirementLink = reach.kind === 'dependent' ? 'through' : (reach.direct ? 'direct' : 'resource');
  return {
    id: entry.node.id,
    name: requirement.name,
    link,
    hops: entry.distance,
    throughAssetId: reach.kind === 'dependent' ? reach.assetId : null,
    isLastTarget: requirement.primaryAssets.length + requirement.businessValueCategories.length <= 1,
    entry,
  };
});

/** The requirements naming the asset, which the page lets the reader unlink. */
export const directRequirementIds = (rows: ReadonlyArray<PageRequirementRow>): Set<string> =>
  new Set(rows.filter((row) => row.link === 'direct').map((row) => row.id));

export interface InterestedPartyRow {
  id: string,
  name: string,
  /** The fewest links between the asset and a requirement owed to the party, 0 on the asset itself. */
  hops: number,
  /** The requirements at stake owed to the party, nearest first. */
  requirementIds: Array<string>,
  requirementNames: Array<string>,
}

/** Each party once, through every requirement at stake owed to it; `rows` come nearest first. */
export const interestedPartyRows = (rows: ReadonlyArray<PageRequirementRow>): Array<InterestedPartyRow> => {
  const parties = new Map<string, InterestedPartyRow>();
  for (const row of rows) {
    for (const party of row.entry.node.requirement.interestedParties) {
      const known = parties.get(party.id);
      if (known === undefined) {
        parties.set(party.id, { id: party.id, name: party.name, hops: row.hops, requirementIds: [row.id], requirementNames: [row.name] });
      } else if (!known.requirementIds.includes(row.id)) {
        known.hops = Math.min(known.hops, row.hops);
        known.requirementIds.push(row.id);
        known.requirementNames.push(row.name);
      }
    }
  }
  return [...parties.values()].sort((first, second) => first.hops - second.hops || compareText(first.name, second.name));
};

/** A link of the asset itself, in either direction. */
export const touchesAsset = (assetId: string) => (link: PrimaryGraphLink): boolean =>
  link.dependentAssetId === assetId || link.providerAssetId === assetId;

/** A link along the path from the asset to a dependent a requirement at stake is reached through. */
export const alongRequirementPaths = (rows: ReadonlyArray<PageRequirementRow>, hitPaths: ReadonlyMap<string, ReadonlyArray<string>>) => {
  const keys = new Set<string>();
  for (const row of rows) {
    const path = row.throughAssetId === null ? [] : hitPaths.get(row.throughAssetId) ?? [];
    for (let index = 1; index < path.length; index += 1) {
      keys.add(`${path[index]}>${path[index - 1]}`);
    }
  }
  return (link: PrimaryGraphLink): boolean => keys.has(`${link.dependentAssetId}>${link.providerAssetId}`);
};

/** The asset and the primary assets it has a link with, in either direction. */
export const linkedPrimaryAssetIds = (links: ReadonlyArray<PrimaryGraphLink>, assetId: string): Set<string> => {
  const ids = new Set([assetId]);
  for (const link of links) {
    if (link.dependentAssetId === assetId) {
      ids.add(link.providerAssetId);
    } else if (link.providerAssetId === assetId) {
      ids.add(link.dependentAssetId);
    }
  }
  return ids;
};

/** The assets the requirements at stake are reached through, the asset itself included. */
export const reachedAssetIds = (assetId: string, rows: ReadonlyArray<PageRequirementRow>, hitPaths: ReadonlyMap<string, ReadonlyArray<string>>): Set<string> => {
  const ids = new Set([assetId]);
  for (const row of rows) {
    if (row.throughAssetId !== null) {
      for (const id of hitPaths.get(row.throughAssetId) ?? [row.throughAssetId]) {
        ids.add(id);
      }
    }
  }
  return ids;
};
