import { describe, expect, it } from 'vitest';
import { ASSET_CRITICALITY_VALUES } from '@app/module/client';
import type { AccessRelationGraphPayload, DependencyGraphNode, DependencyGraphPayload, DependencyGraphPayloadAsset, PrimaryToPrimaryLinkGraphPayload, RelationFacts } from './dependency-graph-utils';
import {
  aggregateNodeId,
  anchorColumns,
  assetDomain,
  assetDomainColor,
  buildDependencyGraph,
  categoryGlyph,
  criticalityRingProperty,
  dependencyHighlights,
  drawnEdgeBetween,
  drawnEdges,
  edgeLift,
  fadedIdsOf,
  findingPills,
  focusOnEdge,
  focusOnNode,
  groupTallColumns,
  INTERNET_NODE_ID,
  isDeletableLink,
  isDirectedEdge,
  isMutualEdge,
  isSelectableEdge,
  isUnknownStrengthEdge,
  keepDirection,
  keepRole,
  keepStrengths,
  MAX_COLUMN_ASSETS,
  mostCriticalMembers,
  nodeNeighbours,
  nodePins,
  presentDomains,
  primaryAggregateNodeId,
  primaryEdgeAlpha,
  primaryLinkStrengthCounts,
  primaryNeighbours,
  ringAlpha,
  sidesOfAnchor,
  strengthCountsOf,
} from './dependency-graph-utils';

const PRIMARY = { id: 'primary', name: 'Customer billing' };
const SECOND_PRIMARY = { id: 'second', name: 'Card payments' };
const LABELS = { unnamedAsset: 'Unnamed', internet: 'Internet' };

const asset = (id: string, over: Partial<DependencyGraphPayloadAsset> = {}): DependencyGraphPayloadAsset => ({
  id,
  name: id,
  derivedName: null,
  categoryId: 'host',
  criticality: 'unknown',
  exposure: 'internal',
  ownerName: null,
  firstSeenAt: null,
  lastSeenAt: null,
  postureScore: null,
  criticalFindingCount: 0,
  highFindingCount: 0,
  supportedPrimaryAssetCount: 0,
  ...over,
});

type PayloadLink = DependencyGraphPayload['links'][number];

/** A link carries no role unless the test gives it some, as between two supporting assets. */
const payload = (
  { links = [], ...over }: Omit<Partial<DependencyGraphPayload>, 'links'> & {
    links?: Array<Omit<PayloadLink, 'roles'> & Partial<Pick<PayloadLink, 'roles'>>>,
  } = {},
): DependencyGraphPayload => ({
  assets: [],
  truncated: [],
  hiddenAssetCount: 0,
  ...over,
  links: links.map((link) => ({ roles: null, ...link })),
});

const levelOf = (nodes: ReturnType<typeof buildDependencyGraph>['nodes'], id: string): number | undefined =>
  nodes.find((node) => node.id === id)?.level;

