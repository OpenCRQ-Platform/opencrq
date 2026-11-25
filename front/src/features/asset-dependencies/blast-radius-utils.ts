import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import type { FlaggedHit } from './downstream-impact-utils';
import type { PrimaryGraphLink } from './primary-asset-graph-utils';
import { downstreamImpact, flagLoops } from './downstream-impact-utils';

const STRENGTH_RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

/** `null` is a supporting asset's own link to a primary asset, which carries a role and no strength: it weakens nothing. */
const strengthRank = (strength: PrimaryToPrimaryLinkStrength | null): number => (strength === null ? 4 : STRENGTH_RANK[strength]);

export interface BlastRadiusHit extends FlaggedHit {
  /** The asset before this one on its path: the centre for the first ring. */
  parentId: string,
  /** The link from `parentId` to this asset, the strongest when several join them; `null` for a supporting asset's own link. */
  linkStrength: PrimaryToPrimaryLinkStrength | null,
  /** Under the threshold, drawn only because an asset kept hangs from it. */
  isContext: boolean,
  /** The failing assets whose outage reaches this one within the threshold. */
  reachedBy: Array<string>,
}

export interface BlastRadius {
  hits: Array<BlastRadiusHit>,
  /** Reached, but only through a link weaker than the threshold keeps. */
  hiddenCount: number,
}

/** What an outage of `centreId` reaches and the loops among it, in the walk every outage reading shares. */
export const blastWalk = (
  links: ReadonlyArray<PrimaryGraphLink>,
  centreId: string,
  directIds?: ReadonlyArray<string>,
): Array<FlaggedHit> => flagLoops(links, downstreamImpact(links, centreId, directIds), centreId, directIds);

/**
 * The hits a threshold keeps: each whose weakest link it shows, and the assets on their paths, kept
 * as context when under it themselves so that nothing kept floats free of the centre.
 */
export const blastRadius = (
  links: ReadonlyArray<PrimaryGraphLink>,
  centreId: string,
  hits: ReadonlyArray<FlaggedHit>,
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
  const passes = (hit: FlaggedHit): boolean => hit.weakest === null || shown.has(hit.weakest);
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
  const drawn = hits.filter((hit) => keptIds.has(hit.assetId) || contextIds.has(hit.assetId)).map((hit): BlastRadiusHit => {
    const parentId = hit.path[hit.path.length - 2] ?? centreId;
    return {
      ...hit,
      parentId,
      linkStrength: strongest.get(`${parentId}\u0000${hit.assetId}`) ?? null,
      isContext: !keptIds.has(hit.assetId),
      reachedBy: keptIds.has(hit.assetId) ? [centreId] : [],
    };
  });
  return { hits: drawn, hiddenCount: hits.length - keptIds.size };
};

/**
 * How many primary assets fall if each of `assetIds` fails alone: the hits of the shared outage walk
 * whose weakest link `shown` keeps, as `blastRadius` keeps them, context left out.
 */
export const fallingCounts = (
  links: ReadonlyArray<PrimaryGraphLink>,
  assetIds: ReadonlyArray<string>,
  shown: ReadonlySet<PrimaryToPrimaryLinkStrength>,
): Map<string, number> => new Map(assetIds.map((id) => [
  id,
  downstreamImpact(links, id).filter((hit) => hit.weakest === null || shown.has(hit.weakest)).length,
]));

/** A failing asset: a primary asset, or a supporting asset starting from the primary assets it supports. */
export interface FailingAsset {
  id: string,
  directIds?: ReadonlyArray<string>,
}

const isCloser = (candidate: BlastRadiusHit, current: BlastRadiusHit): boolean =>
  candidate.distance !== current.distance
    ? candidate.distance < current.distance
    : candidate.isContext !== current.isContext
      ? !candidate.isContext
      : strengthRank(candidate.weakest) > strengthRank(current.weakest);

/**
 * The radius of several assets failing at once: each asset reached at its shortest distance from any
 * of them, along that one's path, and `reachedBy` every one that reaches it within the threshold.
 * A failing asset is never a hit of another: it is already down.
 */
export const combinedBlastRadius = (
  links: ReadonlyArray<PrimaryGraphLink>,
  sources: ReadonlyArray<FailingAsset>,
  shown: ReadonlySet<PrimaryToPrimaryLinkStrength>,
): BlastRadius => {
  const sourceIds = new Set(sources.map((source) => source.id));
  const merged = new Map<string, BlastRadiusHit>();
  const walked = new Set<string>();
  for (const source of sources) {
    const walk = blastWalk(links, source.id, source.directIds).filter((hit) => !sourceIds.has(hit.assetId));
    walk.forEach((hit) => walked.add(hit.assetId));
    for (const hit of blastRadius(links, source.id, walk, shown).hits) {
      const current = merged.get(hit.assetId);
      const reachedBy = [...(current?.reachedBy ?? []), ...hit.reachedBy];
      merged.set(hit.assetId, current === undefined || isCloser(hit, current) ? { ...hit, reachedBy } : { ...current, reachedBy });
    }
  }
  const hits = [...merged.values()].map((hit) => ({ ...hit, isContext: hit.reachedBy.length === 0 }));
  return { hits, hiddenCount: walked.size - hits.filter((hit) => !hit.isContext).length };
};

