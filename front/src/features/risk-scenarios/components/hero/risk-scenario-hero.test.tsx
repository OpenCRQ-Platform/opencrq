/** @vitest-environment jsdom */
import type { AnchorHTMLAttributes } from 'react';
import { i18n } from '@lingui/core';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FAILED, NEVER, renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { RiskScenarioHero } from './risk-scenario-hero';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params: _params, search, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string, params?: unknown, search?: Record<string, string> }) => (
    <a href={search === undefined ? to : `${to}?${new URLSearchParams(search).toString()}`} {...props} />
  ),
}));

const SCENARIO = {
  id: '0193a0b4-0000-7000-8000-0000000000a1',
  name: 'Recorded customer traffic decrypted later',
  organizationId: '0193a0b4-0000-7000-8000-0000000000b1',
  attackOutcome: { id: '0193a0b4-0000-7000-8000-0000000000c1' },
};

const RUN = { id: '0193a0b4-0000-7000-8000-0000000000d1', createdAt: new Date('2026-12-06T14:45:00Z'), aleMean: 9_600_000 };

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const ANSWERS = {
  'crqIndicators.getLatestRun': RUN,
  'threats.getRelevantForScenario': { items: [] },
  'riskScenarios.countFixesLoweringLoss': { count: 0 },
};

const renderHero = (answers: Record<string, unknown>, run: { isRunning?: boolean, inputsChanged?: boolean } = {}) => renderWithTrpc(
  <RiskScenarioHero riskScenario={SCENARIO} actions={null} isRunning={run.isRunning ?? false} inputsChanged={run.inputsChanged ?? false} />,
  { answers: { ...ANSWERS, ...answers } },
);

const reading = (href: RegExp) => screen.getAllByRole('link').find((link) => href.test(link.getAttribute('href') ?? ''))!;

describe('RiskScenarioHero', () => {
  it('should show each reading as soon as its own source answers, the others still loading', async () => {
    renderHero({
      'crqIndicators.getLatestRun': RUN,
      'riskScenarios.getControlCapabilitiesForRiskScenario': NEVER,
      'threats.getRelevantForScenario': NEVER,
      'riskScenarios.countFixesLoweringLoss': { count: 3 },
    });

    await waitFor(() => expect(reading(/\/overview$/).textContent).toContain('per year'));
    expect(reading(/\/findings\?view=fixes$/).textContent).toContain('3 to fix');
    expect(reading(/\/controls$/).getAttribute('aria-busy')).toBe('true');
    expect(reading(/\/threat$/).getAttribute('aria-busy')).toBe('true');
    expect(reading(/\/overview$/).getAttribute('aria-busy')).toBe('false');
  });

  it('should leave a failing reading empty and keep the others', async () => {
    renderHero({
      'crqIndicators.getLatestRun': RUN,
      'threats.getRelevantForScenario': FAILED,
      'riskScenarios.countFixesLoweringLoss': FAILED,
    });

    await waitFor(() => expect(reading(/\/threat$/).getAttribute('aria-busy')).toBe('false'));
    await waitFor(() => expect(reading(/\/findings\?view=fixes$/).getAttribute('aria-busy')).toBe('false'));
    expect(reading(/\/threat$/).textContent).not.toMatch(/\d/);
    expect(reading(/\/findings\?view=fixes$/).textContent).not.toMatch(/\d/);
    expect(reading(/\/overview$/).textContent).toContain('per year');
  });

  it('should count the threats of strong relevance alone', async () => {
    renderHero({
      'threats.getRelevantForScenario': { items: [{ combinedRelevance: 1 }, { combinedRelevance: 0.5 }, { combinedRelevance: 0.4 }] },
    });

    await waitFor(() => expect(reading(/\/threat$/).textContent).toContain('2 threats'));
  });

  it('should say a scenario never simulated is not priced', async () => {
    renderHero({ 'crqIndicators.getLatestRun': null });

    await waitFor(() => expect(reading(/\/overview$/).textContent).toContain('Not priced'));
    expect(reading(/\/crq$/).textContent).toContain('Never simulated');
  });

  it('should say a run is going on, then that the inputs changed since the latest run', async () => {
    const { rerender } = renderHero({ 'crqIndicators.getLatestRun': RUN }, { isRunning: true });
    await waitFor(() => expect(reading(/\/crq$/).textContent).toContain('Running'));

    rerender(<RiskScenarioHero riskScenario={SCENARIO} actions={null} isRunning={false} inputsChanged />);
    expect(reading(/\/crq$/).textContent).toContain('Needs a new run');
  });
});
