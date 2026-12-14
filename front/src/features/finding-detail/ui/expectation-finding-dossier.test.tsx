/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ExpectationFindingDossier } from './expectation-finding-dossier';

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
const CONTROL_ID = '00000000-0000-0000-0000-0000000000c1';

const FINDING = {
  id: EVIDENCE_ID,
  supportingAssetId: ASSET_ID,
  cveId: null,
  mitreTechniqueId: '00000000-0000-0000-0000-0000000000f1',
  mitreTechniqueExternalId: 'T1059.001',
  mitreTechniqueName: 'PowerShell',
  expectationType: 'prevention',
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationPort: null,
  securityPlatformType: 'EDR',
  evaluatedAt: new Date('2026-12-06T10:00:00Z'),
  sourceScenarioId: 'scenario-1',
  sourceScenarioName: 'Encoded PowerShell execution',
  sourceSimulationId: 'simulation-1',
  sourceInjectId: 'inject-1',
  assetName: 'ACME-SRV-0412',
  assetDerivedName: null,
  assetCategoryId: 'host',
  currentState: 'applicable',
  history: [{ id: 'h1', state: 'applicable', stateChangedAt: new Date('2026-11-24T10:00:00Z'), origin: 'exposed', reason: null, testedAt: null, dismissalType: null }],
  observationSources: ['openaev'],
  sources: [{
    source: 'openaev',
    connectorId: 'connector-1',
    sourceFindingId: 'scenario-scenario-1',
    externalReference: null,
    openaevTenantId: 'oaev-tenant',
    reason: 'Not prevented by EDR',
  }],
};

const READING = {
  expectations: [
    {
      evidenceId: EVIDENCE_ID,
      expectationType: 'prevention',
      securityPlatformType: 'EDR',
      current: true,
      result: { verdict: 'got_through', measuredAt: '2026-12-06T10:00:00.000Z' },
      estate: { held: 8, total: 12 },
    },
  ],
  controls: [
    { capabilityId: CONTROL_ID, externalId: 'EDR', name: 'Endpoint Detection and Response', effect: 'lowers' },
  ],
};

const renderDossier = (answers: Record<string, unknown>) => {
  const rootRoute = createRootRoute({ component: Outlet });
  const findingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/findings/$evidenceId',
    component: (): ReactNode => <ExpectationFindingDossier evidenceId={EVIDENCE_ID} tenantId={TENANT_ID} organizationId={null} />,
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
      'controlValidation.getExpectationFindingReading': READING,
      'findingScore.getOtherAssetsOfFinding': { impactedAssetCount: 3, passedAssetCount: 12 },
      ...answers,
    },
  });
};

const hrefOf = (text: string): string | null | undefined => screen.getByText(text).closest('a')?.getAttribute('href');

describe('ExpectationFindingDossier', () => {
  it('should open on the hero of a technique finding: the technique on its asset and what the test expected and got', async () => {
    renderDossier({});

    expect(await screen.findByText('Expectation finding')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('T1059.001 PowerShell on ACME-SRV-0412');
    expect(screen.getAllByText('Prevention expected: the execution was not prevented').length).toBeGreaterThan(0);
    expect(screen.queryByText(/finding score/i)).toBeNull();
  });

  it('should read the result, the state, the asset, the control, the other assets and the sources', async () => {
    renderDossier({});

    expect(await screen.findByText('Not prevented')).toBeTruthy();
    expect(screen.getByText(/^Prevention, /)).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(hrefOf('Host asset')).toBe(`/${TENANT_ID}/assets/${ASSET_ID}/overview`);
    expect(hrefOf('Counts against')).toBe(`/${TENANT_ID}/controls/${CONTROL_ID}`);
    expect(hrefOf('other failed assets · 12 passed')).toBe(`/${TENANT_ID}/findings/technique/T1059.001/prevention`);
    expect(screen.getByText('1 observation')).toBeTruthy();
  });

  it('should say a result read into no covering control counts against nothing, with no link', async () => {
    renderDossier({
      'controlValidation.getExpectationFindingReading': {
        ...READING,
        controls: [{ ...READING.controls[0], effect: 'not_covered' }],
      },
      'findingScore.getOtherAssetsOfFinding': { impactedAssetCount: 0, passedAssetCount: 0 },
    });

    expect(await screen.findByText('Nothing')).toBeTruthy();
    expect(screen.getByText('Nothing').closest('a')).toBeNull();
    expect(screen.getByText('other failed assets · 0 passed').closest('a')).toBeNull();
  });

  it('should show no single result when the scenarios of the finding disagree, and the latest when they agree', async () => {
    const scenario = (verdict: 'held' | 'got_through', measuredAt: string) => ({ ...READING.expectations[0], result: { verdict, measuredAt } });
    renderDossier({
      'controlValidation.getExpectationFindingReading': {
        ...READING,
        expectations: [scenario('held', '2026-12-01T10:00:00.000Z'), scenario('got_through', '2026-12-06T10:00:00.000Z')],
      },
    });

    expect(await screen.findByText('Failed')).toBeTruthy();
    expect(screen.queryByText('Prevented')).toBeNull();
    expect(screen.queryByText('Not prevented')).toBeNull();
    expect(screen.queryByText(/^Prevention expected/)).toBeNull();
    cleanup();

    renderDossier({
      'controlValidation.getExpectationFindingReading': {
        ...READING,
        expectations: [scenario('got_through', '2026-12-01T10:00:00.000Z'), scenario('got_through', '2026-12-06T10:00:00.000Z')],
      },
    });

    expect(await screen.findByText('Not prevented')).toBeTruthy();
    expect(screen.getByText(/^Prevention, Dec 6/)).toBeTruthy();
  });

  it('should offer to rerun the test in OpenAEV beside the state actions', async () => {
    renderDossier({});

    expect(await screen.findByText('Rerun in OpenAEV')).toBeTruthy();
    expect(hrefOf('Rerun in OpenAEV')).toBe('https://openaev.example/oaev-tenant/admin/scenarios/scenario-1');
    expect(screen.getByRole('button', { name: /set aside/i })).toBeTruthy();
  });

  it('should have the four tabs of a finding a test observed', async () => {
    renderDossier({});

    expect(await screen.findByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Observations', 'Activity', 'Events']);
  });
});
