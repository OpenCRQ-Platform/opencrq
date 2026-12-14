/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MappingRulePreview, MeasurementRule, MeasurementRulePrefill } from '../measurement-rules-utils';
import type { TrpcAnswers } from '../../../providers/trpc-test-harness';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { MeasurementRuleDrawer } from './measurement-rule-drawer';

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

const PREVIEW: MappingRulePreview = {
  definitions: 1,
  assets: 3,
  uniqueFindings: [{
    id: '00000000-0000-4000-8000-0000000000f1',
    kind: 'vulnerability',
    identifier: 'CVE-2024-3094',
    code: 'CVE-2024-3094',
    name: 'XZ Utils backdoor',
    testsTechniques: null,
    testsFunction: null,
    check: null,
    misconfigurationKind: null,
    detail: null,
    sources: ['tenable'],
    subSources: [],
    assets: 3,
  }],
  replaced: null,
};

const BUILT_IN: MeasurementRule = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Quantum-vulnerable key exchange',
  isDefault: true,
  enabled: true,
  condition: { source: null, subSource: null, kind: 'misconfiguration', code: { match: 'exact', value: 'tls_classical_kex' }, name: null, testsFamily: null, testsFunction: null },
  mode: 'add',
  matchCount: 2,
  controls: [{
    ruleId: '00000000-0000-4000-8000-000000000003',
    capabilityId: '00000000-0000-4000-8000-000000000002',
    capabilityExternalId: 'DIT-PQC',
    enabled: true,
    type: 'mapping',
    misconfigurationCheck: null,
    misconfigurationKind: null,
    measures: false,
    reach: null,
    techniques: [],
  }],
};

const renderDrawer = ({ rule = null, prefill, answers = {} }: { rule?: MeasurementRule | null, prefill?: MeasurementRulePrefill, answers?: TrpcAnswers } = {}) => {
  const rootRoute = createRootRoute({ component: Outlet });
  const rulesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/settings/engine/measurement-rules',
    component: (): ReactNode => <MeasurementRuleDrawer open rule={rule} prefill={prefill} onClose={() => {}} />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([rulesRoute]),
    history: createMemoryHistory({ initialEntries: ['/tenant-acme/settings/engine/measurement-rules'] }),
  });
  return renderWithTrpc(<RouterProvider router={router} />, {
    answers: {
      'measurementRules.getMeasurementRuleOptions': { targets: [], families: [] },
      'measurementRules.getMappingRuleSources': { reported: [{ source: 'tenable', subSource: 'web' }], registered: [] },
      'measurementRules.previewMappingRule': PREVIEW,
      ...answers,
    },
  });
};

const EMPTY_HINT = 'Add one condition at least. Without one, the rule would target every finding.';

