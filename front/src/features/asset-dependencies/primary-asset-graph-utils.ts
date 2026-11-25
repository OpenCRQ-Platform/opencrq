import type { PrimaryToPrimaryLinkStrength, SecurityNeedCriterion, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import type { RequirementCriterion } from '../requirements/requirements-utils';
import type { DependencyFocus } from './dependency-graph-utils';
import type { ResourceTypedLink } from './primary-to-primary-links-utils';
import { overallSecurityNeed } from '../primary-assets/primary-asset-fields-utils';
import { protectedCriteria } from '../requirements/requirements-utils';
import { focusOnNode, layoutColumns } from './dependency-graph-utils';
import { filterLinksByResourceType } from './primary-to-primary-links-utils';

export interface GraphBusinessResource {
  id: string,
  code: string,
  name: string,
}

export type PrimaryGraphAsset = Record<SecurityNeedCriterion, SecurityNeedLevel | null> & {
  id: string,
  name: string,
  businessFunction: string | null,
  businessValueCategories: ReadonlyArray<{ id: string }>,
};

export interface GraphRequirement {
  id: string,
  name: string,
  interestedParty: string,
  protectsConfidentiality: boolean,
  protectsIntegrity: boolean,
  protectsAvailability: boolean,
  primaryAssets: ReadonlyArray<{ id: string }>,
  businessValueCategories: ReadonlyArray<GraphBusinessResource>,
}

export interface PrimaryGraphLink extends ResourceTypedLink {
  id: string,
  dependentAssetId: string,
  providerAssetId: string,
  strength: PrimaryToPrimaryLinkStrength,
}

export interface PrimaryGraphNode {
  id: string,
  /** The column, dependents on the left of what they depend on. */
  level: number,
  asset: PrimaryGraphAsset,
  overallLevel: SecurityNeedLevel | null,
  /** Drawn only as the direct neighbour of an asset the filters keep. */
  outsideFilters: boolean,
}

/**
 * One drawn line: a link, or the two opposite links of a mutual dependency, which `edgeCurve` would
 * draw on top of each other. `source` is the dependent, where the head points.
 */
export interface PrimaryGraphEdge {
  /** The smaller of its links' ids, so a refetch returning them in another order keeps a selection. */
  id: string,
  source: string,
  target: string,
  /** The one running from `source` to `target` first. */
  links: Array<PrimaryGraphLink>,
}

/** In the leftmost column, after the dependents, since an outage reaches it the way it reaches them. */
export interface RequirementGraphNode {
  id: string,
  level: number,
  requirement: GraphRequirement,
  criteria: Array<RequirementCriterion>,
  /** Broken by at least one scenario of the risk scope. */
  broken: boolean,
}

/**
 * A requirement and one primary asset it covers. `source` is the requirement, where the head points,
 * as an outage of the asset reaches it. A business resource target is unfolded into one link per
 * asset carrying the resource, never drawn as a node of its own.
 */
export interface RequirementGraphLink {
  id: string,
  source: string,
  target: string,
  requirementId: string,
  /** The requirement names the asset itself. */
  direct: boolean,
  /** The targeted business resources the asset carries. */
  resources: Array<GraphBusinessResource>,
}

export interface PrimaryGraphModel {
  nodes: Array<PrimaryGraphNode>,
  edges: Array<PrimaryGraphEdge>,
  /** Empty with the requirements layer off. */
  requirements: Array<RequirementGraphNode>,
  requirementLinks: Array<RequirementGraphLink>,
  /** The kept assets neither linked to another primary asset nor kept by a drawn requirement, which are never drawn. */
  unlinkedCount: number,
}

export interface PrimaryGraphFilters {
  /** The assets the list's own filters keep. */
  keptIds: ReadonlySet<string>,
  hiddenStrengths: ReadonlySet<PrimaryToPrimaryLinkStrength>,
  resourceType: string,
}

export interface RequirementLayer {
  requirements: ReadonlyArray<GraphRequirement>,
  brokenIds: ReadonlySet<string>,
  hiddenCriteria: ReadonlySet<RequirementCriterion>,
}

export const linksOfKeptAssets = <Link extends PrimaryGraphLink>(links: ReadonlyArray<Link>, keptIds: ReadonlySet<string>): Array<Link> =>
  links.filter((link) => keptIds.has(link.dependentAssetId) || keptIds.has(link.providerAssetId));

/** Taken before the strength filter, so a chip that hides its links still says how many it hides. */
export const strengthCounts = (links: ReadonlyArray<PrimaryGraphLink>): Record<PrimaryToPrimaryLinkStrength, number> => {
  const counts: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 0, important: 0, minor: 0, unknown: 0 };
  for (const link of links) {
    counts[link.strength] += 1;
  }
  return counts;
};

