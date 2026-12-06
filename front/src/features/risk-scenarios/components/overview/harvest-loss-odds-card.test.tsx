/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { HarvestLossOddsCard } from './harvest-loss-odds-card';

vi.mock('../../../../providers/theme-provider', () => ({
  useTheme: () => ({ effectiveTheme: 'dark' }),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
});

const SCENARIO_ID = '00000000-0000-0000-0000-0000000000a1';

const CURVE = [
  { years: 0, middle: 0, pessimistic: 0, optimistic: 0 },
  { years: 5, middle: 0.0996, pessimistic: 0.0519, optimistic: 0.1473 },
  { years: 10, middle: 0.3827, pessimistic: 0.2762, optimistic: 0.4892 },
  { years: 30, middle: 0.8688, pessimistic: 0.8108, optimistic: 0.9269 },
];

const answerWith = (
  lifetimeYears: number | null,
  atSensitivityEnd: { middle: number, pessimistic: number, optimistic: number },
  lifetimeToday: number | null = lifetimeYears,
) => ({
  lifetimeYears: lifetimeToday,
  aleMean: 100_000,
  decryptedWhileSensitiveShare: atSensitivityEnd.middle,
  lossYear: null,
  computedAt: null,
  levels: [],
  arrival: {
    source: { label: 'The survey cited', publishedOn: '2026-03', respondents: 26 },
    surveyYear: 2025,
    curve: CURVE,
    harvestYear: 2026,
    sensitivityLifetimeYears: lifetimeYears,
    sensitivityEndYear: lifetimeYears === null ? null : 2026 + lifetimeYears,
    atSensitivityEnd,
    lifetimeChangedSinceRun: lifetimeToday !== lifetimeYears,
  },
});

const renderCard = (answer: unknown) => renderWithTrpc(<HarvestLossOddsCard riskScenarioId={SCENARIO_ID} />, {
  answers: { 'crqIndicators.getScenarioRetentionWhatIf': answer },
});

describe('HarvestLossOddsCard', () => {
  it('should give the probability, the year it is read at and where it comes from', async () => {
    renderCard(answerWith(8, { middle: 0.326, pessimistic: 0.231, optimistic: 0.421 }));

    expect(await screen.findByText('33%')).toBeTruthy();
    expect(screen.getByText('About 1 simulated world in 3 sees the quantum computer arrive before 2034, the end of the data\'s sensitivity.')).toBeTruthy();
    expect(screen.getByText('2026')).toBeTruthy();
    expect(screen.getByText('8 years')).toBeTruthy();
    expect(screen.getByText('2034')).toBeTruthy();
    expect(screen.getByText('Source: The survey cited, 26 experts surveyed, published in March 2026.')).toBeTruthy();
  });

  it('should keep reading the lifetime of the run and say that the one of today changed since it', async () => {
    renderCard(answerWith(8, { middle: 0.326, pessimistic: 0.231, optimistic: 0.421 }, 5));

    expect(await screen.findByText('The sensitivity lifetime changed since the last run (now 5 years): run a CRQ simulation to update this probability.')).toBeTruthy();
    expect(screen.getByText('8 years')).toBeTruthy();
    expect(screen.getByText('2034')).toBeTruthy();
  });

  it('should say nothing of the lifetime while the run priced the one of today', async () => {
    renderCard(answerWith(8, { middle: 0.326, pessimistic: 0.231, optimistic: 0.421 }));

    await screen.findByText('33%');
    expect(screen.queryByText(/changed since the last run/)).toBeNull();
  });

  it('should read data sensitive forever at the end of the survey', async () => {
    renderCard(answerWith(null, { middle: 0.8688, pessimistic: 0.8108, optimistic: 0.9269 }));

    expect(await screen.findByText('87%')).toBeTruthy();
    expect(screen.getByText('About 9 simulated worlds in 10 see the quantum computer arrive by 2055, the end of the survey, and the data stays sensitive forever.')).toBeTruthy();
    expect(screen.getByText('Never')).toBeTruthy();
  });

  it('should say nothing for a scenario of another outcome', async () => {
    const { container, queryClient } = renderCard(null);

    await waitFor(() => expect(queryClient.getQueryCache().getAll().every((query) => query.state.status === 'success')).toBe(true));
    expect(container.textContent).toBe('');
  });
});
