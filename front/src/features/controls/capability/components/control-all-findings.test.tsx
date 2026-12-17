/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { ControlAllFindings } from './control-all-findings';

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

const CHECK = {
  evidenceId: '00000000-0000-7000-8000-0000000000f1',
  supportingAssetId: '00000000-0000-7000-8000-0000000000a1',
  score: null,
  band: null,
  pendingVector: false,
  nvdRecordMissing: false,
  currentState: 'applicable',
  listState: 'applicable',
  reappearanceCount: 0,
  stateOrigin: 'exposed',
  dismissalType: null,
  cveId: null,
  cveTitle: null,
  mitreTechniqueExternalId: null,
  mitreTechniqueName: null,
  expectationType: null,
  misconfigurationCheck: 'tls-pqc',
  misconfigurationKind: 'no_hybrid_key_exchange',
  misconfigurationPort: 443,
  misconfigurationCounted: true,
  misconfigurationLine: null,
  assetName: 'Customer API Gateway',
  assetDerivedName: null,
  assetCategoryId: 'web_application',
  assetCriticality: 'high',
  assetPlatforms: [],
  assetExposure: 'internet_facing',
  sources: ['openaev'],
  sourceCount: 1,
  lastEvaluatedAt: '2026-12-02T10:00:00.000Z',
  firstSeenAt: '2026-12-02T10:00:00.000Z',
  countsAgainst: ['00000000-0000-7000-8000-0000000000c2'],
};

const renderFindings = (items: Array<unknown> = [CHECK]) => renderWithTrpc(
  <ControlAllFindings capability={CONTROL} />,
  {
    answers: {
      'findingScore.listControlFindings': {
        items, total: 1, page: 1, limit: 50, stateCounts: { applicable: 1, passed: 0, resolved: 0, set_aside: 0 },
      },
    },
  },
);

describe('ControlAllFindings', () => {
  it('shows the columns of the findings list, with what a finding counts against and no score', async () => {
    renderFindings();

    await screen.findByTestId('row');
    expect(screen.getByTestId('headers').textContent).toBe('State|Asset|Finding|Type|Counts against|Source|Last seen|Age');
  });

  it('links the asset, the finding and the layer it counts against, each to its page', async () => {
    renderFindings();

    const row = await screen.findByTestId('row');
    const [asset, finding, layer] = within(row).getAllByRole('link');
    expect(asset.dataset.to).toBe('/$tenantId/{-$organizationId}/assets/$supportingAssetId');
    expect(asset.textContent).toBe('Customer API Gateway');
    expect(finding.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/$evidenceId');
    expect(layer.dataset.to).toBe('/$tenantId/{-$organizationId}/controls/$controlId/overview');
    expect(JSON.parse(layer.dataset.search ?? '')).toEqual({ layer: '00000000-0000-7000-8000-0000000000c2' });
    expect(layer.textContent).toContain('Post-Quantum Key Exchange');
  });

  it('opens the finding from its row', async () => {
    renderFindings();

    fireEvent.click(await screen.findByTestId('row'));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/$tenantId/{-$organizationId}/findings/$evidenceId', params: { evidenceId: CHECK.evidenceId } }));
  });

  it('says a finding on an asset of a family the control does not protect does not count', async () => {
    renderFindings([{ ...CHECK, assetCategoryId: 'identity', countsAgainst: [] }]);

    const row = await screen.findByTestId('row');
    expect(row.querySelector('[data-column="countsAgainst"]')?.textContent).toBe('Does not count');
  });
});
