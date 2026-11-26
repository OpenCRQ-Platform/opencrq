import { compareText } from '@app/utils/text-fold';
import type { ChainedRequirement, DownstreamHit } from '../asset-dependencies/downstream-impact-utils';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { PrimaryGraphLink } from '../asset-dependencies/primary-asset-graph-utils';
import { downstreamImpact } from '../asset-dependencies/downstream-impact-utils';

/** Direct: the requirement names the asset. Resource: it targets a business resource the asset carries. */
export type RequirementLink = 'direct' | 'resource' | 'through';

export interface PageRequirementRow {
  id: string,
  name: string,
  link: RequirementLink,
  /** The links between the asset and the one the requirement covers, 0 on the asset itself. */
  hops: number,
  /** The dependent the requirement is reached through, `null` on the asset itself. */
  throughAssetId: string | null,
  /** Unlinking the asset would leave the requirement with no target, which it must keep. */
  isLastTarget: boolean,
  entry: ChainedRequirement,
}

export const pageRequirementRows = (entries: ReadonlyArray<ChainedRequirement>): Array<PageRequirementRow> => entries.map((entry) => {
  const { requirement } = entry.node;
  const { reach } = entry;
  const link: RequirementLink = reach.kind === 'dependent' ? 'through' : (reach.direct ? 'direct' : 'resource');
  return {
    id: entry.node.id,
    name: requirement.name,
    link,
    hops: entry.distance,
    throughAssetId: reach.kind === 'dependent' ? reach.assetId : null,
    isLastTarget: requirement.primaryAssets.length + requirement.businessValueCategories.length <= 1,
    entry,
  };
});

/** The requirements naming the asset, which the page lets the reader unlink. */
export const directRequirementIds = (rows: ReadonlyArray<PageRequirementRow>): Set<string> =>
  new Set(rows.filter((row) => row.link === 'direct').map((row) => row.id));

export interface InterestedPartyRow {
  id: string,
  name: string,
  /** The fewest links between the asset and a requirement owed to the party, 0 on the asset itself. */
  hops: number,
  /** The requirements at stake owed to the party, nearest first. */
  requirementIds: Array<string>,
  requirementNames: Array<string>,
}

/** Each party once, through every requirement at stake owed to it; `rows` come nearest first. */
export const interestedPartyRows = (rows: ReadonlyArray<PageRequirementRow>): Array<InterestedPartyRow> => {
  const parties = new Map<string, InterestedPartyRow>();
  for (const row of rows) {
    for (const party of row.entry.node.requirement.interestedParties) {
      const known = parties.get(party.id);
      if (known === undefined) {
        parties.set(party.id, { id: party.id, name: party.name, hops: row.hops, requirementIds: [row.id], requirementNames: [row.name] });
      } else if (!known.requirementIds.includes(row.id)) {
        known.hops = Math.min(known.hops, row.hops);
        known.requirementIds.push(row.id);
        known.requirementNames.push(row.name);
      }
    }
  }
  return [...parties.values()].sort((first, second) => first.hops - second.hops || compareText(first.name, second.name));
};

/** A link along the path from the asset to a dependent a requirement at stake is reached through. */
export const alongRequirementPaths = (rows: ReadonlyArray<PageRequirementRow>, hitPaths: ReadonlyMap<string, ReadonlyArray<string>>) => {
  const keys = new Set<string>();
  for (const row of rows) {
    const path = row.throughAssetId === null ? [] : hitPaths.get(row.throughAssetId) ?? [];
    for (let index = 1; index < path.length; index += 1) {
      keys.add(`${path[index]}>${path[index - 1]}`);
    }
  }
  return (link: PrimaryGraphLink): boolean => keys.has(`${link.dependentAssetId}>${link.providerAssetId}`);
};

/**
 * The primary assets a chain of links joins the asset to, the links read both ways, each with the
 * fewest links it lies from the asset (0 for the asset itself).
 */
export const chainDistances = (links: ReadonlyArray<PrimaryGraphLink>, assetId: string): Map<string, number> => {
  const neighbours = new Map<string, Array<string>>();
  for (const { dependentAssetId, providerAssetId } of links) {
    neighbours.set(dependentAssetId, [...(neighbours.get(dependentAssetId) ?? []), providerAssetId]);
    neighbours.set(providerAssetId, [...(neighbours.get(providerAssetId) ?? []), dependentAssetId]);
  }
  const distances = new Map([[assetId, 0]]);
  for (const [id, distance] of distances) {
    for (const next of neighbours.get(id) ?? []) {
      if (!distances.has(next)) {
        distances.set(next, distance + 1);
      }
    }
  }
  return distances;
};

/**
 * A link leading one step further from the asset: a focus on it then draws its chain ring by ring,
 * without the links between two assets equally far from it.
 */
export const stepsAwayFrom = (distances: ReadonlyMap<string, number>) => (link: PrimaryGraphLink): boolean => {
  const dependent = distances.get(link.dependentAssetId);
  const provider = distances.get(link.providerAssetId);
  return dependent !== undefined && provider !== undefined && Math.abs(dependent - provider) === 1;
};

/** The assets the requirements at stake are reached through, the asset itself included. */
export const reachedAssetIds = (assetId: string, rows: ReadonlyArray<PageRequirementRow>, hitPaths: ReadonlyMap<string, ReadonlyArray<string>>): Set<string> => {
  const ids = new Set([assetId]);
  for (const row of rows) {
    if (row.throughAssetId !== null) {
      for (const id of hitPaths.get(row.throughAssetId) ?? [row.throughAssetId]) {
        ids.add(id);
      }
    }
  }
  return ids;
};

/** Every primary asset the asset depends on, at any distance, along the path from the asset. */
export const upstreamProviders = (links: ReadonlyArray<PrimaryGraphLink>, assetId: string): Array<DownstreamHit> =>
  downstreamImpact(links.map((link) => ({ ...link, dependentAssetId: link.providerAssetId, providerAssetId: link.dependentAssetId })), assetId);

export interface ScenarioRow {
  id: string,
  scenario: GraphRiskScenario,
  /** The primary asset the scenario targets nearest to the asset: the asset itself, or one it depends on. */
  targetAssetId: string,
  /** The links between the asset and the one the scenario targets, 0 on the asset itself. */
  hops: number,
}

/** The scenarios targeting the asset or an asset it depends on, each through its nearest target, nearest first. */
export const scenarioRows = (scenarios: ReadonlyArray<GraphRiskScenario>, assetId: string, providers: ReadonlyArray<DownstreamHit>): Array<ScenarioRow> => {
  const distances = new Map<string, number>([[assetId, 0], ...providers.map((hit): [string, number] => [hit.assetId, hit.distance])]);
  return scenarios.flatMap((scenario): Array<ScenarioRow> => {
    const nearest = scenario.primaryAssetIds
      .filter((id) => distances.has(id))
      .sort((first, second) => (distances.get(first) ?? 0) - (distances.get(second) ?? 0))
      .at(0);
    return nearest === undefined ? [] : [{ id: scenario.id, scenario, targetAssetId: nearest, hops: distances.get(nearest) ?? 0 }];
  }).sort((first, second) => first.hops - second.hops || compareText(first.scenario.name, second.scenario.name));
};

/** How many scenarios each asset has rows for in `scenarioRows`. */
export const scenarioCounts = (scenarios: ReadonlyArray<GraphRiskScenario>, links: ReadonlyArray<PrimaryGraphLink>, assetIds: ReadonlyArray<string>): Map<string, number> =>
  new Map(assetIds.map((assetId) => [assetId, scenarioRows(scenarios, assetId, upstreamProviders(links, assetId)).length]));
