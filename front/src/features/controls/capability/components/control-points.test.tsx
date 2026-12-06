/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CapabilityDetail } from '../types/capability';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { ControlPoints } from './control-points';

vi.mock('../hooks/use-capability-validation', () => ({
  useOpenaevConnector: () => ({ isConfigured: true, url: 'https://openaev.example.com' }),
}));

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>({ data, columns, emptyState, storageKey, onClickRow }: {
    data: Array<T>,
    columns: Array<Column<T>>,
    emptyState?: ReactNode,
    storageKey: string,
    onClickRow?: (row: { original: T }) => void,
  }) => (
    <div data-testid={storageKey}>
      {data.length === 0 ? emptyState : data.map((row) => (
        <div key={row.id} data-testid="row" onClick={() => onClickRow?.({ original: row })}>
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

const CONTROL_ID = '00000000-0000-7000-8000-0000000000c1';
const LAYER_ID = '00000000-0000-7000-8000-0000000000c2';
const POINT_ID = '00000000-0000-7000-8000-0000000000a1';

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the tab reads the identity and the layers of the control only
const CAPABILITY = {
  id: CONTROL_ID,
  externalId: 'DIT',
  name: 'Data in Transit Encryption',
  layers: [{ id: LAYER_ID, externalId: 'DIT-PQC', name: 'Post-quantum key exchange' }],
} as unknown as CapabilityDetail;

const POINT = {
  id: POINT_ID,
  connectorId: '00000000-0000-7000-8000-0000000000b1',
  openaevTenantId: 'oa-tenant',
  openaevScenarioId: 'scenario-1',
  name: 'Weekly check',
  tags: [],
  injectorTypes: ['openaev_tls_pqc'],
  recurrence: '0 0 6 * * 1',
  recurrenceStart: null,
  recurrenceEnd: null,
  lastSimulationId: 'simulation-1',
  lastRunAt: '2026-11-30T06:00:00.000Z',
  goneAt: null,
  origin: 'rule',
  rule: { id: '00000000-0000-7000-8000-0000000000d1', name: 'Scenarios running the tls-pqc check' },
  capability: { id: LAYER_ID, externalId: 'DIT-PQC', name: 'Post-quantum key exchange' },
  lastRun: { simulationId: 'simulation-1', ranAt: '2026-11-30T06:00:00.000Z', assets: 3, passed: 1, failed: 1, skipped: 1 },
  nextRunAt: '2026-12-07T06:00:00.000Z',
};

const ONE_OFF = {
  injectId: 'inject-atomic',
  openaevTenantId: 'oa-tenant',
  checkedAt: '2026-12-04T10:00:00.000Z',
  injectGone: false,
  assets: 1,
  passed: 1,
  failed: 0,
  skipped: 0,
  onlyAsset: { openaevAssetId: 'oaev-asset-1', openaevAssetIsEndpoint: true },
};

const RULE = {
  id: '00000000-0000-7000-8000-0000000000e1',
  name: 'tls-pqc: no TLS 1.3',
  type: 'misconfiguration',
  capabilityId: CONTROL_ID,
  capabilityExternalId: 'DIT',
  enabled: true,
  isDefault: true,
  namePattern: null,
  namePatternKind: null,
  tag: null,
  injectorType: null,
  misconfigurationCheck: 'tls-pqc',
  misconfigurationKind: 'no_tls13',
  matchCount: 2,
};

const renderTab = (points: Array<unknown> = [POINT], openPointId?: string, onOpenPoint = vi.fn()) => {
  renderWithTrpc(
    <ControlPoints capability={CAPABILITY} openPointId={openPointId} onOpenPoint={onOpenPoint} />,
    {
      answers: {
        'controlCapabilities.getControlPoints': points,
        'controlCapabilities.getOneOffTests': [ONE_OFF],
        'measurementRules.listMeasurementRules': [RULE, { ...RULE, id: '00000000-0000-7000-8000-0000000000e2', name: 'Off', enabled: false }],
        'controlCapabilities.getControlPointRuns': { runs: [POINT.lastRun], lastRunAssets: [] },
      },
    },
  );
  return onOpenPoint;
};

describe('ControlPoints', () => {
  it('lists the layer\'s control point with its origin, its last result and its link to the scenario in OpenAEV', async () => {
    renderTab();

    const [row] = await within(await screen.findByTestId('control-points')).findAllByTestId('row');
    expect(within(row!).getByText('Measures Post-quantum key exchange')).toBeTruthy();
    expect(within(row!).getByText('Rule: Scenarios running the tls-pqc check')).toBeTruthy();
    expect(row!.querySelector('[data-column="assets"]')?.textContent).toBe('3');
    expect(row!.querySelector('[data-column="result"]')?.textContent).toBe('1 passed1 failed1 skipped');
    expect(within(row!).getByRole('link', { name: 'Open Weekly check in OpenAEV' }).getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant/admin/scenarios/scenario-1');
  });

  it('opens a control point by its row, a scenario and the capability it measures', async () => {
    const onOpenPoint = renderTab();

    const [row] = await within(await screen.findByTestId('control-points')).findAllByTestId('row');
    fireEvent.click(row!);
    expect(onOpenPoint).toHaveBeenCalledWith(`${POINT_ID}:${LAYER_ID}`);
  });

  it('opens the drawer of the control point the address names, its rerun going to the scenario in OpenAEV', async () => {
    renderTab([POINT], `${POINT_ID}:${LAYER_ID}`);

    expect((await screen.findByRole('link', { name: /Rerun in OpenAEV/ })).getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant/admin/scenarios/scenario-1');
  });

  it('lists the one-off tests with their atomic testing and the enabled misconfiguration rules of the control', async () => {
    renderTab();

    const [test] = await within(await screen.findByTestId('control-one-off-tests')).findAllByTestId('row');
    expect(within(test!).getByRole('link', { name: 'Open the atomic testing in OpenAEV' }).getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant/admin/atomic_testings/inject-atomic/findings');
    const rules = await within(await screen.findByTestId('control-misconfiguration-rules')).findAllByTestId('row');
    expect(rules.map((rule) => rule.querySelector('[data-column="rule"]')?.textContent)).toEqual(['tls-pqc: no TLS 1.3Default']);
  });

  it('says no OpenAEV scenario measures a control with no control point', async () => {
    renderTab([]);

    expect(await screen.findByText(/No OpenAEV scenario measures this control/)).toBeTruthy();
  });
});
