/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FindingObservationsTable } from './finding-observations-table';

interface Column<T> { id: string, header: unknown, cell: (context: { row: { original: T } }) => ReactNode }

const layoutProps: { current: { initialPageSize?: number, columns: Array<string>, headers: Array<unknown>, searchTexts: Array<ReadonlyArray<string | null | undefined> | undefined> } | null } = { current: null };

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>(props: { data: Array<T>, columns: Array<Column<T>>, initialPageSize?: number, search?: { texts: (row: T) => ReadonlyArray<string | null | undefined> }, onClickRow?: (row: { original: T }) => void }) => {
    layoutProps.current = {
      initialPageSize: props.initialPageSize,
      columns: props.columns.map((column) => column.id),
      headers: props.columns.map((column) => column.header),
      searchTexts: props.data.map((row) => props.search?.texts(row)),
    };
    return (
      <div>
        {props.data.map((row) => (
          <div key={row.id} data-testid="row" data-id={row.id} onClick={() => props.onClickRow?.({ original: row })}>
            {props.columns.map((column) => <div key={column.id} data-column={column.id}>{column.cell({ row: { original: row } })}</div>)}
          </div>
        ))}
      </div>
    );
  },
}));

vi.mock('./observation-drawer', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  ObservationDrawer: ({ observation }: { observation: { id: string } }) => <div data-testid="drawer" data-id={observation.id} />,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  layoutProps.current = null;
});

type Data = NonNullable<ComponentProps<typeof FindingObservationsTable>['data']>;
type Observation = Data['observations'][number];

const observation = (id: string, overrides: Partial<Observation> = {}): Observation => ({
  id,
  origin: 'connector',
  source: 'openaev',
  subSource: null,
  scope: null,
  metadata: [],
  status: 'open',
  result: null,
  observedAt: '2026-12-10T00:00:00Z',
  evaluatedAt: '2026-12-10T00:00:00Z',
  staleTest: null,
  sourceFindingId: null,
  link: null,
  campaign: null,
  tags: [],
  techniques: [],
  standards: [],
  firstReceivedAt: '2026-12-01T00:00:00Z',
  lastReceivedAt: '2026-12-11T00:00:00Z',
  evidence: null,
  description: null,
  reportedSeverity: null,
  severityLevel: null,
  cvssScore: null,
  remediation: null,
  cweIds: [],
  installedVersion: null,
  fixedVersion: null,
  fixAvailable: null,
  software: [],
  checks: [],
  ...overrides,
});

const data = (findingKind: Data['findingKind'], observations: Array<Observation>): Data => ({
  findingKind,
  attackCell: null,
  observations,
});

const renderTable = (subject: Data, chip: ComponentProps<typeof FindingObservationsTable>['chip'] = 'all', openObservationId?: string) => {
  const onChipChange = vi.fn();
  const onOpenObservation = vi.fn();
  render(
    <I18nProvider i18n={i18n}>
      <FindingObservationsTable
        data={subject}
        isLoading={false}
        chip={chip}
        onChipChange={onChipChange}
        openObservationId={openObservationId}
        onOpenObservation={onOpenObservation}
        findingTitle="Application gateway accepts TLS 1.0 and 1.1 on acme-edge-appgw"
      />
    </I18nProvider>,
  );
  return { onChipChange, onOpenObservation };
};

const rowIds = () => screen.queryAllByTestId('row').map((row) => row.getAttribute('data-id'));
const cell = (id: string, column: string) => screen.getAllByTestId('row').find((row) => row.getAttribute('data-id') === id)!.querySelector<HTMLElement>(`[data-column="${column}"]`)!;
const linkOf = (id: string) => cell(id, 'link').querySelector('a')?.getAttribute('href') ?? null;

