/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DeclaredControl } from '../finding-controls-utils';
import { NEVER, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { FindingControlsCard } from './finding-controls-card';

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>({ data, columns, storageKey, onClickRow }: {
    data: Array<T>,
    columns: Array<Column<T>>,
    storageKey: string,
    onClickRow?: (row: { original: T }) => void,
  }) => (
    <div data-testid={storageKey}>
      {data.map((row) => (
        <div key={row.id} data-testid="row" onClick={() => onClickRow?.({ original: row })}>
          {columns.map((column) => <div key={column.id} data-column={column.id}>{column.cell({ row: { original: row } })}</div>)}
        </div>
      ))}
    </div>
  ),
}));

vi.mock('../../supporting-assets/components/protecting-control-drawer', () => ({
  ProtectingControlDrawer: ({ control }: { control: { externalId: string } | null }) =>
    (control === null ? null : <div data-testid="drawer">{control.externalId}</div>),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    useParams: () => ({}),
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

const ASSET_ID = '00000000-0000-0000-0000-0000000000a1';

const control = (externalId: string, overrides: Partial<DeclaredControl> = {}): DeclaredControl => ({
  capabilityId: `id-${externalId}`,
  externalId,
  name: `${externalId} control`,
  strengthRung: 'L2',
  coverageBucket: 'L2',
  protectsAssetFamily: true,
  scoredHere: true,
  standsOn: [{ mitreTechniqueId: 't1190', functions: ['prevent'] }],
  knockedDownHere: false,
  ...overrides,
});

const test = (externalId: string, name: string) => ({
  mitreTechniqueId: externalId.toLowerCase(),
  externalId,
  name,
  here: { prevention: null, detection: null, lastRunAt: null },
  fleet: { prevention: null, detection: null, lastRunAt: null, assetCount: 0 },
});

const MITIGATIONS = [
  control('NDR', { strengthRung: 'L1', scoredHere: false }),
  control('NGFW', {
    strengthRung: 'L3',
    standsOn: [{ mitreTechniqueId: 't1190', functions: ['prevent'] }, { mitreTechniqueId: 't1210', functions: ['detect'] }],
  }),
  control('EDR', { knockedDownHere: true }),
  control('WAF', { strengthRung: 'L3', protectsAssetFamily: false }),
];

const renderCard = (answers: Record<string, unknown> = {}) => renderWithTrpc(
  <FindingControlsCard
    mitigations={MITIGATIONS}
    techniqueTests={[test('T1190', 'Exploit Public-Facing Application'), test('T1133', 'External Remote Services')]}
    uncoveredTechniqueExternalIds={['T1133']}
    categoryId="host"
    tenantId="tenant-1"
    supportingAssetId={ASSET_ID}
  />,
  { answers },
);

const cellOf = (row: HTMLElement, column: string): HTMLElement => {
  const cell = row.querySelector<HTMLElement>(`[data-column="${column}"]`);
  if (cell === null) {
    throw new Error(`no ${column} cell`);
  }
  return cell;
};

describe('FindingControlsCard', () => {
  it('should list the controls protecting the asset family, strongest first, with what each does in the score', () => {
    renderCard();

    const rows = within(screen.getByTestId('finding-controls')).getAllByTestId('row');
    expect(rows.map((row) => cellOf(row, 'externalId').textContent)).toEqual(['NGFW', 'EDR', 'NDR']);
    expect(cellOf(rows[0], 'techniques').textContent).toBe('2');
    expect(cellOf(rows[0], 'score').textContent).toBe('Counted');
    expect(cellOf(rows[1], 'score').textContent).toBe('Struck down by a test');
    expect(cellOf(rows[2], 'score').textContent).toBe('Earns nothing here');
    expect(screen.queryByText('Stands on')).toBeNull();
  });

  it('should open the asset\'s drawer of the control a row names', async () => {
    const { calls } = renderCard({
      'supportingAssets.getProtectingControl': ({ capabilityId }: { capabilityId: string }) => ({ capabilityId, externalId: capabilityId.slice(3) }),
    });

    fireEvent.click(within(screen.getByTestId('finding-controls')).getAllByTestId('row')[1]);

    expect((await screen.findByTestId('drawer')).textContent).toBe('EDR');
    expect(calls).toContainEqual(expect.objectContaining({
      path: 'supportingAssets.getProtectingControl',
      input: { supportingAssetId: ASSET_ID, capabilityId: 'id-EDR', organizationId: null },
    }));
  });

  it('should open a control the asset already lists without waiting for its own read', async () => {
    const { calls } = renderCard({
      'supportingAssets.getProtectingControls': { inScope: true, controls: [{ capabilityId: 'id-NGFW', externalId: 'NGFW' }] },
      'supportingAssets.getProtectingControl': NEVER,
    });
    await vi.waitFor(() => expect(calls.map((call) => call.path)).toContain('supportingAssets.getProtectingControls'));

    await vi.waitFor(() => {
      fireEvent.click(within(screen.getByTestId('finding-controls')).getAllByTestId('row')[0]);
      expect(screen.getByTestId('drawer').textContent).toBe('NGFW');
    });
  });

  it('should list the techniques no control stands on, with where to declare one', () => {
    renderCard();

    const rows = within(screen.getByTestId('finding-uncovered-techniques')).getAllByTestId('row');
    expect(rows.map((row) => cellOf(row, 'externalId').textContent)).toEqual(['T1133']);
    expect(cellOf(rows[0], 'name').textContent).toBe('External Remote Services');
    expect(screen.getByText('Declare a control on the Host family').closest('a')?.dataset.to)
      .toBe('/$tenantId/{-$organizationId}/settings/taxonomies/supporting-asset-categories/$categoryId');
  });
});
