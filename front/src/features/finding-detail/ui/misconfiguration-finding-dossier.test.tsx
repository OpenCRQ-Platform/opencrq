/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, screen } from '@testing-library/react';
import type { CheckRef } from '../check-ref';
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
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationDetail: null,
  checkName: 'hybrid key exchange',
  evaluatedAt: new Date('2026-12-06T10:00:00Z'),
  sourceScenarioId: null,
  assetName: 'Legacy Partner Portal',
  assetDerivedName: null,
  assetCategoryId: 'web_application',
  currentState: 'applicable',
  history: [{ id: 'h1', state: 'applicable', stateChangedAt: new Date('2026-11-27T10:00:00Z'), origin: 'connector', reason: null, testedAt: null, dismissalType: null }],
  observationSources: ['openaev'],
  sources: [{
    source: 'openaev',
    connectorId: 'connector-1',
    sourceFindingId: 'oaev-portal:tls-pqc:no_hybrid_key_exchange:443',
    link: 'https://openaev.example/oaev-tenant/admin/simulations/simulation-1/injects/inject-1',
    reason: 'portal.example:443: key exchange negotiated X25519 only, X25519MLKEM768 not offered',
  }],
};

const LAYER_TARGET = {
  origins: [{ kind: 'rule', ruleId: '00000000-0000-0000-0000-0000000000f1', ruleName: 'No hybrid key exchange', ruleMode: 'add', source: null }],
  capability: { id: LAYER_ID, externalId: 'DIT-PQC', name: 'Post-quantum key exchange' },
  control: { id: '00000000-0000-0000-0000-0000000000c1', externalId: 'DIT', name: 'Data in Transit Encryption' },
  measured: true,
};

const CHECK_REF: CheckRef = { checkName: 'hybrid key exchange' };

const renderDossier = (answers: Record<string, unknown>, checkRef: CheckRef = CHECK_REF) => {
  const rootRoute = createRootRoute({ component: Outlet });
  const findingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/findings/$evidenceId',
    component: (): ReactNode => (
      <MisconfigurationFindingDossier evidenceId={EVIDENCE_ID} tenantId={TENANT_ID} checkRef={checkRef} />
    ),
  });
  const tab = (path: string) => createRoute({ getParentRoute: () => findingRoute, path, component: (): ReactNode => null });
  const router = createRouter({
    routeTree: rootRoute.addChildren([findingRoute.addChildren([tab('overview'), tab('controls'), tab('activity'), tab('events')])]),
    history: createMemoryHistory({ initialEntries: [`/${TENANT_ID}/findings/${EVIDENCE_ID}/overview`] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'findingScore.getUniqueMisconfigurationFinding': { name: 'Hybrid key exchange' },
      'integrations.getConnectorsStatus': { openaev: { url: 'https://openaev.example' } },
      'measurementRules.getMisconfigurationTargets': [LAYER_TARGET],
      'findingScore.getOtherAssetsOfFinding': { impactedAssetCount: 5, passedAssetCount: 3 },
      ...answers,
    },
  });
};

const hrefOf = (text: string): string | null | undefined => screen.getByText(text).closest('a')?.getAttribute('href');

describe('MisconfigurationFindingDossier', () => {
  it('should open on a compliance check, named by its untranslated identifier and its port, on its asset', async () => {
    renderDossier({});

    expect(await screen.findByText('Compliance check finding')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hybrid key exchange on Legacy Partner Portal');
    expect(screen.queryByText(/finding score/i)).toBeNull();
    expect(screen.queryByText('No effect on the engine')).toBeNull();
  });

  it('should name an unrecognised line as such, and say a finding no enabled rule counts has no effect on the engine', async () => {
    renderDossier({
      'supportingAssets.getEvidenceDetail': {
        ...FINDING,
        misconfigurationCheck: 'tls-pqc',
        misconfigurationKind: 'unrecognised_line',
        checkName: null,
        sources: [{ ...FINDING.sources[0], sourceFindingId: 'oaev-portal:tls-pqc:unrecognised_line:', reason: 'portal.example:443: hybrid key agreement missing' }],
      },
      'measurementRules.getMisconfigurationTargets': [],
    }, { check: 'tls-pqc', kind: 'unrecognised_line', detail: null });

    expect(await screen.findByText('No effect on the engine')).toBeTruthy();
    expect(screen.getByText('Misconfiguration finding')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Unrecognised line on Legacy Partner Portal');
  });

  it('should read the state, the asset and the sources, with neither a fix gain nor what it counts against', async () => {
    renderDossier({});

    expect(await screen.findByText('Failed')).toBeTruthy();
    expect(hrefOf('Web application asset')).toBe(`/${TENANT_ID}/assets/${ASSET_ID}/overview`);
    expect(screen.getByText('1 observation')).toBeTruthy();
    expect(screen.queryByText(/fix gain/i)).toBeNull();
    expect(screen.queryByText('Counts against')).toBeNull();
  });

  it('should count the other assets the check fails and passes on, and open its unique finding', async () => {
    renderDossier({});

    expect(await screen.findByText('other failed assets · 3 passed')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(hrefOf('other failed assets · 3 passed')).toBe(`/${TENANT_ID}/findings/compliance_check/hybrid%20key%20exchange/overview`);
  });

  it('should open the unique finding of a check failing on no other asset while others pass it', async () => {
    renderDossier({ 'findingScore.getOtherAssetsOfFinding': { impactedAssetCount: 0, passedAssetCount: 16 } });

    expect(await screen.findByText('other failed assets · 16 passed')).toBeTruthy();
    expect(hrefOf('other failed assets · 16 passed')).toBe(`/${TENANT_ID}/findings/compliance_check/hybrid%20key%20exchange/overview`);
  });

  it('should name one other failed asset in the singular', async () => {
    renderDossier({ 'findingScore.getOtherAssetsOfFinding': { impactedAssetCount: 1, passedAssetCount: 1 } });

    expect(await screen.findByText('other failed asset · 1 passed')).toBeTruthy();
  });

  it('should count the other impacted assets of a definition no test passes, with no link when there is none', async () => {
    renderDossier({ 'findingScore.getOtherAssetsOfFinding': { impactedAssetCount: 0, passedAssetCount: null } });

    expect(await screen.findByText('other impacted assets')).toBeTruthy();
    expect(screen.getByText('other impacted assets').closest('a')).toBeNull();
  });

  it('should offer the state actions and no rerun in OpenAEV', async () => {
    renderDossier({});

    expect(await screen.findByRole('button', { name: /set aside/i })).toBeTruthy();
    expect(screen.queryByText('Rerun in OpenAEV')).toBeNull();
  });

  it('should have the tabs of a CVE finding but its Remediation, the Attack tab included', async () => {
    renderDossier({});

    expect(await screen.findByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Observations', 'Controls', 'Attack', 'Activity', 'Events']);
  });
});
