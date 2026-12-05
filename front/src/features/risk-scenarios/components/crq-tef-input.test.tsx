/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { TefCatalog, TefRead } from '../../threat-event-frequency/threat-event-frequency-utils';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { CrqTefInput } from './crq-tef-input';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SCENARIO_ID = '019e0000-0000-7000-8000-0000000000c1';
const HNDL_ID = '019e0000-0000-7000-8000-0000000000a2';
const ESPIONAGE_ID = '019e0000-0000-7000-8000-0000000000a1';
const SCOPE = { id: '019e0000-0000-7000-8000-0000000000b1', name: 'Scope', sectorId: null, countryId: null, employeeCount: null, revenueBand: null };

const CATALOG: TefCatalog = {
  id: 'opencrq-open-data',
  version: '1.0.0',
  builtOn: '2026-11-08',
  publisher: 'Filigran',
  sources: [],
  sizeClasses: ['0-9', '10-49', '50-249', '250-999', '1000-4999', '5000+'],
  outcomes: [{ id: ESPIONAGE_ID, name: 'Espionage' }],
  sectors: [],
  countries: [],
  revenueBands: [],
};

const READ: TefRead = {
  catalogue: { id: CATALOG.id, version: CATALOG.version },
  countryIsoAlpha3: null,
  sectorName: null,
  sizeSource: 'none',
  country: '*',
  sector: null,
  sizeClasses: [],
  low: 0.01,
  likely: 0.05,
  high: 0.2,
  notMeasured: [],
  sources: [],
};

const renderInput = (suggestion: { available: boolean } | null) => {
  const rootRoute = createRootRoute({
    component: (): ReactNode => <CrqTefInput riskScenarioId={SCENARIO_ID} organizationId={SCOPE.id} attackOutcomeId={HNDL_ID} />,
  });
  return renderWithTrpc(
    <RouterProvider router={createRouter({ routeTree: rootRoute, history: createMemoryHistory() })} />,
    {
      answers: {
        'crqIndicators.getTefMode': 'auto',
        'crqIndicators.getTefSuggestion': suggestion === null
          ? null
          : { attackOutcomeId: ESPIONAGE_ID, attackOutcomeName: 'Espionage', reason: 'undetected_harvest', available: suggestion.available },
        'crqIndicators.getAutoTefEstimate': { min: READ.low, likely: READ.likely, max: READ.high, createdAt: '2026-12-05T00:00:00.000Z', read: READ },
        'crqIndicators.getTefCatalog': CATALOG,
        'organizations.getOrganization': SCOPE,
      },
    },
  );
};

describe('CrqTefInput', () => {
  it('should read the suggested outcome\'s frequency in auto mode and give the reason', async () => {
    renderInput({ available: true });

    expect(await screen.findByText(/^Suggested from this risk scope's Espionage frequency\. A harvest that succeeds is never detected/)).toBeTruthy();
    expect(await screen.findByText('Espionage')).toBeTruthy();
  });

  it('should ask for a value by hand, without reading an estimate, when the suggestion is unavailable', async () => {
    const { calls } = renderInput({ available: false });

    expect(await screen.findByText(/^This risk scope has no Espionage frequency to suggest: enter the frequency by hand\./)).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Auto' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((call) => call.path === 'crqIndicators.getAutoTefEstimate')).toBe(false);
  });

  it('should say nothing of a suggestion for an outcome that reads its own catalogue row', async () => {
    const { calls } = renderInput(null);

    await waitFor(() => expect(calls.some((call) => call.path === 'crqIndicators.getAutoTefEstimate')).toBe(true));
    expect(screen.queryByText(/Suggested from this risk scope/)).toBeNull();
  });
});