describe('buildDependencyGraph', () => {
  it('roots the primary asset and lays every supporting asset out by its distance from it', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('hypervisor'), asset('vcenter')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'hypervisor', kind: 'depends_on' },
        { id: 'l3', dependentId: 'hypervisor', providerId: 'vcenter', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(model.nodes).toHaveLength(4);
    expect(levelOf(model.nodes, 'primary')).toBe(0);
    expect(levelOf(model.nodes, 'app')).toBe(1);
    expect(levelOf(model.nodes, 'hypervisor')).toBe(2);
    expect(levelOf(model.nodes, 'vcenter')).toBe(3);
    expect(model.nodes.find((node) => node.id === 'primary')?.kind).toBe('primary');
    expect(model.nodes.find((node) => node.id === 'app')?.kind).toBe('asset');
  });

  it('draws every link from the dependent towards the provider it depends on, with its roles', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app')],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] }],
    }), LABELS);

    expect(model.links).toEqual([{ id: 'l1', source: 'primary', target: 'app', kind: 'depends_on', roles: ['stores'] }]);
  });

  it('draws an asset two branches depend on once, with one incoming link per branch', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db'), asset('cluster')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'primary', providerId: 'db', kind: 'depends_on' },
        { id: 'l3', dependentId: 'app', providerId: 'cluster', kind: 'depends_on' },
        { id: 'l4', dependentId: 'db', providerId: 'cluster', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(model.nodes.filter((node) => node.id === 'cluster')).toHaveLength(1);
    expect(model.links.filter((link) => link.target === 'cluster').map((link) => link.source)).toEqual(['app', 'db']);
  });

  it('puts an asset one column past its furthest dependent, so every link runs left to right', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('cluster')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'primary', providerId: 'cluster', kind: 'depends_on' },
        { id: 'l3', dependentId: 'app', providerId: 'cluster', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(levelOf(model.nodes, 'cluster')).toBe(2);
  });

  it('terminates on a stored cycle and keeps each asset once', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('a'), asset('b')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'a', kind: 'depends_on' },
        { id: 'l2', dependentId: 'a', providerId: 'b', kind: 'depends_on' },
        { id: 'l3', dependentId: 'b', providerId: 'a', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(model.nodes.map((node) => node.id)).toEqual(['primary', 'a', 'b']);
    expect(model.links).toHaveLength(3);
  });

  it('draws the two assets of a mutual dependency in one column, and their providers past it', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('a'), asset('b'), asset('san')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'a', kind: 'depends_on' },
        { id: 'l3', dependentId: 'a', providerId: 'b', kind: 'depends_on' },
        { id: 'l4', dependentId: 'b', providerId: 'a', kind: 'depends_on' },
        { id: 'l5', dependentId: 'b', providerId: 'san', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(['a', 'b', 'san'].map((id) => levelOf(model.nodes, id))).toEqual([2, 2, 3]);
  });

  it('cuts a longer stored cycle at the link closing it, in the order the roots reach it', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('a'), asset('b'), asset('c')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'a', kind: 'depends_on' },
        { id: 'l2', dependentId: 'a', providerId: 'b', kind: 'depends_on' },
        { id: 'l3', dependentId: 'b', providerId: 'c', kind: 'depends_on' },
        { id: 'l4', dependentId: 'c', providerId: 'a', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(['a', 'b', 'c'].map((id) => levelOf(model.nodes, id))).toEqual([1, 2, 3]);
  });

  it('carries the hidden provider count onto the asset the depth cut off', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'primary', providerId: 'db', kind: 'depends_on' },
      ],
      truncated: [{ assetId: 'app', hiddenProviderCount: 4, foldedBy: 'depth' }],
    }), LABELS);

    expect(model.nodes.find((node) => node.id === 'app')?.hiddenProviderCount).toBe(4);
    expect(model.nodes.find((node) => node.id === 'db')?.hiddenProviderCount).toBe(0);
  });

  it('hangs one aggregate node off the asset the depth cut off, a level further out', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'db', kind: 'depends_on' },
      ],
      truncated: [{ assetId: 'db', hiddenProviderCount: 4, foldedBy: 'depth' }],
    }), LABELS);

    const aggregates = model.nodes.filter((node) => node.kind === 'aggregate');
    expect(aggregates).toHaveLength(1);
    expect(aggregates[0].id).toBe(aggregateNodeId('db'));
    expect(aggregates[0].label).toBe('');
    expect(aggregates[0].hiddenProviderCount).toBe(4);
    expect(aggregates[0].asset).toBeNull();
    expect(aggregates[0].level).toBe(3);
    expect(model.links).toContainEqual({
      id: aggregateNodeId('db'), source: 'db', target: aggregateNodeId('db'), kind: 'beyond_depth', roles: null,
    });
  });

  it('hangs the aggregate of a fold past the width off the primary asset, which a click does not expand', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app')],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
      truncated: [{ assetId: 'primary', hiddenProviderCount: 69970, foldedBy: 'width' }],
    }), LABELS);

    expect(model.nodes.find((node) => node.id === 'primary')?.hiddenProviderCount).toBe(69970);
    expect(model.nodes.find((node) => node.kind === 'aggregate')).toMatchObject({
      id: aggregateNodeId('primary'), hiddenProviderCount: 69970, foldedBy: 'width', level: 1,
    });
    expect(model.links).toContainEqual({
      id: aggregateNodeId('primary'), source: 'primary', target: aggregateNodeId('primary'), kind: 'beyond_depth', roles: null,
    });
  });

  it('carries the count of hidden assets the payload states, not a sum of the direct providers', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'primary', providerId: 'db', kind: 'depends_on' },
      ],
      truncated: [{ assetId: 'app', hiddenProviderCount: 1, foldedBy: 'depth' }, { assetId: 'db', hiddenProviderCount: 1, foldedBy: 'depth' }],
      hiddenAssetCount: 5,
    }), LABELS);

    expect(model.hiddenAssetCount).toBe(5);
  });

  it('draws no aggregate node when the depth cut nothing off', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app')],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
    }), LABELS);

    expect(model.nodes.some((node) => node.kind === 'aggregate')).toBe(false);
  });

  it('labels an asset with no name from the caller-supplied fallback', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app', { name: null })],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
    }), LABELS);

    expect(model.nodes.find((node) => node.id === 'app')?.label).toBe('Unnamed');
  });

  it('labels an asset with no name by its derived name', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app', { name: null, derivedName: '10.0.0.1' })],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
    }), LABELS);

    expect(model.nodes.find((node) => node.id === 'app')?.label).toBe('10.0.0.1');
  });

  it('keeps the real name ahead of the derived name', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app', { name: 'srv-01', derivedName: '10.0.0.1' })],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
    }), LABELS);

    expect(model.nodes.find((node) => node.id === 'app')?.label).toBe('srv-01');
  });

  it('draws one internet node every internet-facing asset depends on', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [
        asset('front', { exposure: 'internet_facing' }),
        asset('api', { exposure: 'internet_facing' }),
        asset('db'),
      ],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'front', kind: 'depends_on' },
        { id: 'l2', dependentId: 'front', providerId: 'api', kind: 'depends_on' },
        { id: 'l3', dependentId: 'api', providerId: 'db', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(model.nodes.filter((node) => node.kind === 'internet')).toHaveLength(1);
    expect(model.nodes.find((node) => node.kind === 'internet')?.label).toBe('Internet');
    const exposure = model.links.filter((link) => link.kind === 'internet_exposure');
    expect(exposure.map((link) => link.source)).toEqual(['front', 'api']);
    expect(exposure.every((link) => link.target === INTERNET_NODE_ID)).toBe(true);
  });

  it('sits the internet node below the deepest asset reaching it', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('front', { exposure: 'internet_facing' }), asset('api', { exposure: 'internet_facing' })],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'front', kind: 'depends_on' },
        { id: 'l2', dependentId: 'front', providerId: 'api', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(levelOf(model.nodes, INTERNET_NODE_ID)).toBe(3);
  });

  it('draws no internet node when no asset is internet-facing', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app', { exposure: 'unknown' })],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
    }), LABELS);

    expect(model.nodes.some((node) => node.kind === 'internet')).toBe(false);
    expect(model.links.some((link) => link.kind === 'internet_exposure')).toBe(false);
  });

  it('roots every primary asset in the first column', () => {
    const model = buildDependencyGraph([PRIMARY, SECOND_PRIMARY], payload({
      assets: [asset('app'), asset('gateway')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'second', providerId: 'gateway', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(model.nodes.filter((node) => node.kind === 'primary').map((node) => [node.id, node.level]))
      .toEqual([['primary', 0], ['second', 0]]);
    expect(levelOf(model.nodes, 'gateway')).toBe(1);
  });

  it('draws a provider two primary assets share once, with a link from each', () => {
    const model = buildDependencyGraph([PRIMARY, SECOND_PRIMARY], payload({
      assets: [asset('db')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'db', kind: 'depends_on' },
        { id: 'l2', dependentId: 'second', providerId: 'db', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(model.nodes.filter((node) => node.id === 'db')).toHaveLength(1);
    expect(model.links.filter((link) => link.target === 'db').map((link) => link.source)).toEqual(['primary', 'second']);
  });

  it('puts a provider two primary assets reach at different distances past the further one', () => {
    const model = buildDependencyGraph([PRIMARY, SECOND_PRIMARY], payload({
      assets: [asset('app'), asset('db'), asset('san')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'db', kind: 'depends_on' },
        { id: 'l3', dependentId: 'second', providerId: 'db', kind: 'depends_on' },
        { id: 'l4', dependentId: 'db', providerId: 'san', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(levelOf(model.nodes, 'db')).toBe(2);
    expect(levelOf(model.nodes, 'san')).toBe(3);
  });

  it('roots a supporting asset nothing depends on, when the chain above it reaches no primary asset', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db'), asset('gateway'), asset('san')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'db', kind: 'depends_on' },
        { id: 'l3', dependentId: 'gateway', providerId: 'db', kind: 'depends_on' },
        { id: 'l4', dependentId: 'db', providerId: 'san', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(levelOf(model.nodes, 'primary')).toBe(0);
    expect(levelOf(model.nodes, 'gateway')).toBe(0);
    expect(levelOf(model.nodes, 'db')).toBe(2);
    expect(levelOf(model.nodes, 'san')).toBe(3);
  });
});

const primaryLinks = (over: Partial<PrimaryToPrimaryLinkGraphPayload> = {}): PrimaryToPrimaryLinkGraphPayload => ({
  primaryAssets: [],
  links: [],
  truncated: [],
  ...over,
});

/** Two levels each way: `downstream` depends on `dependent`, which depends on the first one, which depends on `provider`, which depends on `upstream`. */
const PRIMARY_CHAIN = primaryLinks({
  primaryAssets: [
    { id: 'dependent', name: 'Card payments' },
    { id: 'downstream', name: 'Merchant onboarding' },
    { id: 'provider', name: 'Core ledger' },
    { id: 'upstream', name: 'Market data' },
  ],
  links: [
    { id: 'p1', dependentId: 'dependent', providerId: 'primary', strength: 'critical' },
    { id: 'p2', dependentId: 'downstream', providerId: 'dependent', strength: 'minor' },
    { id: 'p3', dependentId: 'primary', providerId: 'provider', strength: 'important' },
    { id: 'p4', dependentId: 'provider', providerId: 'upstream', strength: 'unknown' },
  ],
});

describe('buildDependencyGraph with the links between primary assets', () => {
  it('draws the primary assets it depends on past it, and the ones depending on it before it', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app')],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] }],
    }), LABELS, 'dependencies', PRIMARY_CHAIN);

    expect(['downstream', 'dependent', 'primary', 'provider', 'upstream'].map((id) => levelOf(model.nodes, id))).toEqual([0, 1, 2, 3, 4]);
    expect(levelOf(model.nodes, 'app')).toBe(3);
    expect(model.nodes.filter((node) => node.kind === 'primary').map((node) => node.label))
      .toEqual(['Customer billing', 'Card payments', 'Merchant onboarding', 'Core ledger', 'Market data']);
  });

  it('draws every link between primary assets from the dependent to its provider, with its strength and no role', () => {
    const model = buildDependencyGraph([PRIMARY], payload(), LABELS, 'dependencies', PRIMARY_CHAIN);

    expect(model.links).toContainEqual({ id: 'p1', source: 'dependent', target: 'primary', kind: 'primary_dependency', roles: null, strength: 'critical' });
    expect(model.links.filter((link) => link.kind === 'primary_dependency')).toHaveLength(4);
  });

  it('hangs the primary assets past the depth off the last asset of each side, on the side they sit', () => {
    const model = buildDependencyGraph([PRIMARY], payload(), LABELS, 'dependencies', primaryLinks({
      ...PRIMARY_CHAIN,
      truncated: [
        { assetId: 'upstream', hiddenCount: 2, side: 'provider' },
        { assetId: 'downstream', hiddenCount: 3, side: 'dependent' },
      ],
    }));

    const providerFold = primaryAggregateNodeId('upstream', 'provider');
    const dependentFold = primaryAggregateNodeId('downstream', 'dependent');
    expect(model.nodes.find((node) => node.id === providerFold)).toMatchObject({ kind: 'aggregate', hiddenProviderCount: 2, foldedBy: 'depth', primaryFoldSide: 'provider' });
    expect(model.links).toContainEqual({ id: providerFold, source: 'upstream', target: providerFold, kind: 'beyond_depth', roles: null });
    expect(model.links).toContainEqual({ id: dependentFold, source: dependentFold, target: 'downstream', kind: 'beyond_depth', roles: null });
    expect(levelOf(model.nodes, dependentFold)).toBe(0);
    expect(levelOf(model.nodes, 'primary')).toBe(3);
    expect(levelOf(model.nodes, providerFold)).toBe(6);
  });

  it('draws two primary assets depending on each other as one selectable edge, in the ink of its stronger link', () => {
    const model = buildDependencyGraph([PRIMARY], payload(), LABELS, 'dependencies', primaryLinks({
      primaryAssets: [SECOND_PRIMARY],
      links: [
        { id: 'p2', dependentId: 'second', providerId: 'primary', strength: 'minor' },
        { id: 'p1', dependentId: 'primary', providerId: 'second', strength: 'critical' },
      ],
    }));

    const edges = drawnEdges(model);
    expect(edges).toHaveLength(1);
    expect(edges[0].links.map((link) => link.id)).toEqual(['p1', 'p2']);
    expect(isSelectableEdge(edges[0])).toBe(true);
    expect(primaryEdgeAlpha(edges[0])).toBe(1);
    expect(isUnknownStrengthEdge(edges[0])).toBe(false);
  });

  it('tells the four strengths apart by ink, an unknown one dashed', () => {
    const edges = drawnEdges(buildDependencyGraph([PRIMARY], payload(), LABELS, 'dependencies', PRIMARY_CHAIN));
    const primaryEdges = ['p1', 'p3', 'p2', 'p4'].flatMap((id) => edges.filter((edge) => edge.id === id));

    expect(primaryEdges.map(primaryEdgeAlpha)).toEqual([1, 0.55, 0.22, 0.7]);
    expect(primaryEdges.map(isUnknownStrengthEdge)).toEqual([false, false, false, true]);
  });

  it('keeps the payload of a primary asset with no link between primary assets as it was', () => {
    const graph = payload({
      assets: [asset('app')],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] }],
    });

    expect(buildDependencyGraph([PRIMARY], graph, LABELS, 'dependencies', primaryLinks())).toEqual(buildDependencyGraph([PRIMARY], graph, LABELS));
  });
});

describe('primaryNeighbours', () => {
  const model = buildDependencyGraph([PRIMARY], payload({
    assets: [asset('app')],
    links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] }],
  }), LABELS, 'dependencies', primaryLinks({
    ...PRIMARY_CHAIN,
    truncated: [{ assetId: 'dependent', hiddenCount: 4, side: 'dependent' }],
  }));

  it('splits the primary assets one link away by side, each with its strength', () => {
    const { dependsOn, dependedOnBy } = primaryNeighbours(model, 'primary');

    expect(dependsOn.map(({ node, strength }) => [node.id, strength])).toEqual([['provider', 'important']]);
    expect(dependedOnBy.map(({ node, strength }) => [node.id, strength])).toEqual([['dependent', 'critical']]);
  });

  it('counts the aggregate standing for primary assets past the depth, which has no strength', () => {
    const { dependedOnBy } = primaryNeighbours(model, 'dependent');

    expect(dependedOnBy.map(({ node, strength }) => [node.id, strength]))
      .toEqual([['downstream', 'minor'], [primaryAggregateNodeId('dependent', 'dependent'), null]]);
  });

  it('leaves the primary assets out of the supporting neighbours', () => {
    expect(nodeNeighbours(model, 'primary').providers.map((node) => node.id)).toEqual(['app']);
    expect(nodeNeighbours(model, 'dependent')).toEqual({ providers: [], dependents: [] });
  });
});