/** The strongest of a mutual dependency's two strengths, `unknown` only when both are. */
export const edgeStrength = (edge: PrimaryGraphEdge): PrimaryToPrimaryLinkStrength =>
  PRIMARY_TO_PRIMARY_LINK_STRENGTHS.find((strength) => edge.links.some((link) => link.strength === strength)) ?? 'unknown';

const mergeMutualLinks = (links: ReadonlyArray<PrimaryGraphLink>): Array<PrimaryGraphEdge> => {
  const byEnds = new Map(links.map((link) => [`${link.dependentAssetId}\u0000${link.providerAssetId}`, link]));
  const merged = new Set<string>();
  const edges: Array<PrimaryGraphEdge> = [];
  for (const link of links) {
    if (merged.has(link.id)) {
      continue;
    }
    const reverse = byEnds.get(`${link.providerAssetId}\u0000${link.dependentAssetId}`);
    const [first, second] = reverse !== undefined && reverse.id < link.id ? [reverse, link] : [link, reverse];
    if (second !== undefined) {
      merged.add(first.id);
      merged.add(second.id);
    }
    edges.push({
      id: first.id,
      source: first.dependentAssetId,
      target: first.providerAssetId,
      links: second === undefined ? [first] : [first, second],
    });
  }
  return edges;
};

interface Coverage {
  direct: boolean,
  resources: Array<GraphBusinessResource>,
}

/** Each asset a requirement covers, directly or through the business resources it carries. */
export const requirementCoverage = (requirement: GraphRequirement, assets: ReadonlyArray<PrimaryGraphAsset>): Map<string, Coverage> => {
  const direct = new Set(requirement.primaryAssets.map((target) => target.id));
  const coverage = new Map<string, Coverage>();
  for (const asset of assets) {
    const carried = new Set(asset.businessValueCategories.map((resource) => resource.id));
    const resources = requirement.businessValueCategories.filter((resource) => carried.has(resource.id));
    if (direct.has(asset.id) || resources.length > 0) {
      coverage.set(asset.id, { direct: direct.has(asset.id), resources });
    }
  }
  return coverage;
};

const protectsShownCriterion = (requirement: GraphRequirement, hidden: ReadonlySet<RequirementCriterion>): boolean =>
  protectedCriteria(requirement).some((criterion) => !hidden.has(criterion));

/** Taken before the criterion filter, so a chip that hides requirements still says how many it hides. */
export const criterionCounts = (requirements: ReadonlyArray<GraphRequirement>): Record<RequirementCriterion, number> => {
  const counts: Record<RequirementCriterion, number> = { confidentiality: 0, integrity: 0, availability: 0 };
  for (const requirement of requirements) {
    for (const criterion of protectedCriteria(requirement)) {
      counts[criterion] += 1;
    }
  }
  return counts;
};

/**
 * Every link touching a kept asset and passing the strength and resource type filters, and both of
 * its ends: an end the list's filters leave out is drawn as context, one step away and no further.
 * With the requirements layer, each requirement protecting a shown criterion is linked to every
 * asset it covers among those drawn and those the list's filters keep, and keeps them drawn.
 */
