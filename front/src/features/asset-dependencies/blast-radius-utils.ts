import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import type { PrimaryGraphLink } from './primary-asset-graph-utils';

const STRENGTH_RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

/** `null` is a supporting asset's own link to a primary asset, which carries a role and no strength: it weakens nothing. */
const strengthRank = (strength: PrimaryToPrimaryLinkStrength | null): number => (strength === null ? 4 : STRENGTH_RANK[strength]);

export interface BlastRadiusWalk {
  assetId: string,
  distance: number,
  /** From the centre to this asset, both included. */
  path: Array<string>,
  /** The weakest link along `path`; `null` when every link on it is a supporting asset's own. */
  weakest: PrimaryToPrimaryLinkStrength | null,
}

export interface BlastRadiusHit extends BlastRadiusWalk {
  /** The asset before this one on its path: the centre for the first ring. */
  parentId: string,
  /** The link from `parentId` to this asset, the strongest when several join them; `null` for a supporting asset's own link. */
  linkStrength: PrimaryToPrimaryLinkStrength | null,
  /** Under the threshold, drawn only because an asset kept hangs from it. */
  isContext: boolean,
  /**
   * How the centre depends on this asset in turn, from the centre to it, when it does: the loop's
   * other half. Such an asset still falls when reached within the threshold, losing what it needs.
   */
  loopPath: Array<string> | null,
}

export interface BlastRadius {
  hits: Array<BlastRadiusHit>,
  /** Reached, but only through a link weaker than the threshold keeps. */
  hiddenCount: number,
}

/**
 * Every primary asset an outage of `centreId` reaches through the assets depending on it, along a
 * shortest chain and, among those, the one whose weakest link is the strongest. A supporting asset
 * starts from the primary assets it supports, `directIds`, one link away.
 */
export const blastWalk = (
  links: ReadonlyArray<PrimaryGraphLink>,
  centreId: string,
  directIds?: ReadonlyArray<string>,
): Array<BlastRadiusWalk> => {
  const dependentsOf = new Map<string, Array<PrimaryGraphLink>>();
  for (const link of links) {
    dependentsOf.set(link.providerAssetId, [...(dependentsOf.get(link.providerAssetId) ?? []), link]);
  }
  const start: BlastRadiusWalk = { assetId: centreId, distance: 0, path: [centreId], weakest: null };
  const direct = (directIds ?? []).map((id): BlastRadiusWalk => ({ assetId: id, distance: 1, path: [centreId, id], weakest: null }));
  const reached = new Map<string, BlastRadiusWalk>([[centreId, start], ...direct.map((hit): [string, BlastRadiusWalk] => [hit.assetId, hit])]);
  let frontier = directIds === undefined ? [start] : direct;
  while (frontier.length > 0) {
    const next = new Map<string, BlastRadiusWalk>();
    for (const from of frontier) {
      for (const link of dependentsOf.get(from.assetId) ?? []) {
        const to = link.dependentAssetId;
        if (reached.has(to)) {
          continue;
        }
        const weakest = strengthRank(link.strength) < strengthRank(from.weakest) ? link.strength : from.weakest;
        const current = next.get(to);
        if (current === undefined || strengthRank(weakest) > strengthRank(current.weakest)) {
          next.set(to, { assetId: to, distance: from.distance + 1, path: [...from.path, to], weakest });
        }
      }
    }
    for (const [id, hit] of next) {
      reached.set(id, hit);
    }
    frontier = [...next.values()];
  }
  reached.delete(centreId);
  return [...reached.values()];
};

/** Every asset the centre depends on, at any distance, with the shortest path from the centre to it. */
const upstreamPaths = (links: ReadonlyArray<PrimaryGraphLink>, centreId: string): Map<string, Array<string>> => {
  const providersOf = new Map<string, Array<string>>();
  for (const link of links) {
    providersOf.set(link.dependentAssetId, [...(providersOf.get(link.dependentAssetId) ?? []), link.providerAssetId]);
  }
  const paths = new Map<string, Array<string>>([[centreId, [centreId]]]);
  let frontier = [centreId];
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
  paths.delete(centreId);
  return paths;
};

