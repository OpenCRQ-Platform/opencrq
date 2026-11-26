import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import type { FocusHops } from '../../components/shared/column-graph-focus-hops-utils';
import type { RadialLayout, SourceBox } from '../../components/shared/radial-layout-utils';
import type { FlaggedHit } from './downstream-impact-utils';
import type { PrimaryGraphLink } from './primary-asset-graph-utils';
import { hopsReach } from '../../components/shared/column-graph-focus-hops-utils';
import { radialRings } from '../../components/shared/radial-layout-utils';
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

/**
 * What an outage of `centreId` reaches and the loops among it, in the walk every outage reading shares.
 * With `threshold`, only a return path made of links it keeps is a loop.
 */
export const blastWalk = (
  links: ReadonlyArray<PrimaryGraphLink>,
  centreId: string,
  directIds?: ReadonlyArray<string>,
  threshold?: ReadonlySet<PrimaryToPrimaryLinkStrength>,
): Array<FlaggedHit> => flagLoops(links, downstreamImpact(links, centreId, directIds), centreId, directIds, threshold);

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
    const walk = blastWalk(links, source.id, source.directIds, shown).filter((hit) => !sourceIds.has(hit.assetId));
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

/** The hits at most `reach` links from a failing asset: a hit lies further than the one it hangs from, so none is left without its parent. */
export const hitsWithin = <H extends { distance: number }>(hits: ReadonlyArray<H>, reach: FocusHops): Array<H> =>
  hits.filter((hit) => hit.distance <= hopsReach(reach));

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

/** Failing at once, the centre included: each gets a hue of its own on the graph, and a sixth would repeat one. */
export const MAX_FAILING_ASSETS = 5;

/** The nodes that are primary assets, once each and in the order given, at most `limit` of them. */
export const pickedPrimaryAssets = (nodeIds: ReadonlyArray<string>, primaryIds: ReadonlySet<string>, limit: number): Array<string> =>
  [...new Set(nodeIds)].filter((id) => primaryIds.has(id)).slice(0, limit);

/** Why a selection of `count` primary assets cannot be made to fail: none to fail, or more than `MAX_FAILING_ASSETS`. `null` when it can. */
export const failSelectionBlock = (count: number): 'none' | 'too-many' | null => {
  if (count === 0) {
    return 'none';
  }
  return count > MAX_FAILING_ASSETS ? 'too-many' : null;
};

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
 * Each hit on the ring of its distance from the centre, by `radialRings`, the siblings of a parent
 * ordered by their link's strength, then their level, then their name. Several failing assets are
 * hits of ring 0, which sit on a ring of their own, wide enough for `sourceBoxes` to keep apart.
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
): RadialLayout => radialRings(
  centreId,
  [...hits].sort(siblingOrder(names, levels)).map((hit) => ({ id: hit.assetId, parentId: hit.parentId, ring: hit.distance })),
  ringGap,
  minArc,
  maxRingGap,
  sourceBoxes,
);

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
