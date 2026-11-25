/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, renderHook } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from '../dependency-graph-utils';
import { MAX_COLUMN_ASSETS } from '../dependency-graph-utils';
import { useFoldExpansion } from './use-fold-expansion';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const COUNT = MAX_COLUMN_ASSETS + 2;
const ids = Array.from({ length: COUNT }, (_, index) => `asset-${index}`);

const asset = (id: string, index: number): DependencyGraphNode => ({
  id,
  label: id,
  kind: 'asset',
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

/** A primary asset processing on a column too tall to draw, its first asset a cloud resource, the rest hosts. */
const model: DependencyGraphModel = {
  nodes: [{ id: 'primary', label: 'Billing', kind: 'primary', level: 0, asset: null, hiddenProviderCount: 0 }, ...ids.map(asset)],
  links: ids.map((id): DependencyGraphEdge => ({ id: `l-${id}`, source: 'primary', target: id, kind: 'depends_on', roles: ['processes'] })),
  hiddenAssetCount: 0,
};

const setUp = () => {
  const onExpandedChange = vi.fn();
  const onDepthChange = vi.fn();
  const view = renderHook(
    ({ expanded, depth }: { expanded: ReadonlySet<string>, depth: number }) => useFoldExpansion({
      model,
      grouping: { anchorId: 'primary', byRole: true, expanded, onExpandedChange },
      depth,
      onDepthChange,
    }),
    { initialProps: { expanded: new Set<string>(), depth: 2 } },
  );
  return { ...view, onExpandedChange, onDepthChange };
};

describe('useFoldExpansion', () => {
  it('counts on the anchor the neighbours its group folds, and offers them by type', () => {
    const { result } = setUp();

    expect(result.current.hiddenCounts.get('primary')).toBe(COUNT);
    act(() => result.current.openExpand('primary'));
    expect(result.current.target?.assets.filter((folded) => folded.categoryId === 'cloud_resource').map((folded) => folded.id)).toEqual(['asset-0']);
  });

  it('draws the picked assets next to the node expanded from, and undoes it', () => {
    const { result, rerender, onExpandedChange } = setUp();

    expect(result.current.canUndo).toBe(false);
    act(() => result.current.expand('primary', ['asset-0']));
    expect(onExpandedChange).toHaveBeenLastCalledWith(new Set(['asset-0']));
    rerender({ expanded: new Set(['asset-0']), depth: 2 });

    expect(result.current.drawn?.nodes.find((node) => node.id === 'asset-0')?.bornNear).toBe('primary');
    expect(result.current.hiddenCounts.get('primary')).toBe(COUNT - 1);
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    expect(onExpandedChange).toHaveBeenLastCalledWith(new Set());
    expect(result.current.canUndo).toBe(false);
  });

  it('counts on a node the primary assets folded past the depth beside it, and offers them as one more level', () => {
    const fold: DependencyGraphNode = {
      id: 'aggregate:provider:primary', label: '', kind: 'aggregate', level: 1, asset: null, hiddenProviderCount: 2, foldedBy: 'depth', primaryFoldSide: 'provider',
    };
    const withFold = { ...model, nodes: [...model.nodes, fold], links: [...model.links, { id: fold.id, source: 'primary', target: fold.id, kind: 'beyond_depth' as const, roles: null }] };
    const { result } = renderHook(() => useFoldExpansion({
      model: withFold,
      grouping: { anchorId: 'primary', byRole: true, expanded: new Set(), onExpandedChange: vi.fn() },
      depth: 2,
      onDepthChange: vi.fn(),
    }));

    expect(result.current.hiddenCounts.get('primary')).toBe(COUNT + 2);
    act(() => result.current.openExpand('primary'));
    expect(result.current.target?.beyondDepth).toBe(2);
  });

  it('gives back the depth a deeper walk replaced', () => {
    const { result, rerender, onDepthChange } = setUp();

    act(() => result.current.deepen(3));
    expect(onDepthChange).toHaveBeenLastCalledWith(3);
    rerender({ expanded: new Set(), depth: 3 });
    act(() => result.current.undo());
    expect(onDepthChange).toHaveBeenLastCalledWith(2);
  });
});
