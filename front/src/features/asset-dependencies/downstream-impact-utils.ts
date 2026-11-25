import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { PrimaryGraphLink } from './primary-asset-graph-utils';

export interface DownstreamHit {
  assetId: string,
  /** The links between the stopped asset and this one along `path`. */
  distance: number,
  /** From the stopped asset to this one, both included. */
  path: Array<string>,
  weakest: PrimaryToPrimaryLinkStrength,
}

/** An unknown strength vouches for nothing, so it ranks below a minor one. */
const STRENGTH_RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

/**
 * Every primary asset an outage of `assetId` reaches through the assets depending on it, at any
 * distance. Each is reached along a shortest chain and, among those, the one whose weakest link is
 * the strongest.
 */
export const downstreamImpact = (links: ReadonlyArray<PrimaryGraphLink>, assetId: string): Array<DownstreamHit> => {
  const dependentsOf = new Map<string, Array<PrimaryGraphLink>>();
  for (const link of links) {
    dependentsOf.set(link.providerAssetId, [...(dependentsOf.get(link.providerAssetId) ?? []), link]);
  }
  const start: DownstreamHit = { assetId, distance: 0, path: [assetId], weakest: 'critical' };
  const hits = new Map<string, DownstreamHit>([[assetId, start]]);
  let frontier = [start];
  for (let distance = 1; frontier.length > 0; distance += 1) {
    const reached = new Map<string, DownstreamHit>();
    for (const from of frontier) {
      for (const link of dependentsOf.get(from.assetId) ?? []) {
        const to = link.dependentAssetId;
        if (hits.has(to)) {
          continue;
        }
        const weakest = STRENGTH_RANK[link.strength] < STRENGTH_RANK[from.weakest] ? link.strength : from.weakest;
        const current = reached.get(to);
        if (current === undefined || STRENGTH_RANK[weakest] > STRENGTH_RANK[current.weakest]) {
          reached.set(to, { assetId: to, distance, path: [...from.path, to], weakest });
        }
      }
    }
    for (const [id, hit] of reached) {
      hits.set(id, hit);
    }
    frontier = [...reached.values()];
  }
  hits.delete(assetId);
  return [...hits.values()];
};

/** Nearest first, then along the strongest chain. */
export const compareHits = (first: DownstreamHit, second: DownstreamHit): number =>
  first.distance - second.distance || STRENGTH_RANK[second.weakest] - STRENGTH_RANK[first.weakest];

/** The assets between the stopped one and the one hit, which the row names elsewhere. */
export const pathLabel = (hit: DownstreamHit, nameOf: (assetId: string) => string): string =>
  hit.path.slice(1, -1).map(nameOf).join(' → ');
