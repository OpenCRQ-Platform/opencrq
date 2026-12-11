/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { MisconfigurationControlsCard, MisconfigurationOverview } from './misconfiguration-overview';

interface Column<T> { id: string, cell: (context: { row: { original: T } }) => ReactNode }

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: <T extends { id: string }>({ data, columns, storageKey, onClickRow }: {
    data: Array<T>,
    columns: Array<Column<T>>,
    storageKey: string,
    onClickRow?: (row: { original: T }) => void,
  }) => (storageKey === 'finding-misconfiguration-targets'
    ? (
      <div data-testid={storageKey}>
        {data.map((row) => (
          <div key={row.id} data-testid="row" onClick={() => onClickRow?.({ original: row })}>
            {columns.map((column) => <div key={column.id} data-column={column.id}>{column.cell({ row: { original: row } })}</div>)}
          </div>
        ))}
      </div>
    )
    : null),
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
    Link: ({ to, params, children }: { to: string, params?: Record<string, string>, children: ReactNode }) => (
      <a data-to={to} data-params={JSON.stringify(params ?? {})}>{children}</a>
    ),
  };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const EVIDENCE_ID = '00000000-0000-0000-0000-0000000000e1';
const LAYER_ID = '00000000-0000-0000-0000-0000000000c2';
const CONTROL_ID = '00000000-0000-0000-0000-0000000000c1';

const FINDING = {
  id: EVIDENCE_ID,
  supportingAssetId: '00000000-0000-0000-0000-0000000000a1',
  cveId: null,
  misconfigurationCheck: 'tls-pqc',
  misconfigurationKind: 'no_hybrid_key_exchange',
  misconfigurationPort: 443,
  evaluatedAt: new Date('2026-12-06T10:00:00Z'),
  sourceScenarioId: null,
  sourceSimulationId: 'simulation-1',
  sourceInjectId: 'inject-1',
  assetName: 'Legacy Partner Portal',
  assetDerivedName: null,
  assetCategoryId: 'web_application',
  currentState: 'applicable',
  history: [{ id: 'h1', state: 'applicable', stateChangedAt: new Date('2026-11-27T10:00:00Z'), origin: 'connector', reason: null, testedAt: null }],
  sources: [{
    source: 'openaev',
    connectorId: 'connector-1',
    sourceFindingId: 'oaev-portal:tls-pqc:no_hybrid_key_exchange:443',
    externalReference: 'finding-1',
    openaevTenantId: 'oaev-tenant',
    reason: 'portal.example:443: key exchange negotiated X25519 only, X25519MLKEM768 not offered',
  }],
};

const LAYER_TARGET = {
  ruleName: 'No hybrid key exchange',
  capability: { id: LAYER_ID, externalId: 'DIT-PQC', name: 'Post-quantum key exchange' },
  control: { id: CONTROL_ID, externalId: 'DIT', name: 'Data in Transit Encryption' },
  measured: true,
};

const run = (id: string, isExposed: boolean, observedAt: string) => ({ id, isExposed, observedAt: new Date(observedAt), recordedAt: new Date(observedAt), source: 'openaev' });

const FAILED_RUNS = [run('r3', true, '2026-12-06T02:14:00Z'), run('r2', true, '2026-11-29T02:11:00Z'), run('r1', false, '2026-11-15T16:40:00Z')];

const renderOverview = (answers: Record<string, unknown>) => renderWithTrpc(
  <MisconfigurationOverview evidenceId={EVIDENCE_ID} tenantId="tenant-1" check="tls-pqc" kind="no_hybrid_key_exchange" />,
  {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'supportingAssets.listEvidenceRuns': FAILED_RUNS,
      'integrations.getConnectorsStatus': { openaev: { url: 'https://openaev.example' } },
      ...answers,
    },
  },
);

