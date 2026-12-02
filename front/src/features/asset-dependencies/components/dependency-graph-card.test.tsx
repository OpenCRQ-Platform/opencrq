/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DependencyGraphPayload } from '../dependency-graph-utils';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { buildDependencyGraph } from '../dependency-graph-utils';
import { registerGraphEntities } from '../../graph-entity-registrations';
import { DependencyGraphCard } from './dependency-graph-card';

vi.mock('./dependency-graph', async () => {
  const { ColumnGraphLegend } = await import('../../../components/shared/column-graph-legend');
  return {
    DependencyGraph: ({ isFullScreen, onToggleFullScreen, toolbar, model, status }: {
      isFullScreen: boolean,
      onToggleFullScreen: () => void,
      toolbar?: { legend?: Parameters<typeof ColumnGraphLegend>[0]['content'], actions?: ReadonlyArray<{ id: string }> },
      model: { nodes: Array<unknown> },
      status?: { emptyState?: ReactNode, refreshing?: boolean, failure?: { title: string } },
    }) => (
      <>
        <span data-testid="drawn-nodes">{model.nodes.length}</span>
        <span data-testid="toolbar-actions">{(toolbar?.actions ?? []).map((action) => action.id).join(',')}</span>
        {status?.emptyState}
        {status?.refreshing === true && <span>Refreshing</span>}
        {status?.failure !== undefined && <span>{status.failure.title}</span>}
        <button type="button" onClick={onToggleFullScreen}>{isFullScreen ? 'Exit full screen' : 'Full screen'}</button>
        {toolbar?.legend !== undefined && <ColumnGraphLegend content={toolbar.legend} folded={[]} onToggleSection={() => undefined} />}
      </>
    ),
  };
});

vi.mock('./support-to-primary-link-edit-sheet', () => ({
  SupportToPrimaryLinkEditSheet: () => null,
}));

vi.mock('../../../providers/theme-provider', () => ({
  useTheme: () => ({ effectiveTheme: 'dark' }),
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  i18n.load('en', {});
  i18n.activate('en');
  registerGraphEntities();
});

afterEach(() => {
  cleanup();
});

const PAYLOAD: DependencyGraphPayload = {
  assets: [{
    id: 'app',
    name: 'app',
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
  }],
  links: [{ id: 'l1', dependentId: 'primary', providerId: 'app', kind: 'depends_on', roles: ['stores'] }],
  truncated: [],
  hiddenAssetCount: 0,
};

const MODEL = buildDependencyGraph([{ id: 'primary', name: 'Customer billing' }], PAYLOAD, {
  unnamedAsset: 'Unnamed',
  internet: 'Internet',
});

const pressEscape = (handledByADialog: boolean): void => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  if (handledByADialog) {
    event.preventDefault();
  }
  act(() => {
    window.dispatchEvent(event);
  });
};

const renderCard = () => renderWithTrpc(
  <DependencyGraphCard model={MODEL} depth={3} onDepthChange={() => {}} emptyState={null} />,
);

