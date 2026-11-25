import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { BlastRadius } from '../asset-dependencies/blast-radius-utils';
import type { FlaggedHit } from '../asset-dependencies/downstream-impact-utils';
import type { PrimaryGraphLink, PrimaryGraphModel } from '../asset-dependencies/primary-asset-graph-utils';
import { blastRadius, blastWalk } from '../asset-dependencies/blast-radius-utils';
import { assetsPuttingAtStake } from './requirement-reach-utils';

const STRENGTH_RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

/**
 * The primary assets whose outage puts the requirement at stake, as the hits of a blast radius rooted
 * on it: its targets on ring 1, every other asset one ring past the next asset on its way to the target
 * it reaches, `path` running from the requirement out to the asset. `weakest` is that of the outage's
 * walk to the target, and `loopPath` is set when the asset also depends on an asset its outage takes
 * down on the way, as the forward walk flags it.
 */
export const requirementBlastWalk = (
  model: PrimaryGraphModel,
  links: ReadonlyArray<PrimaryGraphLink>,
  assetIds: ReadonlyArray<string>,
  requirementId: string,
): Array<FlaggedHit> => {
  const rows = assetsPuttingAtStake(model, links, assetIds, requirementId);
  const atStake = new Set(rows.map((row) => row.assetId));
  const parentOf = new Map<string, string>();
  const loopOf = new Map<string, Array<string> | null>();
  for (const row of rows) {
    if (row.reach.kind === 'own') {
      parentOf.set(row.assetId, requirementId);
      loopOf.set(row.assetId, null);
      continue;
    }
    const target = row.reach.assetId;
    const walk = blastWalk(links, row.assetId);
    const towards = walk.find((hit) => hit.assetId === target)?.path ?? [row.assetId, target];
    const next = towards[1] ?? target;
    parentOf.set(row.assetId, atStake.has(next) ? next : atStake.has(target) ? target : requirementId);
    const onTheWay = new Set(towards.slice(1));
    loopOf.set(row.assetId, walk.find((hit) => onTheWay.has(hit.assetId) && hit.loopPath !== null)?.loopPath ?? null);
  }
  const paths = new Map<string, Array<string>>();
  const pathOf = (assetId: string, seen: ReadonlySet<string>): Array<string> => {
    const known = paths.get(assetId);
    if (known !== undefined) {
      return known;
    }
    const parentId = parentOf.get(assetId) ?? requirementId;
    const path = parentId === requirementId || seen.has(parentId)
      ? [requirementId, assetId]
      : [...pathOf(parentId, new Set([...seen, assetId])), assetId];
    paths.set(assetId, path);
    return path;
  };
  return rows.map((row) => ({
    assetId: row.assetId,
    distance: row.distance + 1,
    path: pathOf(row.assetId, new Set([row.assetId])),
    weakest: row.weakest,
    loopPath: loopOf.get(row.assetId) ?? null,
  }));
};

/**
 * The hits of `requirementBlastWalk` the threshold keeps, by the forward reading's rule, each line
 * inked by the strongest link from the asset nearer the requirement to it, which depends on it.
 */
export const requirementBlastRadius = (
  links: ReadonlyArray<PrimaryGraphLink>,
  requirementId: string,
  walk: ReadonlyArray<FlaggedHit>,
  shown: ReadonlySet<PrimaryToPrimaryLinkStrength>,
): BlastRadius => {
  const strongest = new Map<string, PrimaryToPrimaryLinkStrength>();
  for (const link of links) {
    const key = `${link.dependentAssetId}\u0000${link.providerAssetId}`;
    const current = strongest.get(key);
    if (current === undefined || STRENGTH_RANK[link.strength] > STRENGTH_RANK[current]) {
      strongest.set(key, link.strength);
    }
  }
  const radius = blastRadius(links, requirementId, walk, shown);
  return {
    ...radius,
    hits: radius.hits.map((hit) => ({
      ...hit,
      linkStrength: hit.parentId === requirementId ? null : strongest.get(`${hit.parentId}\u0000${hit.assetId}`) ?? null,
    })),
  };
};
