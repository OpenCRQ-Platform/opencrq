/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MissingDataItem } from './use-missing-data-items';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ScenarioConfigurationAccordion } from './scenario-configuration-accordion';

interface LinkStubProps {
  to: string,
  params?: (previous: Record<string, string>) => Record<string, string>,
  search?: Record<string, string>,
  children: ReactNode,
}

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ to, params, search, children }: LinkStubProps) => (
      <a
        href="#stub"
        data-to={to}
        data-organization-id={params?.({ tenantId: 'tenant-1' }).organizationId}
        data-scope-drawer-tab={search?.scopeDrawerTab}
      >
        {children}
      </a>
    ),
  };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const ESTATE_ITEM: MissingDataItem = {
  key: 'no-mapped-asset',
  labelKey: 'estate',
  label: 'Estate',
  description: 'The scope maps no asset and declares no estate.',
  action: { kind: 'scope-estate', organizationId: 'scope-1' },
};

const FINANCIAL_ITEM: MissingDataItem = {
  key: 'loss-drivers',
  labelKey: 'loss-drivers',
  label: 'Financial Impact',
  description: 'Fill in at least one loss driver estimate.',
  action: {
    kind: 'scenario-tab',
    from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
    to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/financial-impact',
    text: 'Go to Financial Impact',
  },
};

describe('ScenarioConfigurationAccordion', () => {
  it('offers both ways out of an empty estate, on the scope that holds it', () => {
    renderWithTrpc(<ScenarioConfigurationAccordion items={[ESTATE_ITEM]} />, { answers: {} });

    const manage = screen.getByText('Manage assets').closest('a');
    const declare = screen.getByText('Declare the estate').closest('a');

    expect(manage?.dataset.scopeDrawerTab).toBe('estate');
    expect(declare?.dataset.scopeDrawerTab).toBe('declared-estate');
    for (const link of [manage, declare]) {
      expect(link?.dataset.to).toBe('/$tenantId/{-$organizationId}/details/overview');
      expect(link?.dataset.organizationId).toBe('scope-1');
    }
  });

  it('keeps a single link to the scenario tab for an input to fill in', () => {
    renderWithTrpc(<ScenarioConfigurationAccordion items={[FINANCIAL_ITEM]} />, { answers: {} });

    expect(screen.getByText('Go to Financial Impact')).toBeTruthy();
    expect(screen.queryByText('Manage assets')).toBeNull();
    expect(screen.queryByText('Declare the estate')).toBeNull();
  });
});