export type StrengthTally = Record<PrimaryToPrimaryLinkStrength | 'direct', number>;

/**
 * The assets the outages reach, each counted once, under the strongest weakest link any of them
 * reaches it by, so that with every strength shown the counts add up to what falls. A failing asset
 * is left out, being down already.
 */
export const strengthTally = (walks: ReadonlyArray<ReadonlyArray<Pick<FlaggedHit, 'assetId' | 'weakest'>>>, failingIds: ReadonlySet<string>): StrengthTally => {
  const strongest = new Map<string, PrimaryToPrimaryLinkStrength | null>();
  for (const hit of walks.flat()) {
    const current = strongest.get(hit.assetId);
    if (!failingIds.has(hit.assetId) && (current === undefined || strengthRank(hit.weakest) > strengthRank(current))) {
      strongest.set(hit.assetId, hit.weakest);
    }
  }
  const tally: StrengthTally = { critical: 0, important: 0, minor: 0, unknown: 0, direct: 0 };
  for (const strength of strongest.values()) {
    tally[strength ?? 'direct'] += 1;
  }
  return tally;
};

/** The failing assets the outage of another one reaches: down already, so counted as failing rather than fallen. */
export const failingReachedByAnother = (walks: ReadonlyMap<string, ReadonlyArray<Pick<FlaggedHit, 'assetId'>>>): Array<string> =>
  [...walks.keys()].filter((id) => [...walks].some(([otherId, walk]) => otherId !== id && walk.some((hit) => hit.assetId === id)));

/** A requirement at stake and the asset whose outage reaches it: a failing asset itself, or a hit. */
export interface RequirementAnchor {
  requirementId: string,
  parentId: string,
}

/** A requirement's id in a layout, which never collides with an asset's. */
export const requirementSlotId = (requirementId: string): string => `req:${requirementId}`;

/**
 * Hits for `radialLayout` hanging each requirement one ring past its parent. A parent absent from
 * `hits` is a failing asset, on ring 0.
 */
export const requirementSlots = (anchors: ReadonlyArray<RequirementAnchor>, hits: ReadonlyArray<BlastRadiusHit>): Array<BlastRadiusHit> => {
  const distances = new Map(hits.map((hit) => [hit.assetId, hit.distance]));
  return anchors.map((anchor) => ({
    assetId: requirementSlotId(anchor.requirementId),
    distance: (distances.get(anchor.parentId) ?? 0) + 1,
    path: [],
    weakest: null,
    loopPath: null,
    parentId: anchor.parentId,
    linkStrength: null,
    isContext: false,
    reachedBy: [],
  }));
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

/** Failing at once, the centre included: each gets a hue of its own on the graph, and a sixth would repeat one. */
export const MAX_FAILING_ASSETS = 5;

/** The nodes that are primary assets, once each and in the order given, at most `limit` of them. */
export const pickedPrimaryAssets = (nodeIds: ReadonlyArray<string>, primaryIds: ReadonlySet<string>, limit: number): Array<string> =>
  [...new Set(nodeIds)].filter((id) => primaryIds.has(id)).slice(0, limit);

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

/** What a failing asset's node and the name under it cover about its centre, in graph units. */
export interface SourceBox {
  halfWidth: number,
  above: number,
  below: number,
}

const SOURCE_MARGIN = 16;

const sourceBoxesOverlap = (first: { x: number, y: number, box: SourceBox }, second: { x: number, y: number, box: SourceBox }): boolean =>
  Math.abs(first.x - second.x) < first.box.halfWidth + second.box.halfWidth + SOURCE_MARGIN
  && first.y - first.box.above < second.y + second.box.below + SOURCE_MARGIN
  && second.y - second.box.above < first.y + first.box.below + SOURCE_MARGIN;

/** The least radius, from `least`, at which failing assets at `angles` keep their boxes apart. */
export const sourceRingRadius = (angles: ReadonlyArray<number>, boxes: ReadonlyArray<SourceBox>, least: number): number => {
  let radius = Math.max(1, least);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const placed = angles.map((angle, index) => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, box: boxes[index] }));
    if (!placed.some((first, index) => placed.slice(index + 1).some((second) => sourceBoxesOverlap(first, second)))) {
      return radius;
    }
    radius *= 1.1;
  }
  return radius;
};

/**
 * The angle, among `candidates` spread clockwise from the top, of the first point of the circle of
 * `radius` at least `clearance` from every point, or of the one furthest from them when none is.
 */
export const freestAngle = (radius: number, points: ReadonlyArray<{ x: number, y: number }>, candidates: number, clearance: number): number => {
  let best = { angle: -Math.PI / 2, room: -1 };
  for (let index = 0; index < candidates; index += 1) {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / candidates;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    const room = Math.min(Number.POSITIVE_INFINITY, ...points.map((point) => Math.hypot(point.x - x, point.y - y)));
    if (room >= clearance) {
      return angle;
    }
    if (room > best.room) {
      best = { angle, room };
    }
  }
  return best.angle;
};

