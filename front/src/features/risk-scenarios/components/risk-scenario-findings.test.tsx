/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { RiskScenarioFindings } from './risk-scenario-findings';

interface Column { id: string, header: unknown, cell: (context: { row: { original: Record<string, unknown> } }) => ReactNode }

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: ({ data, columns, onClickRow, leftHeaderContent, emptyState }: {
    data: Array<Record<string, unknown> & { id: string }>,
    columns: Array<Column>,
    onClickRow?: (row: { original: Record<string, unknown> }) => void,
    leftHeaderContent?: ReactNode,
    emptyState?: ReactNode,
  }) => (
    <div>
      {leftHeaderContent}
      {data.length === 0 && emptyState}
      <table>
        <thead>
          <tr>{columns.map((column) => <th key={column.id}>{typeof column.header === 'function' ? column.header() : String(column.header)}</th>)}</tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.id} data-testid={`row-${row.id}`} onClick={() => onClickRow?.({ original: row })}>
              {columns.map((column) => <td key={column.id}>{column.cell({ row: { original: row } })}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ),
}));

vi.mock('../../../components/shared', () => ({
  InfoTooltip: ({ children, label }: { children: ReactNode, label: string }) => <span aria-label={label}>{children}</span>,
}));

vi.mock('../../integrations/components/source-stack', () => ({
  SourceStack: ({ sources }: { sources: Array<string> }) => <span>{sources.join(', ')}</span>,
}));

vi.mock('./figure-family-date', () => ({ FigureFamilyDate: () => null }));

const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useNavigate: () => navigate,
}));

const search: { current: Record<string, unknown> } = { current: {} };
vi.mock('../../../hooks', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  usePersistedPageSize: () => ({ pageSize: 50 }),
  usePersistedSorting: () => ({ sorting: [] }),
  useUrlListFilters: (schema: z.ZodType<Record<string, unknown>>) => ({ filters: schema.parse(search.current), setFilters: vi.fn() }),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  navigate.mockReset();
  search.current = {};
});

const SCENARIO_ID = '00000000-0000-0000-0000-0000000000c1';
const NO_COUNTS = { critical: 0, high: 0, medium: 0, low: 0, unscored: 0, dismissed: 0, total: 0, unfiltered: 0 };

const finding = (overrides: Record<string, unknown>) => ({
  id: 'f-cve',
  supportingAssetId: 'a1',
  userId: null,
  createdAt: new Date('2026-11-01'),
  supportingAssetName: 'fw-edge',
  supportingAssetDerivedName: null,
  findingType: 'vulnerability',
  cveId: 'CVE-2024-3400',
  cveTitle: 'PAN-OS command injection',
  misconfigurationKind: null,
  misconfigurationPort: null,
  thirdParties: [],
  cvss: 9.8,
  epss: null,
  kev: true,
  currentState: 'applicable',
  stateChangedAt: null,
  stateReason: null,
  stateOrigin: null,
  dismissalType: null,
  firstPath: { depth: 0, viaAssetName: 'Core banking', viaAssetDerivedName: null },
  pathCount: 1,
  exploitedBy: [],
  score: 98,
  band: 'critical',
  assetCategoryId: 'network_device',
  sources: ['defender'],
  lastEvaluatedAt: new Date('2026-12-05'),
  firstSeenAt: new Date('2026-11-01'),
  ...overrides,
});

const MISCONFIGURATION = finding({
  id: 'f-misc',
  supportingAssetId: 'a2',
  supportingAssetName: 'api.ledgerline.io',
  findingType: 'misconfiguration',
  cveId: null,
  cveTitle: null,
  misconfigurationKind: 'no_hybrid_key_exchange',
  misconfigurationPort: 443,
  thirdParties: [{ id: '00000000-0000-0000-0000-0000000000d1', name: 'Ledgerline Analytics' }],
  kev: false,
  cvss: null,
  score: null,
  band: null,
  sources: ['openaev'],
});

const page = (items: Array<unknown>, reachesThirdPartyAsset: boolean) => ({
  items,
  total: items.length,
  page: 1,
  limit: 50,
  summary: { ...NO_COUNTS, critical: 1, unscored: 1, total: items.length, unfiltered: items.length },
  reachesThirdPartyAsset,
});

const renderTab = (answers: Record<string, unknown>) =>
  renderWithTrpc(<RiskScenarioFindings riskScenarioId={SCENARIO_ID} />, { answers });

