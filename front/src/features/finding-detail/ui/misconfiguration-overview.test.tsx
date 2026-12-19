/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import type { ObservationSource } from '@app/module/client';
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
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationDetail: null,
  checkName: 'hybrid key exchange',
  evaluatedAt: new Date('2026-12-06T10:00:00Z'),
  createdAt: new Date('2026-11-27T10:00:00Z'),
  tags: ['crown-jewels'],
  sourceScenarioId: null,
  assetName: 'Legacy Partner Portal',
  assetDerivedName: null,
  assetCategoryId: 'web_application',
  currentState: 'applicable',
  history: [{ id: 'h1', state: 'applicable', stateChangedAt: new Date('2026-11-27T10:00:00Z'), origin: 'connector', reason: null, testedAt: null }],
  sources: [{
    source: 'openaev',
    connectorId: 'connector-1',
    sourceFindingId: 'oaev-portal:tls-pqc:no_hybrid_key_exchange:443',
    link: 'https://openaev.example/oaev-tenant/admin/simulations/simulation-1/injects/inject-1',
    reason: 'portal.example:443: key exchange negotiated X25519 only, X25519MLKEM768 not offered',
    firstSeenAt: new Date('2026-11-15T16:40:00Z'),
    lastSeenAt: new Date('2026-12-06T02:14:00Z'),
    evaluatedAt: new Date('2026-12-06T02:14:00Z'),
  }],
  observationSources: ['openaev'],
  descriptions: [] as Array<{ source: ObservationSource, subSource: string | null, description: string }>,
  userName: null,
};

const LAYER_TARGET = {
  origins: [{ kind: 'rule', ruleId: '00000000-0000-0000-0000-0000000000f1', ruleName: 'No hybrid key exchange', ruleMode: 'add', source: null }],
  capability: { id: LAYER_ID, externalId: 'DIT-PQC', name: 'Post-quantum key exchange' },
  control: { id: CONTROL_ID, externalId: 'DIT', name: 'Data in Transit Encryption' },
  measured: true,
  families: ['web_application', 'host'],
};

const OBSERVED = {
  findingKind: 'compliance_check',
  attackCell: null,
  observations: [{
    id: 'o1',
    source: 'openaev',
    cweIds: ['CWE-326'],
    techniques: [{ techniqueExternalId: 'T1040', role: 'exploitation' }, { techniqueExternalId: 'T1190', role: 'discovery' }],
    standards: [],
    checks: [{ controlId: CONTROL_ID, controlExternalId: 'DIT', controlName: 'Data in Transit Encryption', reach: 0.5 }],
  }, {
    id: 'o2',
    source: 'xtm_one',
    cweIds: ['CWE-326'],
    techniques: [],
    standards: [],
    checks: [{ controlId: CONTROL_ID, controlExternalId: 'DIT', controlName: 'Data in Transit Encryption', reach: 0.5 }],
  }],
};

const renderOverview = (answers: Record<string, unknown>) => renderWithTrpc(
  <MisconfigurationOverview evidenceId={EVIDENCE_ID} tenantId="tenant-1" checkRef={{ checkName: 'hybrid key exchange' }} />,
  {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'supportingAssets.listEvidenceObservations': OBSERVED,
      'findingScore.getUniqueMisconfigurationFinding': { name: 'Hybrid key exchange' },
      ...answers,
    },
  },
);

const POSTED_FINDING = {
  ...FINDING,
  misconfigurationCheck: 'reported-weakness',
  misconfigurationKind: 'reported_weakness',
  checkName: null,
  misconfigurationDetail: 'SMB-SIGNING-OFF',
};

const renderPosted = () => renderWithTrpc(
  <MisconfigurationOverview evidenceId={EVIDENCE_ID} tenantId="tenant-1" checkRef={{ check: 'reported-weakness', kind: 'reported_weakness', detail: 'SMB-SIGNING-OFF' }} />,
  {
    answers: {
      'supportingAssets.getEvidenceDetail': POSTED_FINDING,
      'supportingAssets.listEvidenceObservations': { ...OBSERVED, findingKind: 'misconfiguration' },
    },
  },
);

const renderControls = (answers: Record<string, unknown>) => renderWithTrpc(
  <MisconfigurationControlsCard evidenceId={EVIDENCE_ID} tenantId="tenant-1" checkRef={{ checkName: 'hybrid key exchange' }} />,
  { answers: { 'supportingAssets.getEvidenceDetail': FINDING, ...answers } },
);

