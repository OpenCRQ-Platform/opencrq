import { i18n } from '@lingui/core';
import type { GraphPayload, UniqueFindingNodeData } from '@app/module/client';
import { AFFECTS_LINK_TYPE, UNIQUE_FINDING_NODE_TYPE } from '@app/module/client';
import { describe, expect, it } from 'vitest';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { registerGraphEntities } from '../graph-entity-registrations';
import { addGraphPayload } from './dependency-graph-payload-utils';
import { EMPTY_FOLD_STATE, foldGroupId, foldSupportingAssets, isMoreNode, nextPage, searchGroupMembers } from './supporting-asset-folds-utils';
import { linkKindCounts } from './dependency-graph-legend-utils';

i18n.load('en', {});
i18n.activate('en');
registerGraphEntities();

const primary: DependencyGraphNode = { id: 'primary', label: 'Billing', type: 'primary-asset', level: 0, asset: null, hiddenProviderCount: 0 };
const host: DependencyGraphNode = { id: 'host', label: 'host', type: 'supporting-asset', level: 1, asset: null, hiddenProviderCount: 0 };
const supports: DependencyGraphEdge = { id: 'l-host', source: 'primary', target: 'host', kind: 'depends_on', roles: ['processes'] };
const model: DependencyGraphModel = { nodes: [primary, host], links: [supports], hiddenAssetCount: 0 };

const finding = (index: number, band: UniqueFindingNodeData['band'] = 'high') => ({
  id: `finding-${String(index).padStart(3, '0')}`,
  type: UNIQUE_FINDING_NODE_TYPE,
  data: {
    kind: 'cve',
    name: `CVE-2026-${String(1000 + index)}`,
    title: null,
    expectationType: null,
    score: 70,
    band,
    worstScore: 80,
    affectedAssetCount: 1,
    firstSeenAt: new Date('2026-11-01T00:00:00Z'),
  } satisfies UniqueFindingNodeData,
});

const affects = (findingId: string, assetId = 'host') => ({
  id: `affects:${findingId}:${assetId}`, type: AFFECTS_LINK_TYPE, source: findingId, target: assetId, derived: true,
});

const payloadOf = (count: number, band?: UniqueFindingNodeData['band']): GraphPayload => {
  const nodes = Array.from({ length: count }, (_, index) => finding(index, band));
  return { nodes, links: nodes.map((node) => affects(node.id)) };
};

describe('addGraphPayload', () => {
  it('draws a node past the asset it affects, the link running from the asset as its type says', () => {
    const shown = addGraphPayload(model, payloadOf(1));

    expect(shown?.nodes.find((node) => node.id === 'finding-000')).toMatchObject({ label: 'CVE-2026-1000', type: UNIQUE_FINDING_NODE_TYPE, level: 2, asset: null });
    expect(shown?.links.at(-1)).toEqual({ id: 'affects:finding-000:host', source: 'host', target: 'finding-000', kind: AFFECTS_LINK_TYPE, roles: null });
  });

  it('leaves out a link to an asset the graph does not draw, and the node it alone reached', () => {
    const payload = { nodes: [finding(0)], links: [affects('finding-000', 'elsewhere')] };

    expect(addGraphPayload(model, payload)).toBe(model);
  });

  it('counts the derived links under their type in the legend', () => {
    const shown = addGraphPayload(model, payloadOf(3));

    expect(linkKindCounts(shown!).find((count) => count.key.by === 'type')).toEqual({ key: { by: 'type', type: AFFECTS_LINK_TYPE }, count: 3 });
  });
});

describe('folding hundreds of unique findings on one asset', () => {
  const shown = addGraphPayload(model, { nodes: [...payloadOf(299).nodes, finding(299, 'critical')], links: [...payloadOf(300).links] })!;
  const groupId = foldGroupId('host', 'provider', UNIQUE_FINDING_NODE_TYPE);

  it('folds them into one group node, named by the type', () => {
    const folded = foldSupportingAssets(shown, EMPTY_FOLD_STATE, new Set());

    expect(folded.nodes.map((node) => node.id)).toEqual(['primary', 'host', groupId]);
    expect(folded.nodes.at(-1)).toMatchObject({ memberType: UNIQUE_FINDING_NODE_TYPE, hiddenProviderCount: 300, group: { by: 'entity', type: UNIQUE_FINDING_NODE_TYPE } });
    expect(folded.links.at(-1)).toMatchObject({ source: 'host', target: groupId, mergedCount: 300 });
  });

  it('draws a page at a time, the most severe on the ring first, the rest a "+ n more" node', () => {
    const folded = foldSupportingAssets(shown, nextPage(EMPTY_FOLD_STATE, groupId), new Set());
    const drawn = folded.nodes.filter((node) => node.type === UNIQUE_FINDING_NODE_TYPE);

    expect(drawn).toHaveLength(25);
    expect(drawn.map((node) => node.id)).toContain('finding-299');
    expect(drawn.map((node) => node.id)).not.toContain('finding-298');
    expect(isMoreNode(folded.nodes.find((node) => node.id === groupId)!)).toBe(true);
  });

  it('lists the members with their step on the ring', () => {
    const { rows, total } = searchGroupMembers(shown.nodes, shown.nodes.filter((node) => node.type === UNIQUE_FINDING_NODE_TYPE).map((node) => node.id), '', 2);

    expect(total).toBe(300);
    expect(rows[0]).toEqual({ id: 'finding-299', label: 'CVE-2026-1299', ring: 'Critical' });
  });
});