describe('dependencyHighlights', () => {
  const model = buildDependencyGraph([PRIMARY], payload({
    assets: [
      asset('app', { criticality: 'high', exposure: 'internet_facing', ownerName: 'Dana' }),
      asset('db', { criticality: 'high', ownerName: null }),
      asset('store', { criticality: 'low', ownerName: 'Dana' }),
    ],
    links: [
      { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
      { id: 'l2', dependentId: 'app', providerId: 'db', kind: 'depends_on' },
      { id: 'l3', dependentId: 'app', providerId: 'store', kind: 'depends_on' },
    ],
  }), LABELS);

  it('names the assets of each reading, and lists an asset under every one it answers', () => {
    const highlights = dependencyHighlights(model);

    expect(highlights.critical.map((entry) => entry.id)).toEqual(['app', 'db']);
    expect(highlights.exposed.map((entry) => entry.id)).toEqual(['app']);
    expect(highlights.unowned.map((entry) => entry.id)).toEqual(['db']);
  });

  it('counts a very_high asset as critical, the band above the one that used to be the ceiling', () => {
    const topBand = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('vault', { criticality: 'very_high', ownerName: 'Dana' }), asset('cache', { criticality: 'medium', ownerName: 'Dana' })],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'vault', kind: 'depends_on' },
        { id: 'l2', dependentId: 'primary', providerId: 'cache', kind: 'depends_on' },
      ],
    }), LABELS);

    expect(dependencyHighlights(topBand).critical.map((entry) => entry.id)).toEqual(['vault']);
  });

  it('counts neither the primary asset nor the internet node', () => {
    const exposedModel = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app', { exposure: 'internet_facing', ownerName: null })],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
    }), LABELS);

    expect(dependencyHighlights(exposedModel).unowned.map((entry) => entry.id)).toEqual(['app']);
  });

  it('counts an asset two primary assets share once', () => {
    const shared = buildDependencyGraph([PRIMARY, SECOND_PRIMARY], payload({
      assets: [asset('db', { criticality: 'high', exposure: 'internet_facing', ownerName: null })],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'db', kind: 'depends_on' },
        { id: 'l2', dependentId: 'second', providerId: 'db', kind: 'depends_on' },
      ],
    }), LABELS);

    const highlights = dependencyHighlights(shared);
    expect([highlights.critical, highlights.exposed, highlights.unowned].map((entries) => entries.length)).toEqual([1, 1, 1]);
  });
});

