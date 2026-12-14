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
  isDefault: false,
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
  rule('00000000-0000-4000-8000-000000000003', { name: 'Classical key exchange', isDefault: true, condition: { ...NO_CONDITION, kind: 'misconfiguration' } }),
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

const tables = async () => {
  await screen.findByText('Classical key exchange');
  const [own, builtIn] = screen.getAllByRole('table');
  if (own === undefined || builtIn === undefined) {
    throw new Error('Two rule tables expected');
  }
  return { own, builtIn };
};

describe('MeasurementRulesDataTable', () => {
  it('splits the rules into your rules and the built-in rules', async () => {
    renderList();
    const { own, builtIn } = await tables();
    expect(screen.getByText('Your rules')).toBeTruthy();
    expect(screen.getByText('Built-in rules')).toBeTruthy();
    expect(within(own).getByText('Tenable XZ')).toBeTruthy();
    expect(within(own).queryByText('Classical key exchange')).toBeNull();
    expect(within(builtIn).getByText('Classical key exchange')).toBeTruthy();
  });

  it('shows a condition column only where a rule of the card holds the condition', async () => {
    renderList();
    const { own, builtIn } = await tables();
    expect(headersOf(own)).toEqual(expect.arrayContaining(['Source', 'Code']));
    expect(headersOf(own)).not.toContain('Type');
    expect(headersOf(builtIn)).toContain('Type');
    expect(headersOf(builtIn)).not.toContain('Source');
    expect(headersOf(builtIn)).not.toContain('Code');
  });

  it('reads an unset condition as Any, a regular expression between slashes and an exact value plain', async () => {
    renderList();
    const { own } = await tables();
    expect(within(own).getByText('Any')).toBeTruthy();
    expect(within(own).getByText('/^tls/')).toBeTruthy();
    expect(within(own).getByText('CVE-2024-3094')).toBeTruthy();
    expect(within(own).getByText('Replace')).toBeTruthy();
  });

  it('carries a lock on a built-in rule only', async () => {
    renderList();
    const { own, builtIn } = await tables();
    expect(within(builtIn).getAllByLabelText('Built-in rule')).not.toHaveLength(0);
    expect(within(own).queryAllByLabelText('Built-in rule')).toHaveLength(0);
  });
});
