import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import type { ClosingLink, FlaggedHit, OutageStart } from './downstream-impact-utils';
import type { PrimaryGraphAsset, PrimaryGraphLink, PrimaryGraphModel } from './primary-asset-graph-utils';
import { overallSecurityNeed } from '../primary-assets/primary-asset-fields-utils';
import { chainRequirements, closingLinks, outageWalks, stopsThroughStrongLinks } from './downstream-impact-utils';
import { requirementsAtStake } from './primary-asset-graph-utils';

export interface ScopeSupportLink {
  supportingAssetId: string,
  primaryAssetId: string,
}

export interface AssetOutage {
  assetId: string,
  /** Every primary asset its outage stops, loops included. */
  stops: number,
  /** Those stopped through Critical or Important links, or supported directly by a supporting asset. */
  strong: number,
  /** Those of `strong` whose overall level is very high. */
  critical: number,
}

export interface ExposedRequirement {
  requirementId: string,
  /** The very high primary asset whose outage reaches it first. */
  throughAssetId: string,
  /** 0 when the requirement covers that asset itself. */
  distance: number,
}

export interface ResilienceSummary {
  primaryAssetCount: number,
  supportingAssetCount: number,
  /** The primary assets of very high overall level, those stopping the most very high ones first. */
  critical: Array<AssetOutage>,
  /** The assets whose outage alone stops several very high primary assets, those stopping the most first. */
  primaryPoints: Array<AssetOutage>,
  supportingPoints: Array<AssetOutage>,
  /** At stake through a very high primary asset and broken by no scenario, nearest first. */
  atStake: Array<ExposedRequirement>,
  /** Each looped asset counted once per primary asset whose outage brings it back, as the outage cards count them. */
  loopCount: number,
  loopedAssetCount: number,
  /** The links closing those loops, summed over the outage cards, most loops first. */
  closing: Array<ClosingLink>,
}

/**
 * The very high primary assets an outage must stop to make a point of failure: most supporting
 * assets support several processes directly, so a bar on every stopped asset would keep most of them.
 */
export const SINGLE_POINT_MIN_CRITICAL = 2;

const STRENGTH_RANK: Record<PrimaryToPrimaryLinkStrength, number> = { unknown: 0, minor: 1, important: 2, critical: 3 };

const isVeryHigh = (asset: PrimaryGraphAsset): boolean => overallSecurityNeed(asset) === 'very_high';

const outageOf = (assetId: string, hits: ReadonlyArray<FlaggedHit>, veryHighIds: ReadonlySet<string>): AssetOutage => {
  const strong = hits.filter(stopsThroughStrongLinks);
  return { assetId, stops: hits.length, strong: strong.length, critical: strong.filter((hit) => veryHighIds.has(hit.assetId)).length };
};

const byReach = (nameOf: (assetId: string) => string) => (first: AssetOutage, second: AssetOutage): number =>
  second.critical - first.critical || second.strong - first.strong || second.stops - first.stops || compareText(nameOf(first.assetId), nameOf(second.assetId));

/**
 * The resilience of a risk scope, read by the walk of the outage cards run once over every asset,
 * the links indexed once for all of them. `model` is the scope's graph with every asset kept and
 * the requirements layer on, `brokenIds` the requirements a scenario of the scope breaks.
 */
export const resilienceSummary = (
  assets: ReadonlyArray<PrimaryGraphAsset>,
  links: ReadonlyArray<PrimaryGraphLink>,
  supports: ReadonlyArray<ScopeSupportLink>,
  model: PrimaryGraphModel,
  brokenIds: ReadonlySet<string>,
  nameOf: (assetId: string) => string,
): ResilienceSummary => {
  const assetIds = new Set(assets.map((asset) => asset.id));
  const veryHighIds = new Set(assets.filter(isVeryHigh).map((asset) => asset.id));
  const supported = new Map<string, Array<string>>();
  for (const link of supports) {
    if (assetIds.has(link.primaryAssetId)) {
      supported.set(link.supportingAssetId, [...(supported.get(link.supportingAssetId) ?? []), link.primaryAssetId]);
    }
  }
  const starts: Array<OutageStart> = [
    ...assets.map((asset) => ({ assetId: asset.id })),
    ...[...supported].map(([assetId, directIds]) => ({ assetId, directIds })),
  ];
  const walks = outageWalks(links, starts);
  const hitsOf = (assetId: string): Array<FlaggedHit> => walks.get(assetId) ?? [];
  const compare = byReach(nameOf);

  const primaryOutages = assets.map((asset) => outageOf(asset.id, hitsOf(asset.id), veryHighIds));
  const supportingOutages = [...supported.keys()].map((assetId) => outageOf(assetId, hitsOf(assetId), veryHighIds));
  const critical = primaryOutages.filter((outage) => veryHighIds.has(outage.assetId)).sort(compare);

  const atStake = new Map<string, ExposedRequirement>();
  for (const { assetId } of critical) {
    for (const entry of chainRequirements(requirementsAtStake(model, assetId), hitsOf(assetId))) {
      const requirementId = entry.node.id;
      const known = atStake.get(requirementId);
      if (!brokenIds.has(requirementId) && (known === undefined || entry.distance < known.distance)) {
        atStake.set(requirementId, { requirementId, throughAssetId: assetId, distance: entry.distance });
      }
    }
  }
  const requirementName = new Map(model.requirements.map((node) => [node.id, node.requirement.name]));

  const closing = new Map<string, ClosingLink>();
  const looped = new Set<string>();
  let loopCount = 0;
  for (const asset of assets) {
    const loops = hitsOf(asset.id).filter((hit) => hit.loopPath !== null);
    loopCount += loops.length;
    for (const hit of loops) {
      looped.add(hit.assetId);
    }
    for (const link of closingLinks(links, loops)) {
      const key = `${link.dependentId}>${link.providerId}`;
      closing.set(key, { ...link, count: (closing.get(key)?.count ?? 0) + link.count });
    }
  }

  return {
    primaryAssetCount: assets.length,
    supportingAssetCount: supported.size,
    critical,
    primaryPoints: primaryOutages.filter((outage) => outage.critical >= SINGLE_POINT_MIN_CRITICAL).sort(compare),
    supportingPoints: supportingOutages.filter((outage) => outage.critical >= SINGLE_POINT_MIN_CRITICAL).sort(compare),
    atStake: [...atStake.values()].sort((first, second) => first.distance - second.distance
      || compareText(requirementName.get(first.requirementId) ?? '', requirementName.get(second.requirementId) ?? '')),
    loopCount,
    loopedAssetCount: looped.size,
    closing: [...closing.values()].sort((first, second) => second.count - first.count
      || STRENGTH_RANK[first.strength] - STRENGTH_RANK[second.strength]
      || compareText(nameOf(first.dependentId), nameOf(second.dependentId))),
  };
};
