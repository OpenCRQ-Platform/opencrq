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
  Link: ({ to, params, search: linkSearch, children, ...props }: {
    to: string,
    params?: (prev: { tenantId: string }) => Record<string, string | undefined>,
    search?: Record<string, string>,
    children: ReactNode,
    'aria-label'?: string,
  }) => {
    const resolved = params?.({ tenantId: 'tenant' });
    return (
      <a href="#" data-to={to} data-params={JSON.stringify(resolved)} data-search={JSON.stringify(linkSearch)} aria-label={props['aria-label']}>{children}</a>
    );
  },
}));

const OPENAEV_MARK = {
  key: 'openaev:oaev-asset-1',
  product: 'openaev',
  objectId: 'oaev-asset-1',
  objectType: 'Endpoint',
  objectName: 'portal',
  objectUrl: 'https://openaev.example.com/oa-tenant/admin/assets/endpoints/oaev-asset-1',
  facts: [],
};

vi.mock('../../../xtm/xtm-counterparts', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useCounterparts: () => [OPENAEV_MARK],
}));

vi.mock('./complete-control-asset-drawer', () => ({
  CompleteControlAssetDrawer: ({ asset }: { asset: { name: string, toComplete: { action: string } } | null }) =>
    (asset === null ? null : <div data-testid="completing">{`${asset.toComplete.action} ${asset.name}`}</div>),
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

const FAILING = {
  supportingAssetId: '00000000-0000-7000-8000-000000000001',
  name: 'portal',
  derivedName: null,
  result: 'failed',
  counts: true,
  lastSeenAt: '2026-12-05T10:00:00.000Z',
  applicableFindingCount: 2,
  passedFindingCount: 3,
  sources: ['openaev'],
  scenarios: [
    { id: 'scenario-a', name: 'Customer records harvest', organizationId: 'org-1' },
    { id: 'scenario-b', name: 'Statements harvest', organizationId: 'org-2' },
  ],
  openaevEndpoint: { assetId: 'oaev-asset-1', openaevTenantId: 'oa-tenant' },
  toComplete: null,
};

const PASSING = {
  ...FAILING,
  supportingAssetId: '00000000-0000-7000-8000-000000000002',
  name: 'gateway',
  result: 'passed',
  applicableFindingCount: 0,
  scenarios: [],
  openaevEndpoint: null,
  toComplete: { action: 'link' },
};

const UNTESTED = {
  ...PASSING,
  supportingAssetId: '00000000-0000-7000-8000-000000000003',
  name: 'vault',
  result: 'untested',
  lastSeenAt: null,
  passedFindingCount: 0,
  sources: [],
  toComplete: { action: 'exposure' },
};

const CONTROL = {
  id: '00000000-0000-7000-8000-0000000000c1',
  externalId: 'DIT',
  name: 'Data in Transit Encryption',
  layers: [{ id: '00000000-0000-7000-8000-0000000000c2', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange' }],
};

const PROTECTED = [
  { supportingAssetId: FAILING.supportingAssetId, name: 'portal', derivedName: null, result: 'failed' },
  { supportingAssetId: UNTESTED.supportingAssetId, name: 'vault', derivedName: null, result: 'untested' },
  { supportingAssetId: '00000000-0000-7000-8000-000000000004', name: 'archive', derivedName: null, result: 'untested' },
];

const renderAssets = (assets: Array<unknown> = [FAILING, PASSING, UNTESTED], measured = true) => renderWithTrpc(
  <ControlAssets capability={CONTROL} />,
  {
    answers: {
      'crqIndicators.getControlAssets': { measured, measuredValidityDays: null, protectedCount: 10, failedCount: 1, untestedCount: 7, assets },
      'crqIndicators.getControlProtectedAssets': PROTECTED,
    },
  },
);

describe('ControlAssets', () => {
  beforeEach(() => {
    search = {};
  });

  it('counts the assets of each result in its filter', async () => {
    renderAssets();

    await screen.findAllByTestId('row');
    const filters = screen.getByRole('group', { name: 'Filter by result' });
    expect(within(filters).getAllByRole('button').map((button) => button.textContent))
      .toEqual(['All2', 'Failed1', 'Expired0', 'Passed1', 'Untested7', 'Does not count0', 'To complete2']);
  });

  it('opens on the figure of the failed assets among those the control protects', async () => {
    renderAssets();

    await screen.findAllByTestId('row');
    expect(screen.getByText(/failed of/).textContent).toBe('1 failed of 10 protected');
    fireEvent.click(screen.getByRole('button', { name: '10' }));
    expect(setFilters).toHaveBeenCalledWith({ verdict: 'protected' });
  });

  it('leaves the untested assets out of the default view and reads the protected assets only when asked', async () => {
    const { calls } = renderAssets();

    expect((await screen.findAllByTestId('row')).length).toBe(2);
    expect(calls.map((call) => call.path)).not.toContain('crqIndicators.getControlProtectedAssets');
  });

  it('lists, untested, the protected assets no counted finding reaches', async () => {
    search = { verdict: 'untested' };
    renderAssets();

    const rows = await screen.findAllByTestId('row');
    expect(rows.map((row) => row.querySelector('[data-column="asset"]')?.textContent)).toEqual(['vault', 'archive']);
    expect(rows.map((row) => row.querySelector('[data-column="result"]')?.textContent)).toEqual(['Untested', 'Untested']);
  });

  it('lists every protected asset, whatever its result, when the figure is opened', async () => {
    search = { verdict: 'protected' };
    renderAssets();

    expect((await screen.findAllByTestId('row')).length).toBe(3);
  });

  it('marks an asset whose findings are on a family the control does not protect as not counting', async () => {
    search = { verdict: 'does_not_count' };
    renderAssets([{ ...FAILING, counts: false }, PASSING]);

    const [row] = await screen.findAllByTestId('row');
    expect(screen.getAllByTestId('row')).toHaveLength(1);
    expect(row.querySelector('[data-column="result"]')?.textContent).toContain('Does not count');
  });

  it('leaves the harvest columns to a control a check measures', async () => {
    renderAssets([FAILING, PASSING], false);

    const [row] = await screen.findAllByTestId('row');
    expect(row.querySelector('[data-column="scenarios"]')).toBeNull();
    expect(row.querySelector('[data-column="toComplete"]')).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Filter by result' })).queryByRole('button', { name: /To complete/ })).toBeNull();
  });

  it('keeps, to complete, the assets missing something, each with the one action that brings it in', async () => {
    search = { verdict: 'to_complete' };
    renderAssets();

    const [passing, untested] = await screen.findAllByTestId('row');
    expect(screen.getAllByTestId('row')).toHaveLength(2);
    expect(passing.querySelector('[data-column="toComplete"]')?.textContent).toBe('Link to the data');
    expect(untested.querySelector('[data-column="toComplete"]')?.textContent).toBe('Set the exposure');
  });

  it('opens the action of a row without opening the asset', async () => {
    renderAssets();

    const [failing, passing] = await screen.findAllByTestId('row');
    expect(failing.querySelector('[data-column="toComplete"]')?.textContent).toBe('');
    fireEvent.click(within(passing).getByRole('button', { name: 'Link to the data' }));
    expect(screen.getByTestId('completing').textContent).toBe('link gateway');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the rows of the result the address filters on, and writes the one chosen back', async () => {
    search = { verdict: 'failed' };
    renderAssets();

    expect((await screen.findAllByTestId('row')).length).toBe(1);
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter by result' })).getByRole('button', { name: /Untested/ }));
    expect(setFilters).toHaveBeenCalledWith({ verdict: 'untested' });
  });

  it('reads each asset by its result, with nothing that names a test', async () => {
    search = { verdict: 'protected' };
    renderAssets();

    const [failing, untested] = await screen.findAllByTestId('row');
    expect(failing.querySelector('[data-column="result"]')?.textContent).toBe('Failed');
    expect(untested.querySelector('[data-column="lastSeenAt"]')?.textContent).toBe('-');
    expect(untested.querySelector('[data-column="sources"]')?.textContent).toBe('-');
    expect(screen.queryByText(/\b(tests?|simulations?|atomic testings?)\b/i)).toBeNull();
  });

  it("opens the asset's findings on the control and its layers, in the state each count names", async () => {
    renderAssets();

    const [failing, passing] = await screen.findAllByTestId('row');
    const applicable = within(failing).getByRole('link', { name: 'The applicable findings of portal on this control' });
    expect(applicable.textContent).toBe('2');
    expect(applicable.dataset.to).toBe('/$tenantId/{-$organizationId}/assets/$supportingAssetId/findings');
    expect(JSON.parse(applicable.dataset.search ?? '')).toEqual({ control: 'DIT,DIT-PQC', state: 'applicable' });
    expect(JSON.parse(within(failing).getByRole('link', { name: 'The passed findings of portal on this control' }).dataset.search ?? ''))
      .toEqual({ control: 'DIT,DIT-PQC', state: 'passed' });
    expect(passing.querySelector('[data-column="applicableFindingCount"]')?.querySelector('a')).toBeNull();
  });

  it('shows no count for an expired asset, its findings no longer measured', async () => {
    renderAssets([{ ...FAILING, result: 'expired' }]);

    const [expired] = await screen.findAllByTestId('row');
    expect(expired.querySelector('[data-column="result"]')?.textContent).toBe('Expired');
    expect(expired.querySelector('[data-column="applicableFindingCount"]')?.textContent).toBe('-');
    expect(expired.querySelector('[data-column="passedFindingCount"]')?.textContent).toBe('-');
    expect(expired.querySelector('[data-column="applicableFindingCount"] a')).toBeNull();
  });

  it('links the asset name to the asset, the row still opening it', async () => {
    renderAssets();

    const [failing] = await screen.findAllByTestId('row');
    const [name] = within(failing).getAllByRole('link');
    expect(name.textContent).toBe('portal');
    expect(name.dataset.to).toBe('/$tenantId/{-$organizationId}/assets/$supportingAssetId');
    expect(JSON.parse(name.dataset.params ?? '')).toMatchObject({ supportingAssetId: FAILING.supportingAssetId });
  });

  it('counts the scenarios whose data the asset carries, one cell one figure', async () => {
    renderAssets();

    const [failing, passing] = await screen.findAllByTestId('row');
    expect(within(failing).getByRole('button', { name: 'Carries the data of 2 scenarios' }).textContent).toBe('2');
    expect(passing.querySelector('[data-column="scenarios"]')?.textContent).toBe('0');
  });

  it('marks an asset OpenAEV knows as an endpoint with its row mark, and opens the asset in OpenCRQ from its row', async () => {
    renderAssets();

    const [failing, passing] = await screen.findAllByTestId('row');
    expect(within(failing).getByRole('link', { name: 'Open in OpenAEV' }).getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant/admin/assets/endpoints/oaev-asset-1');
    expect(within(passing).queryByRole('link', { name: 'Open in OpenAEV' })).toBeNull();
    fireEvent.click(passing);
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId' }));
  });

  it('says no finding counts against the control when none is on an asset, with the way to map one', async () => {
    renderAssets([]);

    expect(await screen.findByText('No finding counts against this control.')).toBeTruthy();
    const create = screen.getByRole('link', { name: 'New mapping rule' });
    expect(create.dataset.to).toBe('/$tenantId/{-$organizationId}/settings/engine/measurement-rules');
    expect(JSON.parse(create.dataset.search ?? '')).toEqual({ newControl: CONTROL.id });
  });
});
