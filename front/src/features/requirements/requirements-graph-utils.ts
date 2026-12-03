import type { SecurityNeedLevel } from '@app/module/client';
import type { PrimaryGraphAsset } from '../asset-dependencies/primary-asset-graph-utils';
import type { RequirementCriterion } from './requirements-utils';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import { scenarioBreakLinkId, scenarioHitLinkId, scenariosToDraw } from '../risk-scenarios/graph/scenario-graph-utils';
import { overallSecurityNeed } from '../primary-assets/primary-asset-fields-utils';
import { protectedCriteria } from './requirements-utils';

export interface GraphCategory {
  id: string,
  code: string,
  name: string,
}

export interface GraphRequirement {
  id: string,
  name: string,
  interestedParties: Array<{ id: string, name: string }>,
  description: string | null,
  protectsConfidentiality: boolean,
  protectsIntegrity: boolean,
  protectsAvailability: boolean,
  primaryAssets: Array<{ id: string, name: string }>,
  businessValueCategories: Array<GraphCategory>,
  lossDrivers: Array<{ id: string, name: string }>,
}

export type GraphRequirementAsset = PrimaryGraphAsset & { businessValueCategories: Array<{ id: string }> };

export interface BreakingScenario {
  id: string,
  name: string,
}

export type RequirementsGraphNode =
  | { kind: 'requirement', id: string, level: number, requirement: GraphRequirement, breakingScenarios: Array<BreakingScenario> }
  | { kind: 'resource', id: string, level: number, category: GraphCategory, assetIds: Array<string> }
  | { kind: 'asset', id: string, level: number, asset: GraphRequirementAsset, overallLevel: SecurityNeedLevel | null }
  | { kind: 'scenario', id: string, level: number, scenario: GraphRiskScenario }
  | { kind: 'party', id: string, level: number, party: { id: string, name: string } };

/** `source` is the end on the left, which the arrow points at: an outage travels from the asset to what rests on it. */
export interface RequirementsGraphEdge {
  id: string,
  source: string,
  target: string,
  /** On a link of the risk scenarios layer: the scenario hits `source` (an asset) or breaks it (a requirement), `target` being the scenario. */
  scenarioKind?: 'hits' | 'breaks',
  /** On the interested parties graph: the requirement is owed to `source`, or `source` depends on the primary asset `target`. */
  chain?: 'owed-to' | 'depends-on',
}

export interface RequirementsGraphModel {
  nodes: Array<RequirementsGraphNode>,
  edges: Array<RequirementsGraphEdge>,
}

/** Node ids carry their kind, since a requirement, a category and an asset come from three tables. */
const NODE_ID_PREFIXES = { requirement: 'requirement:', resource: 'resource:', asset: 'asset:', scenario: 'scenario:', party: 'party:' } as const;
export const requirementNodeId = (id: string): string => `${NODE_ID_PREFIXES.requirement}${id}`;
export const resourceNodeId = (id: string): string => `${NODE_ID_PREFIXES.resource}${id}`;
export const assetNodeId = (id: string): string => `${NODE_ID_PREFIXES.asset}${id}`;
export const scenarioNodeId = (id: string): string => `${NODE_ID_PREFIXES.scenario}${id}`;
export const partyNodeId = (id: string): string => `${NODE_ID_PREFIXES.party}${id}`;
export const isRequirementNodeId = (nodeId: string): boolean => nodeId.startsWith(NODE_ID_PREFIXES.requirement);
/** The kinds a focus does not count as a link: a group stands between a requirement and its assets. */
const PASS_THROUGH_KINDS: ReadonlyArray<keyof typeof NODE_ID_PREFIXES> = ['resource'];
export const isPassThroughNodeId = (nodeId: string): boolean => PASS_THROUGH_KINDS.some((kind) => nodeId.startsWith(NODE_ID_PREFIXES[kind]));

export const isBroken = (node: RequirementsGraphNode): boolean => node.kind === 'requirement' && node.breakingScenarios.length > 0;

/** A requirement is kept when it protects at least one criterion still shown. */
export const filterByCriteria = <T extends GraphRequirement>(requirements: ReadonlyArray<T>, hidden: ReadonlySet<RequirementCriterion>): Array<T> =>
  requirements.filter((requirement) => protectedCriteria(requirement).some((criterion) => !hidden.has(criterion)));

/** Taken before the criteria filter, so a hidden criterion's chip still says how many it hides. */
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
 * Requirements on the left, the business resources they target in the middle, the primary assets on
 * the right. A resource is linked to every primary asset of the scope carrying it, and a primary asset
 * no drawn requirement reaches is left out. Without any resource, the assets take the middle column.
 */
