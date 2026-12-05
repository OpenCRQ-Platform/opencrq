/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createTrpcTestClient, TrpcTestProviders } from '../../../providers/trpc-test-harness';
import { useMissingDataItems } from './use-missing-data-items';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SCOPE_ID = '00000000-0000-0000-0000-0000000000aa';

const renderItems = (noMappedAssetScopeId?: string, overrides: Record<string, unknown> = {}) => {
  const { trpcClient } = createTrpcTestClient({
    'crqIndicators.getTefMode': 'manual',
    'crqIndicators.getTefInput': null,
    'scenarioLossEstimates.getFinancialSummary': null,
    'crqIndicators.getLatestRun': null,
    ...overrides,
  });
  const wrapper = ({ children }: { children: ReactNode }) => <TrpcTestProviders trpcClient={trpcClient}>{children}</TrpcTestProviders>;
  return renderHook(() => useMissingDataItems({ riskScenarioId: 'scenario-1', noMappedAssetScopeId }), { wrapper });
};

describe('useMissingDataItems', () => {
  it('points the Estate item to the estate of the scope that maps no asset', async () => {
    const { result } = renderItems(SCOPE_ID);

    await waitFor(() => expect(result.current.length).toBeGreaterThan(0));
    expect(result.current.find((item) => item.key === 'no-mapped-asset')?.action)
      .toEqual({ kind: 'scope-estate', organizationId: SCOPE_ID });
  });

  it('leaves the Estate item out when the scope has an estate to price', async () => {
    const { result } = renderItems();

    await waitFor(() => expect(result.current.length).toBeGreaterThan(0));
    expect(result.current.some((item) => item.key === 'no-mapped-asset')).toBe(false);
  });

  it('asks for a frequency in auto mode when the suggested one is not available, without reading an estimate', async () => {
    let estimateReads = 0;
    const { result } = renderItems(undefined, {
      'crqIndicators.getTefMode': 'auto',
      'crqIndicators.getTefSuggestion': { attackOutcomeId: SCOPE_ID, attackOutcomeName: 'Espionage', reason: 'undetected_harvest', available: false },
      'crqIndicators.getAutoTefEstimate': () => {
        estimateReads += 1;
        throw new Error('no estimate to read');
      },
    });

    await waitFor(() => expect(result.current.length).toBeGreaterThan(0));
    expect(result.current.some((item) => item.key === 'tef')).toBe(true);
    expect(estimateReads).toBe(0);
  });
});
