/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { ControlAssets } from './control-assets';

const setFilters = vi.fn();
const navigate = vi.fn();
let search: Record<string, unknown> = {};

vi.mock('../../../../hooks', () => ({
  useUrlListFilters: (schema: z.ZodType) => ({ filters: schema.parse(search), setFilters }),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useParams: () => ({}),
  useNavigate: () => navigate,
}));

vi.mock('./complete-control-asset-drawer', () => ({
  CompleteControlAssetDrawer: ({ asset }: { asset: { name: string, toComplete: { action: string } } | null }) =>
    (asset === null ? null : <div data-testid="completing">{`${asset.toComplete.action} ${asset.name}`}</div>),
}));

vi.mock('../hooks/use-capability-validation', () => ({
  useOpenaevConnector: () => ({ isConfigured: true, url: 'https://openaev.example.com' }),
}));

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>({ data, columns, leftHeaderContent, emptyState, onClickRow }: {
    data: Array<T>,
    columns: Array<Column<T>>,
    leftHeaderContent?: ReactNode,
    emptyState?: ReactNode,
    onClickRow: (row: { original: T }) => void,
  }) => (
    <div>
      {leftHeaderContent}
      {data.length === 0 ? emptyState : data.map((row) => (
        <div key={row.id} data-testid="row" onClick={() => onClickRow({ original: row })}>
          {columns.map((column) => <div key={column.id} data-column={column.id}>{column.cell({ row: { original: row } })}</div>)}
        </div>
      ))}
    </div>
  ),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const TEST = {
  verdict: 'failed',
  source: 'trace',
  checkedAt: '2026-12-05T10:00:00.000Z',
  injectId: 'inject-1',
  simulationId: 'simulation-1',
  openaevScenarioId: 'scenario-1',
  openaevAssetId: 'oaev-asset-1',
  openaevTenantId: 'oa-tenant',
  openaevAssetIsEndpoint: true,
  injectGone: false,
  controlPoint: { id: 'point-1', name: 'Weekly check' },
};

const FAILING = {
  supportingAssetId: '00000000-0000-7000-8000-000000000001',
  name: 'portal',
  derivedName: null,
  verdict: 'failed',
  test: TEST,
  misconfigurations: [
    { check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 443, capabilityExternalId: 'DIT-PQC' },
    { check: 'tls-pqc', kind: 'legacy_protocol', port: 443, capabilityExternalId: 'DIT' },
  ],
  scenarios: [{ id: 'scenario-a', name: 'Customer records harvest', organizationId: 'org-1' }],
  openaevEndpoint: { assetId: 'oaev-asset-1', openaevTenantId: 'oa-tenant' },
  toComplete: null,
};

const ONE_OFF = {
  ...FAILING,
  supportingAssetId: '00000000-0000-7000-8000-000000000002',
  name: 'gateway',
  verdict: 'passed',
  test: { ...TEST, verdict: 'passed', simulationId: null, openaevScenarioId: null, controlPoint: null },
  misconfigurations: [],
  scenarios: [],
  openaevEndpoint: null,
  toComplete: { action: 'link' },
};

const UNTESTED = {
  ...ONE_OFF, supportingAssetId: '00000000-0000-7000-8000-000000000003', name: 'vault', verdict: 'untested', test: null, toComplete: { action: 'exposure' },
};

const renderAssets = (assets: Array<unknown> = [FAILING, ONE_OFF, UNTESTED]) => renderWithTrpc(
  <ControlAssets capabilityId="00000000-0000-7000-8000-0000000000c1" />,
  { answers: { 'crqIndicators.getControlAssets': { measured: true, measuredValidityDays: null, assets } } },
);

describe('ControlAssets', () => {
  beforeEach(() => {
    search = {};
  });

  it('counts the assets of each verdict in its filter', async () => {
    renderAssets();

    await screen.findAllByTestId('row');
    const filters = screen.getByRole('group', { name: 'Filter by verdict' });
    expect(within(filters).getAllByRole('button').map((button) => button.textContent)).toEqual(['All3', 'Failed1', 'Untested1', 'Expired0', 'Passed1', 'To complete2']);
  });

  it('keeps, to complete, the assets missing something, each with the one action that brings it in', async () => {
    search = { verdict: 'to_complete' };
    renderAssets();

    const [oneOff, untested] = await screen.findAllByTestId('row');
    expect(screen.getAllByTestId('row')).toHaveLength(2);
    expect(oneOff.querySelector('[data-column="toComplete"]')?.textContent).toBe('Link to the data');
    expect(untested.querySelector('[data-column="toComplete"]')?.textContent).toBe('Set the exposure');
  });

  it('opens the action of a row without opening the asset', async () => {
    renderAssets();

    const [failing, oneOff] = await screen.findAllByTestId('row');
    expect(failing.querySelector('[data-column="toComplete"]')?.textContent).toBe('');
    fireEvent.click(within(oneOff).getByRole('button', { name: 'Link to the data' }));
    expect(screen.getByTestId('completing').textContent).toBe('link gateway');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the rows of the verdict the address filters on, and writes the one chosen back', async () => {
    search = { verdict: 'failed' };
    renderAssets();

    expect((await screen.findAllByTestId('row')).length).toBe(1);
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter by verdict' })).getByRole('button', { name: /Untested/ }));
    expect(setFilters).toHaveBeenCalledWith({ verdict: 'untested' });
  });

  it('names the control point or the one-off test behind each verdict, linking to the test in OpenAEV', async () => {
    renderAssets();

    const [failing, oneOff, untested] = await screen.findAllByTestId('row');
    expect(within(failing).getByRole('link', { name: 'Open the test of Weekly check in OpenAEV' }).getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant/admin/simulations/simulation-1/injects/inject-1/findings');
    expect(within(oneOff).getByText('One-off test')).toBeTruthy();
    expect(untested.querySelector('[data-column="source"]')?.textContent).toBe('-');
  });

  it('shows the misconfigurations counted against the control and the scenarios whose data the asset carries', async () => {
    renderAssets();

    const [failing] = await screen.findAllByTestId('row');
    expect(failing.querySelector('[data-column="misconfigurations"]')?.textContent)
      .toBe('2: No hybrid post-quantum key exchange (port 443), Legacy TLS protocol accepted (port 443)');
    expect(within(failing).getByText('Customer records harvest')).toBeTruthy();
  });

  it('links an asset OpenAEV knows as an endpoint to it, and opens the asset in OpenCRQ from its row', async () => {
    renderAssets();

    const [failing, oneOff] = await screen.findAllByTestId('row');
    expect(within(failing).getByRole('link', { name: 'Open portal in OpenAEV' }).getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant/admin/assets/endpoints/oaev-asset-1');
    expect(oneOff.querySelector('[data-column="openaev"]')?.textContent).toBe('');
    fireEvent.click(oneOff);
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId' }));
  });

  it('says why the list is empty when no test reached an asset and no scenario carries data on one', async () => {
    renderAssets([]);

    expect(await screen.findByText(/No OpenAEV test has reached an asset for this control/)).toBeTruthy();
  });
});
