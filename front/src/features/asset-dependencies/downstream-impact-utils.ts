import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { PrimaryGraphLink, PrimaryGraphModel, RequirementAtStake } from './primary-asset-graph-utils';
import { focusOnNode } from './dependency-graph-utils';
import { graphFocusLinks, requirementsAtStake } from './primary-asset-graph-utils';

export interface DownstreamHit {
  assetId: string,
  /** The links between the stopped asset and this one along `path`. */
  distance: number,
  /** From the stopped asset to this one, both included. */
  path: Array<string>,
  /** A supporting asset's own link to a primary asset carries a role, not a strength: it counts as unknown. */
  weakest: PrimaryToPrimaryLinkStrength,
}

type Walked = Omit<DownstreamHit, 'weakest'> & { weakest: PrimaryToPrimaryLinkStrength | null };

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
 * unknown link away.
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
  const start: Walked = { assetId, distance: 0, path: [assetId], weakest: null };
  const direct = (directIds ?? []).map((id): Walked => ({ assetId: id, distance: 1, path: [assetId, id], weakest: 'unknown' }));
  const hits = new Map<string, Walked>([[assetId, start], ...direct.map((hit): [string, Walked] => [hit.assetId, hit])]);
  let frontier = directIds === undefined ? [start] : direct;
  for (let distance = frontier[0]?.distance ?? 0; frontier.length > 0; distance += 1) {
    const reached = new Map<string, Walked>();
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
  return [...hits.values()].map((hit) => ({ ...hit, weakest: hit.weakest ?? 'unknown' }));
};

export interface DependencyLoop {
  /** How the outage reaches the asset, as a hit. */
  hit: DownstreamHit,
  /** How the stopped asset depends on it in turn: the loop's other half. */
  upPath: Array<string>,
}

/** Every asset `assetId` depends on, at any distance, each with the path leading to it. */
const upstreamPaths = (links: ReadonlyArray<PrimaryGraphLink>, assetId: string): Map<string, Array<string>> => {
  const providersOf = new Map<string, Array<string>>();
  for (const link of links) {
    providersOf.set(link.dependentAssetId, [...(providersOf.get(link.dependentAssetId) ?? []), link.providerAssetId]);
  }
  const paths = new Map<string, Array<string>>([[assetId, [assetId]]]);
  let frontier = [assetId];
  while (frontier.length > 0) {
    const next: Array<string> = [];
    for (const id of frontier) {
      for (const provider of providersOf.get(id) ?? []) {
        if (!paths.has(provider)) {
          paths.set(provider, [...(paths.get(id) ?? []), provider]);
          next.push(provider);
        }
      }
    }
    frontier = next;
  }
  return paths;
};

/**
 * Splits the hits of a primary asset's outage into the assets it stops and the loops: an asset the
 * stopped one depends on, directly or through others, is never one it takes down, even when a chain
 * of dependents comes back to it. A supporting asset relies on no primary asset, so it has no loop.
 */
export const splitLoops = (
  links: ReadonlyArray<PrimaryGraphLink>,
  hits: ReadonlyArray<DownstreamHit>,
  assetId: string,
): { victims: Array<DownstreamHit>, loops: Array<DependencyLoop> } => {
  const upPaths = upstreamPaths(links, assetId);
  const victims: Array<DownstreamHit> = [];
  const loops: Array<DependencyLoop> = [];
  for (const hit of hits) {
    const upPath = upPaths.get(hit.assetId);
    if (upPath === undefined) {
      victims.push(hit);
    } else {
      loops.push({ hit, upPath });
    }
  }
  return { victims, loops };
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
 * the first of `directIds` that reaches it. Every asset depending on one of them is hit, even one
 * another of them relies on: the supporting asset relies on none of them.
 */
export const requirementsAtStakeThrough = (model: PrimaryGraphModel, directIds: ReadonlyArray<string>): Array<RequirementAtStake> => {
  const links = model.edges.flatMap((edge) => edge.links);
  const entries = new Map<string, RequirementAtStake>();
  for (const directId of directIds) {
    const focus = focusOnNode({ links: graphFocusLinks(model) }, directId);
    for (const hit of downstreamImpact(links, directId)) {
      focus.nodeDirections.set(hit.assetId, 'dependent');
    }
    for (const entry of requirementsAtStake(model, directId, focus)) {
      if (!entries.has(entry.node.id)) {
        entries.set(entry.node.id, entry.reach.kind === 'own' ? { node: entry.node, reach: { kind: 'dependent', assetId: directId } } : entry);
      }
    }
  }
  return [...entries.values()];
};
