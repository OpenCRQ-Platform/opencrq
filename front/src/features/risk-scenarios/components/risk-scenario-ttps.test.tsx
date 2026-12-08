/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { RiskScenarioTtps } from './risk-scenario-ttps';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    useNavigate: () => navigate,
    Link: ({ children }: { children: ReactNode }) => <a href="#link">{children}</a>,
  };
});

vi.mock('../../../hooks', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  usePersistedView: () => ({ view: 'value', setView: () => {} }),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  navigate.mockReset();
});

const SCOPE_ID = '00000000-0000-0000-0000-0000000000aa';

const RISK_SCENARIO = {
  id: 'scenario-1',
  organizationId: SCOPE_ID,
  attackOutcomeId: 'outcome-1',
  attackOutcome: { id: 'outcome-1', name: 'Data breach' },
};

const REPERTOIRE = {
  evidenceMode: 'curated',
  techniques: [{
    mitreTechniqueId: 'id-1',
    externalId: 'T1190',
    name: 'Exploit Public-Facing Application',
    weight: 1,
    threats: [{ id: 'actor-1', canonicalName: 'APT1', entityType: 'intrusion-set', share: 1 }],
    sourceCount: 1,
    tacticNames: ['Initial Access'],
  }],
  actors: [{ id: 'actor-1', canonicalName: 'APT1', entityType: 'intrusion-set', share: 1 }],
  unplayedCuratedCount: 0,
};

const renderTtps = (noMappedAsset: boolean, latestRun: unknown = null) => renderWithTrpc(
  <RiskScenarioTtps riskScenario={RISK_SCENARIO} />,
  {
    answers: {
      'organizations.getOrganization': { id: SCOPE_ID, name: 'Acme Lending', estateMode: 'closed', mappedAssetCount: noMappedAsset ? 0 : 12, noMappedAsset },
      'attackOutcomes.getRepertoireTechniquesForOutcome': REPERTOIRE,
      'crqIndicators.getLatestRun': latestRun,
      'crqIndicators.getActiveSimulation': null,
    },
  },
);

describe('RiskScenarioTtps, read in value', () => {
  it('offers both ways out of a scope that maps no asset instead of a run', async () => {
    renderTtps(true);

    await waitFor(() => expect(screen.getByText('Not priced: no mapped asset')).toBeTruthy());
    expect(screen.queryByText('Run CRQ')).toBeNull();

    fireEvent.click(screen.getByText('Manage assets'));
    fireEvent.click(screen.getByText('Declare the estate'));

    expect(navigate).toHaveBeenCalledTimes(2);
    expect(navigate.mock.calls[0][0]).toMatchObject({ search: { scopeDrawerTab: 'estate' } });
    expect(navigate.mock.calls[1][0]).toMatchObject({ search: { scopeDrawerTab: 'declared-estate' } });
  });

  it('asks for a run when the scope has an estate to price', async () => {
    renderTtps(false);

    await waitFor(() => expect(screen.getByText('No run has priced these techniques yet')).toBeTruthy());
    expect(screen.getByText('Run CRQ')).toBeTruthy();
    expect(screen.queryByText('Manage assets')).toBeNull();
    expect(screen.queryByText('Declare the estate')).toBeNull();
  });
});

describe('RiskScenarioTtps, over a run of the ransomware engine', () => {
  it('reads by usage whatever reading was kept, without the value reading to switch to', async () => {
    renderTtps(false, { id: 'run-1', engine: 'ransomware-v4', createdAt: new Date().toISOString(), iterations: 2000 });

    await waitFor(() => expect(screen.getByText('Exploit Public-Facing Application')).toBeTruthy());
    expect(screen.queryByText('No run has priced these techniques yet')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Read the techniques by' })).toBeNull();
  });

  it('keeps the value reading over a run of the attack run engine', async () => {
    renderTtps(false, { id: 'run-1', engine: 'attack-run', createdAt: new Date().toISOString(), iterations: 2000 });

    await waitFor(() => expect(screen.getByRole('group', { name: 'Read the techniques by' })).toBeTruthy());
  });
});
