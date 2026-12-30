/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PlatformCapability_CreateTenants } from '@app/module/client';
import { NEVER, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { TenantsDataTable } from './tenants-data-table';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const TENANTS = [
  { id: 'tenant-acme', name: 'Acme', memberCount: 3 },
  { id: 'tenant-globex', name: 'Globex', memberCount: 1 },
];

const renderTable = (canCreateTenants: boolean, { edition = 'ee', tenants = TENANTS, canManagePlatform = true, xtmOneConfigured = true }: { edition?: 'ce' | 'ee', tenants?: typeof TENANTS | typeof NEVER, canManagePlatform?: boolean, xtmOneConfigured?: boolean } = {}) => {
  const answers = {
    authStatus: { edition, featureFlags: [] },
    'xtmOne.getSettings': { configured: xtmOneConfigured, url: xtmOneConfigured ? 'https://xtm.example.test' : null },
    'tenants.getTenantsWithMemberCount': tenants,
    'platformCapabilities.hasPlatformCapability': ({ capabilityId }: { capabilityId: string }) => (capabilityId === PlatformCapability_CreateTenants ? canCreateTenants : canManagePlatform),
  };
  const rootRoute = createRootRoute({ component: Outlet });
  const scopeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}',
    component: (): ReactNode => <TenantsDataTable />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([scopeRoute]),
    history: createMemoryHistory({ initialEntries: ['/tenant-acme'] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, { answers });
};

const untilQueriesSettle = async ({ queryClient }: { queryClient: { isFetching: () => number } }) => {
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
};

const showLines = async () => {
  fireEvent.click(await screen.findByLabelText('Lines view'));
};

describe('TenantsDataTable, actions by capability', () => {
  it('offers no card menu and no creation without Create Tenants', async () => {
    const rendered = renderTable(false);

    await screen.findByText('Globex');
    await untilQueriesSettle(rendered);
    expect(screen.queryAllByRole('button', { name: 'More actions' })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Create/ })).toBeNull();
  });

  it('offers Rename and Delete in the card menu with Create Tenants', async () => {
    renderTable(true);

    expect(await screen.findByRole('button', { name: /^Create/ })).toBeTruthy();
    await userEvent.click((await screen.findAllByRole('button', { name: 'More actions' }))[0]);

    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('opens the rename drawer filled with the tenant name', async () => {
    renderTable(true);

    await userEvent.click((await screen.findAllByRole('button', { name: 'More actions' }))[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText<HTMLInputElement>(/^Name/).value).toBe('Acme');
  });

  it('refuses to create a tenant with a blank name, without a call', async () => {
    const { calls } = renderTable(true);

    await userEvent.click(await screen.findByRole('button', { name: /^Create/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit' }));

    expect(await within(dialog).findByText('Enter a name.')).toBeTruthy();
    expect(calls.filter((call) => call.path === 'tenants.createTenantsTransaction')).toHaveLength(0);
  });

  it('offers row selection for a bulk delete in the list with Create Tenants', async () => {
    renderTable(true);
    await showLines();

    await screen.findByRole('table');
    await screen.findByText('Globex');
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  });

  it('offers no row selection in the list without Create Tenants', async () => {
    const rendered = renderTable(false);
    await showLines();

    await screen.findByRole('table');
    await screen.findByText('Globex');
    await untilQueriesSettle(rendered);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });
});

describe('TenantsDataTable, Enterprise Edition gate on creation', () => {
  it('opens the Enterprise Edition dialog, not the drawer, on a Community platform holding a tenant', async () => {
    const rendered = renderTable(true, { edition: 'ce' });

    const create = await screen.findByRole('button', { name: /^Create/ });
    expect(within(create).getByText('EE')).toBeTruthy();
    expect(create.getAttribute('aria-description')).toBe('Requires the Enterprise Edition');
    await userEvent.click(create);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Multiple tenants are an Enterprise Edition feature')).toBeTruthy();
    expect(screen.queryByText('Create a new tenant')).toBeNull();
    const link = within(dialog).getByRole('link', { name: /Install the license in XTM One/ });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(rendered.calls.some(({ path }) => path === 'tenants.createTenantsTransaction')).toBe(false);
  });

  it('tells a reader who cannot manage the platform to ask an administrator, with no link to install the license', async () => {
    renderTable(true, { edition: 'ce', canManagePlatform: false });

    await userEvent.click(await screen.findByRole('button', { name: /^Create/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/^Ask an administrator/)).toBeTruthy();
    expect(within(dialog).getAllByRole('link').map((link) => link.textContent?.replace(/\W*\(opens in a new tab\)$/, ''))).toEqual(['Contact sales', 'Start free trial']);
  });

  it('offers the trial and the sales contact, with no link to install the license, without XTM One', async () => {
    renderTable(true, { edition: 'ce', xtmOneConfigured: false });

    await userEvent.click(await screen.findByRole('button', { name: /^Create/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Connect this instance to XTM One/)).toBeTruthy();
    expect(within(dialog).queryByText(/Install the Filigran license in XTM One/)).toBeNull();
    expect(within(dialog).getAllByRole('link').map((link) => link.textContent?.replace(/\W*\(opens in a new tab\)$/, ''))).toEqual(['Contact sales', 'Start free trial']);
  });

  it('opens the drawer with no chip on a Community platform with no tenant yet', async () => {
    renderTable(true, { edition: 'ce', tenants: [] });

    const create = await screen.findByRole('button', { name: /^Create/ });
    expect(within(create).queryByText('EE')).toBeNull();
    await userEvent.click(create);

    expect(await screen.findByText('Create a new tenant')).toBeTruthy();
  });

  it('opens the drawer with no chip on Enterprise Edition', async () => {
    renderTable(true, { edition: 'ee' });

    const create = await screen.findByRole('button', { name: /^Create/ });
    expect(within(create).queryByText('EE')).toBeNull();
    await userEvent.click(create);

    expect(await screen.findByText('Create a new tenant')).toBeTruthy();
  });

  it('offers no Create on a Community platform until the tenants are known', async () => {
    const rendered = renderTable(true, { edition: 'ce', tenants: NEVER });

    await waitFor(() => {
      const state = (path: string) => rendered.queryClient.getQueryCache().findAll().find(({ queryKey }) => JSON.stringify(queryKey[0]) === JSON.stringify(path.split('.')))?.state.status;
      expect(state('authStatus')).toBe('success');
      expect(state('platformCapabilities.hasPlatformCapability')).toBe('success');
    });
    expect(screen.queryByRole('button', { name: /^Create/ })).toBeNull();
  });
});
