/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type * as TanstackRouter from '@tanstack/react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ThirdParty } from './third-party-types';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { formatDate } from '../../../utils';
import { ThirdPartyEndpointsTab } from './third-party-endpoints-tab';

interface NavigateOptions {
  to: string,
  params: (prev: { tenantId?: string, organizationId?: string }) => Record<string, unknown>,
}

const navigate = vi.fn<(options: NavigateOptions) => void>();

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<typeof TanstackRouter>(),
  useNavigate: () => navigate,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  navigate.mockReset();
});

const OPENAEV_URL = 'https://openaev.example';
const OPENAEV_TENANT = 'oaev-tenant';
const TESTED = '00000000-0000-0000-0000-0000000000b1';
const UNTESTED = '00000000-0000-0000-0000-0000000000b2';
const checkedAt = new Date('2026-11-26T09:00:00Z');

const thirdParty: ThirdParty = {
  id: '00000000-0000-0000-0000-0000000000c1',
  name: 'Ledgerline Analytics',
  description: null,
  relationship: 'provider',
  domains: [],
  openctiOrganizationStixId: null,
  organizationName: null,
  hiddenEndpointCount: 0,
};

const endpoint = (id: string, name: string) => ({ id, name, derivedName: null, categoryId: 'web_application', dataLinks: [] });

const readout = {
  endpoints: [
    {
      ...endpoint(TESTED, 'Ingestion API'),
      openaevAsset: { assetId: 'asset-1', openaevTenantId: OPENAEV_TENANT, isEndpoint: true },
      checks: [{
        checkName: 'tls-pqc',
        verdict: 'failed',
        source: 'trace',
        checkedAt,
        counted: { verdict: 'failed', checkedAt },
        link: `${OPENAEV_URL}/${OPENAEV_TENANT}/admin/simulations/simulation-1/injects/inject-1`,
        openaevAssetId: 'asset-1',
        openaevTenantId: OPENAEV_TENANT,
        openaevAssetIsEndpoint: true,
        injectGone: false,
      }],
      misconfigurations: [],
    },
    {
      ...endpoint(UNTESTED, 'File Drop'),
      openaevAsset: { assetId: 'asset-2', openaevTenantId: OPENAEV_TENANT, isEndpoint: true },
      checks: [],
      misconfigurations: [],
    },
  ],
  scenarios: [],
};

const renderTab = (hiddenEndpointCount = 0, endpoints = [endpoint(TESTED, 'Ingestion API'), endpoint(UNTESTED, 'File Drop')]) => renderWithTrpc(<ThirdPartyEndpointsTab thirdParty={{ ...thirdParty, hiddenEndpointCount }} />, {
  answers: {
    'thirdParties.getThirdPartyEndpoints': endpoints,
    'crqIndicators.getThirdPartyPostQuantum': readout,
    'integrations.getConnectorsStatus': { openaev: { platformConfigured: true, tenantConfigured: true, url: OPENAEV_URL } },
  },
});

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr')!;

describe('ThirdPartyEndpointsTab', () => {
  it('should count the endpoints it lists alone when the reader\'s clearance hides none', async () => {
    renderTab();

    expect(await screen.findByText('2 endpoints')).toBeTruthy();
  });

  it('should count the endpoints the reader\'s clearance hides in its title', async () => {
    renderTab(1);

    expect(await screen.findByText('3 endpoints, 1 hidden by your clearance')).toBeTruthy();
  });

  it('should say the reader\'s clearance hides every endpoint rather than that there is none', async () => {
    renderTab(2, []);

    expect(await screen.findByText(/Your clearance hides every endpoint of this third party/)).toBeTruthy();
    expect(screen.getByText('2 endpoints, 2 hidden by your clearance')).toBeTruthy();
    expect(screen.queryByText(/No endpoint yet/)).toBeNull();
  });

  it('should tell the drawer\'s reader that the endpoints their clearance hides stay', async () => {
    renderTab(2);

    fireEvent.click(await screen.findByRole('button', { name: 'Manage endpoints' }));

    expect(await screen.findByText(/The 2 endpoints your clearance hides stay as they are\./)).toBeTruthy();
  });

  it('should link a tested endpoint to its OpenAEV asset and, by its date, to the test behind its verdict, each in a new tab', async () => {
    renderTab();
    const testedOn = formatDate(checkedAt);

    const row = within(await rowOf('Ingestion API'));
    const asset = await row.findByRole('link', { name: /Asset/ });
    const test = row.getByRole('link', { name: testedOn });

    expect(asset.getAttribute('href')).toBe(`${OPENAEV_URL}/${OPENAEV_TENANT}/admin/assets/endpoints/asset-1`);
    expect(test.getAttribute('href')).toBe(`${OPENAEV_URL}/${OPENAEV_TENANT}/admin/simulations/simulation-1/injects/inject-1`);
    for (const link of [asset, test]) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noreferrer noopener');
    }
  });

  it('should give the verdict and its date a column each', async () => {
    renderTab();

    const cells = (await rowOf('Ingestion API')).querySelectorAll('td');
    const headers = [...screen.getAllByRole('columnheader')].map((header) => header.textContent);

    expect(cells[headers.indexOf('TLS check')].textContent).toBe('Failed');
    expect(cells[headers.indexOf('Checked on')].textContent).toBe(formatDate(checkedAt));
  });

  it('should give an untested endpoint its asset link only', async () => {
    renderTab();

    const row = within(await rowOf('File Drop'));

    expect((await row.findAllByRole('link')).map((link) => link.getAttribute('href'))).toEqual([
      `${OPENAEV_URL}/${OPENAEV_TENANT}/admin/assets/endpoints/asset-2`,
    ]);
  });

  it('should not open the row when a source link is clicked', async () => {
    renderTab();

    const row = within(await rowOf('Ingestion API'));
    fireEvent.click(await row.findByRole('link', { name: /Asset/ }));
    fireEvent.click(row.getByRole('link', { name: formatDate(checkedAt) }));

    expect(navigate).not.toHaveBeenCalled();
  });

  it('should open the endpoint\'s asset page on a click elsewhere on the row', async () => {
    renderTab();

    fireEvent.click(await screen.findByText('Ingestion API'));

    expect(navigate).toHaveBeenCalledOnce();
    const [{ to, params }] = navigate.mock.calls[0];
    expect(to).toBe('/$tenantId/{-$organizationId}/assets/$supportingAssetId');
    expect(params({ tenantId: 'tenant-1' })).toMatchObject({ supportingAssetId: TESTED });
  });
});
