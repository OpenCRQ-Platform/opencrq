/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { LayerMeasuredAssets } from './layer-measured-assets';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useParams: () => ({}),
  Link: ({ to, search, children, ...props }: { to: string, search?: Record<string, string>, children: ReactNode, 'aria-label'?: string }) => (
    <a href="#" data-to={to} data-search={JSON.stringify(search)} aria-label={props['aria-label']}>{children}</a>
  ),
}));

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

const pageProps: { current: { initialPageSize?: number, search?: { texts: (row: unknown) => ReadonlyArray<string | null> } } | null } = { current: null };

vi.mock('../../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>(props: {
    data: Array<T>,
    columns: Array<Column<T>>,
    leftHeaderContent?: ReactNode,
    emptyState?: ReactNode,
    initialPageSize?: number,
  }) => {
    pageProps.current = props;
    return (
      <div>
        {props.leftHeaderContent}
        {props.data.length === 0 ? props.emptyState : props.data.map((row) => (
          <div key={row.id} data-testid="row">
            {props.columns.map((column) => <div key={column.id} data-column={column.id}>{column.cell({ row: { original: row } })}</div>)}
          </div>
        ))}
      </div>
    );
  },
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  pageProps.current = null;
});

const asset = (id: string, name: string, result: string, applicableFindingCount: number) => ({
  supportingAssetId: `00000000-0000-7000-8000-00000000000${id}`,
  name,
  derivedName: null,
  result,
  lastSeenAt: result === 'untested' ? null : '2026-12-05T10:00:00.000Z',
  applicableFindingCount,
  passedFindingCount: 0,
  sources: result === 'untested' ? [] : ['openaev'],
  scenarios: [],
  openaevEndpoint: null,
  toComplete: null,
});

const ASSETS = [
  asset('1', 'portal', 'failed', 2),
  asset('2', 'archive', 'expired', 1),
  asset('3', 'vault', 'untested', 0),
  asset('4', 'gateway', 'passed', 0),
];

const renderAssets = () => renderWithTrpc(
  <LayerMeasuredAssets layerId="00000000-0000-7000-8000-0000000000c2" layerExternalId="DIT-PQC" />,
  { answers: { 'crqIndicators.getControlAssets': { measured: true, measuredValidityDays: 30, assets: ASSETS } } },
);

describe('LayerMeasuredAssets', () => {
  it('should read the layer\'s own assets, ten to a page, searchable by name', async () => {
    const { calls } = renderAssets();

    await screen.findAllByTestId('row');
    expect(calls).toContainEqual(expect.objectContaining({ path: 'crqIndicators.getControlAssets', input: { capabilityId: '00000000-0000-7000-8000-0000000000c2' } }));
    expect(pageProps.current?.initialPageSize).toBe(10);
    expect(pageProps.current?.search?.texts(ASSETS[0])).toEqual(['portal', null]);
  });

  it('should leave out the assets no finding measures the layer on, count an expired result as not tested, and filter on it', async () => {
    renderAssets();

    await screen.findAllByTestId('row');
    const filters = screen.getByRole('group', { name: 'Filter by result' });
    expect(within(filters).getAllByRole('button').map((button) => button.textContent)).toEqual(['All3', 'Failed1', 'Passed1', 'Not tested1']);
    expect(screen.queryByText('vault')).toBeNull();
    fireEvent.click(within(filters).getByRole('button', { name: /Not tested/ }));
    expect(screen.getAllByTestId('row').map((row) => row.querySelector('[data-column="asset"]')?.textContent)).toEqual(['archive']);
  });

  it('should open the failing findings of an asset on the layer from its defects, and none where it has none', async () => {
    renderAssets();

    const [failing, expired, passed] = await screen.findAllByTestId('row');
    const defects = within(failing).getByRole('link', { name: 'The failing findings of portal on DIT-PQC' });
    expect(defects.textContent).toBe('2');
    expect(JSON.parse(defects.getAttribute('data-search') ?? '{}')).toEqual({ control: 'DIT-PQC', state: 'applicable' });
    expect(expired.querySelector('[data-column="defects"]')?.textContent).toBe('-');
    expect(passed.querySelector('[data-column="defects"] a')).toBeNull();
  });
});