const renderControls = (answers: Record<string, unknown>) => renderWithTrpc(
  <MisconfigurationControlsCard evidenceId={EVIDENCE_ID} tenantId="tenant-1" check="tls-pqc" kind="no_hybrid_key_exchange" />,
  { answers: { 'supportingAssets.getEvidenceDetail': FINDING, ...answers } },
);

describe('MisconfigurationOverview', () => {
  it('should give OpenAEV\'s sentence whole as the description of a failed check', async () => {
    renderOverview({});

    expect(await screen.findByText('portal.example:443: key exchange negotiated X25519 only, X25519MLKEM768 not offered')).toBeTruthy();
  });

  it('should leave the description out of a passed check', async () => {
    renderOverview({ 'supportingAssets.listEvidenceRuns': [run('r4', false, '2026-12-06T02:14:00Z'), ...FAILED_RUNS] });

    expect(await screen.findByText('No defect seen')).toBeTruthy();
    expect(screen.queryByText(/X25519MLKEM768 not offered/)).toBeNull();
    expect(screen.queryByText('Description')).toBeNull();
  });

  it('should hold the check, its latest test and its result in a card linking the unique finding and the test in OpenAEV', async () => {
    renderOverview({});

    expect(await screen.findByText('Defect seen')).toBeTruthy();
    const name = screen.getByText('Hybrid key exchange').closest('a');
    expect(name?.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind/overview');
    expect(screen.getByText('Tested on')).toBeTruthy();
    expect(screen.getByText('Open the test in OpenAEV').closest('a')?.getAttribute('href'))
      .toBe('https://openaev.example/oaev-tenant/admin/simulations/simulation-1/injects/inject-1/findings');
  });

  it('should read each run against the one before it, newest first', async () => {
    renderOverview({});

    expect(await screen.findByText('The defect is seen again: the finding stays applicable.')).toBeTruthy();
    expect(screen.getByText('The defect is seen: the finding becomes applicable.')).toBeTruthy();
    expect(screen.getByText('First test: no defect seen, the check passes.')).toBeTruthy();
  });

  it('should show neither a fix text nor a fix gain', async () => {
    renderOverview({});

    expect(await screen.findByText('Defect seen')).toBeTruthy();
    expect(screen.queryByText(/fix/i)).toBeNull();
  });
});

const CONTROL_TARGET = {
  ruleName: 'Legacy protocols', capability: { id: CONTROL_ID, externalId: 'DIT', name: 'Data in Transit Encryption' }, control: null, measured: false,
};

const listing = (...ids: Array<string>) => ({
  inScope: true,
  controls: ids.map((id) => ({ capabilityId: id, externalId: id === CONTROL_ID ? 'DIT' : 'DIT-PQC' })),
});

const cellOf = (row: HTMLElement, column: string): HTMLElement => {
  const cell = row.querySelector<HTMLElement>(`[data-column="${column}"]`);
  if (cell === null) {
    throw new Error(`no ${column} cell`);
  }
  return cell;
};

describe('MisconfigurationControlsCard', () => {
  it('should give each control or layer a row with its id, name, control, rule and what it does on the asset, the measured one first', async () => {
    const { calls } = renderControls({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET, CONTROL_TARGET],
      'crqIndicators.getAssetControlVerdict': 'failed',
    });

    expect(await screen.findByText('Fails the layer')).toBeTruthy();
    const [layer, control] = screen.getAllByTestId('row');
    expect(cellOf(layer, 'externalId').textContent).toBe('DIT-PQC');
    expect(cellOf(layer, 'name').textContent).toBe('Post-quantum key exchange');
    expect(cellOf(layer, 'layerOf').textContent).toBe('DIT');
    expect(cellOf(layer, 'rule').textContent).toBe('No hybrid key exchange');
    expect(cellOf(control, 'externalId').textContent).toBe('DIT');
    expect(cellOf(control, 'layerOf').textContent).toBe('-');
    expect(cellOf(control, 'rule').textContent).toBe('Legacy protocols');
    expect(within(control).getByText('Lowers its tested efficacy')).toBeTruthy();
    expect(screen.queryByText('Also counts against')).toBeNull();
    expect(calls).toContainEqual(expect.objectContaining({
      path: 'crqIndicators.getAssetControlVerdict',
      input: { supportingAssetId: FINDING.supportingAssetId, capabilityExternalId: 'DIT-PQC' },
    }));
    expect(screen.getByText('See the measurement rules').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/settings/engine/measurement-rules');
  });

  it('should open the control\'s drawer on the finding\'s asset from a layer\'s row', async () => {
    const { calls } = renderControls({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'supportingAssets.getProtectingControls': listing(CONTROL_ID, LAYER_ID),
    });

    const row = await screen.findByTestId('row');
    await vi.waitFor(() => {
      fireEvent.click(row);
      expect(screen.getByTestId('drawer').textContent).toBe('DIT');
    });
    expect(calls).toContainEqual(expect.objectContaining({
      path: 'supportingAssets.getProtectingControls',
      input: { supportingAssetId: FINDING.supportingAssetId, organizationId: null },
    }));
  });

  it('should open nothing from a row the asset lists no control for', async () => {
    const { calls } = renderControls({
      'measurementRules.getMisconfigurationTargets': [CONTROL_TARGET],
      'supportingAssets.getProtectingControls': listing(LAYER_ID),
    });

    const row = await screen.findByTestId('row');
    await vi.waitFor(() => expect(calls.map((call) => call.path)).toContain('supportingAssets.getProtectingControls'));
    fireEvent.click(row);

    expect(screen.queryByTestId('drawer')).toBeNull();
  });

  it('should say the asset passes the layer when its latest test passed', async () => {
    renderControls({ 'measurementRules.getMisconfigurationTargets': [LAYER_TARGET], 'crqIndicators.getAssetControlVerdict': 'passed' });

    expect(await screen.findByText('Passes the layer')).toBeTruthy();
  });

  it('should claim neither a pass nor a failure when no test of the layer reached the asset', async () => {
    renderControls({ 'measurementRules.getMisconfigurationTargets': [LAYER_TARGET], 'crqIndicators.getAssetControlVerdict': 'untested' });

    expect(await screen.findByText('Not tested')).toBeTruthy();
    expect(screen.queryByText(/^(Fails|Passes) the layer$/)).toBeNull();
  });

  it('should say an expired test decides nothing', async () => {
    renderControls({ 'measurementRules.getMisconfigurationTargets': [LAYER_TARGET], 'crqIndicators.getAssetControlVerdict': 'expired' });

    expect(await screen.findByText('Its latest test has expired')).toBeTruthy();
  });

  it('should keep the test\'s verdict on a measured layer for a finding set aside', async () => {
    renderControls({
      'supportingAssets.getEvidenceDetail': { ...FINDING, currentState: 'dismissed' },
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getAssetControlVerdict': 'failed',
    });

    expect(await screen.findByText('Fails the layer')).toBeTruthy();
    expect(screen.queryByText('Counts for nothing while set aside')).toBeNull();
  });

  it('should say a set-aside finding counts for nothing against a control no check measures', async () => {
    const { calls } = renderControls({
      'supportingAssets.getEvidenceDetail': { ...FINDING, currentState: 'dismissed' },
      'measurementRules.getMisconfigurationTargets': [CONTROL_TARGET],
    });

    expect(await screen.findByText('Counts for nothing while set aside')).toBeTruthy();
    expect(calls.map((call) => call.path)).not.toContain('crqIndicators.getAssetControlVerdict');
  });

  it('should say nothing counts when no rule attaches the check, and point to the rules', async () => {
    renderControls({ 'measurementRules.getMisconfigurationTargets': [] });

    expect(await screen.findByText(/^Nothing: no measurement rule counts this check/)).toBeTruthy();
    expect(screen.queryAllByTestId('row')).toHaveLength(0);
    expect(screen.getByText('See the measurement rules').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/settings/engine/measurement-rules');
  });
});
