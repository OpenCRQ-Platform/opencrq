/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FindingObservationsTable } from './finding-observations-table';

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

const layoutProps: { current: { initialPageSize?: number, searchTexts: Array<ReadonlyArray<string | null | undefined> | undefined> } | null } = { current: null };

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>(props: { data: Array<T>, columns: Array<Column<T>>, initialPageSize?: number, search?: { texts: (row: T) => ReadonlyArray<string | null | undefined> } }) => {
    layoutProps.current = { initialPageSize: props.initialPageSize, searchTexts: props.data.map((row) => props.search?.texts(row)) };
    return (
      <div>
        {props.data.map((row) => (
          <div key={row.id} data-testid="row" data-id={row.id}>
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
  ...overrides,
});

const data = (findingKind: Data['findingKind'], observations: Array<Observation>): Data => ({
  findingKind,
  observations,
});

const renderTable = (subject: Data, chip: ComponentProps<typeof FindingObservationsTable>['chip'] = 'all') => {
  const onChipChange = vi.fn();
  render(
    <I18nProvider i18n={i18n}>
      <FindingObservationsTable data={subject} isLoading={false} chip={chip} onChipChange={onChipChange} />
    </I18nProvider>,
  );
  return onChipChange;
};

const rowIds = () => screen.queryAllByTestId('row').map((row) => row.getAttribute('data-id'));
const cell = (id: string, column: string) => screen.getAllByTestId('row').find((row) => row.getAttribute('data-id') === id)!.querySelector<HTMLElement>(`[data-column="${column}"]`)!;
const linkOf = (id: string) => cell(id, 'link').querySelector('a')?.getAttribute('href') ?? null;

describe('FindingObservationsTable', () => {
  it('lists one row per observation, a check seen on two ports giving two rows, ten to a page', () => {
    renderTable(data('attack_simulation', [
      observation('port-443', { subSource: 'tls-pqc', metadata: [{ label: 'Port', value: '443', type: 'number' }], result: 'fail' }),
      observation('port-8443', { subSource: 'tls-pqc', metadata: [{ label: 'Port', value: '8443', type: 'number' }], result: 'fail' }),
    ]));

    expect(rowIds()).toEqual(['port-443', 'port-8443']);
    expect(cell('port-443', 'metadata').textContent).toBe('Port: 443');
    expect(cell('port-8443', 'metadata').textContent).toBe('Port: 8443');
    expect(cell('port-443', 'subSource').textContent).toContain('tls-pqc');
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

  it('names an XTM One observation and the tool behind it, never an unknown source', () => {
    renderTable(data('vulnerability', [observation('xtm', { origin: 'xtm_one', source: 'xtm_one', subSource: 'github', scope: 'github', metadata: [{ label: 'Path', value: 'package-lock.json', type: 'text' }] })]));

    expect(within(cell('xtm', 'source')).getByText('XTM One')).toBeTruthy();
    expect(cell('xtm', 'subSource').textContent).toContain('github');
    expect(screen.queryByText('Unknown source')).toBeNull();
  });

  it('shows a finding added by hand with the added-by-hand mark, its author in Scope, and no link', () => {
    renderTable(data('vulnerability', [observation('hand', { origin: 'manual', source: 'manual', scope: 'Alex Martin' })]));

    expect(within(cell('hand', 'source')).getByTitle('Added by hand')).toBeTruthy();
    expect(cell('hand', 'scope').textContent).toBe('Alex Martin');
    expect(cell('hand', 'link').textContent).toBe('');
  });

  it('leaves Result empty on a vulnerability, and offers no Failed or Passed chip there', () => {
    renderTable(data('vulnerability', [observation('cve', { status: 'fixed' })]));

    expect(within(cell('cve', 'result')).queryByText(/Failed|Passed/)).toBeNull();
    expect(screen.getByText('Closed 1')).toBeTruthy();
    expect(screen.queryByText(/^Failed/)).toBeNull();
  });

  it('filters on a chip, and reports a click on another', () => {
    const onChipChange = renderTable(data('attack_simulation', [
      observation('open', { result: 'fail' }),
      observation('closed', { status: 'retired', result: 'pass' }),
    ]), 'closed');

    expect(rowIds()).toEqual(['closed']);
    expect(screen.getByText('Failed 1')).toBeTruthy();
    fireEvent.click(screen.getByText('Open 1'));
    expect(onChipChange).toHaveBeenCalledWith('open');
  });

  it('searches on Metadata, Scope, Campaign, Tags, Techniques and Standards', () => {
    renderTable(data('misconfiguration', [observation('url', { metadata: [{ label: 'Page', value: 'https://partners.example.com/backup/', type: 'url' }], scope: 'Partner portal sweep', campaign: 'Weekly sweep', standards: [{ name: 'CIS', id: '9.1.1', version: '1.0.0' }] })]));

    expect(layoutProps.current?.searchTexts).toEqual([['Page: https://partners.example.com/backup/', 'Partner portal sweep', 'Weekly sweep', null, null, 'CIS 9.1.1 1.0.0']]);
  });

  it('lists the campaign a test was played in as text', () => {
    renderTable(data('attack_simulation', [observation('test', { campaign: 'Credential theft' })]));

    expect(cell('test', 'campaign').textContent).toBe('Credential theft');
  });

  it('lists the tags and the techniques with their role as text', () => {
    renderTable(data('vulnerability', [observation('cve', {
      tags: ['dmz', 'pci'],
      techniques: [{ techniqueExternalId: 'T1059', role: 'primary_impact' }, { techniqueExternalId: 'T1190', role: 'exploitation' }],
    })]));

    expect(screen.getByText('dmz, pci')).toBeTruthy();
    expect(screen.getByText('T1059 (primary impact), T1190 (exploitation)')).toBeTruthy();
  });

  it('lists the standards a compliance check covers, with their version when they have one', () => {
    renderTable(data('compliance_check', [observation('check', {
      standards: [{ name: 'CIS', id: '9.1.1', version: '1.0.0' }, { name: 'NIST', id: 'SC-8', version: null }],
    })]));

    expect(screen.getByText('CIS 9.1.1 1.0.0, NIST SC-8')).toBeTruthy();
  });

  it('reads an expectation never tested since the validity as first seen, in place of its date', () => {
    renderTable(data('attack_simulation', [observation('stale', {
      result: 'pass',
      evaluatedAt: null,
      staleTest: { since: '2026-10-13T00:00:00Z', days: 61, afterDays: 35, counts: true },
    })]));

    expect(cell('stale', 'lastSeen').textContent).toContain('First seen 61 days ago');
  });

  it('reads an expectation last tested before the validity as last tested N days ago', () => {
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
    ]));

    expect(linkOf('none')).toBeNull();
    expect(linkOf('script')).toBeNull();
  });
});
