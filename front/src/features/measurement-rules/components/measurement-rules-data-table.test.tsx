/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MeasurementRule } from '../measurement-rules-utils';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { MeasurementRulesDataTable } from './measurement-rules-data-table';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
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

const NO_CONDITION: MeasurementRule['condition'] = { source: null, subSource: null, kind: null, code: null, name: null, testsFamily: null, testsFunction: null };

const rule = (id: string, overrides: Partial<MeasurementRule>): MeasurementRule => ({
  id,
  name: `Rule ${id}`,
  enabled: true,
  condition: NO_CONDITION,
  mode: 'add',
  matchCount: 0,
  controls: [{
    ruleId: id,
    capabilityId: '00000000-0000-4000-8000-0000000000c1',
    capabilityExternalId: 'VM-01',
    enabled: true,
    type: 'mapping',
    misconfigurationCheck: null,
    misconfigurationKind: null,
    measures: false,
    reach: null,
    techniques: [],
  }],
  ...overrides,
});

const RULES = [
  rule('00000000-0000-4000-8000-000000000001', { name: 'Tenable XZ', condition: { ...NO_CONDITION, source: 'tenable', code: { match: 'exact', value: 'CVE-2024-3094' } } }),
  rule('00000000-0000-4000-8000-000000000002', { name: 'Any TLS', condition: { ...NO_CONDITION, code: { match: 'regex', value: '^tls' } }, mode: 'replace' }),
  rule('00000000-0000-4000-8000-000000000003', { name: 'Classical key exchange', condition: { ...NO_CONDITION, kind: 'misconfiguration' } }),
];

const renderList = () => {
  const rootRoute = createRootRoute({ component: Outlet });
  const rulesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/settings/engine/measurement-rules',
    component: (): ReactNode => <MeasurementRulesDataTable />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([rulesRoute]),
    history: createMemoryHistory({ initialEntries: ['/tenant-acme/settings/engine/measurement-rules'] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, {
    answers: {
      'capabilities.hasManageSecurity': true,
      'measurementRules.listMeasurementRules': RULES,
      'measurementRules.getMeasurementRuleOptions': { targets: [], families: [] },
    },
  });
};

const headersOf = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((header) => header.textContent?.trim() ?? '').filter((text) => text !== '');

const table = async () => {
  await screen.findByText('Classical key exchange');
  return screen.getByRole('table');
};

describe('MeasurementRulesDataTable', () => {
  it('lists every rule in one card, with no built-in section', async () => {
    renderList();
    const own = await table();
    expect(screen.getByText('Your rules')).toBeTruthy();
    expect(screen.queryByText('Built-in rules')).toBeNull();
    expect(screen.getByText('3 rules')).toBeTruthy();
    expect(within(own).getByText('Tenable XZ')).toBeTruthy();
    expect(within(own).getByText('Classical key exchange')).toBeTruthy();
  });

  it('shows a condition column only where a rule holds the condition', async () => {
    renderList();
    const own = await table();
    expect(headersOf(own)).toEqual(expect.arrayContaining(['Source', 'Type', 'Code']));
    expect(headersOf(own)).not.toContain('Sub-source');
    expect(headersOf(own)).not.toContain('Finding name');
  });

  it('reads an unset condition as Any, a regular expression between slashes and an exact value plain', async () => {
    renderList();
    const own = await table();
    expect(within(own).getAllByText('Any')).not.toHaveLength(0);
    expect(within(own).getByText('/^tls/')).toBeTruthy();
    expect(within(own).getByText('CVE-2024-3094')).toBeTruthy();
    expect(within(own).getByText('Replace')).toBeTruthy();
  });

  it('carries a lock on no rule', async () => {
    renderList();
    expect(within(await table()).queryAllByLabelText('Built-in rule')).toHaveLength(0);
  });
});
