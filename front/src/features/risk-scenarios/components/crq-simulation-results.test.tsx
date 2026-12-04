/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { CrqSimulationResults } from './crq-simulation-results';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...actual, useNavigate: () => navigate };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  navigate.mockReset();
});

const SCOPE_ID = '00000000-0000-0000-0000-0000000000aa';

const renderResults = (scope: { estateMode: string, mappedAssetCount: number, noMappedAsset: boolean }) => {
  const answers = {
    'crqIndicators.getLatestRun': null,
    'organizations.getOrganization': { id: SCOPE_ID, name: 'Acme Lending', ...scope },
    'crqIndicators.getRunWithScores': null,
  };

  return renderWithTrpc(
    createElement(CrqSimulationResults, { riskScenarioId: 'scenario-1', organizationId: SCOPE_ID }),
    { answers },
  );
};

const renderSkipped = (latestRun: object | null) => {
  const answers = {
    'crqIndicators.getLatestRun': latestRun,
    'crqIndicators.getRunSkipReason': 'no-declared-estate',
    'organizations.getOrganization': { id: SCOPE_ID, name: 'Acme Lending', estateMode: 'open', mappedAssetCount: 12, noMappedAsset: false },
    'crqIndicators.getRunWithScores': null,
  };
  return renderWithTrpc(
    createElement(CrqSimulationResults, { riskScenarioId: 'scenario-1', organizationId: SCOPE_ID }),
    { answers },
  );
};

const renderRun = (engine: string) => {
  const answers = {
    'crqIndicators.getLatestRun': { id: 'run-1', engine, createdAt: new Date().toISOString(), iterations: 2000, aleMean: 1000, aleP10: 800, aleP90: 1200, cornerConstants: null, estateMode: null, estateAssetCount: null, boostApplied: null },
    'organizations.getOrganization': { id: SCOPE_ID, name: 'Acme Lending', estateMode: 'closed', mappedAssetCount: 12, noMappedAsset: false },
    'crqIndicators.getRunWithScores': { groupScores: [], reachGaps: [], unplayableObstacles: [], techniqueWhatIfResults: [] },
    'crqIndicators.getEntryTechniqueBreakdown': [{
      id: '00000000-0000-0000-0000-000000000001',
      techniqueExternalId: 'T1078',
      name: 'Valid Accounts',
      attemptsMean: 10,
      enterMean: 0.5,
      rightsPassMean: 0.8,
      reachPassMean: 0.5,
      encryptPassMean: 0.5,
      containmentMean: 0.1,
      aleMean: 1000,
      successfulEntryShare: 1,
    }],
  };
  return renderWithTrpc(
    createElement(CrqSimulationResults, { riskScenarioId: 'scenario-1', organizationId: SCOPE_ID }),
    { answers },
  );
};

describe('CrqSimulationResults, by engine of the latest run', () => {
  it('swaps the attack run cards for the entry technique card over a ransomware engine run', async () => {
    renderRun('ransomware-v4');

    await waitFor(() => expect(screen.getByText('Initial access techniques')).toBeTruthy());
    expect(screen.queryByText('Actors')).toBeNull();
    expect(screen.queryByText('Attacks the run could not score')).toBeNull();
  });

  it('keeps the attack run cards over an attack run', async () => {
    renderRun('attack-run');

    await waitFor(() => expect(screen.getByText('Actors')).toBeTruthy());
    expect(screen.getByText('Attacks the run could not score')).toBeTruthy();
    expect(screen.queryByText('Initial access techniques')).toBeNull();
  });
});

describe('CrqSimulationResults', () => {
  it('reads Not priced with its reason when the scope maps nothing', async () => {
    renderResults({ estateMode: 'closed', mappedAssetCount: 0, noMappedAsset: true });

    await waitFor(() => expect(screen.getByText(/Not priced: no mapped asset/)).toBeTruthy());
  });

  it('sends the reader to the asset mapping of the scope', async () => {
    renderResults({ estateMode: 'closed', mappedAssetCount: 0, noMappedAsset: true });

    await waitFor(() => expect(screen.getByText('Manage assets')).toBeTruthy());
    fireEvent.click(screen.getByText('Manage assets'));

    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate.mock.calls[0][0]).toMatchObject({ search: { scopeDrawerTab: 'estate' } });
  });

  it('sends the reader to the declared estate of the scope', async () => {
    renderResults({ estateMode: 'closed', mappedAssetCount: 0, noMappedAsset: true });

    await waitFor(() => expect(screen.getByText('Declare the estate')).toBeTruthy());
    fireEvent.click(screen.getByText('Declare the estate'));

    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate.mock.calls[0][0]).toMatchObject({ search: { scopeDrawerTab: 'declared-estate' } });
  });

  it('asks for a run instead when the scope has an estate to price', async () => {
    renderResults({ estateMode: 'closed', mappedAssetCount: 12, noMappedAsset: false });

    await waitFor(() => expect(screen.getByText(/No simulation has been run yet/)).toBeTruthy());
    expect(screen.queryByText('Manage assets')).toBeNull();
    expect(screen.queryByText('Declare the estate')).toBeNull();
  });

  describe('a run skipped for a missing declared estate', () => {
    it('says so, instead of the empty state, when the scenario has no run', async () => {
      renderSkipped(null);

      await waitFor(() => expect(screen.getByText(/Not priced: no declared estate/)).toBeTruthy());
      expect(screen.queryByText(/No simulation has been run yet/)).toBeNull();
    });

    it('says so above the older run it left on screen', async () => {
      renderSkipped({ id: 'run-1', engine: 'attack-run', createdAt: new Date().toISOString(), iterations: 2000, aleMean: 1000, aleP10: 800, aleP90: 1200, cornerConstants: null, estateMode: null, estateAssetCount: null, boostApplied: null });

      await waitFor(() => expect(screen.getByText(/Not priced: no declared estate/)).toBeTruthy());
      expect(screen.getByText('What this run rests on')).toBeTruthy();
    });

    it('sends the reader to the declared estate questionnaire of the scope', async () => {
      renderSkipped(null);

      await waitFor(() => expect(screen.getByText('Declare the estate')).toBeTruthy());
      fireEvent.click(screen.getByText('Declare the estate'));

      expect(navigate.mock.calls[0][0]).toMatchObject({ search: { scopeDrawerTab: 'declared-estate' } });
    });
  });
});
