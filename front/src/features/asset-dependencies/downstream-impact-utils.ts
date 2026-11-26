import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { PrimaryGraphLink, PrimaryGraphModel, RequirementAtStake } from './primary-asset-graph-utils';
import { requirementsAtStake } from './primary-asset-graph-utils';

export interface DownstreamHit {
  assetId: string,
  /** The links between the stopped asset and this one along `path`. */
  distance: number,
  /** From the stopped asset to this one, both included. */
  path: Array<string>,
  /**
   * The weakest link between primary assets along `path`; `null` for a primary asset a supporting
   * asset supports directly, whose link has a role and no strength and is left out of the reading.
   */
  weakest: PrimaryToPrimaryLinkStrength | null,
}

export type FlaggedHit = DownstreamHit & {
  /**
   * Set when the stopped asset, or a primary asset a stopped supporting asset supports, also depends
   * on this one: the path from it to this asset through providers, both included. The asset still
   * falls; the path is the other half of the loop.
   */
  loopPath: Array<string> | null,
};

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
): Array<DownstreamHit> => walkDownstream(dependentsIndex(links), assetId, directIds);

const dependentsIndex = (links: ReadonlyArray<PrimaryGraphLink>): Map<string, Array<PrimaryGraphLink>> => {
  const dependentsOf = new Map<string, Array<PrimaryGraphLink>>();
  for (const link of links) {
    dependentsOf.set(link.providerAssetId, [...(dependentsOf.get(link.providerAssetId) ?? []), link]);
  }
  return dependentsOf;
};

