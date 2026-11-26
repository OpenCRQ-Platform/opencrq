import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { scenarioHitLinkId, scenariosToDraw } from '../risk-scenarios/graph/scenario-graph-utils';

/**
 * The model with a node for each risk scenario targeting a primary asset it draws, in a column of
 * its own past the last one. A scenario never adds an asset to the drawing. Each link runs from an
 * asset to the scenario so that the head sits on the asset, the way an outage travels.
 */
export const addScenarioLayer = (model: DependencyGraphModel | null, scenarios: ReadonlyArray<GraphRiskScenario> | undefined): DependencyGraphModel | null => {
  if (model === null || scenarios === undefined) {
    return model;
  }
  const primaryIds = new Set(model.nodes.filter((node) => node.kind === 'primary').map((node) => node.id));
  const drawn = scenariosToDraw(scenarios, { assetIds: primaryIds, requirementIds: new Set() });
  if (drawn.length === 0) {
    return model;
  }
  const level = Math.max(-1, ...model.nodes.map((node) => node.level)) + 1;
  const nodes = drawn.map(({ scenario }): DependencyGraphNode => ({
    id: scenario.id,
    label: scenario.name,
    kind: 'scenario',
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
  return { ...model, nodes: [...model.nodes, ...nodes], links: [...model.links, ...links] };
};

/**
 * What a fade leaves of the scenarios: a scenario fades once every asset it targets has, and a link
 * of a scenario with the asset or the scenario it joins. `faded` is the ids already faded.
 */
export const fadedScenarioIds = (model: DependencyGraphModel | null, faded: ReadonlySet<string> | undefined): Set<string> => {
  const fadedScenarios = new Set<string>();
  if (model === null || faded === undefined) {
    return fadedScenarios;
  }
  const targetLinks = model.links.filter((link) => link.kind === 'scenario_target');
  for (const node of model.nodes.filter((candidate) => candidate.kind === 'scenario')) {
    const hits = targetLinks.filter((link) => link.target === node.id);
    if (hits.length > 0 && hits.every((link) => faded.has(link.source))) {
      fadedScenarios.add(node.id);
    }
  }
  const fadedIds = new Set(fadedScenarios);
  for (const link of targetLinks) {
    if (faded.has(link.source) || faded.has(link.target) || fadedScenarios.has(link.target)) {
      fadedIds.add(link.id);
    }
  }
  return fadedIds;
};
