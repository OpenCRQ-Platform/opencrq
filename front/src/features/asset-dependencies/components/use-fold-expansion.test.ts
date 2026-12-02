/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, renderHook } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from '../dependency-graph-utils';
import { foldGroupId } from '../supporting-asset-folds-utils';
import { useGraphHistory } from '../../../components/shared/graph-history';
import { useFoldExpansion } from './use-fold-expansion';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const COUNT = 30;
const HOSTS = foldGroupId('primary', 'provider', 'host');
const ids = Array.from({ length: COUNT }, (_, index) => `asset-${index}`);

const asset = (id: string, index: number): DependencyGraphNode => ({
  id,
  label: id,
  type: 'supporting-asset',
  level: 1,
  hiddenProviderCount: 0,
  asset: {
    id,
    name: id,
    derivedName: null,
    categoryId: index === 0 ? 'cloud_resource' : 'host',
    criticality: 'unknown',
    exposure: 'internal',
    ownerName: null,
    firstSeenAt: null,
    lastSeenAt: null,
    postureScore: null,
    criticalFindingCount: 0,
    highFindingCount: 0,
    supportedPrimaryAssetCount: 0,
  },
});

/** A primary asset processing on 30 assets, the first a cloud resource that stays drawn, the other 29 hosts that fold. */
const model: DependencyGraphModel = {
  nodes: [{ id: 'primary', label: 'Billing', type: 'primary-asset', level: 0, asset: null, hiddenProviderCount: 0 }, ...ids.map(asset)],
  links: ids.map((id): DependencyGraphEdge => ({ id: `l-${id}`, source: 'primary', target: id, kind: 'depends_on', roles: ['processes'] })),
  hiddenAssetCount: 0,
};
const FOLDED = COUNT - 1;

const useExpansionWithHistory = (options: Omit<Parameters<typeof useFoldExpansion>[0], 'history'>) => {
  const history = useGraphHistory();
  return { ...useFoldExpansion({ ...options, history }), history };
};

const setUp = () => {
  const onDepthChange = vi.fn();
  const view = renderHook(
    ({ depth }: { depth: number }) => useExpansionWithHistory({ model, foldsByType: true, exemptIds: [], depth, onDepthChange }),
    { initialProps: { depth: 2 } },
  );
  return { ...view, onDepthChange };
};

describe('useFoldExpansion', () => {
  it('folds the hosts of the carrier into one group, counts them on it and offers them by type', () => {
    const { result } = setUp();

    expect(result.current.drawn?.nodes.filter((node) => node.type === 'group').map((node) => [node.id, node.hiddenProviderCount])).toEqual([[HOSTS, FOLDED]]);
    expect(result.current.hiddenCounts.get('primary')).toBe(FOLDED);
    act(() => result.current.openExpand('primary'));
    expect(result.current.target?.assets.map((folded) => folded.categoryId)).toEqual(Array(FOLDED).fill('host'));
  });

  it('draws a page of the group next to the carrier and undoes it', () => {
    const { result } = setUp();

    expect(result.current.history.undoLabel).toBeNull();
    act(() => result.current.expandPage(HOSTS));

    const drawn = result.current.drawn?.nodes ?? [];
    expect(drawn.filter((node) => node.type === 'supporting-asset' && node.asset?.categoryId === 'host')).toHaveLength(25);
    expect(drawn.find((node) => node.type === 'supporting-asset' && node.asset?.categoryId === 'host')?.bornNear).toBe('primary');
    expect(drawn.find((node) => node.id === HOSTS)?.hiddenProviderCount).toBe(FOLDED - 25);
    expect(result.current.history.undoLabel).toBe('expand 25 assets');
    expect(result.current.canRegroup).toBe(true);

    act(() => result.current.history.undo());
    expect(result.current.drawn?.nodes.find((node) => node.id === HOSTS)?.hiddenProviderCount).toBe(FOLDED);
    expect(result.current.history.undoLabel).toBeNull();
    expect(result.current.history.redoLabel).toBe('expand 25 assets');
  });

  it('draws one picked member alone, never more than a page from the expand choice, and folds them back', () => {
    const { result } = setUp();

    act(() => result.current.pickMember(HOSTS, 'asset-5'));
    expect(result.current.drawn?.nodes.find((node) => node.id === 'asset-5')?.bornNear).toBe('primary');
    expect(result.current.drawn?.nodes.find((node) => node.id === HOSTS)?.hiddenProviderCount).toBe(FOLDED - 1);

    act(() => result.current.expand('primary', ids.slice(1)));
    expect(result.current.drawn?.nodes.filter((node) => node.type === 'supporting-asset' && node.asset?.categoryId === 'host')).toHaveLength(25);

    act(() => result.current.regroup(HOSTS));
    expect(result.current.drawn?.nodes.find((node) => node.id === HOSTS)?.hiddenProviderCount).toBe(FOLDED);
  });

  it('keeps every asset drawn where the fold is off', () => {
    const { result } = renderHook(() => useExpansionWithHistory({ model, foldsByType: false, exemptIds: [], depth: 2, onDepthChange: vi.fn() }));

    expect(result.current.drawn).toBe(model);
  });

  it('counts on a node the primary assets folded past the depth beside it, and offers them as one more level', () => {
    const fold: DependencyGraphNode = {
      id: 'aggregate:provider:primary', label: '', type: 'aggregate', level: 1, asset: null, hiddenProviderCount: 2, foldedBy: 'depth', primaryFoldSide: 'provider',
    };
    const withFold = { ...model, nodes: [...model.nodes, fold], links: [...model.links, { id: fold.id, source: 'primary', target: fold.id, kind: 'beyond_depth' as const, roles: null }] };
    const { result } = renderHook(() => useExpansionWithHistory({ model: withFold, foldsByType: true, exemptIds: [], depth: 2, onDepthChange: vi.fn() }));

    expect(result.current.hiddenCounts.get('primary')).toBe(FOLDED + 2);
    act(() => result.current.openExpand('primary'));
    expect(result.current.target?.beyondDepth).toBe(2);
  });

  it('gives back the depth a deeper walk replaced', () => {
    const { result, rerender, onDepthChange } = setUp();

    act(() => result.current.deepen(3));
    expect(onDepthChange).toHaveBeenLastCalledWith(3);
    rerender({ depth: 3 });
    act(() => result.current.history.undo());
    expect(onDepthChange).toHaveBeenLastCalledWith(2);
  });
});