export const buildRequirementsGraph = (
  requirements: ReadonlyArray<GraphRequirement>,
  assets: ReadonlyArray<GraphRequirementAsset>,
  broken: ReadonlyMap<string, Array<BreakingScenario>>,
  scenarios?: ReadonlyArray<GraphRiskScenario>,
): RequirementsGraphModel => {
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const carriers = new Map<string, Array<string>>();
  for (const asset of assets) {
    for (const category of asset.businessValueCategories) {
      carriers.set(category.id, [...(carriers.get(category.id) ?? []), asset.id]);
    }
  }

  const categories = new Map<string, GraphCategory>();
  const reachedAssetIds = new Set<string>();
  const edges: Array<RequirementsGraphEdge> = [];
  for (const requirement of requirements) {
    // The two lists come from two queries, which a refresh can briefly leave out of step.
    for (const target of requirement.primaryAssets.filter((asset) => assetsById.has(asset.id))) {
      reachedAssetIds.add(target.id);
      edges.push({ id: `${requirement.id}>${target.id}`, source: requirementNodeId(requirement.id), target: assetNodeId(target.id) });
    }
    for (const category of requirement.businessValueCategories) {
      categories.set(category.id, category);
      edges.push({ id: `${requirement.id}>${category.id}`, source: requirementNodeId(requirement.id), target: resourceNodeId(category.id) });
    }
  }
  for (const category of categories.values()) {
    for (const assetId of carriers.get(category.id) ?? []) {
      reachedAssetIds.add(assetId);
      edges.push({ id: `${category.id}>${assetId}`, source: resourceNodeId(category.id), target: assetNodeId(assetId) });
    }
  }

  const assetLevel = categories.size === 0 ? 1 : 2;
  const drawnAssets = assets.filter((asset) => reachedAssetIds.has(asset.id));
  const drawnScenarios = scenariosToDraw(scenarios ?? [], {
    assetIds: new Set(drawnAssets.map((asset) => asset.id)),
    requirementIds: new Set(requirements.map((requirement) => requirement.id)),
  });
  for (const { scenario, hitAssetIds, brokenRequirementIds } of drawnScenarios) {
    for (const assetId of hitAssetIds) {
      edges.push({ id: scenarioHitLinkId(scenario.id, assetId), source: assetNodeId(assetId), target: scenarioNodeId(scenario.id), scenarioKind: 'hits' });
    }
    for (const requirementId of brokenRequirementIds) {
      edges.push({ id: scenarioBreakLinkId(scenario.id, requirementId), source: requirementNodeId(requirementId), target: scenarioNodeId(scenario.id), scenarioKind: 'breaks' });
    }
  }
  return {
    nodes: [
      ...requirements.map((requirement): RequirementsGraphNode => ({
        kind: 'requirement',
        id: requirementNodeId(requirement.id),
        level: 0,
        requirement,
        breakingScenarios: broken.get(requirement.id) ?? [],
      })),
      ...[...categories.values()].map((category): RequirementsGraphNode => ({
        kind: 'resource',
        id: resourceNodeId(category.id),
        level: 1,
        category,
        assetIds: carriers.get(category.id) ?? [],
      })),
      ...drawnAssets.map((asset): RequirementsGraphNode => ({
        kind: 'asset',
        id: assetNodeId(asset.id),
        level: assetLevel,
        asset,
        overallLevel: overallSecurityNeed(asset),
      })),
      ...drawnScenarios.map(({ scenario }): RequirementsGraphNode => ({
        kind: 'scenario',
        id: scenarioNodeId(scenario.id),
        level: assetLevel + 1,
        scenario,
      })),
    ],
    edges,
  };
};

/** Puts `parties` in a column of their own on the left of `model`, each linked to the requirements of the model owed to it. */
export const withOwingParties = (model: RequirementsGraphModel, parties: ReadonlyArray<{ id: string, name: string }>): RequirementsGraphModel => {
  const listed = new Set(parties.map((party) => party.id));
  const owed = model.nodes.flatMap((node): Array<RequirementsGraphEdge> => (node.kind === 'requirement'
    ? node.requirement.interestedParties
      .filter((party) => listed.has(party.id))
      .map((party) => ({ id: `${party.id}>${node.requirement.id}`, source: partyNodeId(party.id), target: node.id, chain: 'owed-to' }))
    : []));
  return {
    nodes: [
      ...parties.map((party): RequirementsGraphNode => ({ kind: 'party', id: partyNodeId(party.id), level: 0, party })),
      ...model.nodes.map((node) => ({ ...node, level: node.level + 1 })),
    ],
    edges: [...owed, ...model.edges],
  };
};

/** The broken requirements, and every link touching one: what the legend fades with the broken row. */
export const brokenFadedIds = (model: RequirementsGraphModel): Set<string> => {
  const ids = new Set(model.nodes.filter(isBroken).map((node) => node.id));
  for (const edge of model.edges) {
    if (ids.has(edge.source) || ids.has(edge.target)) {
      ids.add(edge.id);
    }
  }
  return ids;
};

