import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { PrimaryGraphLink, PrimaryGraphModel, RequirementAtStake } from './primary-asset-graph-utils';
import { requirementsAtStake } from './primary-asset-graph-utils';

export interface DownstreamHit {
  assetId: string,
  /** The links between the stopped asset and this one along `path`. */
  distance: number,
  /** From the stopped asset to this one, both included. */
  path: Array<string>,
  /** `null` for a primary asset a supporting asset supports directly: that link has no strength. */
  weakest: PrimaryToPrimaryLinkStrength | null,
}

/** An unknown strength vouches for nothing, so it ranks below a minor one; no link at all weakens nothing. */
const rankOf = (strength: PrimaryToPrimaryLinkStrength | null): number => {
  switch (strength) {
    case null: return 4;
    case 'critical': return 3;
    case 'important': return 2;
    case 'minor': return 1;
    case 'unknown': return 0;
  }
};

/**
 * Every primary asset an outage of `assetId` reaches through the assets depending on it, at any
 * distance. Each is reached along a shortest chain and, among those, the one whose weakest link is
 * the strongest. A supporting asset starts from the primary assets it supports, `directIds`, one
 * link away.
 */
export const downstreamImpact = (
  links: ReadonlyArray<PrimaryGraphLink>,
  assetId: string,
  directIds?: ReadonlyArray<string>,
): Array<DownstreamHit> => {
  const dependentsOf = new Map<string, Array<PrimaryGraphLink>>();
  for (const link of links) {
    dependentsOf.set(link.providerAssetId, [...(dependentsOf.get(link.providerAssetId) ?? []), link]);
  }
  const start: DownstreamHit = { assetId, distance: 0, path: [assetId], weakest: null };
  const direct = (directIds ?? []).map((id): DownstreamHit => ({ assetId: id, distance: 1, path: [assetId, id], weakest: null }));
  const hits = new Map<string, DownstreamHit>([[assetId, start], ...direct.map((hit): [string, DownstreamHit] => [hit.assetId, hit])]);
  let frontier = directIds === undefined ? [start] : direct;
  for (let distance = frontier[0]?.distance ?? 0; frontier.length > 0; distance += 1) {
    const reached = new Map<string, DownstreamHit>();
    for (const from of frontier) {
      for (const link of dependentsOf.get(from.assetId) ?? []) {
        const to = link.dependentAssetId;
        if (hits.has(to)) {
          continue;
        }
        const weakest = rankOf(link.strength) < rankOf(from.weakest) ? link.strength : from.weakest;
        const current = reached.get(to);
        if (current === undefined || rankOf(weakest) > rankOf(current.weakest)) {
          reached.set(to, { assetId: to, distance: distance + 1, path: [...from.path, to], weakest });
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
  first.distance - second.distance || rankOf(second.weakest) - rankOf(first.weakest);

/** The assets between the stopped one and the one hit, which the row names elsewhere. */
export const pathLabel = (hit: DownstreamHit, nameOf: (assetId: string) => string): string =>
  hit.path.slice(1, -1).map(nameOf).join(' → ');

/**
 * The requirements an outage of a supporting asset puts at stake, through the primary assets it
 * supports: a requirement covering one of them is reached through it, and each is kept once, through
 * the first of `directIds` that reaches it.
 */
export const requirementsAtStakeThrough = (model: PrimaryGraphModel, directIds: ReadonlyArray<string>): Array<RequirementAtStake> => {
  const entries = new Map<string, RequirementAtStake>();
  for (const directId of directIds) {
    for (const entry of requirementsAtStake(model, directId)) {
      if (!entries.has(entry.node.id)) {
        entries.set(entry.node.id, entry.reach.kind === 'own' ? { node: entry.node, reach: { kind: 'dependent', assetId: directId } } : entry);
      }
    }
  }
  return [...entries.values()];
};