describe('FindingObservationsTable', () => {
  it('lists one row per observation, a check played in two campaigns giving two rows, ten to a page', () => {
    renderTable(data('compliance_check', [
      observation('weekly', { subSource: 'tls-pqc', campaign: 'Weekly sweep', result: 'fail' }),
      observation('quarterly', { subSource: 'tls-pqc', campaign: 'Quarterly audit', result: 'fail' }),
    ]));

    expect(rowIds()).toEqual(['weekly', 'quarterly']);
    expect(cell('weekly', 'campaign').textContent).toBe('Weekly sweep');
    expect(cell('quarterly', 'campaign').textContent).toBe('Quarterly audit');
    expect(cell('weekly', 'subSource').textContent).toContain('tls-pqc');
    expect(layoutProps.current?.initialPageSize).toBe(10);
  });

  it('opens on the open first, then the failed, then the newest', () => {
    renderTable(data('attack_simulation', [
      observation('retired', { status: 'retired', result: 'fail', observedAt: '2026-12-12T00:00:00Z' }),
      observation('passed', { result: 'pass', observedAt: '2026-12-11T00:00:00Z' }),
      observation('failed-old', { result: 'fail', observedAt: '2026-11-01T00:00:00Z' }),
      observation('failed-new', { result: 'fail', observedAt: '2026-12-09T00:00:00Z' }),
    ]));

    expect(rowIds()).toEqual(['failed-new', 'failed-old', 'passed', 'retired']);
  });

  it('names an XTM One observation, the tool behind it and the severity it reported, never an unknown source', () => {
    renderTable(data('misconfiguration', [observation('xtm', { origin: 'xtm_one', source: 'xtm_one', subSource: 'wiz', scope: 'wiz', reportedSeverity: 'HIGH', severityLevel: 'high' })]));

    expect(within(cell('xtm', 'source')).getByText('XTM One')).toBeTruthy();
    expect(cell('xtm', 'subSource').textContent).toContain('wiz');
    expect(cell('xtm', 'reportedSeverity').textContent).toBe('High');
    expect(screen.queryByText('Unknown source')).toBeNull();
  });

  it('hides the columns no observation of the finding fills, and never shows Where or Scope', () => {
    renderTable(data('misconfiguration', [observation('xtm', { origin: 'xtm_one', source: 'xtm_one', subSource: 'wiz', scope: 'wiz', reportedSeverity: 'HIGH', severityLevel: 'high' })]));

    expect(layoutProps.current?.columns).toEqual(['source', 'subSource', 'reportedSeverity', 'status', 'lastSeen']);
  });

  it('shows a test campaign and result, and no reported severity', () => {
    renderTable(data('attack_simulation', [observation('test', { campaign: 'Credential theft: Mimikatz', result: 'fail', link: 'https://openaev.example.com/result' })]));

    expect(layoutProps.current?.columns).toEqual(['source', 'campaign', 'result', 'status', 'lastSeen', 'link']);
    expect(layoutProps.current?.headers.at(4)).toBe('Last test');
  });

  it('reads the date of a reported defect as the last time OpenCRQ received it', () => {
    renderTable(data('vulnerability', [observation('cve', { observedAt: '2026-11-01T00:00:00Z', lastReceivedAt: '2026-12-12T00:00:00Z' })]));

    expect(layoutProps.current?.headers.at(-1)).toBe('Last received');
    expect(cell('cve', 'lastSeen').textContent).toContain('2026');
    expect(cell('cve', 'lastSeen').textContent).toContain('12');
  });

  it('shows a finding added by hand with the added-by-hand mark, and no link', () => {
    renderTable(data('vulnerability', [observation('hand', { origin: 'manual', source: 'manual', scope: 'Alex Martin' })]));

    expect(within(cell('hand', 'source')).getByTitle('Added by hand')).toBeTruthy();
    expect(layoutProps.current?.columns).not.toContain('link');
  });

  it('offers no Failed or Passed chip on a vulnerability', () => {
    renderTable(data('vulnerability', [observation('cve', { status: 'fixed' })]));

    expect(layoutProps.current?.columns).not.toContain('result');
    expect(screen.getByText('Closed 1')).toBeTruthy();
    expect(screen.queryByText(/^Failed/)).toBeNull();
  });

  it('filters on a chip, and reports a click on another', () => {
    const { onChipChange } = renderTable(data('attack_simulation', [
      observation('open', { result: 'fail' }),
      observation('closed', { status: 'retired', result: 'pass' }),
    ]), 'closed');

    expect(rowIds()).toEqual(['closed']);
    expect(screen.getByText('Failed 1')).toBeTruthy();
    fireEvent.click(screen.getByText('Open 1'));
    expect(onChipChange).toHaveBeenCalledWith('open');
  });

  it('searches on Campaign, Reported severity, Metadata, Tags, Techniques and Standards', () => {
    renderTable(data('misconfiguration', [observation('url', {
      metadata: [{ label: 'Page', value: 'https://partners.example.com/backup/', type: 'url' }],
      campaign: 'Weekly sweep',
      reportedSeverity: 'critical',
      tags: ['dmz', 'pci'],
      techniques: [{ techniqueExternalId: 'T1190', role: 'exploitation' }],
      standards: [{ name: 'CIS', id: '9.1.1', version: '1.0.0' }],
    })]));

    expect(layoutProps.current?.searchTexts).toEqual([['Weekly sweep', 'critical', 'Page: https://partners.example.com/backup/', 'dmz, pci', 'T1190 (exploitation)', 'CIS 9.1.1 1.0.0']]);
  });

  it('reads an attack never tested since the validity as first seen, in place of its date', () => {
    renderTable(data('attack_simulation', [observation('stale', {
      result: 'pass',
      evaluatedAt: null,
      staleTest: { since: '2026-10-13T00:00:00Z', days: 61, afterDays: 35, counts: true },
    })]));

    expect(cell('stale', 'lastSeen').textContent).toContain('First seen 61 days ago');
  });

  it('reads an attack last tested before the validity as last tested N days ago', () => {
    renderTable(data('attack_simulation', [observation('stale', {
      result: 'pass',
      evaluatedAt: '2026-10-13T00:00:00Z',
      staleTest: { since: '2026-10-13T00:00:00Z', days: 61, afterDays: 35, counts: true },
    })]));

    expect(cell('stale', 'lastSeen').textContent).toContain('Last tested 61 days ago');
  });

  it('opens each observation at the link its source sent', () => {
    renderTable(data('attack_simulation', [
      observation('first', { link: 'https://openaev.example.com/aev/admin/simulations/run-1/injects/inject-1/findings' }),
      observation('second', { source: 'microsoft_graph', link: 'https://security.microsoft.com/vulnerabilities?cveId=CVE-2026-0001&deviceId=device-1' }),
    ]));

    expect(linkOf('first')).toBe('https://openaev.example.com/aev/admin/simulations/run-1/injects/inject-1/findings');
    expect(linkOf('second')).toBe('https://security.microsoft.com/vulnerabilities?cveId=CVE-2026-0001&deviceId=device-1');
  });

  it('shows no link for an observation whose source sent none or text that is not a web address', () => {
    renderTable(data('vulnerability', [
      observation('none'),
      observation('script', { link: 'javascript:alert(1)' }),
      observation('web', { link: 'https://example.com/finding' }),
    ]));

    expect(linkOf('none')).toBeNull();
    expect(linkOf('script')).toBeNull();
    expect(linkOf('web')).toBe('https://example.com/finding');
  });

  it('reports a click on a row as the observation to open', () => {
    const { onOpenObservation } = renderTable(data('vulnerability', [observation('cve')]));

    fireEvent.click(screen.getByTestId('row'));

    expect(onOpenObservation).toHaveBeenCalledWith('cve');
  });

  it('opens the drawer of the observation the address names, and none for one the finding does not hold', () => {
    renderTable(data('vulnerability', [observation('cve')]), 'all', 'cve');
    expect(screen.getByTestId('drawer').getAttribute('data-id')).toBe('cve');
    cleanup();

    renderTable(data('vulnerability', [observation('cve')]), 'all', 'another');
    expect(screen.queryByTestId('drawer')).toBeNull();
  });
});