describe('focusOnNode', () => {
  const chain = () => buildDependencyGraph([PRIMARY], payload({
    assets: [asset('app'), asset('hypervisor'), asset('storage')],
    links: [
      { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
      { id: 'l2', dependentId: 'app', providerId: 'hypervisor', kind: 'depends_on' },
      { id: 'l3', dependentId: 'hypervisor', providerId: 'storage', kind: 'depends_on' },
    ],
  }), LABELS);

  it('separates what the selection depends on from what depends on it', () => {
    const focus = focusOnNode(chain(), 'app');

    expect(focus.nodeDirections.get('hypervisor')).toBe('provider');
    expect(focus.nodeDirections.get('storage')).toBe('provider');
    expect(focus.nodeDirections.get('primary')).toBe('dependent');
    expect(focus.linkDirections.get('l2')).toBe('provider');
    expect(focus.linkDirections.get('l1')).toBe('dependent');
  });

  it('numbers every ring by its distance from the selection', () => {
    const focus = focusOnNode(chain(), 'app');

    expect(focus.nodeRings.get('app')).toBe(0);
    expect(focus.nodeRings.get('hypervisor')).toBe(1);
    expect(focus.nodeRings.get('storage')).toBe(2);
    expect(focus.linkRings.get('l2')).toBe(1);
    expect(focus.linkRings.get('l3')).toBe(2);
  });

  it('leaves a node no path reaches out of the rings', () => {
    const focus = focusOnNode(chain(), 'storage');

    expect(focus.nodeRings.get('storage')).toBe(0);
    expect(focus.nodeRings.get('primary')).toBe(3);
    expect(focus.nodeRings.has('absent')).toBe(false);
  });

  it('reaches every primary asset a shared provider leads to on the dependent side', () => {
    const model = buildDependencyGraph([PRIMARY, SECOND_PRIMARY], payload({
      assets: [asset('app'), asset('db')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'db', kind: 'depends_on' },
        { id: 'l3', dependentId: 'second', providerId: 'db', kind: 'depends_on' },
      ],
    }), LABELS);

    const focus = focusOnNode(model, 'db');

    expect(focus.nodeDirections.get('primary')).toBe('dependent');
    expect(focus.nodeDirections.get('second')).toBe('dependent');
  });

  it('keeps an asset a cycle puts on both sides on the provider side, and walks the dependents through it', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('a'), asset('b'), asset('c'), asset('d')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'a', kind: 'depends_on' },
        { id: 'l2', dependentId: 'a', providerId: 'b', kind: 'depends_on' },
        { id: 'l3', dependentId: 'b', providerId: 'c', kind: 'depends_on' },
        { id: 'l4', dependentId: 'c', providerId: 'a', kind: 'depends_on' },
        { id: 'l5', dependentId: 'd', providerId: 'c', kind: 'depends_on' },
      ],
    }), LABELS);

    const focus = focusOnNode(model, 'a');

    expect([focus.nodeDirections.get('b'), focus.nodeRings.get('b')]).toEqual(['provider', 1]);
    expect([focus.nodeDirections.get('c'), focus.nodeRings.get('c')]).toEqual(['provider', 2]);
    expect([focus.nodeDirections.get('primary'), focus.nodeRings.get('primary')]).toEqual(['dependent', 1]);
    expect([focus.nodeDirections.get('d'), focus.nodeRings.get('d')]).toEqual(['dependent', 2]);
  });
});

