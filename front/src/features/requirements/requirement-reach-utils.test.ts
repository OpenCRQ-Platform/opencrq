import { describe, expect, it } from 'vitest';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphLink } from '../asset-dependencies/primary-asset-graph-utils';
import { buildPrimaryAssetGraph } from '../asset-dependencies/primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';
import { assetsPuttingAtStake, requirementTargets, upstreamWithin } from './requirement-reach-utils';

const asset = (id: string, resourceIds: Array<string> = []): PrimaryGraphAsset => ({
  id,
  name: id,
  businessFunction: 'IT',
  availability: null,
  integrity: null,
  confidentiality: null,
  traceability: null,
  businessValueCategories: resourceIds.map((resourceId) => ({ id: resourceId, code: resourceId, name: resourceId })),
});

const link = (dependentAssetId: string, providerAssetId: string, strength: PrimaryGraphLink['strength']): PrimaryGraphLink => ({
  id: `${dependentAssetId}>${providerAssetId}`, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const requirement = (assetIds: Array<string>, resourceIds: Array<string> = []): GraphRequirement => ({
  id: 'sla',
  name: 'sla',
  interestedParties: [{ id: 'party', name: 'Party' }],
  protectsConfidentiality: false,
  protectsIntegrity: false,
  protectsAvailability: true,
  primaryAssets: assetIds.map((id) => ({ id })),
  businessValueCategories: resourceIds.map((id) => ({ id, code: id, name: id })),
});

const ASSETS = [asset('support'), asset('saas'), asset('hosting', ['contracts']), asset('escalation')];
/** Support depends on SaaS, SaaS on hosting; escalation depends on support. */
const CHAIN = [link('support', 'saas', 'critical'), link('saas', 'hosting', 'minor'), link('escalation', 'support', 'important')];

const modelOf = (links: Array<PrimaryGraphLink>, target: GraphRequirement) => buildPrimaryAssetGraph(
  ASSETS,
  links,
  { keptIds: new Set(ASSETS.map((candidate) => candidate.id)), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
  { requirements: [target], brokenIds: new Set(), hiddenCriteria: new Set() },
);

describe('requirementTargets', () => {
  it('unfolds a business resource into the primary assets carrying it', () => {
    const targets = requirementTargets(modelOf(CHAIN, requirement(['support'], ['contracts'])), 'sla');

    expect(targets.map((target) => target.target).sort()).toEqual(['hosting', 'support']);
  });
});

describe('upstreamWithin', () => {
  it('keeps the primary assets the starts depend on within the depth', () => {
    expect([...upstreamWithin(CHAIN, ['support'], 1)].sort()).toEqual(['saas', 'support']);
    expect([...upstreamWithin(CHAIN, ['support'], 2)].sort()).toEqual(['hosting', 'saas', 'support']);
  });
});

describe('assetsPuttingAtStake', () => {
  const ids = ASSETS.map((candidate) => candidate.id);

  it('lists the target, then what it depends on with the distance and the weakest link, and never what depends on it', () => {
    const rows = assetsPuttingAtStake(modelOf(CHAIN, requirement(['support'])), CHAIN, ids, 'sla');

    expect(rows.map((row) => [row.assetId, row.reach.kind, row.distance, row.weakest])).toEqual([
      ['support', 'own', 0, null],
      ['saas', 'dependent', 1, 'critical'],
      ['hosting', 'dependent', 2, 'minor'],
    ]);
  });

  it('keeps an asset the target also relies on, through a loop: its outage still reaches the target', () => {
    const looped = [...CHAIN, link('hosting', 'support', 'critical')];
    const rows = assetsPuttingAtStake(modelOf(looped, requirement(['support'])), looped, ids, 'sla');

    expect(rows.map((row) => row.assetId)).toEqual(['support', 'saas', 'hosting']);
  });
});