describe('DependencyGraphCard', () => {
  const pageAction = { id: 'page-action', group: 'arrange' as const, priority: 66, label: 'Page action', icon: null };

  it('keeps the actions of the page in the toolbar beside its own', () => {
    renderWithTrpc(<DependencyGraphCard model={MODEL} depth={3} onDepthChange={() => {}} emptyState={null} toolbar={{ actions: [pageAction] }} />);

    expect(screen.getByTestId('toolbar-actions').textContent).toBe('page-action,regroup-all,reading');
  });

  it('hands its graph a legend of the types drawn and the ring each declares, the colour of a type never changing meaning', () => {
    renderCard();

    for (const label of ['Types', 'Primary asset', 'Host', 'Primary asset: Overall level', 'Supporting asset: Criticality']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText('Domains')).toBeNull();
    expect(screen.queryByText('OpenCRQ Posture')).toBeNull();
  });

  it('lists in the legend only the badges a drawn node bears', () => {
    const exposed = buildDependencyGraph([{ id: 'primary', name: 'Customer billing' }], {
      ...PAYLOAD,
      assets: [{ ...PAYLOAD.assets[0], exposure: 'internet_facing', highFindingCount: 3 }],
    }, { unnamedAsset: 'Unnamed', internet: 'Internet' });
    renderWithTrpc(<DependencyGraphCard model={exposed} depth={3} onDepthChange={() => {}} emptyState={null} />);

    expect(screen.getByText('Badges')).toBeTruthy();
    expect(screen.getAllByText('Internet-facing').length).toBeGreaterThan(0);
    expect(screen.getAllByText('High').length).toBeGreaterThan(0);
    expect(screen.queryByText('OpenCRQ Posture')).toBeNull();
  });

  it('draws nothing above the canvas but the graph: its counters live in the toolbar', () => {
    renderCard();
    expect(screen.queryByText('1 supporting asset')).toBeNull();
    expect(screen.queryByText(/critical$/)).toBeNull();
  });

  it('offers the whole chain when the depth cut assets, and only says so when there were too many to draw', () => {
    const folded = (foldedBy: 'depth' | 'width') => buildDependencyGraph([{ id: 'primary', name: 'Customer billing' }], {
      ...PAYLOAD,
      truncated: [{ assetId: foldedBy === 'depth' ? 'app' : 'primary', hiddenProviderCount: 3, foldedBy }],
      hiddenAssetCount: 3,
    }, { unnamedAsset: 'Unnamed', internet: 'Internet' });
    const renderFolded = (foldedBy: 'depth' | 'width') => renderWithTrpc(
      <DependencyGraphCard model={folded(foldedBy)} depth={3} onDepthChange={() => {}} emptyState={null} />,
    );

    renderFolded('depth');
    expect(screen.getByText('1 of 4 assets shown, the depth cuts the rest.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See the whole chain' })).toBeTruthy();

    cleanup();
    renderFolded('width');
    expect(screen.getByText('1 of 4 assets shown, too many to draw them all.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See the whole chain' })).toBeNull();
  });

  it('keeps its frame for a model with no link and hands the graph an empty drawing and the empty state, unless asked to draw unlinked nodes', () => {
    const unlinked = buildDependencyGraph([{ id: 'primary', name: 'Customer billing' }], { ...PAYLOAD, assets: [], links: [] }, {
      unnamedAsset: 'Unnamed',
      internet: 'Internet',
    });
    const renderUnlinked = (drawsUnlinkedNodes?: boolean) => renderWithTrpc(
      <DependencyGraphCard model={unlinked} depth={3} onDepthChange={() => {}} emptyState="Nothing linked" drawsUnlinkedNodes={drawsUnlinkedNodes} />,
    );

    renderUnlinked();
    expect(screen.getByText('Nothing linked')).toBeTruthy();
    expect(screen.getByTestId('drawn-nodes').textContent).toBe('0');
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeTruthy();

    cleanup();
    renderUnlinked(true);
    expect(screen.getByTestId('drawn-nodes').textContent).toBe('1');
  });

  it('keeps the drawing and says it refreshes while a new request runs', () => {
    renderWithTrpc(<DependencyGraphCard model={MODEL} isRefreshing depth={3} onDepthChange={() => {}} emptyState={null} />);

    expect(screen.getByText('Refreshing')).toBeTruthy();
    expect(Number(screen.getByTestId('drawn-nodes').textContent)).toBeGreaterThan(0);
  });

  it('keeps its frame when the request failed and there is no model', () => {
    renderWithTrpc(
      <DependencyGraphCard model={null} failure={{ title: 'Could not load', description: 'Try later' }} depth={3} onDepthChange={() => {}} emptyState={null} />,
    );

    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(screen.getByTestId('drawn-nodes').textContent).toBe('0');
  });

  it('leaves full screen on Escape, unless a dialog above it took the key', () => {
    renderWithTrpc(<DependencyGraphCard model={MODEL} depth={3} onDepthChange={() => {}} emptyState={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));

    pressEscape(true);
    expect(screen.getByRole('button', { name: 'Exit full screen' })).toBeTruthy();

    pressEscape(false);
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeTruthy();
  });
});