describe('nodeNeighbours', () => {
  const model = buildDependencyGraph([PRIMARY], payload({
    assets: [asset('app'), asset('store'), asset('hypervisor', { exposure: 'internet_facing' })],
    links: [
      { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
      { id: 'l2', dependentId: 'primary', providerId: 'store', kind: 'depends_on' },
      { id: 'l3', dependentId: 'app', providerId: 'hypervisor', kind: 'depends_on' },
      { id: 'l4', dependentId: 'store', providerId: 'hypervisor', kind: 'depends_on' },
    ],
  }), LABELS);

  it('splits the nodes one link away by the side they sit on', () => {
    const { providers, dependents } = nodeNeighbours(model, 'app');

    expect(providers.map((node) => node.id)).toEqual(['hypervisor']);
    expect(dependents.map((node) => node.id)).toEqual(['primary']);
  });

  it('lists every dependent of an asset several branches reach', () => {
    const { providers, dependents } = nodeNeighbours(model, 'hypervisor');

    expect(dependents.map((node) => node.id).sort()).toEqual(['app', 'store']);
    expect(providers.map((node) => node.id)).toEqual([INTERNET_NODE_ID]);
  });

  it('returns two empty sides for a node no link touches', () => {
    expect(nodeNeighbours(model, 'absent')).toEqual({ providers: [], dependents: [] });
  });
});

describe('ringAlpha', () => {
  it('draws every reached ring at full strength and keeps an unreached node faintly visible', () => {
    expect(ringAlpha(0)).toBe(1);
    expect(ringAlpha(1)).toBe(1);
    expect(ringAlpha(12)).toBe(1);
    expect(ringAlpha(undefined)).toBeGreaterThan(0);
    expect(ringAlpha(undefined)).toBeLessThan(1);
  });
});

describe('criticalityRingProperty', () => {
  it('gives every band its own colour, `low` and `unknown` included', () => {
    const properties = ASSET_CRITICALITY_VALUES.map(criticalityRingProperty);
    expect(new Set(properties).size).toBe(ASSET_CRITICALITY_VALUES.length);
    expect(criticalityRingProperty('low')).not.toBe(criticalityRingProperty('unknown'));
  });
});

describe('categoryGlyph', () => {
  it('gives a host and an identity different glyphs', () => {
    expect(categoryGlyph('host')).not.toBe(categoryGlyph('identity'));
  });
});

describe('drawnEdges', () => {
  const mutual = () => buildDependencyGraph([PRIMARY], payload({
    assets: [asset('app'), asset('a'), asset('b')],
    links: [
      { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] },
      { id: 'l2', dependentId: 'app', providerId: 'a', kind: 'depends_on' },
      { id: 'l3', dependentId: 'a', providerId: 'b', kind: 'depends_on' },
      { id: 'l4', dependentId: 'b', providerId: 'a', kind: 'depends_on' },
    ],
  }), LABELS);

  it('draws the two opposite links of a mutual dependency as one edge that keeps both', () => {
    const edges = drawnEdges(mutual());

    expect(edges.map((edge) => edge.id)).toEqual(['l1', 'l2', 'l3']);
    const between = edges.find((edge) => edge.id === 'l3');
    expect(between && isMutualEdge(between)).toBe(true);
    expect(between?.links.map((link) => link.id)).toEqual(['l3', 'l4']);
  });

  it('names a mutual edge after the same link whatever order the payload lists them in', () => {
    const model = mutual();
    const reordered = { ...model, links: [...model.links].reverse() };

    expect(drawnEdges(reordered).find(isMutualEdge)?.id).toBe('l3');
  });

  it('draws any other link as an edge of its own', () => {
    const edges = drawnEdges(mutual());

    expect(edges.filter((edge) => !isMutualEdge(edge)).map((edge) => edge.links.map((link) => link.id)))
      .toEqual([['l1'], ['l2']]);
  });

  it('lets the reader select a stored link, never an edge the view derives', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app', { exposure: 'internet_facing' })],
      links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' }],
      truncated: [{ assetId: 'app', hiddenProviderCount: 2, foldedBy: 'depth' }],
    }), LABELS);

    expect(drawnEdges(model).filter(isSelectableEdge).map((edge) => edge.id)).toEqual(['l1']);
  });

  it('finds the edge joining two nodes whichever way it runs', () => {
    const edges = drawnEdges(mutual());

    expect(drawnEdgeBetween(edges, 'app', 'primary')?.id).toBe('l1');
    expect(drawnEdgeBetween(edges, 'b', 'a')?.id).toBe('l3');
    expect(drawnEdgeBetween(edges, 'primary', 'b')).toBeUndefined();
  });
});

describe('focusOnEdge', () => {
  it('keeps the edge and its two ends, and reaches nothing else', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on' },
        { id: 'l2', dependentId: 'app', providerId: 'db', kind: 'depends_on' },
      ],
    }), LABELS);
    const [first] = drawnEdges(model);

    const focus = focusOnEdge(first);

    expect([...focus.nodeRings.keys()].sort()).toEqual(['app', 'primary']);
    expect([...focus.linkRings.keys()]).toEqual(['l1']);
    expect(ringAlpha(focus.nodeRings.get('db'))).toBeLessThan(ringAlpha(focus.nodeRings.get('app')));
  });
});

describe('assetDomain', () => {
  it('gives a host and a container the one Endpoint colour', () => {
    expect(assetDomain('host')).toBe('endpoint');
    expect(assetDomain('container_workload')).toBe('endpoint');
    expect(assetDomainColor(assetDomain('container_workload'))).toBe(assetDomainColor(assetDomain('host')));
  });

  it('files every category under a domain', () => {
    expect(assetDomain('saas_application')).toBe('cloud');
    expect(assetDomain('iot_ot_device')).toBe('network');
    expect(assetDomain('generic_asset')).toBe('to_classify');
  });
});

