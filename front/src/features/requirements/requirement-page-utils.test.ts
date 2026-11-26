import { describe, expect, it } from 'vitest';
import type { PrimaryGraphAsset, PrimaryGraphLink } from '../asset-dependencies/primary-asset-graph-utils';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { GraphRequirement, GraphRequirementAsset } from './requirements-graph-utils';
import { buildPrimaryAssetGraph } from '../asset-dependencies/primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';
import { breakingScenarioRows, buildStakeGraph, stakeRows, withParties } from './requirement-page-utils';

const asset = (id: string): GraphRequirementAsset & PrimaryGraphAsset => ({
  id,
  name: id,
  businessFunction: 'IT',
  availability: null,
  integrity: null,
  confidentiality: null,
  traceability: null,
  businessValueCategories: [],
});

const link = (dependentAssetId: string, providerAssetId: string): PrimaryGraphLink => ({
  id: `${dependentAssetId}>${providerAssetId}`, dependentAssetId, providerAssetId, strength: 'critical', dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const requirement = (id: string, assetIds: Array<string>, partyIds: Array<string> = ['party']): GraphRequirement => ({
  id,
  name: id,
  description: null,
  interestedParties: partyIds.map((partyId) => ({ id: partyId, name: partyId })),
  protectsConfidentiality: false,
  protectsIntegrity: false,
  protectsAvailability: true,
  primaryAssets: assetIds.map((assetId) => ({ id: assetId, name: assetId })),
  businessValueCategories: [],
  lossDrivers: [{ id: 'driver', name: 'driver' }],
});

const ASSETS = [asset('support'), asset('saas'), asset('hosting')];
/** Support depends on SaaS, SaaS on hosting. */
const LINKS = [link('support', 'saas'), link('saas', 'hosting')];
const SLA = requirement('sla', ['support']);
const PRIVACY = requirement('privacy', ['saas']);

const modelOf = (requirements: Array<GraphRequirement>) => buildPrimaryAssetGraph(
  ASSETS,
  LINKS,
  { keptIds: new Set(ASSETS.map((candidate) => candidate.id)), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
  { requirements, brokenIds: new Set(), hiddenCriteria: new Set() },
);

describe('stakeRows', () => {
  it('lists each asset once across the requirements, by its nearest chain', () => {
    const rows = stakeRows(modelOf([SLA, PRIVACY]), LINKS, ASSETS.map((candidate) => candidate.id), ['sla', 'privacy']);

    expect(rows.map((row) => [row.id, row.hops, row.throughAssetId, row.requirementIds])).toEqual([
      ['support', 0, null, ['sla']],
      ['saas', 0, null, ['sla', 'privacy']],
      ['hosting', 1, 'saas', ['sla', 'privacy']],
    ]);
  });
});

describe('breakingScenarioRows', () => {
  it('keeps the scenarios breaking one of the requirements, with the ones they break among them', () => {
    const scenario = (id: string, brokenRequirementIds: Array<string>): GraphRiskScenario => ({
      id, name: id, attackOutcome: { id: 'outage', name: 'Outage' }, reachedCriteria: ['availability'], primaryAssetIds: ['support'], brokenRequirementIds, annualLoss: null,
    });

    const rows = breakingScenarioRows([scenario('ransomware', ['sla', 'other']), scenario('leak', ['other'])], ['sla', 'privacy']);

    expect(rows.map((row) => [row.id, row.brokenIds])).toEqual([['ransomware', ['sla']]]);
  });
});

describe('buildStakeGraph', () => {
  it('draws the requirement, its target, then the assets it depends on, each linked to its dependent', () => {
    const rows = stakeRows(modelOf([SLA]), LINKS, ASSETS.map((candidate) => candidate.id), ['sla']);
    const graph = buildStakeGraph([SLA], rows, modelOf([SLA]), LINKS, ASSETS, new Map());

    expect(graph.nodes.map((node) => [node.id, node.level])).toEqual([
      ['requirement:sla', 0],
      ['asset:support', 1],
      ['asset:saas', 2],
      ['asset:hosting', 3],
    ]);
    expect(graph.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ['requirement:sla', 'asset:support'],
      ['asset:support', 'asset:saas'],
      ['asset:saas', 'asset:hosting'],
    ]);
  });
});

describe('withParties', () => {
  it('puts the parties in a first column, owed every requirement given', () => {
    const graph = withParties(buildStakeGraph([SLA], [], modelOf([SLA]), LINKS, ASSETS, new Map()), [{ id: 'party', name: 'Party' }], ['sla']);

    expect(graph.nodes.map((node) => [node.id, node.level])).toEqual([['party:party', 0], ['requirement:sla', 1], ['asset:support', 2]]);
    expect(graph.edges.find((edge) => edge.chain === 'owed-to')).toMatchObject({ source: 'party:party', target: 'requirement:sla' });
  });
});
