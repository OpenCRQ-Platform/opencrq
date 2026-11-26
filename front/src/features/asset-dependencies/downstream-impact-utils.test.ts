import { describe, expect, it } from 'vitest';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphLink, RequirementAtStake } from './primary-asset-graph-utils';
import { chainRequirements, chainStrength, closingLinks, compareHits, downstreamImpact, flagLoops, leadingClosingLinks, outageReachCounts, pathLabel, requirementsAtStakeThrough } from './downstream-impact-utils';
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
  it('starts from the primary assets it supports, one link with no strength away, and walks on to their dependents', () => {
    const hits = downstreamImpact([
      link('l1', 'onboarding', 'support', 'critical'),
      link('l2', 'billing', 'onboarding', 'minor'),
    ], 'jira', ['support']);

    expect(byAsset(hits)).toEqual({
      support: [1, 'jira>support', null],
      onboarding: [2, 'jira>support>onboarding', 'critical'],
      billing: [3, 'jira>support>onboarding>billing', 'minor'],
    });
  });
});

describe('chainStrength', () => {
  it('reads the direct row of a supporting asset as not qualified, and a chain past it by its links between primary assets alone', () => {
    const hits = downstreamImpact([
      link('l1', 'onboarding', 'support', 'critical'),
      link('l2', 'billing', 'onboarding', 'important'),
    ], 'ovh', ['support']);

    expect(Object.fromEntries(hits.map((hit) => [hit.assetId, chainStrength(hit)]))).toEqual({
      support: 'not_qualified',
      onboarding: 'critical',
      billing: 'important',
    });
  });
});

describe('flagLoops', () => {
  /** `stop` depends on `hosting`, which depends on `billing`, which depends on `onboarding`, which depends on `stop`: a loop. */
  const loopLinks = [
    link('l1', 'onboarding', 'stop', 'critical'),
    link('l2', 'billing', 'onboarding', 'minor'),
    link('l3', 'hosting', 'billing', 'minor'),
    link('l4', 'stop', 'hosting', 'critical'),
    link('l5', 'treasury', 'billing', 'important'),
  ];
  const flagged = (hits: ReturnType<typeof flagLoops>) => hits
    .map((hit) => [hit.assetId, hit.path.join('>'), hit.loopPath?.join('>') ?? null])
    .sort((first, second) => String(first[0]).localeCompare(String(second[0])));

  it('keeps every asset the outage reaches, flagging those the stopped one relies on with the other half of the loop', () => {
    expect(flagged(flagLoops(loopLinks, downstreamImpact(loopLinks, 'stop'), 'stop'))).toEqual([
      ['billing', 'stop>onboarding>billing', 'stop>hosting>billing'],
      ['hosting', 'stop>onboarding>billing>hosting', 'stop>hosting'],
      ['onboarding', 'stop>onboarding', 'stop>hosting>billing>onboarding'],
      ['treasury', 'stop>onboarding>billing>treasury', null],
    ]);
  });

  it('flags on a supporting asset what a primary asset it supports relies on, never that primary asset itself', () => {
    expect(flagged(flagLoops(loopLinks, downstreamImpact(loopLinks, 'jira', ['stop']), 'jira', ['stop']))).toEqual([
      ['billing', 'jira>stop>onboarding>billing', 'jira>stop>hosting>billing'],
      ['hosting', 'jira>stop>onboarding>billing>hosting', 'jira>stop>hosting'],
      ['onboarding', 'jira>stop>onboarding', 'jira>stop>hosting>billing>onboarding'],
      ['stop', 'jira>stop', null],
      ['treasury', 'jira>stop>onboarding>billing>treasury', null],
    ]);
  });

  it('names the weakest link of each loop, the path the stopped asset relies on read first, once for every loop it closes', () => {
    const loops = flagLoops(loopLinks, downstreamImpact(loopLinks, 'stop'), 'stop');

    expect(closingLinks(loopLinks, loops)).toEqual([
      { dependentId: 'hosting', providerId: 'billing', strength: 'minor', count: 2 },
      { dependentId: 'billing', providerId: 'onboarding', strength: 'minor', count: 1 },
    ]);
  });

  it('names up front the links closing the most loops, and folds the others', () => {
    const closing = (dependentId: string, count: number) => ({ dependentId, providerId: 'p', strength: 'minor' as const, count });
    const { leading, rest } = leadingClosingLinks([closing('a', 6), closing('b', 2), closing('c', 1)]);

    expect([leading.map((row) => row.dependentId), rest.map((row) => row.dependentId)]).toEqual([['a'], ['b', 'c']]);
  });

  it('flags nothing when no loop runs through the dependents', () => {
    const chain = [link('l1', 'b', 'a', 'critical'), link('l2', 'c', 'b', 'critical')];

    expect(flagLoops(chain, downstreamImpact(chain, 'a'), 'a').every((hit) => hit.loopPath === null)).toBe(true);
  });
});

describe('requirementsAtStakeThrough', () => {
  const graphAsset = (id: string): PrimaryGraphAsset => ({
    id, name: id, businessFunction: 'IT', availability: null, integrity: null, confidentiality: null, traceability: null, businessValueCategories: [],
  });
  const requirementOn = (id: string, assetId: string): GraphRequirement => ({
    id,
    name: id,
    interestedParties: [{ id: 'party', name: 'Party' }],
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

describe('chainRequirements', () => {
  const node = (id: string): RequirementAtStake['node'] => ({
    id,
    level: 0,
    criteria: ['availability'],
    broken: false,
    requirement: {
      id, name: id, interestedParties: [{ id: 'party', name: 'Party' }], protectsConfidentiality: false, protectsIntegrity: false, protectsAvailability: true, primaryAssets: [], businessValueCategories: [],
    },
  });
  const hits = downstreamImpact([
    link('l1', 'near', 'stop', 'minor'),
    link('l2', 'strong', 'stop', 'critical'),
    link('l3', 'far', 'strong', 'critical'),
  ], 'stop');

  it('reads each requirement at its distance and weakest link, nearest first, then strongest', () => {
    const chained = chainRequirements([
      { node: node('on-far'), reach: { kind: 'dependent', assetId: 'far' } },
      { node: node('on-near'), reach: { kind: 'dependent', assetId: 'near' } },
      { node: node('on-strong'), reach: { kind: 'dependent', assetId: 'strong' } },
      { node: node('own'), reach: { kind: 'own', direct: true, resources: [] } },
    ], hits);

    expect(chained.map((entry) => [entry.node.id, entry.distance, entry.weakest])).toEqual([
      ['own', 0, null],
      ['on-strong', 1, 'critical'],
      ['on-near', 1, 'minor'],
      ['on-far', 2, 'critical'],
    ]);
  });
});

describe('outageReachCounts', () => {
  it('counts what each outage stops, loops included, and how many of them through Critical or Important links alone', () => {
    const links = [
      link('l1', 'support', 'saas', 'critical'),
      link('l2', 'onboarding', 'support', 'minor'),
      link('l3', 'saas', 'onboarding', 'important'),
    ];

    expect(Object.fromEntries(outageReachCounts(links, ['saas', 'onboarding', 'lonely']))).toEqual({
      saas: { count: 2, strong: 1 },
      onboarding: { count: 2, strong: 2 },
      lonely: { count: 0, strong: 0 },
    });
  });
});
