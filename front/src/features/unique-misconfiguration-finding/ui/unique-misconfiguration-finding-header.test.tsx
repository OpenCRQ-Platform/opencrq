/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { UniqueMisconfigurationFindingHeader } from './unique-misconfiguration-finding-header';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const TENANT_ID = 'tenant-1';
const LAYER_ID = '00000000-0000-0000-0000-0000000000c2';
const BASE = `/${TENANT_ID}/findings/misconfiguration/tls-pqc/no_hybrid_key_exchange`;

const lever = (id: string, mean: number, thirdParty: { id: string, name: string } | null = null) => ({
  id,
  name: `Scenario ${id}`,
  organizationId: '00000000-0000-0000-0000-00000000000e',
  aleMean: 9_600_000,
  controlName: 'Post-quantum key exchange',
  thirdParty,
  affectedAssets: 2,
  lever: { state: 'amount', failingAssets: 2, mean, p10: null, p90: null },
  computedAt: null,
  olderThanHeadline: false,
});

const renderHeader = (answers: Record<string, unknown>) => {
  const rootRoute = createRootRoute({ component: Outlet });
  const findingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind',
    component: (): ReactNode => (
      <UniqueMisconfigurationFindingHeader
        tenantId={TENANT_ID}
        organizationId={null}
        check="tls-pqc"
        kind="no_hybrid_key_exchange"
        affectedAssetCount={6}
        thirdPartyAssetCount={2}
        sources={['openaev']}
        latestEvidenceId={null}
      />
    ),
  });
  const tab = (path: string) => createRoute({ getParentRoute: () => findingRoute, path, component: (): ReactNode => null });
  const router = createRouter({
    routeTree: rootRoute.addChildren([findingRoute.addChildren([tab('overview'), tab('assets'), tab('events')])]),
    history: createMemoryHistory({ initialEntries: [`${BASE}/overview`] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, {
    answers: {
      'measurementRules.getMisconfigurationTargets': [{
        ruleName: 'No hybrid key exchange',
        capability: { id: LAYER_ID, externalId: 'DIT-PQC', name: 'Post-quantum key exchange' },
        control: { id: '00000000-0000-0000-0000-0000000000c1', externalId: 'DIT', name: 'Data in Transit Encryption' },
        measured: true,
      }],
      'crqIndicators.getMisconfigurationFixLevers': [lever('a', 1_900_000), lever('a', 395_000, { id: 'tp', name: 'Ledgerline' }), lever('b', 340_000)],
      ...answers,
    },
  });
};

const hrefOf = (text: string): string | null | undefined => screen.getByText(text).closest('a')?.getAttribute('href');

describe('UniqueMisconfigurationFindingHeader', () => {
  it('should name the misconfiguration and the test that found it, with no score', async () => {
    renderHeader({});

    expect(await screen.findByText('Unique misconfiguration finding')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('No hybrid post-quantum key exchange');
    expect(screen.getByText('Found by the tls-pqc test')).toBeTruthy();
    expect(screen.queryByText(/score/i)).toBeNull();
  });

  it('should open the affected assets, those a third party operates, what it counts against and the fix gain', async () => {
    renderHeader({});

    expect(await screen.findByText(/^.\$2\.6M per year$/)).toBeTruthy();
    expect(hrefOf('Affected assets')).toBe(`${BASE}/assets`);
    expect(hrefOf('Operated by a third party')).toBe(`${BASE}/assets?operatedBy=third-party`);
    expect(hrefOf('Post-quantum key exchange')).toBe(`/${TENANT_ID}/controls/${LAYER_ID}`);
    expect(hrefOf('Fixing every asset, 2 scenarios')).toBe(`${BASE}/overview#fix-gains`);
    expect(screen.getByText('1 source')).toBeTruthy();
  });

  it('should say a kind no rule attaches counts against nothing and is worth nothing', async () => {
    renderHeader({
      'measurementRules.getMisconfigurationTargets': [],
      'crqIndicators.getMisconfigurationFixLevers': [{ ...lever('a', 0), lever: { state: 'no-rule' }, controlName: null }],
    });

    expect(await screen.findByText('Nothing')).toBeTruthy();
    expect(await screen.findByText('None')).toBeTruthy();
  });
});
