import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { PrimaryGraphLink, PrimaryGraphModel } from '../asset-dependencies/primary-asset-graph-utils';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { BreakingScenario, GraphRequirement, GraphRequirementAsset, RequirementsGraphEdge, RequirementsGraphModel, RequirementsGraphNode } from './requirements-graph-utils';
import { downstreamImpact } from '../asset-dependencies/downstream-impact-utils';
import { overallSecurityNeed } from '../primary-assets/primary-asset-fields-utils';
import { assetsPuttingAtStake, requirementTargets } from './requirement-reach-utils';
import { assetNodeId, partyNodeId, requirementNodeId } from './requirements-graph-utils';

/** A requirement keeps at least one target, a primary asset or a business resource. */
export const targetCount = (requirement: Pick<GraphRequirement, 'primaryAssets' | 'businessValueCategories'>): number =>
  requirement.primaryAssets.length + requirement.businessValueCategories.length;

export interface StakeRow {
  /** The primary asset whose outage puts a requirement at stake. */
  id: string,
  /** The links between it and the target it reaches, 0 on a target. */
  hops: number,
  /** The target it puts at stake through its dependents, `null` on a target. */
  throughAssetId: string | null,
  /** `null` on a target. */
  weakest: PrimaryToPrimaryLinkStrength | null,
  /** The requirements among those given it puts at stake. */
  requirementIds: Array<string>,
}

/** Each primary asset putting one of the requirements at stake once, by its nearest chain, nearest first. */
export const stakeRows = (
  model: PrimaryGraphModel,
  links: ReadonlyArray<PrimaryGraphLink>,
  assetIds: ReadonlyArray<string>,
  requirementIds: ReadonlyArray<string>,
): Array<StakeRow> => {
  const rows = new Map<string, StakeRow>();
  for (const requirementId of requirementIds) {
    for (const hit of assetsPuttingAtStake(model, links, assetIds, requirementId)) {
      const throughAssetId = hit.reach.kind === 'dependent' ? hit.reach.assetId : null;
      const known = rows.get(hit.assetId);
      if (known === undefined) {
        rows.set(hit.assetId, { id: hit.assetId, hops: hit.distance, throughAssetId, weakest: hit.weakest, requirementIds: [requirementId] });
        continue;
      }
      known.requirementIds.push(requirementId);
      if (hit.distance < known.hops) {
        Object.assign(known, { hops: hit.distance, throughAssetId, weakest: hit.weakest });
      }
    }
  }
  return [...rows.values()].sort((first, second) => first.hops - second.hops);
};

export interface BreakingScenarioRow {
  id: string,
  scenario: GraphRiskScenario,
  /** The requirements among those given that it breaks. */
  brokenIds: Array<string>,
}

export const breakingScenarioRows = (scenarios: ReadonlyArray<GraphRiskScenario>, requirementIds: ReadonlyArray<string>): Array<BreakingScenarioRow> => {
  const wanted = new Set(requirementIds);
  return scenarios.flatMap((scenario) => {
    const brokenIds = scenario.brokenRequirementIds.filter((id) => wanted.has(id));
    return brokenIds.length === 0 ? [] : [{ id: scenario.id, scenario, brokenIds }];
  });
};

/** `brokenBy` of the primary asset chain, in the shape the requirements graphs take. */
export const brokenMap = (brokenBy: ReadonlyMap<string, ReadonlyArray<BreakingScenario>>): Map<string, Array<BreakingScenario>> =>
  new Map([...brokenBy].map(([id, scenarios]) => [id, [...scenarios]]));

export const requirementNode = (requirement: GraphRequirement, broken: ReadonlyMap<string, Array<BreakingScenario>>, level: number): RequirementsGraphNode => ({
  kind: 'requirement',
  id: requirementNodeId(requirement.id),
  level,
  requirement,
  breakingScenarios: broken.get(requirement.id) ?? [],
});

/** Puts the parties in a column of their own on the left of `model`, each owed every requirement of `requirementIds`. */
export const withParties = (
  model: RequirementsGraphModel,
  parties: ReadonlyArray<{ id: string, name: string }>,
  requirementIds: ReadonlyArray<string>,
): RequirementsGraphModel => ({
  nodes: [
    ...parties.map((party): RequirementsGraphNode => ({ kind: 'party', id: partyNodeId(party.id), level: 0, party })),
    ...model.nodes.map((node) => ({ ...node, level: node.level + 1 })),
  ],
  edges: [
    ...parties.flatMap((party) => requirementIds.map((requirementId): RequirementsGraphEdge => ({
      id: `${party.id}>${requirementId}`,
      source: partyNodeId(party.id),
      target: requirementNodeId(requirementId),
      chain: 'owed-to',
    }))),
    ...model.edges,
  ],
});

/**
 * The requirements on the left, the primary assets they cover, then the primary assets those depend
 * on that `rows` name, each linked to its dependent along the chain putting a requirement at stake.
 */
export const buildStakeGraph = (
  requirements: ReadonlyArray<GraphRequirement>,
  rows: ReadonlyArray<StakeRow>,
  model: PrimaryGraphModel,
  links: ReadonlyArray<PrimaryGraphLink>,
  assets: ReadonlyArray<GraphRequirementAsset>,
  broken: ReadonlyMap<string, Array<BreakingScenario>>,
): RequirementsGraphModel => {
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const levels = new Map<string, number>();
  const edges = new Map<string, RequirementsGraphEdge>();
  for (const requirement of requirements) {
    for (const link of requirementTargets(model, requirement.id).filter((candidate) => assetsById.has(candidate.target))) {
      levels.set(link.target, 0);
      const id = `${requirement.id}>${link.target}`;
      edges.set(id, { id, source: requirementNodeId(requirement.id), target: assetNodeId(link.target) });
    }
  }
  for (const row of rows.filter((candidate) => candidate.throughAssetId !== null && assetsById.has(candidate.id))) {
    const path = downstreamImpact(links, row.id).find((hit) => hit.assetId === row.throughAssetId)?.path ?? [row.id, row.throughAssetId!];
    path.forEach((id, index) => levels.set(id, Math.min(levels.get(id) ?? Infinity, path.length - 1 - index)));
    for (let index = 1; index < path.length; index += 1) {
      const id = `${path[index]}>${path[index - 1]}`;
      edges.set(id, { id, source: assetNodeId(path[index]), target: assetNodeId(path[index - 1]), chain: 'depends-on' });
    }
  }
  return {
    nodes: [
      ...requirements.map((requirement) => requirementNode(requirement, broken, 0)),
      ...[...levels].flatMap(([id, level]): Array<RequirementsGraphNode> => {
        const asset = assetsById.get(id);
        return asset === undefined ? [] : [{ kind: 'asset', id: assetNodeId(id), level: level + 1, asset, overallLevel: overallSecurityNeed(asset) }];
      }),
    ],
    edges: [...edges.values()],
  };
};
