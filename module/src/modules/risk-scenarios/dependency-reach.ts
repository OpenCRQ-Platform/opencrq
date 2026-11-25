import type { PrimaryToPrimaryGraphLink } from '../asset-dependencies/constants';
import type { PrimaryToPrimaryLinkStrength } from '../asset-dependencies/link-strengths';

/** An unknown strength vouches for nothing, so it ranks below a minor one. */
const RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

export const strengthRank = (strength: PrimaryToPrimaryLinkStrength): number => RANK[strength];

/**
 * The weakest link of the chain from the targets to each primary asset they depend on, at any
 * distance: the shortest chain, and among those the one whose weakest link is the strongest.
 */
export const weakestLinksFromTargets = (
  targetIds: ReadonlyArray<string>,
  links: ReadonlyArray<PrimaryToPrimaryGraphLink>,
): Map<string, PrimaryToPrimaryLinkStrength> => {
  const providersOf = Map.groupBy(links, (link) => link.dependentId);
  const seen = new Set(targetIds);
  const weakest = new Map<string, PrimaryToPrimaryLinkStrength>();
  let frontier = new Map<string, PrimaryToPrimaryLinkStrength | null>(targetIds.map((id) => [id, null]));
  while (frontier.size > 0) {
    const next = new Map<string, PrimaryToPrimaryLinkStrength>();
    for (const [id, chainWeakest] of frontier) {
      for (const link of providersOf.get(id) ?? []) {
        if (seen.has(link.providerId)) {
          continue;
        }
        const reached = chainWeakest === null || RANK[link.strength] < RANK[chainWeakest] ? link.strength : chainWeakest;
        const kept = next.get(link.providerId);
        if (kept === undefined || RANK[reached] > RANK[kept]) {
          next.set(link.providerId, reached);
        }
      }
    }
    for (const [id, strength] of next) {
      seen.add(id);
      weakest.set(id, strength);
    }
    frontier = next;
  }
  return weakest;
};

/** The primary assets each supporting asset supports, directly or through the supporting assets depending on it. */
export const primaryAssetsSupported = (
  supportToPrimaryLinks: ReadonlyArray<{ supportingAssetId: string, primaryAssetId: string }>,
  supportToSupportLinks: ReadonlyArray<{ providerAssetId: string, dependentAssetId: string }>,
): Map<string, Set<string>> => {
  const supported = new Map<string, Set<string>>();
  for (const link of supportToPrimaryLinks) {
    supported.set(link.supportingAssetId, (supported.get(link.supportingAssetId) ?? new Set()).add(link.primaryAssetId));
  }
  // The sets only grow, so a cycle between supporting assets ends the loop.
  let changed = true;
  while (changed) {
    changed = false;
    for (const link of supportToSupportLinks) {
      const from = supported.get(link.dependentAssetId);
      if (from === undefined) {
        continue;
      }
      const into = supported.get(link.providerAssetId) ?? new Set<string>();
      const before = into.size;
      for (const id of from) {
        into.add(id);
      }
      if (into.size !== before || !supported.has(link.providerAssetId)) {
        supported.set(link.providerAssetId, into);
        changed = true;
      }
    }
  }
  return supported;
};
