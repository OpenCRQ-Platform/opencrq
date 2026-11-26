import type { PrimaryToPrimaryLinkStrength, SecurityNeedCriterion, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import type { RequirementCriterion } from '../requirements/requirements-utils';
import type { ResourceTypedLink } from './primary-to-primary-links-utils';
import type { DrawnScenario, GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import { legendTouchedIds, legendTypeCount } from '../../components/shared/column-graph-legend-gesture-utils';
import { overallSecurityNeed } from '../primary-assets/primary-asset-fields-utils';
import { protectedCriteria } from '../requirements/requirements-utils';
import { scenarioBreakLinkId, scenarioHitLinkId, scenariosToDraw } from '../risk-scenarios/graph/scenario-graph-utils';
import { layoutColumns } from './dependency-graph-utils';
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
  interestedParties: ReadonlyArray<{ id: string, name: string }>,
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
  /** Set by `packColumns`, which leaves no height to the forces. */
  pinnedY?: number,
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
  pinnedY?: number,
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

/** In the rightmost column: an outage starts at the scenario and travels left to the assets and the requirements. */
export interface ScenarioGraphNode {
  id: string,
  level: number,
  pinnedY?: number,
  scenario: GraphRiskScenario,
}

/**
 * A scenario and one primary asset it targets, or one requirement it breaks. `source` is the asset or
 * the requirement, where the head points, and `target` the scenario.
 */
export interface ScenarioGraphLink {
  id: string,
  source: string,
  target: string,
  scenarioId: string,
  kind: 'hits' | 'breaks',
}

export interface PrimaryGraphModel {
  nodes: Array<PrimaryGraphNode>,
  edges: Array<PrimaryGraphEdge>,
  /** Empty with the requirements layer off. */
  requirements: Array<RequirementGraphNode>,
  requirementLinks: Array<RequirementGraphLink>,
  /** Empty with the risk scenarios layer off. */
  scenarios: Array<ScenarioGraphNode>,
  scenarioLinks: Array<ScenarioGraphLink>,
  /** The kept assets neither linked to another primary asset nor kept by a drawn requirement, which are never drawn. */
  unlinkedCount: number,
}

export interface PrimaryGraphFilters {
  /** The assets the list's own filters keep. */
  keptIds: ReadonlySet<string>,
  hiddenStrengths: ReadonlySet<PrimaryToPrimaryLinkStrength>,
  resourceType: string,
  /** Draws exactly the links it accepts, in place of every link touching a kept asset. */
  keepsLink?: (link: PrimaryGraphLink) => boolean,
}

export interface RequirementLayer {
  requirements: ReadonlyArray<GraphRequirement>,
  brokenIds: ReadonlySet<string>,
  hiddenCriteria: ReadonlySet<RequirementCriterion>,
}

export interface ScenarioLayer {
  scenarios: ReadonlyArray<GraphRiskScenario>,
  /** Adds only the scenarios breaking one of these requirements. */
  onlyBreaking?: ReadonlySet<string>,
}

export const linksOfKeptAssets = <Link extends PrimaryGraphLink>(links: ReadonlyArray<Link>, keptIds: ReadonlySet<string>, keepsLink?: (link: PrimaryGraphLink) => boolean): Array<Link> =>
  links.filter(keepsLink ?? ((link) => keptIds.has(link.dependentAssetId) || keptIds.has(link.providerAssetId)));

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

/** How tightly a link of this strength holds its ends in the forces, from 0 to 1: a critical one is drawn short, a minor one loose. */
export const linkTightness = (strength: PrimaryToPrimaryLinkStrength): number => {
  switch (strength) {
    case 'critical':
      return 1;
    case 'important':
      return 0.5;
    case 'minor':
      return 0;
    case 'unknown':
      return 0.25;
  }
};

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

const scenarioDrawing = (
  layer: ScenarioLayer | undefined,
  assetIds: ReadonlySet<string>,
  requirementIds: ReadonlySet<string>,
  level: number,
): { nodes: Array<ScenarioGraphNode>, links: Array<ScenarioGraphLink> } => {
  const drawn: Array<DrawnScenario> = layer === undefined
    ? []
    : scenariosToDraw(layer.scenarios, { assetIds, requirementIds, onlyBreaking: layer.onlyBreaking });
  return {
    nodes: drawn.map(({ scenario }) => ({ id: scenario.id, level, scenario })),
    links: drawn.flatMap(({ scenario, hitAssetIds, brokenRequirementIds }) => [
      ...hitAssetIds.map((assetId): ScenarioGraphLink => ({
        id: scenarioHitLinkId(scenario.id, assetId), source: assetId, target: scenario.id, scenarioId: scenario.id, kind: 'hits',
      })),
      ...brokenRequirementIds.map((requirementId): ScenarioGraphLink => ({
        id: scenarioBreakLinkId(scenario.id, requirementId), source: requirementId, target: scenario.id, scenarioId: scenario.id, kind: 'breaks',
      })),
    ]),
  };
};

/**
 * Every link touching a kept asset and passing the strength and resource type filters, and both of
 * its ends: an end the list's filters leave out is drawn as context, one step away and no further.
 * With the requirements layer, each requirement protecting a shown criterion is linked to every
 * asset it covers among those drawn and those the list's filters keep, and keeps them drawn.
 * With the scenario layer, each scenario targeting a drawn asset is added, linked to the assets it
 * targets and to the drawn requirements it breaks; it never keeps an asset drawn.
 */
export const buildPrimaryAssetGraph = (
  assets: ReadonlyArray<PrimaryGraphAsset>,
  links: ReadonlyArray<PrimaryGraphLink>,
  filters: PrimaryGraphFilters,
  layer?: RequirementLayer,
  scenarioLayer?: ScenarioLayer,
): PrimaryGraphModel => {
  const assetIds = new Set(assets.map((asset) => asset.id));
  const linkedIds = new Set(links.flatMap((link) => [link.dependentAssetId, link.providerAssetId]));

  // The two lists come from two queries, which a refresh can briefly leave out of step.
  const drawn = filterLinksByResourceType(linksOfKeptAssets(links, filters.keptIds, filters.keepsLink), filters.resourceType)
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
  const assetNodes = drawnAssets.map((asset) => ({
    id: asset.id,
    level: (columns.get(asset.id) ?? 0) + assetColumnShift,
    asset,
    overallLevel: overallSecurityNeed(asset),
    outsideFilters: !filters.keptIds.has(asset.id),
  }));
  const { nodes: scenarioNodes, links: scenarioLinks } = scenarioDrawing(
    scenarioLayer,
    new Set(drawnAssets.map((asset) => asset.id)),
    new Set(requirementNodes.map((node) => node.id)),
    Math.max(-1, ...assetNodes.map((node) => node.level)) + 1,
  );

  return {
    nodes: assetNodes,
    edges: mergeMutualLinks(drawn),
    requirements: requirementNodes,
    requirementLinks,
    scenarios: scenarioNodes,
    scenarioLinks,
    unlinkedCount,
  };
};

/**
 * The ids of the nodes, drawn edges and requirement links of `drawn` that `kept` leaves out, for a
 * graph that fades what a filter drops rather than removing it. An edge fades when none of the links
 * it merges is kept, a link whose end fades with it.
 */
export const fadedIdsOfPrimary = (drawn: PrimaryGraphModel, kept: PrimaryGraphModel): Set<string> => {
  const keptNodeIds = new Set([...kept.nodes, ...kept.requirements, ...kept.scenarios].map((node) => node.id));
  const keptLinkIds = new Set([...kept.edges.flatMap((edge) => edge.links), ...kept.requirementLinks, ...kept.scenarioLinks].map((link) => link.id));
  const faded = new Set([...drawn.nodes, ...drawn.requirements, ...drawn.scenarios].filter((node) => !keptNodeIds.has(node.id)).map((node) => node.id));
  for (const edge of drawn.edges) {
    if (faded.has(edge.source) || faded.has(edge.target) || edge.links.every((link) => !keptLinkIds.has(link.id))) {
      faded.add(edge.id);
    }
  }
  for (const link of [...drawn.requirementLinks, ...drawn.scenarioLinks]) {
    if (faded.has(link.source) || faded.has(link.target) || !keptLinkIds.has(link.id)) {
      faded.add(link.id);
    }
  }
  return faded;
};

/** What the legend counts and fades the nodes by: an overall level, a requirement, a broken requirement. */
export type PrimaryNodeCategory = `level:${SecurityNeedLevel | 'none'}` | 'requirement' | 'broken' | 'scenario';

export const levelCategory = (level: SecurityNeedLevel | null): PrimaryNodeCategory => `level:${level ?? 'none'}`;

/** A broken requirement belongs to both of its categories. */
const categoriesOf = (node: PrimaryGraphNode | RequirementGraphNode | ScenarioGraphNode): Array<PrimaryNodeCategory> => {
  if ('scenario' in node) {
    return ['scenario'];
  }
  if ('requirement' in node) {
    return node.broken ? ['requirement', 'broken'] : ['requirement'];
  }
  return [levelCategory(node.overallLevel)];
};

const NO_CENTRES: ReadonlySet<string> = new Set();

const everyNode = (model: PrimaryGraphModel): Array<PrimaryGraphNode | RequirementGraphNode | ScenarioGraphNode> => [...model.nodes, ...model.requirements, ...model.scenarios];

/** What each category present counts: the nodes its legend gestures touch, the centres left out. */
export const categoryCounts = (model: PrimaryGraphModel, centreIds: ReadonlySet<string> = NO_CENTRES): Map<PrimaryNodeCategory, number> => {
  const nodes = everyNode(model);
  const present = new Set(nodes.flatMap(categoriesOf));
  return new Map([...present].map((category) => [category, legendTypeCount(nodes, categoriesOf, category, centreIds)]));
};

/** The nodes of the categories the legend hid, but for the centres. */
export const categoryHiddenIds = (model: PrimaryGraphModel, hidden: ReadonlySet<PrimaryNodeCategory>, centreIds: ReadonlySet<string> = NO_CENTRES): Set<string> =>
  legendTouchedIds(everyNode(model), categoriesOf, hidden, centreIds);

/** The nodes of the categories the legend faded but for the centres, and every link touching one of them. */
export const categoryFadedIds = (model: PrimaryGraphModel, faded: ReadonlySet<PrimaryNodeCategory>, centreIds: ReadonlySet<string> = NO_CENTRES): Set<string> => {
  const ids = legendTouchedIds(everyNode(model), categoriesOf, faded, centreIds);
  for (const edge of model.edges) {
    if (ids.has(edge.source) || ids.has(edge.target)) {
      ids.add(edge.id);
    }
  }
  for (const link of [...model.requirementLinks, ...model.scenarioLinks]) {
    if (ids.has(link.source) || ids.has(link.target)) {
      ids.add(link.id);
    }
  }
  return ids;
};

export type PrimaryLinkKind = 'depends_on' | 'requirement' | 'hits' | 'breaks';

const PRIMARY_LINK_KINDS: ReadonlyArray<PrimaryLinkKind> = ['depends_on', 'requirement', 'hits', 'breaks'];

const linksByKind = (model: PrimaryGraphModel): Array<{ id: string, kind: PrimaryLinkKind, weight: number }> => [
  ...model.edges.map((edge) => ({ id: edge.id, kind: 'depends_on' as const, weight: edge.links.length })),
  ...model.requirementLinks.map((link) => ({ id: link.id, kind: 'requirement' as const, weight: 1 })),
  ...model.scenarioLinks.map((link) => ({ id: link.id, kind: link.kind, weight: 1 })),
];

/** Each kind of link drawn, with the links it counts, a mutual edge counting its two links. */
export const primaryLinkKindCounts = (model: PrimaryGraphModel): Array<{ kind: PrimaryLinkKind, count: number }> => {
  const links = linksByKind(model);
  return PRIMARY_LINK_KINDS
    .map((kind) => ({ kind, count: links.filter((link) => link.kind === kind).reduce((sum, link) => sum + link.weight, 0) }))
    .filter(({ count }) => count > 0);
};

/** The links of the kinds the legend faded; their nodes are left as they are. */
export const linkKindFadedIds = (model: PrimaryGraphModel, faded: ReadonlySet<PrimaryLinkKind>): Set<string> =>
  new Set(faded.size === 0 ? [] : linksByKind(model).filter((link) => faded.has(link.kind)).map((link) => link.id));

/** `model` without the nodes, edges and requirement links `fadedIds` holds. */
export const withoutFaded = (model: PrimaryGraphModel, fadedIds: ReadonlySet<string>): PrimaryGraphModel => ({
  ...model,
  nodes: model.nodes.filter((node) => !fadedIds.has(node.id)),
  edges: model.edges.filter((edge) => !fadedIds.has(edge.id)),
  requirements: model.requirements.filter((node) => !fadedIds.has(node.id)),
  requirementLinks: model.requirementLinks.filter((link) => !fadedIds.has(link.id)),
  scenarios: model.scenarios.filter((node) => !fadedIds.has(node.id)),
  scenarioLinks: model.scenarioLinks.filter((link) => !fadedIds.has(link.id)),
});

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
  ...model.scenarioLinks.map(({ id, source, target }) => ({ id, source, target })),
];

export type RequirementReach =
  | { kind: 'own', direct: boolean, resources: Array<GraphBusinessResource> }
  | { kind: 'dependent', assetId: string };

export interface RequirementAtStake {
  node: RequirementGraphNode,
  reach: RequirementReach,
}

/** How many links away each node depending on `assetId` is, at any distance, a requirement depending on what it covers. */
const dependentRings = (model: PrimaryGraphModel, assetId: string): Map<string, number> => {
  const dependentsOf = new Map<string, Array<string>>();
  for (const link of graphFocusLinks(model)) {
    dependentsOf.set(link.target, [...(dependentsOf.get(link.target) ?? []), link.source]);
  }
  const rings = new Map<string, number>([[assetId, 0]]);
  let frontier = [assetId];
  for (let ring = 1; frontier.length > 0; ring += 1) {
    frontier = frontier.flatMap((id) => dependentsOf.get(id) ?? []).filter((id) => !rings.has(id));
    for (const id of frontier) {
      rings.set(id, ring);
    }
  }
  return rings;
};

/**
 * The requirements an outage of the asset puts at stake: those covering it, then those covering its
 * dependents, transitively, each reached through the nearest dependent it covers. A dependent the
 * asset also relies on falls too, through a loop. At stake, not broken: no breach is computed along
 * the chain.
 */
export const requirementsAtStake = (model: PrimaryGraphModel, assetId: string): Array<RequirementAtStake> => {
  const rings = dependentRings(model, assetId);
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
      .filter((link) => rings.has(link.target))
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

const ORDERING_SWEEPS = 4;

/**
 * The rows each column holds before it is split, chosen so the whole drawing fits the canvas at the
 * largest zoom: more rows make it taller, fewer make the split columns run wider.
 */
const rowsPerColumn = (counts: ReadonlyArray<number>, rowGap: number, columnWidth: number, aspect: number): number => {
  const tallest = Math.max(1, ...counts);
  let best = { rows: tallest, zoom: 0 };
  for (let rows = 1; rows <= tallest; rows += 1) {
    const columns = counts.reduce((total, count) => total + Math.ceil(count / rows), 0);
    const zoom = Math.min(aspect / (columns * columnWidth), 1 / (rows * rowGap));
    if (zoom > best.zoom) {
      best = { rows, zoom };
    }
  }
  return best.rows;
};

/**
 * Lays the drawing out as a grid the forces never move: each column's nodes ordered by the average
 * place of their neighbours, which keeps links short and crossings few, and a column too tall for the
 * canvas split into neighbouring columns, its nodes dealt across them in turn and staggered, so the
 * names of two neighbours never sit level. A small part linked to nothing else lands in the grid like
 * the rest, instead of drifting away and widening the frame.
 */
export const packColumns = (model: PrimaryGraphModel, rowGap: number, columnWidth: number, aspect: number): PrimaryGraphModel => {
  const names = new Map<string, string>([
    ...model.nodes.map((node): [string, string] => [node.id, node.asset.name]),
    ...model.requirements.map((node): [string, string] => [node.id, node.requirement.name]),
    ...model.scenarios.map((node): [string, string] => [node.id, node.scenario.name]),
  ]);
  const levels = new Map<number, Array<string>>();
  for (const node of [...model.requirements, ...model.nodes, ...model.scenarios]) {
    levels.set(node.level, [...(levels.get(node.level) ?? []), node.id]);
  }
  const neighbours = new Map<string, Array<string>>();
  for (const { source, target } of [...model.edges, ...model.requirementLinks, ...model.scenarioLinks]) {
    neighbours.set(source, [...(neighbours.get(source) ?? []), target]);
    neighbours.set(target, [...(neighbours.get(target) ?? []), source]);
  }

  const order = [...levels.keys()].sort((first, second) => first - second);
  const place = new Map<string, number>();
  const settle = (ids: Array<string>): void => {
    ids.forEach((id, index) => place.set(id, (index - (ids.length - 1) / 2) / Math.max(1, ids.length)));
  };
  for (const level of order) {
    const ids = levels.get(level) ?? [];
    ids.sort((first, second) => compareText(names.get(first) ?? '', names.get(second) ?? ''));
    settle(ids);
  }
  for (let sweep = 0; sweep < ORDERING_SWEEPS; sweep += 1) {
    for (const level of sweep % 2 === 0 ? order : [...order].reverse()) {
      const ids = levels.get(level) ?? [];
      const centre = new Map(ids.map((id) => {
        const around = (neighbours.get(id) ?? []).map((other) => place.get(other) ?? 0);
        return [id, around.length === 0 ? place.get(id) ?? 0 : around.reduce((total, value) => total + value, 0) / around.length];
      }));
      ids.sort((first, second) => (centre.get(first) ?? 0) - (centre.get(second) ?? 0));
      settle(ids);
    }
  }

  const rows = rowsPerColumn(order.map((level) => levels.get(level)?.length ?? 0), rowGap, columnWidth, aspect);
  const cells = new Map<string, { level: number, pinnedY: number }>();
  let column = 0;
  for (const level of order) {
    const ids = levels.get(level) ?? [];
    const split = Math.ceil(ids.length / rows);
    ids.forEach((id, index) => cells.set(id, {
      level: column + (index % split),
      pinnedY: ((index - (ids.length - 1) / 2) * rowGap) / split,
    }));
    column += split;
  }
  const placed = <T extends { id: string, level: number }>(node: T): T => ({ ...node, ...cells.get(node.id) });
  return { ...model, nodes: model.nodes.map(placed), requirements: model.requirements.map(placed), scenarios: model.scenarios.map(placed) };
};

/**
 * From 0 to 3, so a size reads as a rank rather than a measure: 0 under two, then the thirds of
 * `largest`, the largest count drawn.
 */
export const concentrationStep = (count: number, largest: number): number => {
  if (count < 2) {
    return 0;
  }
  if (count * 3 > largest * 2) {
    return 3;
  }
  return count * 3 > largest ? 2 : 1;
};

/** The first `concentrationStep` whose nodes say how many primary assets fall with them, so the two biggest steps. */
export const COUNTED_STEP = 2;

const BIGGEST_STEPS_RANK = 1;
const MATCHED_RANK = 50;
const REST_RANK_BASE = 100;
const LEVEL_RANK_SPAN = 10;

/**
 * The order the names of a graph claim their room in, the lowest first: 0 for the selection and the
 * hovered node, then the biggest steps (always named, whatever the selected chain), then the selected
 * chain nearest first, then a narrow search's matches, then the rest by step and level. Under
 * `REST_RANK_BASE` a name is painted even where it covers a node. `step` is null for a requirement;
 * `levelRank` is 0 for the highest overall level.
 */
export const captionRank = (node: { pinned: boolean, ring: number | undefined, matched: boolean, step: number | null, levelRank: number }, lastStep: number): number => {
  if (node.pinned) {
    return 0;
  }
  if (node.step !== null && node.step >= COUNTED_STEP) {
    return BIGGEST_STEPS_RANK;
  }
  if (node.ring !== undefined) {
    return BIGGEST_STEPS_RANK + 1 + node.ring;
  }
  if (node.matched) {
    return MATCHED_RANK;
  }
  return REST_RANK_BASE + (node.step === null ? 0 : 1 + (lastStep - node.step) * LEVEL_RANK_SPAN + node.levelRank);
};

/** Whether a rank is one of the names painted even where they cover a node. */
export const isPinnedCaption = (rank: number): boolean => rank < REST_RANK_BASE;

/** The requirements drawn as covering a primary asset, and how many of them a scenario breaks. */
export const coveringRequirements = (
  model: Pick<PrimaryGraphModel, 'requirements' | 'requirementLinks'>,
  assetId: string,
): { count: number, broken: number } => {
  const ids = new Set(model.requirementLinks.filter((link) => link.target === assetId).map((link) => link.source));
  const covering = model.requirements.filter((node) => ids.has(node.id));
  return { count: covering.length, broken: covering.filter((node) => node.broken).length };
};
