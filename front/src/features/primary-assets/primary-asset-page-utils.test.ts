import { describe, expect, it } from 'vitest';
import type { ChainedRequirement } from '../asset-dependencies/downstream-impact-utils';
import type { GraphRequirement, PrimaryGraphLink } from '../asset-dependencies/primary-asset-graph-utils';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import { alongRequirementPaths, chainDistances, directRequirementIds, interestedPartyRows, pageRequirementRows, scenarioCounts, scenarioRows, stepsAwayFrom, upstreamProviders } from './primary-asset-page-utils';

const requirement = (id: string, partyIds: Array<string>, targetCount: number): GraphRequirement => ({
  id,
  name: id,
  interestedParties: partyIds.map((partyId) => ({ id: partyId, name: partyId })),
  protectsConfidentiality: false,
  protectsIntegrity: false,
  protectsAvailability: true,
  primaryAssets: Array.from({ length: targetCount }, (_, index) => ({ id: `target-${index}` })),
  businessValueCategories: [],
});

const entry = (graphRequirement: GraphRequirement, reach: ChainedRequirement['reach'], distance: number): ChainedRequirement => ({
  node: { id: graphRequirement.id, level: 0, requirement: graphRequirement, criteria: ['availability'], broken: false },
  reach,
  distance,
  weakest: null,
});

const link = (dependentAssetId: string, providerAssetId: string): PrimaryGraphLink => ({
  id: `${dependentAssetId}>${providerAssetId}`, dependentAssetId, providerAssetId, strength: 'critical', dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const rows = pageRequirementRows([
  entry(requirement('named', ['regulator'], 1), { kind: 'own', direct: true, resources: [] }, 0),
  entry(requirement('carried', ['customer'], 2), { kind: 'own', direct: false, resources: [{ id: 'r', code: 'r', name: 'r' }] }, 0),
  entry(requirement('remote', ['regulator', 'partner'], 2), { kind: 'dependent', assetId: 'far' }, 2),
]);

describe('pageRequirementRows', () => {
  it('should tell a requirement naming the asset from one through a resource and one through links', () => {
    expect(rows.map((row) => [row.id, row.link, row.hops, row.throughAssetId])).toEqual([
      ['named', 'direct', 0, null],
      ['carried', 'resource', 0, null],
      ['remote', 'through', 2, 'far'],
    ]);
    expect(directRequirementIds(rows)).toEqual(new Set(['named']));
  });

  it('should flag a requirement whose only target is the asset', () => {
    expect(rows.map((row) => row.isLastTarget)).toEqual([true, false, false]);
  });
});

describe('interestedPartyRows', () => {
  it('should list each party once, at the fewest hops a requirement owed to it is reached', () => {
    expect(interestedPartyRows(rows).map((row) => [row.name, row.hops, row.requirementNames])).toEqual([
      ['customer', 0, ['carried']],
      ['regulator', 0, ['named', 'remote']],
      ['partner', 2, ['remote']],
    ]);
  });
});

describe('graph scopes', () => {
  const links = [link('middle', 'stop'), link('far', 'middle'), link('stop', 'provider'), link('other', 'middle')];

  it('should reach every asset a chain of links joins to the asset, whichever way the links point, at its fewest links', () => {
    const distances = chainDistances([...links, link('island', 'elsewhere')], 'stop');
    expect(distances).toEqual(new Map([['stop', 0], ['middle', 1], ['provider', 1], ['far', 2], ['other', 2]]));
  });

  it('should keep only the links leading one step further from the asset', () => {
    const sideways = link('far', 'other');
    const distances = chainDistances([...links, sideways], 'stop');
    expect([...links, sideways].filter(stepsAwayFrom(distances)).map((candidate) => candidate.id)).toEqual(['middle>stop', 'far>middle', 'stop>provider', 'other>middle']);
  });

  it('should keep only the links along the path to the dependents requirements are reached through', () => {
    const keeps = alongRequirementPaths(rows, new Map([['far', ['stop', 'middle', 'far']]]));
    expect(links.filter(keeps).map((candidate) => candidate.id)).toEqual(['middle>stop', 'far>middle']);
  });
});

describe('scenarioRows', () => {
  const scenario = (id: string, primaryAssetIds: Array<string>): GraphRiskScenario => ({
    id, name: id, attackOutcome: { id: 'outcome', name: 'Outcome' }, reachedCriteria: ['availability'], primaryAssetIds, brokenRequirementIds: [], annualLoss: null,
  });
  const providers = upstreamProviders([link('stop', 'hosting'), link('hosting', 'cloud'), link('dependent', 'stop')], 'stop');

  it('should walk up to every asset the asset depends on, never to the assets depending on it', () => {
    expect(providers.map((hit) => [hit.assetId, hit.distance, hit.path])).toEqual([
      ['hosting', 1, ['stop', 'hosting']],
      ['cloud', 2, ['stop', 'hosting', 'cloud']],
    ]);
  });

  it('should keep the scenarios targeting the asset or a provider, each through its nearest target', () => {
    const scenarioList = scenarioRows([
      scenario('outage', ['cloud', 'stop']),
      scenario('breach', ['cloud']),
      scenario('elsewhere', ['dependent']),
    ], 'stop', providers);
    expect(scenarioList.map((row) => [row.id, row.targetAssetId, row.hops])).toEqual([
      ['outage', 'stop', 0],
      ['breach', 'cloud', 2],
    ]);
  });

  it('should count each asset its scenarios, a provider never counting those of its dependents', () => {
    const counts = scenarioCounts(
      [scenario('outage', ['cloud', 'stop']), scenario('breach', ['cloud']), scenario('elsewhere', ['dependent'])],
      [link('stop', 'hosting'), link('hosting', 'cloud'), link('dependent', 'stop')],
      ['stop', 'cloud', 'dependent'],
    );
    expect([...counts]).toEqual([['stop', 2], ['cloud', 2], ['dependent', 3]]);
  });
});