describe('presentDomains', () => {
  it('lists only the domains of the drawn assets, once each, in the legend order', () => {
    const model = buildDependencyGraph([PRIMARY], {
      assets: [
        asset('portal', { categoryId: 'web_application' }),
        asset('app', { categoryId: 'host' }),
        asset('pod', { categoryId: 'container_workload' }),
      ],
      links: [],
      truncated: [],
      hiddenAssetCount: 0,
    }, LABELS);

    expect(presentDomains(model)).toEqual(['endpoint', 'web_application']);
  });
});

describe('nodePins', () => {
  it('puts the shield in the posture band, then the antenna of an internet-facing asset', () => {
    expect(nodePins(asset('edge', { postureScore: 30, exposure: 'internet_facing' }))).toEqual([
      { kind: 'shield', band: 'weak' },
      { kind: 'antenna' },
    ]);
  });

  it('draws no shield for an asset with no posture', () => {
    expect(nodePins(asset('app'))).toEqual([]);
  });

  it('heads the row with a crown in the band of the truncated impact, on the Targets graph', () => {
    expect(nodePins(asset('edge', { postureScore: 30 }), 0.899)).toEqual([
      { kind: 'crown', band: 'high' },
      { kind: 'shield', band: 'weak' },
    ]);
  });
});

describe('findingPills', () => {
  it('stacks the critical count above the high one', () => {
    expect(findingPills(asset('app', { criticalFindingCount: 2, highFindingCount: 1 }))).toEqual([
      { band: 'critical', count: 2 },
      { band: 'high', count: 1 },
    ]);
  });

  it('leaves out a band with no finding', () => {
    expect(findingPills(asset('app', { highFindingCount: 3 }))).toEqual([{ band: 'high', count: 3 }]);
    expect(findingPills(asset('app'))).toEqual([]);
  });
});

describe('the access relation graph', () => {
  const relation = (id: string, identityId: string, deviceId: string): AccessRelationGraphPayload['links'][number] => ({
    id,
    dependentId: identityId,
    providerId: deviceId,
    kind: 'primary_user_of',
    roles: null,
    sources: ['entra_registered_owner'],
    firstSeenAt: '2026-09-01T08:00:00.000Z',
    lastReportedAt: '2026-10-07T08:00:00.000Z',
  });
  const relations = (links: Array<AccessRelationGraphPayload['links'][number]>, assets: Array<DependencyGraphPayloadAsset>) =>
    buildDependencyGraph([], { assets, links, truncated: [], hiddenAssetCount: 0 }, LABELS, 'access_relations');

  it('draws each relation from its device to its identity, carrying where and when it was read', () => {
    const model = relations([relation('r1', 'claire', 'laptop')], [asset('claire', { categoryId: 'identity' }), asset('laptop')]);

    expect(model.links).toEqual([{
      id: 'r1',
      source: 'claire',
      target: 'laptop',
      kind: 'primary_user_of',
      roles: null,
      relation: { sources: ['entra_registered_owner'], firstSeenAt: '2026-09-01T08:00:00.000Z', lastReportedAt: '2026-10-07T08:00:00.000Z' },
    }]);
    expect(isSelectableEdge(drawnEdges(model)[0])).toBe(true);
  });

  it('hangs no asset off the internet, whose exposure is no relation', () => {
    const model = relations([relation('r1', 'claire', 'laptop')], [asset('claire', { categoryId: 'identity' }), asset('laptop', { exposure: 'internet_facing' })]);

    expect(model.nodes.map((node) => node.id)).not.toContain(INTERNET_NODE_ID);
  });

  it('names the band an edge gives only on the edge from the identity the lift came from', () => {
    const model = relations(
      [relation('r1', 'claire', 'laptop'), relation('r2', 'marc', 'laptop')],
      [
        asset('claire', { categoryId: 'identity', criticality: 'very_high' }),
        asset('marc', { categoryId: 'identity', criticality: 'high' }),
        asset('laptop', { criticality: 'high', criticalityLift: { criticality: 'high', fromAssetId: 'claire' } }),
      ],
    );

    const nodesById = new Map(model.nodes.map((node) => [node.id, node]));

    expect(edgeLift(nodesById, { source: 'claire', target: 'laptop' })).toBe('high');
    expect(edgeLift(nodesById, { source: 'marc', target: 'laptop' })).toBeNull();
  });

  it('heads no truncation link, whose hidden neighbours sit at either end of a relation', () => {
    const model = buildDependencyGraph(
      [],
      { assets: [asset('claire', { categoryId: 'identity' }), asset('laptop')], links: [relation('r1', 'claire', 'laptop')], truncated: [{ assetId: 'laptop', hiddenProviderCount: 1, foldedBy: 'depth' }], hiddenAssetCount: 1 },
      LABELS,
      'access_relations',
    );
    const truncation = drawnEdges(model).find((edge) => edge.kind === 'beyond_depth')!;

    expect(isDirectedEdge(truncation, 'access_relations')).toBe(false);
    expect(isDirectedEdge(drawnEdges(model).find((edge) => edge.kind === 'primary_user_of')!, 'access_relations')).toBe(true);
    expect(isDirectedEdge(truncation, 'dependencies')).toBe(true);
  });
});

