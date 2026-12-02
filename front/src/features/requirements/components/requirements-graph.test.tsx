/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphRequirement, GraphRequirementAsset } from '../requirements-graph-utils';

vi.mock('react-force-graph-2d', async () => {
  const { useEffect } = await import('react');
  const handle = {
    d3Force: () => undefined,
    zoomToFit: () => undefined,
    zoom: () => 1,
    graph2ScreenCoords: (x: number, y: number) => ({ x, y }),
    screen2GraphCoords: (x: number, y: number) => ({ x, y }),
    centerAt: () => undefined,
  };
  const FakeForceGraph = ({ ref }: { ref: (value: unknown) => void }): null => {
    useEffect(() => {
      ref(handle);
    }, [ref]);
    return null;
  };
  return { default: FakeForceGraph };
});

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useNavigate: () => vi.fn(),
  useParams: () => ({}),
  useRouter: () => ({ buildLocation: () => ({ href: '' }) }),
}));

vi.mock('../../../providers/theme-provider', () => ({
  useTheme: () => ({ effectiveTheme: 'light' }),
}));

const { RequirementsGraph } = await import('./requirements-graph');
const { registerGraphEntities } = await import('../../graph-entity-registrations');
const { assetNodeId, buildRequirementsGraph, resourceNodeId } = await import('../requirements-graph-utils');

const asset = (id: string, categoryIds: Array<string>): GraphRequirementAsset => ({
  id,
  name: id,
  businessFunction: null,
  availability: null,
  integrity: null,
  confidentiality: null,
  traceability: null,
  businessValueCategories: categoryIds.map((categoryId) => ({ id: categoryId })),
});

const personalData = { id: 'cat-personal', code: 'personal-data', name: 'Personal data' };
const gdpr: GraphRequirement = {
  id: 'gdpr',
  name: 'GDPR',
  interestedParties: [],
  description: null,
  protectsConfidentiality: true,
  protectsIntegrity: false,
  protectsAvailability: false,
  primaryAssets: [],
  businessValueCategories: [personalData],
  lossDrivers: [],
};
const model = buildRequirementsGraph([gdpr], [asset('accounts', [personalData.id]), asset('payroll', [personalData.id])], new Map());
const actionContext = { surface: 'requirements', tenantId: 'tenant', openRoute: () => undefined };

const renderGraph = (onSelect: (id: string | null) => void, opensEntityPanel?: () => boolean) => render(
  <RequirementsGraph
    model={model}
    selectedId={resourceNodeId(personalData.id)}
    onSelect={onSelect}
    fitSignal={0}
    isFullScreen={false}
    onToggleFullScreen={() => undefined}
    actionContext={actionContext}
    opensEntityPanel={opensEntityPanel}
  />,
);

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  i18n.load('en', {});
  i18n.activate('en');
  registerGraphEntities();
});

afterEach(() => {
  cleanup();
});

describe('RequirementsGraph entity panel', () => {
  it('opens the panel the registries draw for a business resource, with its links on the graph by type', () => {
    renderGraph(() => undefined, () => true);

    const panel = screen.getByRole('complementary', { name: 'Selected node' });
    expect(panel.textContent).toContain('Business resource');
    expect(panel.textContent).toContain('Personal data');
    expect(within(panel).getByRole('region', { name: 'carried by' }).textContent).toContain('accounts');
    expect(within(panel).getByRole('region', { name: 'carried by' }).textContent).toContain('payroll');
    expect(within(panel).getByRole('region', { name: 'requirement targets' }).textContent).toContain('GDPR');
  });

  it('selects the node at the other end of a link from the panel', () => {
    const onSelect = vi.fn();
    renderGraph(onSelect, () => true);

    fireEvent.click(within(screen.getByRole('region', { name: 'carried by' })).getByRole('button', { name: 'accounts' }));

    expect(onSelect).toHaveBeenCalledWith(assetNodeId('accounts'));
  });

  it('leaves the panel to the caller for a node it does not open', () => {
    renderGraph(() => undefined);

    expect(screen.queryByRole('complementary', { name: 'Selected node' })).toBeNull();
  });
});
