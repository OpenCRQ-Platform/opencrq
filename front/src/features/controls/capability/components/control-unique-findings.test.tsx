/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { ControlUniqueFindings } from './control-unique-findings';

const navigate = vi.fn();

vi.mock('../../../../hooks', () => ({
  useUrlListFilters: (schema: z.ZodType) => ({ filters: schema.parse({}), setFilters: vi.fn() }),
  usePersistedPageSize: () => ({ pageSize: 50 }),
  usePersistedSorting: () => ({ sorting: [] }),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useParams: () => ({}),
  useNavigate: () => navigate,
  Link: ({ to, params, search, children }: { to: string, params?: Record<string, string>, search?: Record<string, string>, children: ReactNode }) => (
    <a href="#" data-to={to} data-params={JSON.stringify(params)} data-search={JSON.stringify(search)}>{children}</a>
  ),
}));

interface Column<T> { id: string, header: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>({ data, columns, onClickRow }: {
    data: Array<T>,
    columns: Array<Column<T>>,
    onClickRow: (row: { original: T }) => void,
  }) => (
    <div>
      <div data-testid="headers">{columns.map((column) => column.header).join('|')}</div>
      {data.map((row) => (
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

const CONTROL = {
  id: '00000000-0000-7000-8000-0000000000c1',
  externalId: 'DIT',
  name: 'Data in Transit Encryption',
  layers: [{ id: '00000000-0000-7000-8000-0000000000c2', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange' }],
};

const GROUP = {
  check: 'tls-pqc',
  kind: 'no_hybrid_key_exchange',
  detail: null,
  countsAgainst: ['00000000-0000-7000-8000-0000000000c2'],
  affectedAssetCount: 5,
  passedAssetCount: 3,
  sources: ['openaev'],
  firstSeenAt: '2026-12-02T10:00:00.000Z',
};

describe('ControlUniqueFindings', () => {
  it('shows one row per check, with what it counts against and no score', async () => {
    renderWithTrpc(<ControlUniqueFindings capability={CONTROL} />, { answers: { 'findingScore.listControlUniqueFindings': [GROUP] } });

    await screen.findByTestId('row');
    expect(screen.getByTestId('headers').textContent).toBe('Finding|Type|Counts against|Affected assets|Passed on|Sources|Age');
  });

  it("opens the unique finding's assets in the state each count names, on the families the layer protects", async () => {
    renderWithTrpc(<ControlUniqueFindings capability={CONTROL} />, { answers: { 'findingScore.listControlUniqueFindings': [GROUP] } });

    const row = await screen.findByTestId('row');
    const affected = within(row.querySelector('[data-column="affectedAssetCount"]') ?? row).getByRole('link');
    const passed = within(row.querySelector('[data-column="passedAssetCount"]') ?? row).getByRole('link');
    expect(affected.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/assets');
    expect(JSON.parse(affected.dataset.params ?? '')).toMatchObject({ findingType: 'expectation', check: 'tls-pqc' });
    expect(JSON.parse(affected.dataset.search ?? '')).toEqual({ state: 'applicable', protectedBy: 'DIT-PQC' });
    expect(passed.textContent).toBe('3');
    expect(JSON.parse(passed.dataset.search ?? '')).toEqual({ state: 'passed', protectedBy: 'DIT-PQC' });
  });
});