describe('MisconfigurationOverview', () => {
  it('should say what the check is, linking its unique finding, with the weaknesses, techniques and controls its observations name', async () => {
    renderOverview({});

    expect(await screen.findByText('What it is')).toBeTruthy();
    expect(screen.getByText('Hybrid key exchange').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/overview');
    expect(screen.getAllByText('CWE-326')).toHaveLength(1);
    expect(screen.getByText('T1040')).toBeTruthy();
    expect(screen.queryByText('T1190')).toBeNull();
    expect(screen.getAllByText('DIT Data in Transit Encryption')).toHaveLength(1);
    expect(screen.getByText('reach 50%')).toBeTruthy();
  });

  it('should give the first description a source sent, the others staying with their own lines', async () => {
    renderOverview({
      'supportingAssets.getEvidenceDetail': {
        ...FINDING,
        descriptions: [
          { source: 'openaev', subSource: null, description: 'The server offers no hybrid key exchange.' },
          { source: 'xtm_one', subSource: 'wiz', description: 'The load balancer accepts weak ciphers.' },
        ],
      },
    });

    expect(await screen.findByText('The server offers no hybrid key exchange.')).toBeTruthy();
    expect(screen.queryByText('The load balancer accepts weak ciphers.')).toBeNull();
  });

  it('should show no description when no source sent one', async () => {
    renderOverview({});

    await screen.findByText('What it is');
    expect(screen.queryByText('Description')).toBeNull();
  });

  it('should word a check\'s dates as tests and show the asset and its tags', async () => {
    renderOverview({});

    expect(await screen.findByText('On this asset')).toBeTruthy();
    expect(screen.getByText('First tested')).toBeTruthy();
    expect(screen.getByText('Last test')).toBeTruthy();
    expect(screen.getByText('Legacy Partner Portal')).toBeTruthy();
    expect(screen.getByText('crown-jewels')).toBeTruthy();
  });

  it('should drop the source rows, and word a posted weakness as seen, not tested', async () => {
    renderPosted();

    expect(await screen.findByText('SMB-SIGNING-OFF')).toBeTruthy();
    expect(screen.getAllByText('Reported weakness').length).toBeGreaterThan(0);
    expect(screen.getByText('First seen')).toBeTruthy();
    expect(screen.getByText('Last seen')).toBeTruthy();
    expect(screen.queryByText('Reported by')).toBeNull();
    expect(screen.queryByText('Source')).toBeNull();
    expect(screen.queryByText('Tested on')).toBeNull();
  });
});

const CONTROL_TARGET = {
  origins: [{ kind: 'source', ruleId: null, ruleName: null, ruleMode: null, source: 'manual' }], capability: { id: CONTROL_ID, externalId: 'DIT', name: 'Data in Transit Encryption' }, control: null, measured: false, families: ['web_application', 'host'],
};

const protectingControl = ({ capabilityId }: { capabilityId: string }) =>
  ({ capabilityId, externalId: capabilityId === CONTROL_ID ? 'DIT' : 'DIT-PQC' });

const cellOf = (row: HTMLElement, column: string): HTMLElement => {
  const cell = row.querySelector<HTMLElement>(`[data-column="${column}"]`);
  if (cell === null) {
    throw new Error(`no ${column} cell`);
  }
  return cell;
};

describe('MisconfigurationControlsCard', () => {
  it('should give each control or layer a row with its id, name, control, origin and what it does on the asset, the measured one first', async () => {
    const { calls } = renderControls({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET, CONTROL_TARGET],
      'crqIndicators.getAssetControlVerdict': 'failed',
    });

    expect(await screen.findByText('Fails the layer')).toBeTruthy();
    const [layer, control] = screen.getAllByTestId('row');
    expect(cellOf(layer, 'externalId').textContent).toBe('DIT-PQC');
    expect(cellOf(layer, 'name').textContent).toBe('Post-quantum key exchange');
    expect(cellOf(layer, 'layerOf').textContent).toBe('DIT');
    expect(cellOf(layer, 'origin').textContent).toBe('No hybrid key exchange');
    expect(cellOf(control, 'externalId').textContent).toBe('DIT');
    expect(cellOf(control, 'layerOf').textContent).toBe('-');
    expect(cellOf(control, 'origin').textContent).toBe('Added by hand');
    expect(within(control).getByText('Lowers its tested efficacy')).toBeTruthy();
    expect(screen.queryByText('Also counts against')).toBeNull();
    expect(calls).toContainEqual(expect.objectContaining({
      path: 'crqIndicators.getAssetControlVerdict',
      input: { supportingAssetId: FINDING.supportingAssetId, capabilityExternalId: 'DIT-PQC' },
    }));
    expect(screen.getByText('See the mapping rules').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/settings/engine/measurement-rules');
  });

  it('should open the control\'s drawer on the finding\'s asset from a layer\'s row', async () => {
    const { calls } = renderControls({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'supportingAssets.getProtectingControl': protectingControl,
    });

    fireEvent.click(await screen.findByTestId('row'));

    expect((await screen.findByTestId('drawer')).textContent).toBe('DIT');
    expect(calls).toContainEqual(expect.objectContaining({
      path: 'supportingAssets.getProtectingControl',
      input: { supportingAssetId: FINDING.supportingAssetId, capabilityId: CONTROL_ID, organizationId: null },
    }));
  });

  it('should read no control before a row is clicked', async () => {
    const { calls } = renderControls({ 'measurementRules.getMisconfigurationTargets': [CONTROL_TARGET] });

    expect(await screen.findByTestId('row')).toBeTruthy();
    expect(calls.map((call) => call.path)).not.toContain('supportingAssets.getProtectingControl');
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

  it('should say the finding does not count against a control that does not protect its asset\'s family', async () => {
    renderControls({ 'measurementRules.getMisconfigurationTargets': [{ ...CONTROL_TARGET, families: ['identity'] }] });

    expect(await screen.findByText('Does not count')).toBeTruthy();
    expect(screen.queryByText('Lowers its tested efficacy')).toBeNull();
  });

  it('should say nothing counts when no rule attaches the check, and point to the rules', async () => {
    renderControls({ 'measurementRules.getMisconfigurationTargets': [] });

    expect(await screen.findByText(/^Nothing: no measurement rule counts this check/)).toBeTruthy();
    expect(screen.queryAllByTestId('row')).toHaveLength(0);
    expect(screen.getByText('See the mapping rules').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/settings/engine/measurement-rules');
  });
});