/**
 * The hits a threshold keeps: each whose weakest link it shows, and the assets on their paths, kept
 * as context when under it themselves so that nothing kept floats free of the centre.
 */
export const blastRadius = (
  links: ReadonlyArray<PrimaryGraphLink>,
  centreId: string,
  hits: ReadonlyArray<BlastRadiusWalk>,
  shown: ReadonlySet<PrimaryToPrimaryLinkStrength>,
): BlastRadius => {
  const strongest = new Map<string, PrimaryToPrimaryLinkStrength>();
  for (const link of links) {
    const key = `${link.providerAssetId}\u0000${link.dependentAssetId}`;
    const current = strongest.get(key);
    if (current === undefined || STRENGTH_RANK[link.strength] > STRENGTH_RANK[current]) {
      strongest.set(key, link.strength);
    }
  }
  const passes = (hit: BlastRadiusWalk): boolean => hit.weakest === null || shown.has(hit.weakest);
  const keptIds = new Set(hits.filter(passes).map((hit) => hit.assetId));
  const contextIds = new Set<string>();
  for (const hit of hits) {
    if (keptIds.has(hit.assetId)) {
      for (const id of hit.path.slice(1, -1)) {
        if (!keptIds.has(id)) {
          contextIds.add(id);
        }
      }
    }
  }
  const upstream = upstreamPaths(links, centreId);
  const drawn = hits.filter((hit) => keptIds.has(hit.assetId) || contextIds.has(hit.assetId)).map((hit): BlastRadiusHit => {
    const parentId = hit.path[hit.path.length - 2] ?? centreId;
    return {
      ...hit,
      parentId,
      linkStrength: strongest.get(`${parentId}\u0000${hit.assetId}`) ?? null,
      isContext: !keptIds.has(hit.assetId),
      loopPath: upstream.get(hit.assetId) ?? null,
    };
  });
  return { hits: drawn, hiddenCount: hits.length - keptIds.size };
};

export interface RadialPlacement {
  x: number,
  y: number,
  /** Radians, clockwise from the right, which is where the node's name runs. */
  angle: number,
  ring: number,
}

export interface RadialLayout {
  placements: Map<string, RadialPlacement>,
  /** The radius of each ring, the centre's 0 first. */
  radii: Array<number>,
}

const LEVEL_RANK: Record<SecurityNeedLevel, number> = { very_high: 4, high: 3, medium: 2, low: 1, not_applicable: 0 };

/** The higher an asset's overall level, the higher its rank; an unset level ranks last. */
export const levelRank = (level: SecurityNeedLevel | null | undefined): number => (level === null || level === undefined ? -1 : LEVEL_RANK[level]);

/**
 * The order a ring and its list read in: the strongest weakest link first, then the highest overall
 * level, then the name. Among the many assets a supporting asset supports directly, which share no
 * strength, the level is what tells the ones that matter.
 */
export const compareFallen = (names: ReadonlyMap<string, string>, levels: ReadonlyMap<string, SecurityNeedLevel | null>) =>
  (first: Pick<BlastRadiusHit, 'assetId' | 'weakest'>, second: Pick<BlastRadiusHit, 'assetId' | 'weakest'>): number =>
    strengthRank(second.weakest) - strengthRank(first.weakest)
    || levelRank(levels.get(second.assetId)) - levelRank(levels.get(first.assetId))
    || compareText(names.get(first.assetId) ?? '', names.get(second.assetId) ?? '');

