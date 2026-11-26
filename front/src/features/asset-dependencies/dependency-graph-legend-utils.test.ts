import { describe, expect, it } from 'vitest';
import type { AssetCategory } from '@app/module/client';
import type { NodeTypeKey } from './dependency-graph-legend-utils';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, DependencyGraphPayloadAsset } from './dependency-graph-utils';
import {
  fadedLinkKindIds,
  fadedTypeIds,
  groupTypes,
  hiddenTypeIds,
  isTypeGroupId,
  keepSharedAssets,
  legendTypes,
  linkKindCounts,
  sharedAssetCount,
  typeGroupId,
} from './dependency-graph-legend-utils';

const asset = (id: string, categoryId: AssetCategory, supportedPrimaryAssetCount: number): DependencyGraphPayloadAsset => ({
  id,
  name: id,
  derivedName: null,
  categoryId,
  criticality: 'unknown',
  exposure: 'internal',
  ownerName: null,
  firstSeenAt: null,
  lastSeenAt: null,
  postureScore: null,
  criticalFindingCount: 0,
  highFindingCount: 0,
  supportedPrimaryAssetCount,
});

const primary = (id: string): DependencyGraphNode => ({ id, label: id, kind: 'primary', level: 0, asset: null, hiddenProviderCount: 0 });
const supporting = (id: string, categoryId: AssetCategory, level = 1, supportedPrimaryAssetCount = 1): DependencyGraphNode => ({
  id, label: id, kind: 'asset', level, asset: asset(id, categoryId, supportedPrimaryAssetCount), hiddenProviderCount: 0,
});
const serves = (primaryId: string, assetId: string, roles: DependencyGraphEdge['roles'] = ['processes']): DependencyGraphEdge => ({
  id: `${primaryId}>${assetId}`, source: primaryId, target: assetId, kind: 'depends_on', roles,
});
const between = (dependent: string, provider: string): DependencyGraphEdge => ({
  id: `${dependent}>${provider}`, source: dependent, target: provider, kind: 'depends_on', roles: null,
});

/** Two processes sharing a server; each has a host of its own, and the shared one runs on a network device. */
const MODEL: DependencyGraphModel = {
  nodes: [
    primary('billing'),
    primary('payments'),
    supporting('shared-host', 'host', 1, 3),
    supporting('billing-host', 'host'),
    supporting('payments-host', 'host'),
    supporting('router', 'network_device', 2, 0),
  ],
  links: [
    serves('billing', 'shared-host'),
    serves('payments', 'shared-host', ['processes', 'stores']),
    serves('billing', 'billing-host'),
    serves('payments', 'payments-host'),
    between('shared-host', 'router'),
    between('billing-host', 'router'),
    { id: 'p2p', source: 'billing', target: 'payments', kind: 'primary_dependency', roles: null, strength: 'critical' },
  ],
  hiddenAssetCount: 0,
};

describe('legendTypes', () => {
  it('counts the drawn assets by type, the most numerous first', () => {
    expect(legendTypes(MODEL).map(({ key, count }) => [key, count])).toEqual([
      ['category:host', 3],
      ['primary', 2],
      ['category:network_device', 1],
    ]);
  });

  it('counts the assets a type group stands for', () => {
    const grouped = groupTypes(MODEL, new Set<NodeTypeKey>(['category:host']));

    expect(legendTypes(grouped).find((type) => type.key === 'category:host')?.count).toBe(3);
  });
});

describe('legendTypes with centres', () => {
  it('leaves the centres out of the counts and keeps a type whose nodes are all centres', () => {
    expect(legendTypes(MODEL, new Set(['billing', 'router'])).map(({ key, count }) => [key, count])).toEqual([
      ['category:host', 3],
      ['primary', 1],
      ['category:network_device', 0],
    ]);
  });
});

describe('fadedTypeIds', () => {
  it('names every node of a faded type and every edge touching one', () => {
    expect([...fadedTypeIds(MODEL, new Set(['category:network_device']))].sort()).toEqual(['billing-host>router', 'router', 'shared-host>router']);
  });

  it('names a group of a faded type in place of its members', () => {
    const grouped = groupTypes(MODEL, new Set<NodeTypeKey>(['category:host']));

    expect([...fadedTypeIds(grouped, new Set(['category:host']))].filter((id) => !id.includes('>'))).toEqual([typeGroupId('category:host')]);
  });
});