describe('RiskScenarioFindings, by finding', () => {
  it('should list a misconfiguration beside a vulnerability, with no score and its third party as operator', async () => {
    renderTab({ 'riskScenarios.listFindingsForRiskScenario': page([finding({}), MISCONFIGURATION], true) });

    const misconfiguration = await screen.findByTestId('row-f-misc');
    expect(within(misconfiguration).getByText('No hybrid post-quantum key exchange (port 443)')).toBeTruthy();
    expect(within(misconfiguration).getByText('Ledgerline Analytics')).toBeTruthy();
    expect(within(misconfiguration).getByText('openaev')).toBeTruthy();
    expect(within(screen.getByTestId('row-f-cve')).getByText('You')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Operated by' })).toBeTruthy();
    expect(screen.getByText('Unscored: 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Operated by' })).toBeTruthy();
  });

  it('should open a misconfiguration finding on a click', async () => {
    renderTab({ 'riskScenarios.listFindingsForRiskScenario': page([MISCONFIGURATION], true) });

    fireEvent.click(await screen.findByTestId('row-f-misc'));

    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ params: { evidenceId: 'f-misc' } }));
  });

  it('should leave the operator column and filter out when no third party operates an asset the scenario reaches', async () => {
    renderTab({ 'riskScenarios.listFindingsForRiskScenario': page([finding({})], false) });

    await screen.findByTestId('row-f-cve');
    expect(screen.queryByRole('columnheader', { name: 'Operated by' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Operated by' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Type' })).toBeTruthy();
  });

  it('should ask every operator once the scenario reaches no third-party asset, whatever operator the address names', async () => {
    search.current = { operatedBy: 'third-party' };
    const { calls } = renderTab({
      'riskScenarios.listFindingsForRiskScenario': (input: { operatedBy: string }) =>
        page(input.operatedBy === 'all' ? [finding({})] : [], false),
    });

    expect(await screen.findByTestId('row-f-cve')).toBeTruthy();
    const operators = calls
      .filter((call) => call.path === 'riskScenarios.listFindingsForRiskScenario')
      .map((call) => (typeof call.input === 'object' && call.input !== null && 'operatedBy' in call.input ? call.input.operatedBy : undefined));
    expect(operators).toEqual(['third-party', 'all']);
    expect(screen.queryByRole('button', { name: 'Operated by' })).toBeNull();
  });

  it('should say in one message that a scenario has no finding at all', async () => {
    renderTab({ 'riskScenarios.listFindingsForRiskScenario': { ...page([], false), summary: NO_COUNTS } });

    expect(await screen.findByText('No findings on this scenario')).toBeTruthy();
    expect(screen.queryByText(/listed above/)).toBeNull();
  });
});

const fixes = (items: Array<unknown>, withLevers: boolean) => ({
  items, total: items.length, page: 1, limit: 50, baselineAle: 1_000_000, mixturePending: false, withLevers,
});

const CONTROL_ID = '00000000-0000-0000-0000-0000000000e1';
const THIRD_PARTY_ID = '00000000-0000-0000-0000-0000000000d1';

const LEVER = { state: 'amount', failingAssets: 2, mean: 412_000, p10: 300_000, p90: 500_000 };

describe('RiskScenarioFindings, by fix', () => {
  it('should rank the third party, the tenant\'s layer and the CVEs in one table, saying who fixes each', async () => {
    search.current = { view: 'fixes' };
    renderTab({
      'riskScenarios.listFixesForRiskScenario': fixes([
        { kind: 'misconfiguration', key: 'tp', controlId: CONTROL_ID, controlName: 'DIT · Post-Quantum Key Exchange', thirdParty: { id: THIRD_PARTY_ID, name: 'Ledgerline Analytics' }, gain: LEVER, affectedAssets: 2, olderThanHeadline: false },
        { kind: 'misconfiguration', key: 'own', controlId: CONTROL_ID, controlName: 'DIT · Post-Quantum Key Exchange', thirdParty: null, gain: { state: 'not-computed' }, affectedAssets: 4, olderThanHeadline: false },
        { kind: 'vulnerability', key: 'cve', cveId: 'CVE-2023-4966', cveTitle: 'Citrix Bleed', gain: { state: 'not-priced' }, affectedAssets: 3 },
      ], true),
    });

    const thirdParty = await screen.findByTestId('row-tp');
    expect(within(thirdParty).getByText('Ledgerline Analytics')).toBeTruthy();
    expect(within(thirdParty).getByText('Misconfiguration')).toBeTruthy();
    expect(within(screen.getByTestId('row-own')).getByText('You')).toBeTruthy();
    expect(within(screen.getByTestId('row-own')).getByText('No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.')).toBeTruthy();
    expect(within(screen.getByTestId('row-cve')).getByText('Vulnerability')).toBeTruthy();
    expect(screen.getByText('Who fixes')).toBeTruthy();
    expect(screen.getByText(/Gains do not add up/)).toBeTruthy();
  });

  it('should open the CVE, the control or the third party a row names', async () => {
    search.current = { view: 'fixes' };
    renderTab({
      'riskScenarios.listFixesForRiskScenario': fixes([
        { kind: 'misconfiguration', key: 'tp', controlId: CONTROL_ID, controlName: 'DIT · Post-Quantum Key Exchange', thirdParty: { id: THIRD_PARTY_ID, name: 'Ledgerline Analytics' }, gain: LEVER, affectedAssets: 2, olderThanHeadline: false },
        { kind: 'misconfiguration', key: 'own', controlId: CONTROL_ID, controlName: 'DIT · Post-Quantum Key Exchange', thirdParty: null, gain: LEVER, affectedAssets: 4, olderThanHeadline: false },
        { kind: 'vulnerability', key: 'cve', cveId: 'CVE-2023-4966', cveTitle: null, gain: { state: 'not-priced' }, affectedAssets: 3 },
      ], true),
    });

    fireEvent.click(await screen.findByTestId('row-tp'));
    fireEvent.click(screen.getByTestId('row-own'));
    fireEvent.click(screen.getByTestId('row-cve'));

    expect(navigate.mock.calls.map(([options]) => options.params)).toEqual([
      { thirdPartyId: THIRD_PARTY_ID },
      { controlId: CONTROL_ID },
      { cveId: 'CVE-2023-4966' },
    ]);
  });

  it('should leave the who fixes column out of a scenario with no fix but its CVEs', async () => {
    search.current = { view: 'fixes' };
    renderTab({
      'riskScenarios.listFixesForRiskScenario': fixes([
        { kind: 'vulnerability', key: 'cve', cveId: 'CVE-2023-4966', cveTitle: null, gain: { state: 'not-computed' }, affectedAssets: 3 },
      ], false),
    });

    await screen.findByTestId('row-cve');
    expect(screen.queryByText('Who fixes')).toBeNull();
  });
});