export interface RequirementsGraphFocus {
  nodeIds: Set<string>,
  edgeIds: Set<string>,
}

/**
 * What a click keeps sharp. A requirement keeps what it targets, through its resources down to their
 * assets; a primary asset keeps the requirements that target it, directly or through a resource; a
 * resource keeps both sides.
 */
export const requirementsGraphFocus = (model: RequirementsGraphModel, nodeId: string): RequirementsGraphFocus => {
  const kindOf = new Map(model.nodes.map((node) => [node.id, node.kind]));
  const nodeIds = new Set([nodeId]);
  const edgeIds = new Set<string>();
  const keep = (edge: RequirementsGraphEdge): void => {
    edgeIds.add(edge.id);
    nodeIds.add(edge.source);
    nodeIds.add(edge.target);
  };
  const into = (id: string) => model.edges.filter((edge) => edge.target === id);
  const outOf = (id: string) => model.edges.filter((edge) => edge.source === id);

  const kind = kindOf.get(nodeId);
  if (kind === 'requirement') {
    for (const edge of outOf(nodeId)) {
      keep(edge);
      outOf(edge.target).forEach(keep);
    }
  } else if (kind === 'resource') {
    into(nodeId).forEach(keep);
    outOf(nodeId).forEach(keep);
  } else if (kind === 'asset') {
    for (const edge of into(nodeId)) {
      keep(edge);
      if (kindOf.get(edge.source) === 'resource') {
        into(edge.source).forEach(keep);
      }
    }
    outOf(nodeId).filter((edge) => edge.scenarioKind !== undefined).forEach(keep);
  } else if (kind === 'scenario') {
    into(nodeId).forEach(keep);
  } else if (kind === 'party') {
    for (const edge of outOf(nodeId)) {
      keep(edge);
      outOf(edge.target).forEach(keep);
    }
  }
  if (kind === 'requirement') {
    into(nodeId).filter((edge) => edge.chain === 'owed-to').forEach(keep);
  }
  return { nodeIds, edgeIds };
};

export const brokenRequirementsById = (rows: ReadonlyArray<{ requirementId: string, riskScenarios: Array<BreakingScenario> }>): Map<string, Array<BreakingScenario>> =>
  new Map(rows.map((row) => [row.requirementId, row.riskScenarios]));

export interface PartyChainRow {
  requirementId: string,
  /** The primary asset the requirement covers: the page's own, or a dependent it is reached through. */
  coveredAssetId: string,
}

/**
 * The interested parties on the left, the requirements owed to them, then the primary assets those
 * cover, the asset the graph is about on the right and its dependents between, each linked to the
 * asset it depends on along `paths` (from the asset, both ends included).
 */
export const buildInterestedPartiesGraph = (
  assetId: string,
  rows: ReadonlyArray<PartyChainRow>,
  requirements: ReadonlyArray<GraphRequirement>,
  assets: ReadonlyArray<GraphRequirementAsset>,
  paths: ReadonlyMap<string, ReadonlyArray<string>>,
  broken: ReadonlyMap<string, Array<BreakingScenario>>,
): RequirementsGraphModel => {
  const requirementsById = new Map(requirements.map((requirement) => [requirement.id, requirement]));
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const pathOf = (id: string): ReadonlyArray<string> => (id === assetId ? [assetId] : paths.get(id) ?? [assetId, id]);
  const drawnRows = rows.filter((row) => requirementsById.has(row.requirementId) && assetsById.has(row.coveredAssetId));
  const deepest = Math.max(0, ...drawnRows.map((row) => pathOf(row.coveredAssetId).length - 1));

  const edges = new Map<string, RequirementsGraphEdge>();
  const assetDistances = new Map<string, number>([[assetId, 0]]);
  const parties = new Map<string, { id: string, name: string }>();
  for (const row of drawnRows) {
    const requirement = requirementsById.get(row.requirementId)!;
    const path = pathOf(row.coveredAssetId);
    path.forEach((id, index) => assetDistances.set(id, Math.min(assetDistances.get(id) ?? index, index)));
    for (let index = 1; index < path.length; index += 1) {
      const id = `${path[index]}>${path[index - 1]}`;
      edges.set(id, { id, source: assetNodeId(path[index]), target: assetNodeId(path[index - 1]), chain: 'depends-on' });
    }
    const covering = `${row.requirementId}>${row.coveredAssetId}`;
    edges.set(covering, { id: covering, source: requirementNodeId(row.requirementId), target: assetNodeId(row.coveredAssetId) });
    for (const party of requirement.interestedParties) {
      parties.set(party.id, party);
      const owed = `${party.id}>${row.requirementId}`;
      edges.set(owed, { id: owed, source: partyNodeId(party.id), target: requirementNodeId(row.requirementId), chain: 'owed-to' });
    }
  }
  const drawnRequirementIds = [...new Set(drawnRows.map((row) => row.requirementId))];
  return {
    nodes: [
      ...[...parties.values()].map((party): RequirementsGraphNode => ({ kind: 'party', id: partyNodeId(party.id), level: 0, party })),
      ...drawnRequirementIds.map((id): RequirementsGraphNode => ({
        kind: 'requirement',
        id: requirementNodeId(id),
        level: 1,
        requirement: requirementsById.get(id)!,
        breakingScenarios: broken.get(id) ?? [],
      })),
      ...[...assetDistances].flatMap(([id, distance]): Array<RequirementsGraphNode> => {
        const asset = assetsById.get(id);
        return asset === undefined
          ? []
          : [{ kind: 'asset', id: assetNodeId(id), level: 2 + deepest - distance, asset, overallLevel: overallSecurityNeed(asset) }];
      }),
    ],
    edges: [...edges.values()],
  };
};