const addCondition = async (label: string) => {
  await userEvent.click(await screen.findByRole('button', { name: 'Add a condition' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${label}`) }));
};

const removeCondition = (label: string) => fireEvent.click(screen.getByRole('button', { name: `Remove the condition ${label}` }));

const typeCode = async (match: 'Exact' | 'Regular expression', value: string) => {
  await addCondition('Code');
  const row = screen.getByRole('group', { name: 'Code' });
  fireEvent.click(within(row).getByRole('radio', { name: match }));
  fireEvent.change(within(row).getByRole('textbox', { name: 'Code' }), { target: { value } });
};

describe('MeasurementRuleDrawer, its conditions', () => {
  it.each(['Source', 'Sub-source', 'Type', 'Code', 'Finding name'])('adds and removes the condition %s', async (label) => {
    renderDrawer();
    expect(await screen.findByText(EMPTY_HINT)).toBeTruthy();

    await addCondition(label);
    expect(screen.getByRole('group', { name: label })).toBeTruthy();
    expect(screen.queryByText(EMPTY_HINT)).toBeNull();

    removeCondition(label);
    expect(screen.queryByRole('group', { name: label })).toBeNull();
    expect(screen.getByText(EMPTY_HINT)).toBeTruthy();
  });

  it('shows the type as expectation when asked what a rule tests, and removes what it tests with the type', async () => {
    renderDrawer();
    await addCondition('What it tests');
    expect(screen.getByRole('group', { name: 'What it tests' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Type' })).toBeTruthy();

    removeCondition('What it tests');
    expect(screen.queryByRole('group', { name: 'What it tests' })).toBeNull();
    removeCondition('Type');
    expect(screen.getByText(EMPTY_HINT)).toBeTruthy();
  });

  it('offers a condition already added no second time', async () => {
    renderDrawer();
    await addCondition('Code');
    await userEvent.click(screen.getByRole('button', { name: 'Add a condition' }));
    expect(screen.queryByRole('menuitem', { name: /^Code/ })).toBeNull();
    expect(screen.getByRole('menuitem', { name: /^Finding name/ })).toBeTruthy();
  });
});

describe('MeasurementRuleDrawer, the findings it targets', () => {
  it('lists the unique findings the conditions target once they settle', async () => {
    const { calls } = renderDrawer();
    await typeCode('Exact', 'CVE-2024-3094');

    expect(await screen.findByText('XZ Utils backdoor', undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText(/Targets 1 unique finding, on 3 assets/)).toBeTruthy();
    const previews = calls.filter((call) => call.path === 'measurementRules.previewMappingRule');
    expect(previews.at(-1)?.input).toMatchObject({ condition: { code: { match: 'exact', value: 'CVE-2024-3094' } }, mode: 'add' });
  });

  it('says a rule matching nothing still applies to findings that arrive later', async () => {
    renderDrawer({ answers: { 'measurementRules.previewMappingRule': { definitions: 0, assets: 0, uniqueFindings: [], replaced: null } } });
    await typeCode('Exact', 'CVE-1999-0001');
    expect(await screen.findByText('No unique finding matches today. The rule still applies to findings that arrive later.', undefined, { timeout: 3000 })).toBeTruthy();
  });

  it('shows the server\'s refusal of a pattern in place of the table', async () => {
    renderDrawer({
      answers: {
        'measurementRules.previewMappingRule': () => {
          throw new Error('The pattern tls( is not a valid regular expression.');
        },
      },
    });
    await typeCode('Regular expression', 'tls(');
    expect(await screen.findByText('The pattern tls( is not a valid regular expression.', undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('refuses a backreference without asking the server', async () => {
    const { calls } = renderDrawer();
    await typeCode('Regular expression', '(a)\\1');
    expect(await screen.findByText(/backreference|refer back/i)).toBeTruthy();
    expect(calls.filter((call) => call.path === 'measurementRules.previewMappingRule')).toHaveLength(0);
  });

  it('refuses a value longer than the limit without asking the server', async () => {
    const { calls } = renderDrawer();
    await typeCode('Exact', 'a'.repeat(201));
    expect(await screen.findByText('An exact value holds 200 characters at most.')).toBeTruthy();
    expect(calls.filter((call) => call.path === 'measurementRules.previewMappingRule')).toHaveLength(0);
  });
});

describe('MeasurementRuleDrawer, its mode', () => {
  it('starts on Add, and warns what a Replace rule drops once chosen', async () => {
    const replaced = { definitions: 4, sources: ['tenable'], example: { definitionName: 'XZ Utils backdoor', source: 'tenable', capabilityExternalId: 'VM-01', capabilityName: 'Vulnerability management' } };
    const { calls } = renderDrawer({
      answers: { 'measurementRules.previewMappingRule': (input: { mode: string }) => ({ ...PREVIEW, replaced: input.mode === 'replace' ? replaced : null }) },
    });
    expect((await screen.findByRole<HTMLButtonElement>('radio', { name: 'Add' })).getAttribute('aria-checked')).toBe('true');

    await typeCode('Exact', 'CVE-2024-3094');
    fireEvent.click(screen.getByRole('radio', { name: 'Replace' }));

    expect(await screen.findByText(/says something about 4 of these unique findings, such as VM-01 on XZ Utils backdoor/, undefined, { timeout: 3000 })).toBeTruthy();
    expect(calls.some((call) => call.path === 'measurementRules.previewMappingRule' && JSON.stringify(call.input).includes('"mode":"replace"'))).toBe(true);
  });
});

describe('MeasurementRuleDrawer, a built-in rule', () => {
  it('opens read-only but for whether it is enabled and its techniques', async () => {
    renderDrawer({ rule: BUILT_IN });
    expect(await screen.findByText('A built-in rule: only whether it is enabled and the techniques it opens can change.')).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /^Name/ }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Add a condition' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove the condition/ })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('switch', { name: 'Enabled' }).disabled).toBe(false);
  });
});

describe('MeasurementRuleDrawer, prefilled from a unique finding', () => {
  it('sets the type and the exact code, no source, and names the rule after the finding', async () => {
    renderDrawer({ prefill: { kind: 'vulnerability', code: 'CVE-2024-3094', name: 'XZ Utils backdoor' } });
    expect((await screen.findByRole<HTMLInputElement>('textbox', { name: /^Name/ })).value).toBe('XZ Utils backdoor');
    const code = screen.getByRole('group', { name: 'Code' });
    expect(within(code).getByRole<HTMLInputElement>('textbox', { name: 'Code' }).value).toBe('CVE-2024-3094');
    expect(within(code).getByRole('radio', { name: 'Exact' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('group', { name: 'Type' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Source' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Sub-source' })).toBeNull();
    await waitFor(() => expect(screen.getByText('XZ Utils backdoor', { selector: 'a, a *' })).toBeTruthy(), { timeout: 3000 });
  });
});
