import { describe, expect, it } from 'vitest';
import type { AssetCategory } from '@app/module/client';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, DependencyGraphPayloadAsset } from './dependency-graph-utils';
import {
  fadedTypeIds,
  groupTypes,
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
    const grouped = groupTypes(MODEL, new Set<AssetCategory>(['host']));

    expect(legendTypes(grouped).find((type) => type.key === 'category:host')?.count).toBe(3);
  });
});

describe('fadedTypeIds', () => {
  it('names every node of a faded type and every edge touching one', () => {
    expect([...fadedTypeIds(MODEL, new Set(['category:network_device']))].sort()).toEqual(['billing-host>router', 'router', 'shared-host>router']);
  });

  it('names a group of a faded type in place of its members', () => {
    const grouped = groupTypes(MODEL, new Set<AssetCategory>(['host']));

    expect([...fadedTypeIds(grouped, new Set(['category:host']))].filter((id) => !id.includes('>'))).toEqual([typeGroupId('host')]);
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

describe('groupTypes', () => {
  const grouped = groupTypes(MODEL, new Set<AssetCategory>(['host']));

  it('folds every asset of the type into one node standing for them', () => {
    const group = grouped.nodes.find((node) => isTypeGroupId(node.id));

    expect(grouped.nodes.map((node) => node.id)).not.toContain('shared-host');
    expect(group?.hiddenProviderCount).toBe(3);
    expect(group?.groupMemberIds?.sort()).toEqual(['billing-host', 'payments-host', 'shared-host']);
  });

  it('merges the links per end and per kind, counting what each stands for', () => {
    const fromBilling = grouped.links.find((link) => link.source === 'billing' && link.target === typeGroupId('host'));
    const toRouter = grouped.links.find((link) => link.source === typeGroupId('host') && link.target === 'router');

    expect(fromBilling?.mergedCount).toBe(2);
    expect(toRouter?.mergedCount).toBe(2);
    expect(grouped.links.find((link) => link.source === 'payments' && link.target === typeGroupId('host'))?.roles).toEqual(['processes', 'stores']);
    expect(grouped.links.find((link) => link.source === 'billing' && link.target === typeGroupId('host'))?.roles).toEqual(['processes']);
  });

  it('leaves a type with a single asset drawn as it is', () => {
    expect(groupTypes(MODEL, new Set<AssetCategory>(['network_device']))).toBe(MODEL);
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