const walkDownstream = (
  dependentsOf: ReadonlyMap<string, ReadonlyArray<PrimaryGraphLink>>,
  assetId: string,
  directIds?: ReadonlyArray<string>,
): Array<DownstreamHit> => {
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

export interface OutageReachCount {
  /** Every primary asset its outage stops, loops included. */
  count: number,
  /** Those it stops through Critical or Important links alone. */
  strong: number,
}

/** What an outage of each of `assetIds` stops, read by the walk of the outage card, the links indexed once for all of them. */
export const outageReachCounts = (links: ReadonlyArray<PrimaryGraphLink>, assetIds: ReadonlyArray<string>): Map<string, OutageReachCount> => {
  const dependentsOf = dependentsIndex(links);
  return new Map(assetIds.map((assetId) => {
    const hits = walkDownstream(dependentsOf, assetId);
    return [assetId, { count: hits.length, strong: hits.filter(stopsThroughStrongLinks).length }];
  }));
};

const providersIndex = (links: ReadonlyArray<PrimaryGraphLink>): Map<string, Array<string>> => {
  const providersOf = new Map<string, Array<string>>();
  for (const link of links) {
    providersOf.set(link.dependentAssetId, [...(providersOf.get(link.dependentAssetId) ?? []), link.providerAssetId]);
  }
  return providersOf;
};

/** Every asset one of the start paths' last assets depends on, at any distance, each with the path leading to it. */
const upstreamPaths = (providersOf: ReadonlyMap<string, ReadonlyArray<string>>, startPaths: ReadonlyArray<Array<string>>): Map<string, Array<string>> => {
  const paths = new Map<string, Array<string>>(startPaths.map((path) => [path.at(-1) ?? '', path]));
  let frontier = [...paths.keys()];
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
 * The hits of `downstreamImpact`, each flagged with `loopPath` when the stopped asset relies on it
 * too: it still falls, through a loop. On a supporting asset, the primary assets it supports are the
 * sources, and one of them is never flagged. With `threshold`, the way back is searched through the
 * links of those strengths only, so a loop is flagged only when every link of its return path is kept.
 */
export const flagLoops = (
  links: ReadonlyArray<PrimaryGraphLink>,
  hits: ReadonlyArray<DownstreamHit>,
  assetId: string,
  directIds?: ReadonlyArray<string>,
  threshold?: ReadonlySet<PrimaryToPrimaryLinkStrength>,
): Array<FlaggedHit> => {
  const returnLinks = threshold === undefined ? links : links.filter((link) => threshold.has(link.strength));
  return flagLoopsOn(providersIndex(returnLinks), hits, assetId, directIds);
};

const flagLoopsOn = (
  providersOf: ReadonlyMap<string, ReadonlyArray<string>>,
  hits: ReadonlyArray<DownstreamHit>,
  assetId: string,
  directIds?: ReadonlyArray<string>,
): Array<FlaggedHit> => {
  const upPaths = upstreamPaths(providersOf, directIds === undefined ? [[assetId]] : directIds.map((id) => [assetId, id]));
  const direct = new Set(directIds ?? [assetId]);
  return hits.map((hit) => ({ ...hit, loopPath: direct.has(hit.assetId) ? null : upPaths.get(hit.assetId) ?? null }));
};

/** An asset whose outage is walked; a supporting asset starts from the primary assets it supports. */
export interface OutageStart {
  assetId: string,
  directIds?: ReadonlyArray<string>,
}

/**
 * The flagged walk of the outage card for each start, by its asset id, the links indexed once for
 * all of them.
 */
export const outageWalks = (links: ReadonlyArray<PrimaryGraphLink>, starts: ReadonlyArray<OutageStart>): Map<string, Array<FlaggedHit>> => {
  const dependentsOf = dependentsIndex(links);
  const providersOf = providersIndex(links);
  return new Map(starts.map(({ assetId, directIds }) =>
    [assetId, flagLoopsOn(providersOf, walkDownstream(dependentsOf, assetId, directIds), assetId, directIds)]));
};

/**
 * Stopped through Critical or Important links alone, or supported directly by a stopped supporting
 * asset: what the outage card shows by default.
 */
export const stopsThroughStrongLinks = (hit: DownstreamHit): boolean =>
  hit.weakest === null || hit.weakest === 'critical' || hit.weakest === 'important';

export interface ClosingLink {
  dependentId: string,
  providerId: string,
  strength: PrimaryToPrimaryLinkStrength,
  /** The loops it closes. */
  count: number,
}

/**
 * The link closing each loop, grouped: the weakest of the loop, read first along the path by which
 * the stopped asset relies on the asset and then along the one by which it reaches it, the first on a
 * tie, so one weak link that loops back many dependents is named once. A supporting asset's own first
 * hop has no strength and is never one. Most loops first.
 */
export const closingLinks = (
  links: ReadonlyArray<PrimaryGraphLink>,
  loops: ReadonlyArray<FlaggedHit>,
  directIds?: ReadonlyArray<string>,
): Array<ClosingLink> => {
  const strengthOf = new Map(links.map((link) => [`${link.dependentAssetId}>${link.providerAssetId}`, link.strength]));
  const closing = new Map<string, ClosingLink>();
  const start = directIds === undefined ? 0 : 1;
  for (const { loopPath, path } of loops) {
    if (loopPath === null) {
      continue;
    }
    const candidates: Array<[string, string]> = [];
    for (let index = start; index < loopPath.length - 1; index += 1) {
      candidates.push([loopPath[index] ?? '', loopPath[index + 1] ?? '']);
    }
    for (let index = start; index < path.length - 1; index += 1) {
      candidates.push([path[index + 1] ?? '', path[index] ?? '']);
    }
    let weakest: Omit<ClosingLink, 'count'> | null = null;
    for (const [dependentId, providerId] of candidates) {
      const strength = strengthOf.get(`${dependentId}>${providerId}`) ?? 'unknown';
      if (weakest === null || rankOf(strength) < rankOf(weakest.strength)) {
        weakest = { dependentId, providerId, strength };
      }
    }
    if (weakest !== null) {
      const key = `${weakest.dependentId}>${weakest.providerId}`;
      closing.set(key, { ...weakest, count: (closing.get(key)?.count ?? 0) + 1 });
    }
  }
  return [...closing.values()].sort((first, second) => second.count - first.count || rankOf(first.strength) - rankOf(second.strength));
};

/** The most links named up front: a few suspect links that close many loops stand out from one-off ones. */
const LEADING_CLOSING_LINKS = 3;

/**
 * `closingLinks` split into those closing the most loops, named up front, and the rest. A tie for the
 * most is kept whole up to a few; a link closing a single loop leads only when every one does.
 */
export const leadingClosingLinks = (closing: ReadonlyArray<ClosingLink>): { leading: Array<ClosingLink>, rest: Array<ClosingLink> } => {
  const most = closing[0]?.count ?? 0;
  const leading = closing.filter((link) => link.count === most).slice(0, LEADING_CLOSING_LINKS);
  return { leading, rest: closing.slice(leading.length) };
};

export const NOT_QUALIFIED = 'not_qualified';

/** What the strength filter reads of a hit: a supporting asset's own link has a role and no strength. */
export type ChainStrength = PrimaryToPrimaryLinkStrength | typeof NOT_QUALIFIED;

/** A primary asset a supporting asset supports directly is not qualified; a chain past it reads its links between primary assets alone. */
export const chainStrength = (hit: DownstreamHit): ChainStrength => hit.weakest ?? NOT_QUALIFIED;

/** Nearest first, then along the strongest chain. */
export const compareHits = (first: DownstreamHit, second: DownstreamHit): number =>
  first.distance - second.distance || rankOf(second.weakest) - rankOf(first.weakest);

/** The assets between the stopped one and the one hit, which the row names elsewhere. */
export const pathLabel = (hit: DownstreamHit, nameOf: (assetId: string) => string): string =>
  hit.path.slice(1, -1).map(nameOf).join(' → ');

export type ChainedRequirement = RequirementAtStake & {
  /** 0 on the stopped asset itself. */
  distance: number,
  /** `null` on the stopped asset itself, and through a primary asset a supporting asset supports directly. */
  weakest: PrimaryToPrimaryLinkStrength | null,
};

/**
 * Each requirement at stake with the chain the outage reaches it along, `hits` being that outage's
 * walk: nearest first, then along the strongest chain, the order given kept on a tie.
 */
export const chainRequirements = (entries: ReadonlyArray<RequirementAtStake>, hits: ReadonlyArray<DownstreamHit>): Array<ChainedRequirement> => {
  const hitOf = new Map(hits.map((hit) => [hit.assetId, hit]));
  return entries
    .map((entry): ChainedRequirement => {
      const hit = entry.reach.kind === 'dependent' ? hitOf.get(entry.reach.assetId) : undefined;
      return { ...entry, distance: hit?.distance ?? 0, weakest: hit?.weakest ?? null };
    })
    .map((entry, index) => ({ entry, index }))
    .sort((first, second) => first.entry.distance - second.entry.distance
      || (first.entry.distance === 0 ? 0 : rankOf(second.entry.weakest) - rankOf(first.entry.weakest))
      || first.index - second.index)
    .map(({ entry }) => entry);
};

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