export interface ScenarioChainRow {
  scenario: GraphRiskScenario,
  /** The primary asset the scenario targets: the page's own, or one it depends on. */
  targetAssetId: string,
}

/**
 * The asset the graph is about on the left, the primary assets it depends on that the scenarios
 * target to its right, each linked to the next along `paths` (from the asset, both ends included),
 * and the scenarios last.
 */
export const buildRiskScenariosGraph = (
  assetId: string,
  rows: ReadonlyArray<ScenarioChainRow>,
  assets: ReadonlyArray<GraphRequirementAsset>,
  paths: ReadonlyMap<string, ReadonlyArray<string>>,
): RequirementsGraphModel => {
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const pathOf = (id: string): ReadonlyArray<string> => (id === assetId ? [assetId] : paths.get(id) ?? [assetId, id]);
  const drawnRows = rows.filter((row) => assetsById.has(row.targetAssetId));
  const edges = new Map<string, RequirementsGraphEdge>();
  const assetDistances = new Map<string, number>([[assetId, 0]]);
  const scenarios = new Map<string, GraphRiskScenario>();
  for (const row of drawnRows) {
    const path = pathOf(row.targetAssetId);
    path.forEach((id, index) => assetDistances.set(id, Math.min(assetDistances.get(id) ?? index, index)));
    for (let index = 1; index < path.length; index += 1) {
      const id = `${path[index - 1]}>${path[index]}`;
      edges.set(id, { id, source: assetNodeId(path[index - 1]), target: assetNodeId(path[index]), chain: 'depends-on' });
    }
    scenarios.set(row.scenario.id, row.scenario);
    const hit = scenarioHitLinkId(row.scenario.id, row.targetAssetId);
    edges.set(hit, { id: hit, source: assetNodeId(row.targetAssetId), target: scenarioNodeId(row.scenario.id), scenarioKind: 'hits' });
  }
  const deepest = Math.max(0, ...assetDistances.values());
  return {
    nodes: [
      ...[...assetDistances].flatMap(([id, distance]): Array<RequirementsGraphNode> => {
        const asset = assetsById.get(id);
        return asset === undefined ? [] : [{ kind: 'asset', id: assetNodeId(id), level: distance, asset, overallLevel: overallSecurityNeed(asset) }];
      }),
      ...[...scenarios.values()].map((scenario): RequirementsGraphNode => ({ kind: 'scenario', id: scenarioNodeId(scenario.id), level: deepest + 1, scenario })),
    ],
    edges: [...edges.values()],
  };
};

export type RequirementsLinkKind = 'targets' | 'hits' | 'breaks' | 'owed-to' | 'depends-on';

const REQUIREMENTS_LINK_KINDS: ReadonlyArray<RequirementsLinkKind> = ['targets', 'depends-on', 'owed-to', 'hits', 'breaks'];

const linkKindOf = (edge: RequirementsGraphEdge): RequirementsLinkKind => edge.scenarioKind ?? edge.chain ?? 'targets';

/** Each kind of link drawn, with how many links it counts. */
export const requirementsLinkKindCounts = (model: RequirementsGraphModel): Array<{ kind: RequirementsLinkKind, count: number }> => REQUIREMENTS_LINK_KINDS
  .map((kind) => ({ kind, count: model.edges.filter((edge) => linkKindOf(edge) === kind).length }))
  .filter(({ count }) => count > 0);

/** The links of the kinds the legend faded; their nodes are left as they are. */
export const requirementsLinkKindFadedIds = (model: RequirementsGraphModel, faded: ReadonlySet<RequirementsLinkKind>): Set<string> =>
  new Set(faded.size === 0 ? [] : model.edges.filter((edge) => faded.has(linkKindOf(edge))).map((edge) => edge.id));
