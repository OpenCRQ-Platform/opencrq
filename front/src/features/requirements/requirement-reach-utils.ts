import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { PrimaryGraphLink, PrimaryGraphModel, RequirementGraphLink, RequirementReach } from '../asset-dependencies/primary-asset-graph-utils';
import { downstreamImpact } from '../asset-dependencies/downstream-impact-utils';
import { requirementsAtStake } from '../asset-dependencies/primary-asset-graph-utils';

/** The primary assets a requirement covers, a business resource unfolded into the assets carrying it. */
export const requirementTargets = (model: PrimaryGraphModel, requirementId: string): Array<RequirementGraphLink> =>
  model.requirementLinks.filter((link) => link.source === requirementId);

/** `startIds` and every primary asset they depend on within `depth` links. */
export const upstreamWithin = (links: ReadonlyArray<PrimaryGraphLink>, startIds: ReadonlyArray<string>, depth: number): Set<string> => {
  const providersOf = new Map<string, Array<PrimaryGraphLink>>();
  for (const link of links) {
    providersOf.set(link.dependentAssetId, [...(providersOf.get(link.dependentAssetId) ?? []), link]);
  }
  const reached = new Set(startIds);
  let frontier = [...startIds];
  for (let level = 0; level < depth && frontier.length > 0; level += 1) {
    frontier = frontier.flatMap((id) => (providersOf.get(id) ?? []).map((link) => link.providerAssetId)).filter((id) => !reached.has(id));
    for (const id of frontier) {
      reached.add(id);
    }
  }
  return reached;
};

export interface AssetPuttingAtStake {
  assetId: string,
  reach: RequirementReach,
  /** 0 for a target, else the links from the asset to the dependent the requirement covers. */
  distance: number,
  /** `null` for a target. */
  weakest: PrimaryToPrimaryLinkStrength | null,
}

const RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

/**
 * The primary assets whose outage puts the requirement at stake: the reverse of each asset's
 * `requirementsAtStake`, read from it so both say the same, loops included. Nearest first, then along
 * the strongest chain.
 */
export const assetsPuttingAtStake = (
  model: PrimaryGraphModel,
  links: ReadonlyArray<PrimaryGraphLink>,
  assetIds: ReadonlyArray<string>,
  requirementId: string,
): Array<AssetPuttingAtStake> => {
  const rows: Array<AssetPuttingAtStake> = [];
  for (const assetId of assetIds) {
    const entry = requirementsAtStake(model, assetId).find(({ node }) => node.id === requirementId);
    if (entry === undefined) {
      continue;
    }
    const { reach } = entry;
    if (reach.kind === 'own') {
      rows.push({ assetId, reach, distance: 0, weakest: null });
      continue;
    }
    const hit = downstreamImpact(links, assetId).find((candidate) => candidate.assetId === reach.assetId);
    rows.push({ assetId, reach, distance: hit?.distance ?? 1, weakest: hit?.weakest ?? null });
  }
  return rows.sort((first, second) => first.distance - second.distance
    || (second.weakest === null ? 4 : RANK[second.weakest]) - (first.weakest === null ? 4 : RANK[first.weakest]));
};
