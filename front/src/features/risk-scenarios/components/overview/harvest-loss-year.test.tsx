/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { HarvestLossYear } from './harvest-loss-year';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SCENARIO_ID = '00000000-0000-0000-0000-0000000000a1';

const answerWith = (lossYear: { p10: number, p50: number, p90: number } | null) => ({
  lifetimeYears: 25,
  aleMean: 100_000,
  decryptedWhileSensitiveShare: lossYear === null ? 0 : 0.8,
  lossYear,
  computedAt: null,
  levels: [],
});

const renderLine = (answer: unknown) => renderWithTrpc(<HarvestLossYear riskScenarioId={SCENARIO_ID} />, {
  answers: { 'crqIndicators.getScenarioRetentionWhatIf': answer },
});

describe('HarvestLossYear', () => {
  it('should give the year the loss is expected in and its range, years printed whole', async () => {
    renderLine(answerWith({ p10: 2034, p50: 2039, p90: 2045 }));

    expect(await screen.findByText('Loss expected around 2039 (2034 to 2045)')).toBeTruthy();
  });

  it('should say nothing when no world prices the loss', async () => {
    const { container, queryClient } = renderLine(answerWith(null));

    await waitFor(() => expect(queryClient.getQueryCache().getAll().every((query) => query.state.status === 'success')).toBe(true));
    expect(container.textContent).toBe('');
  });

  it('should say nothing for a scenario of another outcome', async () => {
    const { container, queryClient } = renderLine(null);

    await waitFor(() => expect(queryClient.getQueryCache().getAll().every((query) => query.state.status === 'success')).toBe(true));
    expect(container.textContent).toBe('');
  });
});