describe('a graph drawn around one primary asset', () => {
  const chainModel = (over: Partial<PrimaryToPrimaryLinkGraphPayload> = {}) => buildDependencyGraph([PRIMARY], payload({
    assets: [asset('app')],
    links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] }],
  }), LABELS, 'dependencies', primaryLinks({ ...PRIMARY_CHAIN, ...over }));

  it('puts what the asset depends on on the provider side and what depends on it on the other', () => {
    const sides = sidesOfAnchor(chainModel().links, 'primary');

    expect(Object.fromEntries(sides)).toEqual({
      app: 'provider', provider: 'provider', upstream: 'provider', dependent: 'dependent', downstream: 'dependent',
    });
  });

  /** `dependent` depends on the asset directly and, round the cycle, provides to its provider. */
  const cycleModel = () => buildDependencyGraph([PRIMARY], payload(), LABELS, 'dependencies', primaryLinks({
    primaryAssets: [{ id: 'provider', name: 'Core ledger' }, { id: 'dependent', name: 'Card payments' }, { id: 'downstream', name: 'Merchant onboarding' }],
    links: [
      { id: 'p1', dependentId: 'primary', providerId: 'provider', strength: 'critical' },
      { id: 'p2', dependentId: 'provider', providerId: 'dependent', strength: 'minor' },
      { id: 'p3', dependentId: 'dependent', providerId: 'primary', strength: 'critical' },
      { id: 'p4', dependentId: 'downstream', providerId: 'dependent', strength: 'critical' },
    ],
  }));

  it('puts an asset a cycle puts on both sides on the nearer one', () => {
    const sides = sidesOfAnchor(cycleModel().links, 'primary');

    expect([sides.get('provider'), sides.get('dependent')]).toEqual(['provider', 'dependent']);
  });

  it('keeps a direct dependent a cycle also puts upstream, and what depends on it, all left of the asset', () => {
    const model = anchorColumns(keepDirection(cycleModel(), 'primary', 'dependents', 3), 'primary', 'dependents');

    expect(model.nodes.map((node) => node.id).sort()).toEqual(['dependent', 'downstream', 'primary', 'provider']);
    const anchor = levelOf(model.nodes, 'primary') ?? 0;
    expect(['dependent', 'downstream', 'provider'].every((id) => (levelOf(model.nodes, id) ?? anchor) < anchor)).toBe(true);
    expect(levelOf(model.nodes, 'dependent')).toBe(anchor - 1);
  });

  it('keeps the asset and one side, with the links among what it keeps', () => {
    const model = chainModel();

    const providers = keepDirection(model, 'primary', 'providers', 3);
    const dependents = keepDirection(model, 'primary', 'dependents', 3);

    expect(providers.nodes.map((node) => node.id).sort()).toEqual(['app', 'primary', 'provider', 'upstream']);
    expect(providers.links.map((link) => link.id).sort()).toEqual(['l1', 'p3', 'p4']);
    expect(dependents.nodes.map((node) => node.id).sort()).toEqual(['dependent', 'downstream', 'primary']);
    expect(keepDirection(model, 'primary', 'both', 3)).toBe(model);
  });

  it('draws the dependents left of the asset and its providers right of it, whichever side runs deeper', () => {
    const shallow = anchorColumns(chainModel(), 'primary');
    const deeper = anchorColumns(chainModel({ truncated: [{ assetId: 'downstream', hiddenCount: 4, side: 'dependent' }] }), 'primary');

    expect(['downstream', 'dependent', 'primary', 'provider', 'upstream', 'app'].map((id) => levelOf(shallow.nodes, id))).toEqual([0, 1, 2, 3, 4, 3]);
    expect(levelOf(deeper.nodes, primaryAggregateNodeId('downstream', 'dependent'))).toBe(0);
    expect(['downstream', 'dependent', 'primary', 'provider', 'upstream'].map((id) => levelOf(deeper.nodes, id))).toEqual([1, 2, 3, 4, 5]);
  });

  it('leaves out what the other side drew past the depth on the kept one, round a cycle', () => {
    const model = buildDependencyGraph([PRIMARY], payload(), LABELS, 'dependencies', primaryLinks({
      primaryAssets: [{ id: 'provider', name: 'Core ledger' }, { id: 'far', name: 'Market data' }, { id: 'dependent', name: 'Card payments' }],
      links: [
        { id: 'p1', dependentId: 'primary', providerId: 'provider', strength: 'critical' },
        { id: 'p2', dependentId: 'provider', providerId: 'far', strength: 'minor' },
        { id: 'p3', dependentId: 'far', providerId: 'dependent', strength: 'minor' },
        { id: 'p4', dependentId: 'dependent', providerId: 'primary', strength: 'critical' },
      ],
      truncated: [{ assetId: 'far', hiddenCount: 2, side: 'provider' }],
    }));

    const kept = keepDirection(model, 'primary', 'dependents', 1).nodes.map((node) => node.id).sort();

    expect(kept).toEqual(['dependent', 'primary']);
  });

  it('keeps the supporting assets linked with a role, and what only the others held', () => {
    const model = buildDependencyGraph([PRIMARY], payload({
      assets: [asset('app'), asset('db'), asset('host')],
      links: [
        { id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['processes'] },
        { id: 'l2', dependentId: 'primary', providerId: 'db', kind: 'depends_on', roles: ['stores'] },
        { id: 'l3', dependentId: 'db', providerId: 'host', kind: 'depends_on' },
      ],
    }), LABELS, 'dependencies', primaryLinks({
      primaryAssets: [{ id: 'dependent', name: 'Card payments' }],
      links: [{ id: 'p1', dependentId: 'dependent', providerId: 'primary', strength: 'critical' }],
    }));

    const kept = keepRole(model, 'primary', 'processes');

    expect(kept.nodes.map((node) => node.id).sort()).toEqual(['app', 'dependent', 'primary']);
    expect(kept.links.map((link) => link.id).sort()).toEqual(['l1', 'p1']);
  });

  it('keeps the asset in the first column when nothing depends on it', () => {
    const model = anchorColumns(keepDirection(chainModel(), 'primary', 'providers', 3), 'primary');

    expect(levelOf(model.nodes, 'primary')).toBe(0);
    expect(levelOf(model.nodes, 'upstream')).toBe(2);
  });
});

describe('keepStrengths', () => {
  const model = buildDependencyGraph([PRIMARY], payload({
    assets: [asset('app')],
    links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['processes'] }],
  }), LABELS, 'dependencies', primaryLinks({
    primaryAssets: [{ id: 'dependent', name: 'Card payments' }, { id: 'downstream', name: 'Merchant onboarding' }],
    links: [
      { id: 'p1', dependentId: 'dependent', providerId: 'primary', strength: 'critical' },
      { id: 'p2', dependentId: 'downstream', providerId: 'dependent', strength: 'minor' },
    ],
  }));

  it('drops the links between primary assets of a hidden strength, and what only they held', () => {
    const kept = keepStrengths(model, 'primary', new Set(['critical']));

    expect(kept.nodes.map((node) => node.id).sort()).toEqual(['app', 'primary']);
    expect(kept.links.map((link) => link.id)).toEqual(['l1']);
  });

  it('counts the links between primary assets by strength', () => {
    expect(primaryLinkStrengthCounts(model)).toEqual({ critical: 1, important: 0, minor: 1, unknown: 0 });
  });

  it('fades what a hidden strength drops, in place of removing it', () => {
    const faded = fadedIdsOf(model, keepStrengths(model, 'primary', new Set(['critical'])));

    expect([...faded].sort()).toEqual(['dependent', 'downstream', 'p1', 'p2']);
    expect(fadedIdsOf(model, model).size).toBe(0);
  });
});

