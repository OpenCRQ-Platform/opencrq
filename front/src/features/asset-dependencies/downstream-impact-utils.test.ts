import { describe, expect, it } from 'vitest';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphLink } from './primary-asset-graph-utils';
import { compareHits, downstreamImpact, pathLabel, requirementsAtStakeThrough, splitLoops } from './downstream-impact-utils';
import { buildPrimaryAssetGraph } from './primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from './primary-to-primary-links-utils';

const link = (id: string, dependentAssetId: string, providerAssetId: string, strength: PrimaryGraphLink['strength']): PrimaryGraphLink => ({
  id, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const byAsset = (hits: ReturnType<typeof downstreamImpact>) => Object.fromEntries(hits.map((hit) => [hit.assetId, [hit.distance, hit.path.join('>'), hit.weakest]]));

describe('downstreamImpact', () => {
  it('reaches every asset depending on the stopped one, at any distance, and nothing it depends on', () => {
    const hits = downstreamImpact([
      link('l1', 'support', 'saas', 'critical'),
      link('l2', 'onboarding', 'support', 'important'),
      link('l3', 'saas', 'hosting', 'critical'),
    ], 'saas');

    expect(byAsset(hits)).toEqual({
      support: [1, 'saas>support', 'critical'],
      onboarding: [2, 'saas>support>onboarding', 'important'],
    });
  });

  it('keeps the shortest chain, and among equal ones the one whose weakest link is strongest', () => {
    const hits = downstreamImpact([
      link('l1', 'a', 'stop', 'minor'),
      link('l2', 'b', 'stop', 'critical'),
      link('l3', 'end', 'a', 'critical'),
      link('l4', 'end', 'b', 'important'),
      link('l5', 'far', 'end', 'critical'),
      link('l6', 'far', 'stop', 'unknown'),
    ], 'stop');

    expect(byAsset(hits).end).toEqual([2, 'stop>b>end', 'important']);
    expect(byAsset(hits).far).toEqual([1, 'stop>far', 'unknown']);
  });

  it('ends on a cycle and never lists the stopped asset', () => {
    const hits = downstreamImpact([
      link('l1', 'a', 'stop', 'critical'),
      link('l2', 'stop', 'a', 'minor'),
    ], 'stop');

    expect(hits.map((hit) => hit.assetId)).toEqual(['a']);
  });
});

describe('pathLabel', () => {
  const hit = (path: Array<string>) => ({ assetId: path.at(-1) ?? '', distance: path.length - 1, path, weakest: 'critical' as const });

  it('names the assets in between', () => {
    expect(pathLabel(hit(['stop', 'a', 'b', 'c', 'd']), (id) => id.toUpperCase())).toBe('A → B → C');
    expect(pathLabel(hit(['stop', 'a', 'd']), (id) => id.toUpperCase())).toBe('A');
  });
});

describe('compareHits', () => {
  it('puts the nearest first, then the one along the strongest chain', () => {
    const hits = [
      { assetId: 'far', distance: 2, path: [], weakest: 'critical' as const },
      { assetId: 'weak', distance: 1, path: [], weakest: 'minor' as const },
      { assetId: 'strong', distance: 1, path: [], weakest: 'important' as const },
    ];

    expect(hits.toSorted(compareHits).map((hit) => hit.assetId)).toEqual(['strong', 'weak', 'far']);
  });
});

describe('downstreamImpact from a supporting asset', () => {
  it('starts from the primary assets it supports, one unknown link away, and walks on to their dependents', () => {
    const hits = downstreamImpact([
      link('l1', 'onboarding', 'support', 'critical'),
      link('l2', 'billing', 'onboarding', 'minor'),
    ], 'jira', ['support']);

    expect(byAsset(hits)).toEqual({
      support: [1, 'jira>support', 'unknown'],
      onboarding: [2, 'jira>support>onboarding', 'unknown'],
      billing: [3, 'jira>support>onboarding>billing', 'unknown'],
    });
  });
});

describe('splitLoops', () => {
  /** `stop` depends on `hosting`, which depends on `billing`, which depends on `stop`: a loop. */
  const loopLinks = [
    link('l1', 'onboarding', 'stop', 'critical'),
    link('l2', 'billing', 'onboarding', 'minor'),
    link('l3', 'hosting', 'billing', 'minor'),
    link('l4', 'stop', 'hosting', 'critical'),
    link('l5', 'treasury', 'billing', 'important'),
  ];

  it('never counts an asset the stopped one depends on as one it takes down, and gives both halves of the loop', () => {
    const { victims, loops } = splitLoops(loopLinks, downstreamImpact(loopLinks, 'stop'), 'stop');

    expect(victims.map((hit) => hit.assetId).sort()).toEqual(['treasury']);
    expect(loops.map((loop) => [loop.hit.assetId, loop.hit.path.join('>'), loop.upPath.join('>')]).sort()).toEqual([
      ['billing', 'stop>onboarding>billing', 'stop>hosting>billing'],
      ['hosting', 'stop>onboarding>billing>hosting', 'stop>hosting'],
      ['onboarding', 'stop>onboarding', 'stop>hosting>billing>onboarding'],
    ]);
  });

  it('leaves every dependent hit when no loop runs through it', () => {
    const chain = [link('l1', 'b', 'a', 'critical'), link('l2', 'c', 'b', 'critical')];

    expect(splitLoops(chain, downstreamImpact(chain, 'a'), 'a').loops).toEqual([]);
  });
});

describe('requirementsAtStakeThrough', () => {
  const graphAsset = (id: string): PrimaryGraphAsset => ({
    id, name: id, businessFunction: 'IT', availability: null, integrity: null, confidentiality: null, traceability: null, businessValueCategories: [],
  });
  const requirementOn = (id: string, assetId: string): GraphRequirement => ({
    id,
    name: id,
    interestedParty: 'party',
    protectsConfidentiality: false,
    protectsIntegrity: false,
    protectsAvailability: true,
    primaryAssets: [{ id: assetId }],
    businessValueCategories: [],
  });

  it('reaches the requirements on a dependent of a supported primary asset, even one that primary asset relies on in turn', () => {
    const assets = ['hosting', 'billing'].map(graphAsset);
    const model = buildPrimaryAssetGraph(
      assets,
      [link('l1', 'billing', 'hosting', 'critical'), link('l2', 'hosting', 'billing', 'minor')],
      { keptIds: new Set(['hosting', 'billing']), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
      { requirements: [requirementOn('invoicing', 'billing')], brokenIds: new Set(), hiddenCriteria: new Set() },
    );

    expect(requirementsAtStakeThrough(model, ['hosting']).map(({ node, reach }) => [node.id, reach])).toEqual([
      ['invoicing', { kind: 'dependent', assetId: 'billing' }],
    ]);
  });
});
