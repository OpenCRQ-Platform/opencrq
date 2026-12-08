/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, screen } from '@testing-library/react';
import type { MisconfigurationKind } from '@app/module/client';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { MisconfigurationFindingDossier } from './misconfiguration-finding-dossier';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const TENANT_ID = 'tenant-1';
const EVIDENCE_ID = '00000000-0000-0000-0000-0000000000e1';
const ASSET_ID = '00000000-0000-0000-0000-0000000000a1';
const LAYER_ID = '00000000-0000-0000-0000-0000000000c2';

const FINDING = {
  id: EVIDENCE_ID,
  supportingAssetId: ASSET_ID,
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
  history: [{ id: 'h1', state: 'applicable', stateChangedAt: new Date('2026-11-27T10:00:00Z'), origin: 'connector', reason: null, testedAt: null, dismissalType: null }],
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
  control: { id: '00000000-0000-0000-0000-0000000000c1', externalId: 'DIT', name: 'Data in Transit Encryption' },
  measured: true,
};

const gainRow = (id: string, mean: number) => ({
  id,
  name: `Scenario ${id}`,
  organizationId: '00000000-0000-0000-0000-00000000000e',
  aleMean: 1_000_000,
  controlName: 'Post-quantum key exchange',
  thirdParty: null,
  lever: { state: 'amount', failingAssets: 2, mean: mean * 2, p10: null, p90: null },
  gain: { state: 'amount', failingAssets: 2, mean, p10: null, p90: null },
  computedAt: null,
  olderThanHeadline: false,
});

const renderDossier = (answers: Record<string, unknown>, kind: MisconfigurationKind = 'no_hybrid_key_exchange') => {
  const rootRoute = createRootRoute({ component: Outlet });
  const findingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/findings/$evidenceId',
    component: (): ReactNode => (
      <MisconfigurationFindingDossier evidenceId={EVIDENCE_ID} tenantId={TENANT_ID} check="tls-pqc" kind={kind} />
    ),
  });
  const tab = (path: string) => createRoute({ getParentRoute: () => findingRoute, path, component: (): ReactNode => null });
  const router = createRouter({
    routeTree: rootRoute.addChildren([findingRoute.addChildren([tab('overview'), tab('activity'), tab('events')])]),
    history: createMemoryHistory({ initialEntries: [`/${TENANT_ID}/findings/${EVIDENCE_ID}/overview`] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'integrations.getConnectorsStatus': { openaev: { url: 'https://openaev.example' } },
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'crqIndicators.getFixAssetGains': [gainRow('a', 310_000), gainRow('b', 85_000)],
      'findingScore.getUniqueMisconfigurationFinding': {
        check: 'tls-pqc',
        kind: 'no_hybrid_key_exchange',
        affectedAssetCount: 6,
        thirdPartyAssetCount: 2,
        ports: [443],
        sources: ['openaev'],
        firstSeenAt: null,
        lastSeenAt: null,
        latestEvidenceId: EVIDENCE_ID,
      },
      ...answers,
    },
  });
};

const hrefOf = (text: string): string | null | undefined => screen.getByText(text).closest('a')?.getAttribute('href');

describe('MisconfigurationFindingDossier', () => {
  it('should open on the hero of a misconfiguration: its kind, the defect on its asset and the test\'s reading with the port', async () => {
    renderDossier({});

    expect(await screen.findByText('Misconfiguration')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('No hybrid post-quantum key exchange on Legacy Partner Portal');
    expect(screen.getAllByText('key exchange negotiated X25519 only, X25519MLKEM768 not offered (port 443)').length).toBeGreaterThan(0);
    expect(screen.queryByText(/finding score/i)).toBeNull();
    expect(screen.queryByText('No effect on the engine')).toBeNull();
  });

  it('should show the lines of an unrecognised line whole, and say a finding no enabled rule counts has no effect on the engine', async () => {
    const lines = 'portal.example:443: hybrid key agreement missing\nportal.example:8443: hybrid key agreement missing';
    renderDossier({
      'supportingAssets.getEvidenceDetail': {
        ...FINDING,
        misconfigurationKind: 'unrecognised_line',
        misconfigurationPort: null,
        sources: [{ ...FINDING.sources[0], sourceFindingId: 'oaev-portal:tls-pqc:unrecognised_line:', reason: lines }],
      },
      'measurementRules.getMisconfigurationTargets': [],
    }, 'unrecognised_line');

    expect(await screen.findByText('No effect on the engine')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Unrecognised line on Legacy Partner Portal');
    expect(screen.getAllByText('portal.example:443: hybrid key agreement missing | portal.example:8443: hybrid key agreement missing').length).toBeGreaterThan(0);
  });

  it('should read the state, the asset, what it counts against, the fix gain and the sources, each opening its page', async () => {
    renderDossier({});

    expect(await screen.findByText('Applicable')).toBeTruthy();
    expect(hrefOf('Web application asset')).toBe(`/${TENANT_ID}/assets/${ASSET_ID}/overview`);
    expect(screen.getByText('Counts against')).toBeTruthy();
    expect(hrefOf('Post-quantum key exchange')).toBe(`/${TENANT_ID}/controls/${LAYER_ID}`);
    expect(await screen.findByText(/^.\$395K per year$/)).toBeTruthy();
    expect(hrefOf('Fix gain, 2 scenarios')).toBe(`/${TENANT_ID}/findings/${EVIDENCE_ID}/overview#fix-gains`);
    expect(screen.getByText('1 source')).toBeTruthy();
  });

  it('should count the other assets carrying the same misconfiguration and open its unique finding', async () => {
    renderDossier({});

    expect(await screen.findByText('other impacted assets')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(hrefOf('other impacted assets')).toBe(`/${TENANT_ID}/findings/misconfiguration/tls-pqc/no_hybrid_key_exchange/overview`);
  });

  it('should say a misconfiguration no rule attaches counts against nothing, with no link', async () => {
    renderDossier({ 'measurementRules.getMisconfigurationTargets': [] });

    expect(await screen.findByText('Nothing')).toBeTruthy();
    expect(screen.getByText('Nothing').closest('a')).toBeNull();
  });

  it('should offer to rerun the test in OpenAEV beside the state actions when OpenAEV is configured', async () => {
    renderDossier({});

    expect(await screen.findByText('Rerun in OpenAEV')).toBeTruthy();
    expect(hrefOf('Rerun in OpenAEV')).toBe('https://openaev.example/oaev-tenant/admin/simulations/simulation-1');
    expect(screen.getByRole('button', { name: /set aside/i })).toBeTruthy();
  });

  it('should leave out the rerun action when no OpenAEV link can be built', async () => {
    renderDossier({ 'integrations.getConnectorsStatus': { openaev: { url: null } } });

    expect(await screen.findByRole('button', { name: /set aside/i })).toBeTruthy();
    expect(screen.queryByText('Rerun in OpenAEV')).toBeNull();
  });

  it('should have the three tabs of a finding a test observed', async () => {
    renderDossier({});

    expect(await screen.findByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Activity', 'Events']);
  });
});