describe('groupTallColumns', () => {
  const COUNT = MAX_COLUMN_ASSETS + 2;
  const ids = Array.from({ length: COUNT }, (_, index) => `asset-${index}`);
  /** Every asset is linked to the anchor, the first half processing it, the rest storing it; the last one is a cloud resource; two run on a hypervisor. */
  const tall = anchorColumns(buildDependencyGraph([PRIMARY], payload({
    assets: [...ids.map((id, index) => asset(id, { categoryId: index === COUNT - 1 ? 'cloud_resource' : 'host' })), asset('hypervisor')],
    links: [
      ...ids.map((id, index) => ({
        id: `l-${id}`, dependentId: 'primary', providerId: id, kind: 'depends_on' as const, roles: [index < COUNT / 2 ? 'processes' as const : 'stores' as const],
      })),
      { id: 'h1', dependentId: 'asset-0', providerId: 'hypervisor', kind: 'depends_on' },
      { id: 'h2', dependentId: 'asset-1', providerId: 'hypervisor', kind: 'depends_on' },
    ],
  }), LABELS), 'primary');

  it('folds a tall column into one node per role, with one link per end', () => {
    const grouped = groupTallColumns(tall, 'primary', true, new Set());

    expect(grouped.nodes.filter((node) => node.kind === 'group').map((node) => [node.id, node.hiddenProviderCount])).toEqual([
      ['group:1:role:processes', COUNT / 2],
      ['group:1:role:stores', COUNT / 2],
    ]);
    expect(grouped.links.map((link) => [link.source, link.target, link.roles])).toEqual([
      ['primary', 'group:1:role:processes', ['processes']],
      ['primary', 'group:1:role:stores', ['stores']],
      ['group:1:role:processes', 'hypervisor', null],
    ]);
    expect(isSelectableEdge(drawnEdges(grouped)[0])).toBe(false);
  });

  it('folds by type with a role picked, and leaves a type of one asset drawn', () => {
    const grouped = groupTallColumns(tall, 'primary', false, new Set());

    expect(grouped.nodes.filter((node) => node.kind === 'group').map((node) => node.id)).toEqual(['group:1:type:host']);
    expect(grouped.nodes.some((node) => node.id === `asset-${COUNT - 1}`)).toBe(true);
  });

  it('draws the assets of an expanded group, and leaves a short column alone', () => {
    const grouped = groupTallColumns(tall, 'primary', true, new Set(['group:1:role:stores']));

    expect(grouped.nodes.filter((node) => node.kind === 'group').map((node) => node.id)).toEqual(['group:1:role:processes']);
    expect(grouped.nodes.filter((node) => node.kind === 'asset')).toHaveLength(COUNT / 2 + 1);
    expect(groupTallColumns(grouped, 'primary', true, new Set())).toBe(grouped);
  });

  it('draws an asset out of its group by its own id, the rest of the group staying folded', () => {
    const grouped = groupTallColumns(tall, 'primary', true, new Set(['asset-0', 'asset-1']));

    expect(grouped.nodes.filter((node) => node.kind === 'group').map((node) => [node.id, node.hiddenProviderCount])).toEqual([
      ['group:1:role:processes', COUNT / 2 - 2],
      ['group:1:role:stores', COUNT / 2],
    ]);
    expect(grouped.links.map((link) => [link.source, link.target])).toContainEqual(['asset-0', 'hypervisor']);
  });

  it('fades a group once every member is faded, and the link it merges with it', () => {
    const storing = new Set(ids.slice(COUNT / 2));
    const kept = { ...tall, nodes: tall.nodes.filter((node) => !storing.has(node.id)), links: tall.links.filter((link) => !storing.has(link.target)) };

    const faded = fadedIdsOf(groupTallColumns(tall, 'primary', true, new Set()), kept);

    expect([...faded].sort()).toEqual(['group-link:primary>group:1:role:stores:depends_on', 'group:1:role:stores']);
  });
});

describe('strengthCountsOf', () => {
  it('counts the Critical and Important links a node depends through and is depended on through', () => {
    const links = [
      { source: 'a', target: 'b', strength: 'critical' as const },
      { source: 'a', target: 'c', strength: 'important' as const },
      { source: 'a', target: 'd', strength: 'minor' as const },
      { source: 'e', target: 'a', strength: 'critical' as const },
      { source: 'f', target: 'a' },
      { source: 'b', target: 'c', strength: 'critical' as const },
    ];

    expect(strengthCountsOf(links, 'a')).toEqual({ upstream: { critical: 1, important: 1 }, downstream: { critical: 1, important: 0 } });
  });
});

describe('mostCriticalMembers', () => {
  const member = (id: string, criticality: DependencyGraphPayloadAsset['criticality']): DependencyGraphNode => ({
    id, label: id, kind: 'asset', level: 1, asset: asset(id, { criticality }), hiddenProviderCount: 0,
  });

  it('names the most critical members first, then by name, and counts the rest', () => {
    const nodes = [member('d', 'low'), member('b', 'very_high'), member('a', 'high'), member('c', 'very_high'), member('e', 'unknown')];

    const { shown, more } = mostCriticalMembers(nodes, ['a', 'b', 'c', 'd', 'e'], 3);

    expect(shown.map((node) => node.id)).toEqual(['b', 'c', 'a']);
    expect(more).toBe(2);
  });
});

describe('isDeletableLink', () => {
  const link = { id: 'l', source: 'a', target: 'b', roles: null };

  it('should offer to delete a dependency, whichever its ends', () => {
    expect(isDeletableLink({ ...link, kind: 'primary_dependency', strength: 'critical' })).toBe(true);
    expect(isDeletableLink({ ...link, kind: 'depends_on', roles: ['stores'] })).toBe(true);
    expect(isDeletableLink({ ...link, kind: 'depends_on' })).toBe(true);
  });

  it('should leave an access relation to its connector, and a merged link to the links it stands for', () => {
    const relation: RelationFacts = { sources: ['intune_primary_user'], firstSeenAt: '2026-09-02T08:00:00.000Z', lastReportedAt: '2026-10-06T08:00:00.000Z' };
    expect(isDeletableLink({ ...link, kind: 'primary_user_of', relation })).toBe(false);
    expect(isDeletableLink({ ...link, kind: 'depends_on', grouped: true })).toBe(false);
    expect(isDeletableLink({ ...link, kind: 'internet_exposure' })).toBe(false);
  });
});