/** Strongest link first, then the highest level, then by name, so the critical branches sit together from the top. */
const siblingOrder = (names: ReadonlyMap<string, string>, levels: ReadonlyMap<string, SecurityNeedLevel | null>) =>
  (first: BlastRadiusHit, second: BlastRadiusHit): number =>
    strengthRank(second.linkStrength) - strengthRank(first.linkStrength)
    || levelRank(levels.get(second.assetId)) - levelRank(levels.get(first.assetId))
    || compareText(names.get(first.assetId) ?? '', names.get(second.assetId) ?? '');

/**
 * Each hit on the ring of its distance, in a sector of its parent's proportional to the assets
 * hanging from it and to the room each needs on its ring, so that no branch crosses another. The rings are evenly spaced, a distance being
 * read as a radius, as far apart as the most crowded ring needs for its neighbours to sit `minArc`
 * apart along it, never closer than `ringGap` and never further than `maxRingGap`: past it a large
 * radius would fit the canvas only at a zoom where nothing reads, and a name too crowded to paint is
 * left to the hover and the list.
 */
export const radialLayout = (
  centreId: string,
  hits: ReadonlyArray<BlastRadiusHit>,
  names: ReadonlyMap<string, string>,
  ringGap: number,
  minArc: number,
  maxRingGap: number = Number.POSITIVE_INFINITY,
  levels: ReadonlyMap<string, SecurityNeedLevel | null> = new Map(),
): RadialLayout => {
  const childrenOf = new Map<string, Array<BlastRadiusHit>>();
  for (const hit of hits) {
    childrenOf.set(hit.parentId, [...(childrenOf.get(hit.parentId) ?? []), hit]);
  }
  const order = siblingOrder(names, levels);
  for (const children of childrenOf.values()) {
    children.sort(order);
  }
  // A ring's circumference grows with its distance, so a node further out needs a smaller angle.
  const weight = new Map<string, number>();
  const weigh = (id: string, ring: number): number => {
    const total = (childrenOf.get(id) ?? []).reduce((sum, child) => sum + weigh(child.assetId, ring + 1), 0);
    const own = Math.max(1 / Math.max(1, ring), total);
    weight.set(id, own);
    return own;
  };
  weigh(centreId, 0);

  const angles = new Map<string, { angle: number, ring: number }>();
  const assign = (id: string, start: number, span: number): void => {
    const children = childrenOf.get(id) ?? [];
    const total = children.reduce((sum, child) => sum + (weight.get(child.assetId) ?? 1), 0);
    let cursor = start;
    for (const child of children) {
      const share = (span * (weight.get(child.assetId) ?? 1)) / Math.max(1, total);
      angles.set(child.assetId, { angle: cursor + share / 2, ring: child.distance });
      assign(child.assetId, cursor, share);
      cursor += share;
    }
  };
  assign(centreId, -Math.PI / 2, Math.PI * 2);

  const rings = Math.max(0, ...[...angles.values()].map((entry) => entry.ring));
  let spacing = ringGap;
  for (let ring = 1; ring <= rings; ring += 1) {
    const onRing = [...angles.values()].filter((entry) => entry.ring === ring).map((entry) => entry.angle).sort((a, b) => a - b);
    if (onRing.length > 1) {
      const gaps = onRing.map((angle, index) => (index === 0 ? angle + Math.PI * 2 - onRing[onRing.length - 1] : angle - onRing[index - 1]));
      spacing = Math.max(spacing, minArc / Math.max(Math.min(...gaps), 1e-3) / ring);
    }
  }
  const ringSpacing = Math.min(spacing, Math.max(ringGap, maxRingGap));
  const radii = Array.from({ length: rings + 1 }, (_, ring) => ring * ringSpacing);
  const placements = new Map<string, RadialPlacement>([[centreId, { x: 0, y: 0, angle: 0, ring: 0 }]]);
  for (const [id, { angle, ring }] of angles) {
    placements.set(id, { x: Math.cos(angle) * radii[ring], y: Math.sin(angle) * radii[ring], angle, ring });
  }
  return { placements, radii };
};