describe('the gestures of a type with centres', () => {
  const centres = new Set(['billing', 'shared-host']);

  it('fades every node of the type but the centres', () => {
    const ids = fadedTypeIds(MODEL, new Set<NodeTypeKey>(['primary', 'category:host']), centres);

    expect(ids.has('billing')).toBe(false);
    expect(ids.has('shared-host')).toBe(false);
    expect(ids.has('payments')).toBe(true);
    expect(ids.has('billing-host')).toBe(true);
  });

  it('hides every node of the type but the centres', () => {
    expect([...hiddenTypeIds(MODEL, new Set<NodeTypeKey>(['primary', 'category:host']), centres)].sort()).toEqual(['billing-host', 'payments', 'payments-host']);
    expect([...hiddenTypeIds(MODEL, new Set<NodeTypeKey>(['primary']), new Set(['billing', 'payments']))]).toEqual([]);
  });

  it('groups the nodes of the type but the centres, which stay drawn on their own', () => {
    const grouped = groupTypes(MODEL, new Set<NodeTypeKey>(['category:host']), centres);
    const group = grouped.nodes.find((node) => isTypeGroupId(node.id));

    expect(grouped.nodes.map((node) => node.id)).toContain('shared-host');
    expect(group?.groupMemberIds?.sort()).toEqual(['billing-host', 'payments-host']);
    expect(group?.hiddenProviderCount).toBe(2);
  });

  it('leaves a type as it is when a single node is left to group', () => {
    expect(groupTypes(MODEL, new Set<NodeTypeKey>(['primary']), new Set(['billing']))).toBe(MODEL);
  });

  it('groups the primary assets into one node of their own', () => {
    const grouped = groupTypes(MODEL, new Set<NodeTypeKey>(['primary']));
    const group = grouped.nodes.find((node) => node.id === typeGroupId('primary'));

    expect(group?.group).toEqual({ by: 'primary' });
    expect(group?.groupMemberIds?.sort()).toEqual(['billing', 'payments']);
    expect(legendTypes(grouped).find((type) => type.key === 'primary')?.count).toBe(2);
  });
});

describe('linkKindCounts', () => {
  it('counts a link to a primary asset under each of its roles, and the others by kind and strength', () => {
    const counts = new Map(linkKindCounts(MODEL).map(({ key, count }) => [JSON.stringify(key), count]));

    expect(counts.get(JSON.stringify({ by: 'role', role: 'processes' }))).toBe(4);
    expect(counts.get(JSON.stringify({ by: 'role', role: 'stores' }))).toBe(1);
    expect(counts.get(JSON.stringify({ by: 'between_supporting' }))).toBe(2);
    expect(counts.get(JSON.stringify({ by: 'strength', strength: 'critical' }))).toBe(1);
  });
});

describe('fadedLinkKindIds', () => {
  it('fades a link once every kind it carries is faded, and never a node', () => {
    expect([...fadedLinkKindIds(MODEL, new Set(['role:processes']))].sort()).toEqual(['billing>billing-host', 'billing>shared-host', 'payments>payments-host']);
    expect([...fadedLinkKindIds(MODEL, new Set(['role:processes', 'role:stores']))]).toContain('payments>shared-host');
    expect([...fadedLinkKindIds(MODEL, new Set(['between_supporting']))].sort()).toEqual(['billing-host>router', 'shared-host>router']);
  });
});

describe('groupTypes', () => {
  const grouped = groupTypes(MODEL, new Set<NodeTypeKey>(['category:host']));

  it('folds every asset of the type into one node standing for them', () => {
    const group = grouped.nodes.find((node) => isTypeGroupId(node.id));

    expect(grouped.nodes.map((node) => node.id)).not.toContain('shared-host');
    expect(group?.hiddenProviderCount).toBe(3);
    expect(group?.groupMemberIds?.sort()).toEqual(['billing-host', 'payments-host', 'shared-host']);
  });

  it('merges the links per end and per kind, counting what each stands for', () => {
    const fromBilling = grouped.links.find((link) => link.source === 'billing' && link.target === typeGroupId('category:host'));
    const toRouter = grouped.links.find((link) => link.source === typeGroupId('category:host') && link.target === 'router');

    expect(fromBilling?.mergedCount).toBe(2);
    expect(toRouter?.mergedCount).toBe(2);
    expect(grouped.links.find((link) => link.source === 'payments' && link.target === typeGroupId('category:host'))?.roles).toEqual(['processes', 'stores']);
    expect(grouped.links.find((link) => link.source === 'billing' && link.target === typeGroupId('category:host'))?.roles).toEqual(['processes']);
  });

  it('leaves a type with a single asset drawn as it is', () => {
    expect(groupTypes(MODEL, new Set<NodeTypeKey>(['category:network_device']))).toBe(MODEL);
  });

  it('keeps the counts of the links it merged in the legend', () => {
    const counts = new Map(linkKindCounts(grouped).map(({ key, count }) => [JSON.stringify(key), count]));

    expect(counts.get(JSON.stringify({ by: 'between_supporting' }))).toBe(2);
  });
});

describe('keepSharedAssets', () => {
  it('keeps the assets serving two primary assets or more across the scope, with the primary assets drawn', () => {
    const shared = keepSharedAssets(MODEL);

    expect(sharedAssetCount(MODEL)).toBe(1);
    expect(shared.nodes.map((node) => node.id).sort()).toEqual(['billing', 'payments', 'shared-host']);
    expect(shared.links.map((link) => link.id).sort()).toEqual(['billing>shared-host', 'p2p', 'payments>shared-host']);
  });
});
