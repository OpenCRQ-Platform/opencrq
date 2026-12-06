/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { MisconfigurationOverview } from './misconfiguration-overview';

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: (): ReactNode => null,
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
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

const renderOverview = (answers: Record<string, unknown>) => renderWithTrpc(
  <MisconfigurationOverview evidenceId={EVIDENCE_ID} tenantId="tenant-1" check="tls-pqc" kind="no_hybrid_key_exchange" />,
  {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'integrations.getConnectorsStatus': { openaev: { url: 'https://openaev.example' } },
      'crqIndicators.getFixAssetGains': [],
      ...answers,
    },
  },
);

describe('MisconfigurationOverview', () => {
  it('should show what the test saw, its reading without the endpoint, and open the inject in OpenAEV', async () => {
    renderOverview({ 'measurementRules.getMisconfigurationTargets': [LAYER_TARGET] });

    expect(await screen.findByText('What the test saw')).toBeTruthy();
    expect(screen.getByText('tls-pqc')).toBeTruthy();
    expect(screen.getByText('443')).toBeTruthy();
    expect(screen.getByText('key exchange negotiated X25519 only, X25519MLKEM768 not offered')).toBeTruthy();
    expect(screen.getByText('Open the test in OpenAEV').closest('a')?.getAttribute('href'))
      .toBe('https://openaev.example/oaev-tenant/admin/simulations/simulation-1/injects/inject-1/findings');
    expect(screen.queryByText('inject-1')).toBeNull();
    expect(screen.queryByText('simulation-1')).toBeNull();
  });

  it('should name the layer with its control, the rule and what it does on the asset, and open the layer', async () => {
    const { calls } = renderOverview({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getAssetControlVerdict': 'failed',
    });

    expect(await screen.findByText('Fails the layer')).toBeTruthy();
    expect(screen.getByText('DIT-PQC Post-quantum key exchange')).toBeTruthy();
    expect(screen.getByText('DIT Data in Transit Encryption')).toBeTruthy();
    expect(screen.getByText('No hybrid key exchange')).toBeTruthy();
    expect(calls).toContainEqual(expect.objectContaining({
      path: 'crqIndicators.getAssetControlVerdict',
      input: { supportingAssetId: FINDING.supportingAssetId, capabilityExternalId: 'DIT-PQC' },
    }));
    const link = screen.getByText('See the layer').closest('a');
    expect(link?.dataset.to).toBe('/$tenantId/{-$organizationId}/controls/$controlId');
    expect(JSON.parse(link?.dataset.params ?? '{}')).toEqual({ tenantId: 'tenant-1', controlId: LAYER_ID });
  });

  it('should say the asset passes the layer when its latest test passed, with no scenario carrying it', async () => {
    renderOverview({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getAssetControlVerdict': 'passed',
      'crqIndicators.getFixAssetGains': [],
    });

    expect(await screen.findByText('Passes the layer')).toBeTruthy();
    expect(screen.queryByText('Fails the layer')).toBeNull();
  });

  it('should claim neither a pass nor a failure when no test of the layer reached the asset', async () => {
    renderOverview({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getAssetControlVerdict': 'untested',
    });

    expect(await screen.findByText('Not tested')).toBeTruthy();
    expect(screen.queryByText(/^(Fails|Passes) the layer$/)).toBeNull();
  });

  it('should say an expired test decides nothing', async () => {
    renderOverview({
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getAssetControlVerdict': 'expired',
    });

    expect(await screen.findByText('Its latest test has expired')).toBeTruthy();
  });

  it('should keep the test\'s verdict on a measured layer for a finding set aside', async () => {
    renderOverview({
      'supportingAssets.getEvidenceDetail': { ...FINDING, currentState: 'dismissed' },
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getAssetControlVerdict': 'failed',
    });

    expect(await screen.findByText('Fails the layer')).toBeTruthy();
    expect(screen.queryByText('Counts for nothing while set aside')).toBeNull();
  });

  it('should say a set-aside finding counts for nothing against a control no check measures', async () => {
    const { calls } = renderOverview({
      'supportingAssets.getEvidenceDetail': { ...FINDING, currentState: 'dismissed' },
      'measurementRules.getMisconfigurationTargets': [{
        ruleName: 'Legacy protocols', capability: { id: CONTROL_ID, externalId: 'DIT', name: 'Data in Transit Encryption' }, control: null, measured: false,
      }],
    });

    expect(await screen.findByText('Counts for nothing while set aside')).toBeTruthy();
    expect(calls.map((call) => call.path)).not.toContain('crqIndicators.getAssetControlVerdict');
  });

  it('should say a misconfiguration a control does not measure lowers its tested efficacy', async () => {
    renderOverview({
      'measurementRules.getMisconfigurationTargets': [{
        ruleName: 'Legacy protocols', capability: { id: CONTROL_ID, externalId: 'DIT', name: 'Data in Transit Encryption' }, control: null, measured: false,
      }],
    });

    expect(await screen.findByText('Lowers its tested efficacy')).toBeTruthy();
    expect(screen.queryByText('Layer')).toBeNull();
    expect(screen.getByText('See the control')).toBeTruthy();
  });

  it('should say nothing counts when no rule attaches the kind, and point to the rules', async () => {
    renderOverview({ 'measurementRules.getMisconfigurationTargets': [] });

    expect(await screen.findByText(/^Nothing: no measurement rule counts this kind of misconfiguration/)).toBeTruthy();
    expect(screen.getByText('See the measurement rules').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/settings/engine/measurement-rules');
  });

  it('should keep what fixing it is worth under the two cards', async () => {
    renderOverview({ 'measurementRules.getMisconfigurationTargets': [LAYER_TARGET] });

    expect(await screen.findByText('What fixing it is worth')).toBeTruthy();
  });
});
