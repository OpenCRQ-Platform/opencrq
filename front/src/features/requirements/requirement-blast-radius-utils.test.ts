import { describe, expect, it } from 'vitest';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphLink } from '../asset-dependencies/primary-asset-graph-utils';
import { buildPrimaryAssetGraph } from '../asset-dependencies/primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';
import { requirementBlastRadius, requirementBlastWalk } from './requirement-blast-radius-utils';

const asset = (id: string): PrimaryGraphAsset => ({
  id,
  name: id,
  businessFunction: 'IT',
  availability: null,
  integrity: null,
  confidentiality: null,
  traceability: null,
  businessValueCategories: [],
});

const link = (dependentAssetId: string, providerAssetId: string, strength: PrimaryGraphLink['strength']): PrimaryGraphLink => ({
  id: `${dependentAssetId}>${providerAssetId}`, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const requirement = (assetIds: Array<string>): GraphRequirement => ({
  id: 'sla',
  name: 'sla',
  interestedParties: [{ id: 'party', name: 'Party' }],
  protectsConfidentiality: false,
  protectsIntegrity: false,
  protectsAvailability: true,
  primaryAssets: assetIds.map((id) => ({ id })),
  businessValueCategories: [],
});

const ASSETS = [asset('support'), asset('saas'), asset('hosting'), asset('escalation')];
const IDS = ASSETS.map((candidate) => candidate.id);
/** Support depends on SaaS, SaaS on hosting; escalation depends on support. */
const CHAIN = [link('support', 'saas', 'critical'), link('saas', 'hosting', 'minor'), link('escalation', 'support', 'important')];

const modelOf = (links: Array<PrimaryGraphLink>, target: GraphRequirement) => buildPrimaryAssetGraph(
  ASSETS,
  links,
  { keptIds: new Set(IDS), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
  { requirements: [target], brokenIds: new Set(), hiddenCriteria: new Set() },
);

describe('requirementBlastWalk', () => {
  it('puts the target on ring 1 and each asset it depends on one ring further, hanging from the asset nearer the requirement', () => {
    const walk = requirementBlastWalk(modelOf(CHAIN, requirement(['support'])), CHAIN, IDS, 'sla');

    expect(walk.map((hit) => [hit.assetId, hit.distance, hit.path, hit.weakest, hit.loopPath])).toEqual([
      ['support', 1, ['sla', 'support'], null, null],
      ['saas', 2, ['sla', 'support', 'saas'], 'critical', null],
      ['hosting', 3, ['sla', 'support', 'saas', 'hosting'], 'minor', null],
    ]);
  });

  it('flags an asset that also depends on what its outage takes down, as the forward reading does', () => {
    const looped = [...CHAIN, link('hosting', 'support', 'critical')];
    const walk = requirementBlastWalk(modelOf(looped, requirement(['support'])), looped, IDS, 'sla');

    expect(walk.map((hit) => [hit.assetId, hit.loopPath !== null])).toEqual([['support', false], ['saas', true], ['hosting', true]]);
  });

  it('is empty for a requirement covering no primary asset', () => {
    expect(requirementBlastWalk(modelOf(CHAIN, requirement([])), CHAIN, IDS, 'sla')).toEqual([]);
  });
});

describe('requirementBlastRadius', () => {
  const walk = requirementBlastWalk(modelOf(CHAIN, requirement(['support'])), CHAIN, IDS, 'sla');

  it('inks each line by the link from the dependent nearer the requirement to its provider, the target by none', () => {
    const radius = requirementBlastRadius(CHAIN, 'sla', walk, new Set(['critical', 'important', 'minor', 'unknown']));

    expect(radius.hits.map((hit) => [hit.assetId, hit.parentId, hit.linkStrength])).toEqual([
      ['support', 'sla', null],
      ['saas', 'support', 'critical'],
      ['hosting', 'saas', 'minor'],
    ]);
  });

  it('hides what only a weaker link reaches, and keeps the assets on the way to a kept one as context', () => {
    expect(requirementBlastRadius(CHAIN, 'sla', walk, new Set(['critical', 'important'])).hiddenCount).toBe(1);

    const minorOnly = requirementBlastRadius(CHAIN, 'sla', walk, new Set(['minor']));

    expect(minorOnly.hits.map((hit) => [hit.assetId, hit.isContext])).toEqual([['support', false], ['saas', true], ['hosting', false]]);
  });
});
