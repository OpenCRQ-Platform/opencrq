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
  Link: ({ to, params, search, children }: { to: string, params?: Record<string, string> | ((previous: Record<string, string>) => Record<string, string>), search?: Record<string, string>, children: ReactNode }) => (
    <a href="#" data-to={to} data-params={JSON.stringify(typeof params === 'function' ? params({}) : params)} data-search={JSON.stringify(search)}>{children}</a>
  ),
}));

interface Column<T> { id: string, header: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>({ data, columns, emptyState, onClickRow }: {
    data: Array<T>,
    columns: Array<Column<T>>,
    emptyState?: ReactNode,
    onClickRow: (row: { original: T }) => void,
  }) => (
    <div>
      <div data-testid="headers">{columns.map((column) => column.header).join('|')}</div>
      {data.length === 0 && emptyState}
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

const NONE = { cveId: null, cveTitle: null, mitreTechniqueExternalId: null, mitreTechniqueName: null, expectationType: null };

const GROUP = {
  ...NONE,
  type: 'compliance_check',
  definitionId: '00000000-0000-7000-8000-0000000000d1',
  check: null,
  kind: null,
  detail: null,
  checkName: 'hybrid key exchange',
  checkTitle: 'Hybrid key exchange',
  countsAgainst: ['00000000-0000-7000-8000-0000000000c2'],
  affectedAssetCount: 5,
  passedAssetCount: 3,
  sources: ['openaev'],
  firstSeenAt: '2026-12-02T10:00:00.000Z',
};

const CVE_GROUP = {
  ...GROUP,
  type: 'vulnerability',
  definitionId: '00000000-0000-7000-8000-0000000000d2',
  check: null,
  kind: null,
  checkName: null,
  checkTitle: null,
  cveId: 'CVE-2024-3400',
  cveTitle: 'PAN-OS command injection',
  countsAgainst: [],
};

const render = (groups: Array<unknown>, stateCounts = { applicable: 1, passed: 0, resolved: 0, set_aside: 0 }) => renderWithTrpc(
  <ControlUniqueFindings capability={CONTROL} />,
  { answers: { 'findingScore.listControlUniqueFindings': groups, 'findingScore.listControlFindings': { items: [], stateCounts } } },
);

describe('ControlUniqueFindings', () => {
  it('shows one row per check, with what it counts against and no score', async () => {
    render([GROUP]);

    await screen.findByTestId('row');
    expect(screen.getByTestId('headers').textContent).toBe('Finding|Type|Counts against|Affected assets|Passed on|Sources|Age');
  });

  it("opens the unique finding's assets in the state each count names, on the families the layer protects", async () => {
    render([GROUP]);

    const row = await screen.findByTestId('row');
    const affected = within(row.querySelector('[data-column="affectedAssetCount"]') ?? row).getByRole('link');
    const passed = within(row.querySelector('[data-column="passedAssetCount"]') ?? row).getByRole('link');
    expect(affected.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/assets');
    expect(JSON.parse(affected.dataset.params ?? '')).toMatchObject({ checkName: 'hybrid key exchange' });
    expect(JSON.parse(affected.dataset.search ?? '')).toEqual({ state: 'applicable', protectedBy: 'DIT-PQC' });
    expect(passed.textContent).toBe('3');
    expect(JSON.parse(passed.dataset.search ?? '')).toEqual({ state: 'passed', protectedBy: 'DIT-PQC' });
  });

  it('groups a vulnerability by its CVE, linking its page and its assets, and says it counts against nothing when no asset is on a protected family', async () => {
    render([CVE_GROUP]);

    const row = await screen.findByTestId('row');
    const [name] = within(row.querySelector('[data-column="name"]') ?? row).getAllByRole('link');
    expect(name.textContent).toBe('CVE-2024-3400');
    expect(name.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/cve/$cveId/overview');
    expect(JSON.parse(name.dataset.params ?? '')).toEqual({ cveId: 'CVE-2024-3400' });
    const affected = within(row.querySelector('[data-column="affectedAssetCount"]') ?? row).getByRole('link');
    expect(affected.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/cve/$cveId/assets');
    expect(row.querySelector('[data-column="countsAgainst"]')?.textContent).toBe('Does not count');
  });

  it('says no finding counts against the control when the control has none in any state', async () => {
    render([], { applicable: 0, passed: 0, resolved: 0, set_aside: 0 });

    expect(await screen.findByText('No finding counts against this control.')).toBeTruthy();
  });
});
