/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FindingObserversCard } from './finding-observers-card';

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>(props: { data: Array<T>, columns: Array<Column<T>>, onClickRow?: (row: { original: T }) => void }) => (
    <div>
      {props.data.map((row) => (
        <div key={row.id} data-testid="row" data-id={row.id} onClick={() => props.onClickRow?.({ original: row })}>
          {props.columns.map((column) => <div key={column.id} data-column={column.id}>{column.cell({ row: { original: row } })}</div>)}
        </div>
      ))}
    </div>
  ),
}));

vi.mock('./observation-drawer', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  ObservationDrawer: ({ observation }: { observation: { id: string } }) => <div data-testid="drawer" data-id={observation.id} />,
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ to, children }: { to: string, children: ReactNode }) => <a data-to={to}>{children}</a>,
  };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

type Data = NonNullable<ComponentProps<typeof FindingObserversCard>['data']>;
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

const data = (findingKind: Data['findingKind'], observations: Array<Observation>): Data => ({ findingKind, attackCell: null, observations });

const renderCard = (subject: Data | undefined, openObservationId?: string, handEntryPerson: string | null = null) => {
  const onOpenObservation = vi.fn();
  render(
    <I18nProvider i18n={i18n}>
      <FindingObserversCard
        tenantId="tenant-1"
        evidenceId="evidence-1"
        data={subject}
        handEntryPerson={handEntryPerson}
        openObservationId={openObservationId}
        onOpenObservation={onOpenObservation}
        findingTitle="A finding"
      />
    </I18nProvider>,
  );
  return { onOpenObservation };
};

const rowIds = () => screen.queryAllByTestId('row').map((row) => row.getAttribute('data-id'));
const columnsOf = (id: string) => [...screen.getAllByTestId('row').find((row) => row.getAttribute('data-id') === id)!.querySelectorAll('[data-column]')].map((cell) => cell.getAttribute('data-column'));
const cell = (id: string, column: string) => screen.getAllByTestId('row').find((row) => row.getAttribute('data-id') === id)!.querySelector<HTMLElement>(`[data-column="${column}"]`)!;

describe('FindingObserversCard', () => {
  it('should word a defect\'s line by what its source says, with the severity it reported and the fix it names', () => {
    renderCard(data('vulnerability', [observation('o1', { reportedSeverity: 'Critical', fixedVersion: '2.4.1' })]));

    expect(columnsOf('o1')).toEqual(['source', 'says', 'status', 'lastSeen', 'link', 'details']);
    expect(cell('o1', 'says').textContent).toContain('fixed in 2.4.1');
  });

  it('should word an attack\'s line by its campaign and result, and a check\'s with its metadata too', () => {
    renderCard(data('attack_simulation', [observation('o1', { campaign: 'Weekly sweep', result: 'fail' })]));
    expect(columnsOf('o1')).toEqual(['source', 'campaign', 'result', 'status', 'lastSeen', 'link', 'details']);
    expect(cell('o1', 'campaign').textContent).toBe('Weekly sweep');
    cleanup();

    renderCard(data('compliance_check', [observation('o2', { campaign: 'Quarterly audit', result: 'pass' })]));
    expect(columnsOf('o2')).toEqual(['source', 'campaign', 'metadata', 'result', 'status', 'lastSeen', 'link', 'details']);
  });

  it('should keep a hand entry as a line named by its person', () => {
    renderCard(data('vulnerability', [observation('hand', { source: 'manual', origin: 'manual' })]), undefined, 'Ada Lovelace');

    expect(cell('hand', 'says').textContent).toBe('Ada Lovelace');
  });

  it('should grey the closed observations after the open ones', () => {
    renderCard(data('vulnerability', [
      observation('closed', { status: 'fixed', lastReceivedAt: '2026-12-12T00:00:00Z' }),
      observation('open', { lastReceivedAt: '2026-12-01T00:00:00Z' }),
    ]));

    expect(rowIds()).toEqual(['open', 'closed']);
  });

  it('should list five lines and send the rest to the Observations tab, saying how many of them are closed', () => {
    const open = ['a', 'b', 'c', 'd', 'e'].map((id) => observation(id));
    renderCard(data('vulnerability', [...open, observation('f', { status: 'fixed' }), observation('g', { status: 'fixed' })]));

    expect(rowIds()).toHaveLength(5);
    const link = screen.getByText('See the 2 other observations, 2 closed');
    expect(link.closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/$evidenceId/observations');
  });

  it('should show no link while every observation fits', () => {
    renderCard(data('vulnerability', [observation('a'), observation('b')]));

    expect(screen.queryByText(/other observation/)).toBeNull();
  });

  it('should open the drawer of a line from its row and from its Details button', () => {
    const { onOpenObservation } = renderCard(data('vulnerability', [observation('a')]));

    fireEvent.click(screen.getByText('Details'));
    expect(onOpenObservation).toHaveBeenCalledWith('a');
  });

  it('should render the drawer of the observation the address names', () => {
    renderCard(data('vulnerability', [observation('a'), observation('b')]), 'b');

    expect(screen.getByTestId('drawer').dataset.id).toBe('b');
  });
});
