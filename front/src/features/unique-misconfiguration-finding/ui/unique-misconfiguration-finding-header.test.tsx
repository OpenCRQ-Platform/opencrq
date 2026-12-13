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

const BASE = '/tenant-1/findings/expectation/tls-pqc/no_hybrid_key_exchange';

const renderHeader = (
  counts: { affected: number, passed: number, thirdParty: number },
  detail: string | null = null,
  type: 'misconfiguration' | 'expectation' = 'expectation',
) => {
  const rootRoute = createRootRoute({ component: Outlet });
  const findingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind',
    component: (): ReactNode => (
      <UniqueMisconfigurationFindingHeader
        type={type}
        kind="no_hybrid_key_exchange"
        detail={detail}
        affectedAssetCount={counts.affected}
        passedAssetCount={counts.passed}
        thirdPartyAssetCount={counts.thirdParty}
        sources={['openaev']}
      />
    ),
  });
  const tab = (path: string) => createRoute({ getParentRoute: () => findingRoute, path, component: (): ReactNode => null });
  const router = createRouter({
    routeTree: rootRoute.addChildren([findingRoute.addChildren([tab('overview'), tab('assets'), tab('events')])]),
    history: createMemoryHistory({ initialEntries: [`${BASE}/overview`] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, { answers: {} });
};

const hrefOf = (text: string): string | null | undefined => screen.getByText(text).closest('a')?.getAttribute('href');

describe('UniqueMisconfigurationFindingHeader', () => {
  it('should name the check by its untranslated identifier, with no score, no fix gain and no rerun', async () => {
    renderHeader({ affected: 4, passed: 9, thirdParty: 1 });

    expect(await screen.findByText('Unique expectation finding')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hybrid key exchange');
    expect(screen.queryByText(/score|fix gain|rerun/i)).toBeNull();
  });

  it('should name a misconfiguration\'s unique finding by its type, and count its applicable assets', async () => {
    renderHeader({ affected: 4, passed: 0, thirdParty: 0 }, 'TLS 1.0 enabled', 'misconfiguration');

    expect(await screen.findByText('Unique misconfiguration finding')).toBeTruthy();
    expect(screen.getByText('Applicable assets')).toBeTruthy();
  });

  it('should open the failed assets, the passed ones and those a third party operates', async () => {
    renderHeader({ affected: 4, passed: 9, thirdParty: 1 });

    expect(await screen.findByText('Failed assets')).toBeTruthy();
    expect(hrefOf('Failed assets')).toBe(`${BASE}/assets`);
    expect(hrefOf('Passed assets')).toBe(`${BASE}/assets?state=all`);
    expect(hrefOf('Operated by a third party')).toBe(`${BASE}/assets?operatedBy=third-party`);
    expect(screen.getByText('1 source')).toBeTruthy();
  });

  it('should name a weakness by its own words, and keep them on every link to its assets', async () => {
    renderHeader({ affected: 2, passed: 0, thirdParty: 1 }, 'TLS 1.0 enabled');

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('TLS 1.0 enabled');
    expect(hrefOf('Failed assets')).toBe(`${BASE}/assets?detail=TLS+1.0+enabled`);
    expect(hrefOf('Operated by a third party')).toBe(`${BASE}/assets?detail=TLS+1.0+enabled&operatedBy=third-party`);
  });

  it('should not link a count of none', async () => {
    renderHeader({ affected: 0, passed: 0, thirdParty: 0 });

    expect(await screen.findByText('Passed assets')).toBeTruthy();
    expect(hrefOf('Passed assets')).toBeUndefined();
  });
});