export const buildPrimaryAssetGraph = (
  assets: ReadonlyArray<PrimaryGraphAsset>,
  links: ReadonlyArray<PrimaryGraphLink>,
  filters: PrimaryGraphFilters,
  layer?: RequirementLayer,
): PrimaryGraphModel => {
  const assetIds = new Set(assets.map((asset) => asset.id));
  const linkedIds = new Set(links.flatMap((link) => [link.dependentAssetId, link.providerAssetId]));

  // The two lists come from two queries, which a refresh can briefly leave out of step.
  const drawn = filterLinksByResourceType(linksOfKeptAssets(links, filters.keptIds), filters.resourceType)
    .filter((link) => !filters.hiddenStrengths.has(link.strength)
      && assetIds.has(link.dependentAssetId) && assetIds.has(link.providerAssetId));
  const dependencyDrawnIds = new Set(drawn.flatMap((link) => [link.dependentAssetId, link.providerAssetId]));

  const requirementNodes: Array<RequirementGraphNode> = [];
  const requirementLinks: Array<RequirementGraphLink> = [];
  for (const requirement of layer?.requirements ?? []) {
    if (!protectsShownCriterion(requirement, layer?.hiddenCriteria ?? new Set())) {
      continue;
    }
    const own = [...requirementCoverage(requirement, assets)]
      .filter(([assetId]) => dependencyDrawnIds.has(assetId) || filters.keptIds.has(assetId))
      .map(([assetId, { direct, resources }]) => ({
        id: `${requirement.id}>${assetId}`,
        source: requirement.id,
        target: assetId,
        requirementId: requirement.id,
        direct,
        resources,
      }));
    if (own.length > 0) {
      requirementLinks.push(...own);
      requirementNodes.push({
        id: requirement.id,
        level: 0,
        requirement,
        criteria: protectedCriteria(requirement),
        broken: layer?.brokenIds.has(requirement.id) ?? false,
      });
    }
  }
  const requirementKeptIds = new Set(requirementLinks.map((link) => link.target));
  const unlinkedCount = assets.filter((asset) => filters.keptIds.has(asset.id)
    && !linkedIds.has(asset.id) && !requirementKeptIds.has(asset.id)).length;

  const drawnAssets = assets.filter((asset) => dependencyDrawnIds.has(asset.id) || requirementKeptIds.has(asset.id));
  const providerIds = new Set(drawn.map((link) => link.providerAssetId));
  const columns = layoutColumns(
    drawnAssets.filter((asset) => !providerIds.has(asset.id)).map((asset) => asset.id),
    drawnAssets.map((asset) => asset.id),
    drawn.map((link) => ({ source: link.dependentAssetId, target: link.providerAssetId })),
  );
  const assetColumnShift = requirementNodes.length > 0 ? 1 : 0;

  return {
    nodes: drawnAssets.map((asset) => ({
      id: asset.id,
      level: (columns.get(asset.id) ?? 0) + assetColumnShift,
      asset,
      overallLevel: overallSecurityNeed(asset),
      outsideFilters: !filters.keptIds.has(asset.id),
    })),
    edges: mergeMutualLinks(drawn),
    requirements: requirementNodes,
    requirementLinks,
    unlinkedCount,
  };
};

/**
 * One entry per stored link, so a mutual dependency is walked both ways. A requirement link runs
 * from the requirement as a dependency runs from the dependent: walking an asset's dependents
 * reaches the requirements on them, and walking its providers never comes back down to theirs.
 */
export const graphFocusLinks = (model: PrimaryGraphModel): Array<{ id: string, source: string, target: string }> => [
  ...model.edges.flatMap((edge) => edge.links.map((link) => ({
    id: link.id,
    source: link.dependentAssetId,
    target: link.providerAssetId,
  }))),
  ...model.requirementLinks.map(({ id, source, target }) => ({ id, source, target })),
];

export type RequirementReach =
  | { kind: 'own', direct: boolean, resources: Array<GraphBusinessResource> }
  | { kind: 'dependent', assetId: string };

export interface RequirementAtStake {
  node: RequirementGraphNode,
  reach: RequirementReach,
}

/**
 * The requirements an outage of the asset puts at stake: those covering it, then those covering its
 * dependents, transitively, each reached through the nearest dependent it covers. At stake, not
 * broken: no breach is computed along the chain.
 */
export const requirementsAtStake = (model: PrimaryGraphModel, assetId: string, focus?: DependencyFocus): Array<RequirementAtStake> => {
  const { nodeRings: rings, nodeDirections } = focus ?? focusOnNode({ links: graphFocusLinks(model) }, assetId);
  const ringOf = (id: string): number => rings.get(id) ?? Number.POSITIVE_INFINITY;
  const entries: Array<RequirementAtStake & { ring: number }> = [];
  for (const node of model.requirements) {
    if (!rings.has(node.id)) {
      continue;
    }
    const covered = model.requirementLinks.filter((link) => link.requirementId === node.id);
    const own = covered.find((link) => link.target === assetId);
    if (own !== undefined) {
      entries.push({ node, reach: { kind: 'own', direct: own.direct, resources: own.resources }, ring: 0 });
      continue;
    }
    const nearest = covered
      .filter((link) => nodeDirections.get(link.target) === 'dependent')
      .sort((first, second) => ringOf(first.target) - ringOf(second.target))
      .at(0);
    if (nearest !== undefined) {
      entries.push({ node, reach: { kind: 'dependent', assetId: nearest.target }, ring: ringOf(nearest.target) });
    }
  }
  return entries
    .sort((first, second) => first.ring - second.ring || compareText(first.node.requirement.name, second.node.requirement.name))
    .map(({ node, reach }) => ({ node, reach }));
};