/**
 * Each hit on the ring of its distance, in a sector of its parent's proportional to the assets
 * hanging from it and to the room each needs on its ring, so that no branch crosses another. The rings are evenly spaced, a distance being
 * read as a radius, as far apart as the most crowded ring needs for its neighbours to sit `minArc`
 * apart along it, never closer than `ringGap` and never further than `maxRingGap`: past it a large
 * radius would fit the canvas only at a zoom where nothing reads, and a name too crowded to paint is
 * left to the hover and the list. The first ring alone may reach twice `maxRingGap`, since nodes
 * crowded there are pushed in onto the centre. Several failing assets sit on a ring of their own,
 * wide enough for `sourceBoxes` to keep apart.
 */
export const radialLayout = (
  centreId: string,
  hits: ReadonlyArray<BlastRadiusHit>,
  names: ReadonlyMap<string, string>,
  ringGap: number,
  minArc: number,
  maxRingGap: number = Number.POSITIVE_INFINITY,
  levels: ReadonlyMap<string, SecurityNeedLevel | null> = new Map(),
  sourceBoxes: ReadonlyMap<string, SourceBox> = new Map(),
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
  const needs = Array.from({ length: rings + 1 }, (_, ring) => {
    const onRing = [...angles.values()].filter((entry) => entry.ring === ring).map((entry) => entry.angle).sort((a, b) => a - b);
    if (ring === 0 || onRing.length < 2) {
      return ringGap;
    }
    const gaps = onRing.map((angle, index) => (index === 0 ? angle + Math.PI * 2 - onRing[onRing.length - 1] : angle - onRing[index - 1]));
    return minArc / Math.max(Math.min(...gaps), 1e-3) / ring;
  });
  const cap = Math.max(ringGap, maxRingGap);
  const ringSpacing = Math.min(Math.max(ringGap, ...needs.slice(1)), cap);
  const firstRing = Math.min(Math.max(ringSpacing, needs[1] ?? 0), cap * 2);
  const sources = [...angles].filter(([, entry]) => entry.ring === 0);
  const inner = sources.length > 1
    ? sourceRingRadius(
      sources.map(([, entry]) => entry.angle),
      sources.map(([id]) => sourceBoxes.get(id) ?? { halfWidth: minArc / 2, above: minArc / 2, below: minArc / 2 }),
      ringGap / 2,
    )
    : 0;
  const sourceReach = Math.max(0, ...sources.map(([id]) => sourceBoxes.get(id)?.below ?? 0));
  const radii = Array.from({ length: rings + 1 }, (_, ring) => (ring === 0 ? inner : inner + sourceReach + firstRing + (ring - 1) * ringSpacing));
  const placements = new Map<string, RadialPlacement>([[centreId, { x: 0, y: 0, angle: 0, ring: 0 }]]);
  for (const [id, { angle, ring }] of angles) {
    placements.set(id, { x: Math.cos(angle) * radii[ring], y: Math.sin(angle) * radii[ring], angle, ring });
  }
  return { placements, radii };
};

/**
 * Of a hit's `loopPath`, the asset needing it back, which closes the loop, and the nearest one of the
 * path back to the failing asset that is drawn, `drawn` holding the ids on the drawing.
 */
export const loopReturn = (loopPath: ReadonlyArray<string>, drawn: ReadonlySet<string>): { partnerId: string, drawnId: string | null } => {
  const before = loopPath.slice(0, -1);
  return {
    partnerId: before.at(-1) ?? loopPath[0] ?? '',
    drawnId: [...before].reverse().find((id) => drawn.has(id)) ?? null,
  };
};

/**
 * Of a loop path read in reverse, which starts at the hit and ends at the asset its outage takes down
 * and it also needs, that asset, and the nearest one of the path back to it that is drawn.
 */
export const loopNeeded = (loopPath: ReadonlyArray<string>, drawn: ReadonlySet<string>): { neededId: string, drawnId: string | null } => ({
  neededId: loopPath.at(-1) ?? '',
  drawnId: [...loopPath.slice(1)].reverse().find((id) => drawn.has(id)) ?? null,
});

/** One asset on the way an outage travels, with the link it is reached by: `null` for the first, and for a supporting asset's own link. */
export interface OutageStep {
  id: string,
  strength: PrimaryToPrimaryLinkStrength | null,
}

/** The path from the failing asset to `hit`, each asset after the first with the link that reaches it. */
export const outageChain = (hit: Pick<BlastRadiusHit, 'path'>, hits: ReadonlyArray<Pick<BlastRadiusHit, 'assetId' | 'linkStrength'>>): Array<OutageStep> => {
  const strengthOf = new Map(hits.map((candidate) => [candidate.assetId, candidate.linkStrength]));
  return hit.path.map((id, index) => ({ id, strength: index === 0 ? null : strengthOf.get(id) ?? null }));
};
