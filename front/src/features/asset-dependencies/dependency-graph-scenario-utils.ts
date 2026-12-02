import type { GraphRequirement, GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { scenarioBreakLinkId, scenarioHitLinkId, scenariosToDraw } from '../risk-scenarios/graph/scenario-graph-utils';
import { REQUIREMENT_TYPE } from '../requirements/requirement-entity-type';
import { RISK_SCENARIO_TYPE } from '../risk-scenarios/graph/scenario-entity-type';
import { PRIMARY_ASSET_TYPE } from './asset-entity-types';

/**
 * The model with a node for each risk scenario targeting a primary asset it draws, in a column of
 * its own past the last one. A scenario never adds an asset to the drawing. Each link runs from an
 * asset to the scenario so that the head sits on the asset, the way an outage travels.
 *
 * `requirements`, when given, are drawn in a column past the scenarios, once, each linked from the
 * scenarios drawn that break it with the head on the requirement. A requirement no drawn scenario
 * breaks is left out.
 */
export const addScenarioLayer = (
  model: DependencyGraphModel | null,
  scenarios: ReadonlyArray<GraphRiskScenario> | undefined,
  requirements: ReadonlyArray<GraphRequirement> = [],
): DependencyGraphModel | null => {
  if (model === null || scenarios === undefined) {
    return model;
  }
  const primaryIds = new Set(model.nodes.filter((node) => node.type === PRIMARY_ASSET_TYPE).map((node) => node.id));
  const drawn = scenariosToDraw(scenarios, { assetIds: primaryIds, requirementIds: new Set(requirements.map((requirement) => requirement.id)) });
  if (drawn.length === 0) {
    return model;
  }
  const level = Math.max(-1, ...model.nodes.map((node) => node.level)) + 1;
  const nodes = drawn.map(({ scenario }): DependencyGraphNode => ({
    id: scenario.id,
    label: scenario.name,
    type: RISK_SCENARIO_TYPE,
    data: scenario,
    level,
    asset: null,
    hiddenProviderCount: 0,
    scenario,
  }));
  const links = drawn.flatMap(({ scenario, hitAssetIds }) => hitAssetIds.map((assetId): DependencyGraphEdge => ({
    id: scenarioHitLinkId(scenario.id, assetId),
    source: assetId,
    target: scenario.id,
    kind: 'scenario_target',
    roles: null,
  })));
  const brokenIds = new Set(drawn.flatMap(({ brokenRequirementIds }) => brokenRequirementIds));
  const requirementNodes = requirements.filter((requirement) => brokenIds.has(requirement.id)).map((requirement): DependencyGraphNode => ({
    id: requirement.id,
    label: requirement.name,
    type: REQUIREMENT_TYPE,
    data: requirement,
    level: level + 1,
    asset: null,
    hiddenProviderCount: 0,
    requirement,
  }));
  const breakLinks = drawn.flatMap(({ scenario, brokenRequirementIds }) => brokenRequirementIds.map((requirementId): DependencyGraphEdge => ({
    id: scenarioBreakLinkId(scenario.id, requirementId),
    source: requirementId,
    target: scenario.id,
    kind: 'scenario_break',
    roles: null,
  })));
  return { ...model, nodes: [...model.nodes, ...nodes, ...requirementNodes], links: [...model.links, ...links, ...breakLinks] };
};

/**
 * What a fade leaves of the scenarios: a scenario fades once every asset it targets has, a
 * requirement once every scenario breaking it has, and a link with the node it joins or the scenario
 * it ends on. `faded` is the ids already faded.
 */
export const fadedScenarioIds = (model: DependencyGraphModel | null, faded: ReadonlySet<string> | undefined): Set<string> => {
  const fadedScenarios = new Set<string>();
  if (model === null || faded === undefined) {
    return fadedScenarios;
  }
  const targetLinks = model.links.filter((link) => link.kind === 'scenario_target');
  const breakLinks = model.links.filter((link) => link.kind === 'scenario_break');
  for (const node of model.nodes.filter((candidate) => candidate.type === RISK_SCENARIO_TYPE)) {
    const hits = targetLinks.filter((link) => link.target === node.id);
    if (hits.length > 0 && hits.every((link) => faded.has(link.source))) {
      fadedScenarios.add(node.id);
    }
  }
  const fadedRequirements = new Set<string>();
  for (const node of model.nodes.filter((candidate) => candidate.type === REQUIREMENT_TYPE)) {
    const breaks = breakLinks.filter((link) => link.source === node.id);
    if (breaks.length > 0 && breaks.every((link) => fadedScenarios.has(link.target) || faded.has(link.target))) {
      fadedRequirements.add(node.id);
    }
  }
  const fadedIds = new Set([...fadedScenarios, ...fadedRequirements]);
  for (const link of targetLinks) {
    if (faded.has(link.source) || faded.has(link.target) || fadedScenarios.has(link.target)) {
      fadedIds.add(link.id);
    }
  }
  for (const link of breakLinks) {
    if (faded.has(link.source) || faded.has(link.target) || fadedRequirements.has(link.source) || fadedScenarios.has(link.target)) {
      fadedIds.add(link.id);
    }
  }
  return fadedIds;
};
