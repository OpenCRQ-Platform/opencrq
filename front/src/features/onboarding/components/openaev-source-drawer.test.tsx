/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import type * as Router from '@tanstack/react-router';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { OPENAEV_DOCUMENTATION_URL } from '../onboarding-utils';
import { OpenaevSourceDrawer } from './openaev-source-drawer';

vi.mock('../../../providers/theme-provider', () => ({
  useTheme: () => ({ theme: 'light', effectiveTheme: 'light' }),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<typeof Router>(),
  Link: ({ children }: { children: ReactNode }) => <a href="#integrations">{children}</a>,
  useMatches: () => [],
}));

beforeAll(() => {
  // The service account choice is a Radix radio group, which measures its items.
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  i18n.load('en', {});
  i18n.activate('en');
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  cleanup();
});

const TENANT_ID = '89c70e9a-8317-4da7-8765-1b9ba004c32c';

const renderDrawer = (platformConfigured: boolean) => renderWithTrpc(
  <OpenaevSourceDrawer tenantId={TENANT_ID} open onClose={() => undefined} />,
  {
    answers: {
      'connectors.getConnector': { platformConfigured, tenantConfigured: false, state: platformConfigured ? 'not_configured' : 'unavailable', activeRunId: null },
      'connectors.getSchedule': { cadence: 'hourly', atMinute: null, weekday: null, timeZone: null, nextRunAt: null, offeredCadences: ['manual', 'hourly'] },
      'capabilities.hasManageSecurity': true,
      'serviceAccounts.getServiceAccounts': [],
      'integrations.getSettings': null,
    },
  },
);

describe('OpenaevSourceDrawer', () => {
  it('shows the URL and token variables of this tenant and the documentation link when the platform has not enabled OpenAEV', async () => {
    renderDrawer(false);

    expect(await screen.findByText("A platform administrator enables OpenAEV for this tenant: set the variables below in the platform's environment, then restart the platform.")).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'OpenAEV' })).toBeTruthy();
    expect(document.querySelector('pre')?.textContent).toBe(`CONNECTORS__OPENAEV__${TENANT_ID}__URL=\nCONNECTORS__OPENAEV__${TENANT_ID}__TOKEN=`);
    expect(screen.getByRole('link', { name: 'See the documentation' }).getAttribute('href')).toBe(OPENAEV_DOCUMENTATION_URL);
  });

  it('shows the configuration form and Sync now once the platform enabled OpenAEV', async () => {
    renderDrawer(true);

    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeTruthy();
  });
});
