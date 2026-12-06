/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PeriodWindowId } from '../../../../components/shared';
import type { FactorCompositions } from './ale-decomposition-card';
import type { DecompositionRun } from './ale-decomposition-utils';
import { formatDate } from '../../../../utils';
import { EMPTY_VALUE } from '../../../../utils/empty-value';
import { AleDecompositionCard } from './ale-decomposition-card';

const DAY_MS = 24 * 60 * 60 * 1000;

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

let nextId = 0;

const run = (overrides: Partial<DecompositionRun> = {}): DecompositionRun => {
  nextId += 1;
  return {
    id: `run-${nextId}`,
    createdAt: new Date().toISOString(),
    aleMean: 1_000_000,
    aleP10: 500_000,
    aleP90: 2_000_000,
    tefMin: 1,
    tefLikely: 2,
    tefMax: 4,
    outcomeBlocked: 0.4,
    outcomeEvicted: 0.2,
    outcomeImpactDetected: 0.3,
    outcomeImpactUndetected: 0.1,
    magnitudeMean: 300_000,
    ...overrides,
  };
};

const COMPOSITIONS: FactorCompositions = {
  threats: { retained: 6, strong: 2 },
  lossDrivers: {
    heaviest: [
      { id: 'driver-1', name: 'Customer notification', expectedCost: 9_200_000 },
      { id: 'driver-2', name: 'Regulatory fines', expectedCost: 6_100_000 },
    ],
    others: { count: 2, total: 3_200_000 },
  },
};

/** `runs` newest first, every one of them sampled. */
const renderCard = async (
  runs: ReadonlyArray<DecompositionRun>,
  unavailable = false,
  onWindowChange: (windowId: PeriodWindowId) => void = () => {},
  pending = false,
  compositions: FactorCompositions = COMPOSITIONS,
) => {
  const timeline = { latest: runs.slice(0, 2), points: runs.toReversed(), until: new Date().toISOString() };
  const rootRoute = createRootRoute({ component: Outlet });
  const scenarioRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
    component: (): ReactNode => (
      <I18nProvider i18n={i18n}>
        {/* Radix only mounts the hidden native select, and with it the echo, for a Select inside a form. */}
        <form>
          <AleDecompositionCard timeline={timeline} compositions={compositions} unavailable={unavailable} pending={pending} windowId="90d" onWindowChange={onWindowChange} />
        </form>
      </I18nProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([scenarioRoute]),
    history: createMemoryHistory({ initialEntries: ['/tenant-1/risk-scenarios/scenario-1'] }),
  });
  const rendered = render(<RouterProvider router={router} />);
  await screen.findByText('Annual Loss Exposure');
  return rendered;
};

const selectWindow = (windowId: string) => {
  const select = document.querySelector('select');
  if (select === null) {
    throw new Error('the hidden native select Radix echoes from is missing');
  }
  fireEvent.change(select, { target: { value: windowId } });
};

const curveLabel = (name: RegExp): string | null => screen.getByRole('img', { name }).getAttribute('aria-label');

const factorPaper = (title: string): HTMLElement => {
  const paper = screen.getByText(title).parentElement;
  if (paper === null) {
    throw new Error(`the ${title} paper is missing`);
  }
  return paper;
};

/** The header, the body and the footer of one factor. */
const factorCard = (title: string): HTMLElement => {
  const card = factorPaper(title).parentElement;
  if (card === null) {
    throw new Error(`the ${title} card is missing`);
  }
  return card;
};

const bodyLines = (card: HTMLElement): Array<string> =>
  [...card.querySelectorAll('dl > div')].map((line) => [...line.children].map((cell) => cell.textContent).join(': '));

const TAB_HREFS = {
  threat: '/tenant-1/risk-scenarios/scenario-1/threat',
  controls: '/tenant-1/risk-scenarios/scenario-1/controls',
  financialImpact: '/tenant-1/risk-scenarios/scenario-1/financial-impact',
};

const CURVES = [
  /Annual loss exposure over time/,
  /Threat event frequency over time/,
  /Effective susceptibility over time/,
  /Loss magnitude over time/,
];

describe('AleDecompositionCard', () => {
  it('should ask for the period selected', async () => {
    const onWindowChange = vi.fn();
    await renderCard([run()], false, onWindowChange);
    selectWindow('12m');
    expect(onWindowChange).toHaveBeenCalledWith('12m');
  });

  it('should dim every curve and announce the load while the new period is on its way', async () => {
    await renderCard([run()], false, () => {}, true);
    expect(await screen.findByText('Loading')).toBeDefined();
    for (const curve of CURVES) {
      expect(screen.getByRole('img', { name: curve }).closest('.opacity-40')).not.toBeNull();
    }
  });

  it('should leave the curves undimmed once the period is loaded', async () => {
    const { container } = await renderCard([run()]);
    expect(screen.queryByText('Loading')).toBeNull();
    expect(container.querySelector('.opacity-40')).toBeNull();
  });

  it('should draw all four curves from the first sampled run', async () => {
    const oldDate = new Date(Date.now() - 200 * DAY_MS);
    await renderCard([run(), run({ createdAt: oldDate.toISOString(), aleMean: 400_000, tefLikely: 1.5, magnitudeMean: 200_000 })]);
    for (const curve of CURVES) {
      expect(curveLabel(curve)).toContain(formatDate(oldDate));
    }
  });

  it('should make the covered content inert while the data is unavailable', async () => {
    const { container } = await renderCard([run()], true);
    expect(screen.getByText('Insufficient data')).toBeDefined();
    expect(container.querySelector('[inert]')).not.toBeNull();
  });

  it('should leave the content reachable once the data is available', async () => {
    const { container } = await renderCard([run(), run()]);
    expect(screen.queryByText('Insufficient data')).toBeNull();
    expect(container.querySelector('[inert]')).toBeNull();
  });

  it('should print no change and no previous value for a single run', async () => {
    await renderCard([run()]);
    expect(screen.queryByText(/^[+−]/)).toBeNull();
    expect(screen.queryByText(/pts$/)).toBeNull();
    expect(screen.getByText(/per year on average/).textContent).toBe('per year on average · $500K to $2.0M');
  });

  it('should print the previous value and its date beside the band', async () => {
    const previousDate = new Date(Date.now() - 3 * DAY_MS);
    await renderCard([run(), run({ createdAt: previousDate.toISOString(), aleMean: 800_000 })]);
    expect(screen.getByText(/per year on average/).textContent).toContain(`$800K on ${formatDate(previousDate)}`);
  });

  it('should read the TEF as empty when the latest run has none', async () => {
    await renderCard([run({ tefMin: null, tefLikely: null, tefMax: null, aleMean: null, aleP10: null, aleP90: null })]);
    expect(within(factorPaper('Threat event frequency (TEF)')).getByText(EMPTY_VALUE)).toBeDefined();
  });

  it('should hide the p10 to p90 line when the latest run has no band', async () => {
    await renderCard([run({ aleP10: null, aleP90: null })]);
    expect(screen.queryByText(/per year on average/)).toBeNull();
  });

  it('should print a sub-point move of the susceptibility at one decimal', async () => {
    // The fixture prices 35.5% of a loss event; scaling every outcome by 1.02 lifts it to 36.2%, which whole points print as 0.
    const previous = run({ createdAt: new Date(Date.now() - DAY_MS).toISOString() });
    const latest = run({ outcomeEvicted: 0.204, outcomeImpactDetected: 0.306, outcomeImpactUndetected: 0.102 });
    await renderCard([latest, previous]);
    expect(within(factorPaper('Effective susceptibility')).getByText(/pts$/).textContent).toBe('+0.7 pts');
  });

  it('should open what changed from the loss, a button and each factor header once there are two runs', async () => {
    await renderCard([run(), run({ createdAt: new Date(Date.now() - DAY_MS).toISOString() })]);
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual([
      '/tenant-1/risk-scenarios/scenario-1/changes?tab=ale',
      '/tenant-1/risk-scenarios/scenario-1/changes?tab=ale',
      '/tenant-1/risk-scenarios/scenario-1/changes?tab=tef',
      TAB_HREFS.threat,
      '/tenant-1/risk-scenarios/scenario-1/changes?tab=susceptibility',
      TAB_HREFS.controls,
      '/tenant-1/risk-scenarios/scenario-1/changes?tab=magnitude',
      TAB_HREFS.financialImpact,
    ]);
  });

  it('should offer no comparison for a single run', async () => {
    await renderCard([run()]);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([TAB_HREFS.threat, TAB_HREFS.controls, TAB_HREFS.financialImpact]);
  });

  it('should list the retained threats and those of strong relevance, and open the Threat tab', async () => {
    await renderCard([run()]);
    const card = factorCard('Threat event frequency (TEF)');
    expect(bodyLines(card)).toEqual(['Retained threats: 6', 'Of strong relevance: 2']);
    expect(within(card).getByRole('link', { name: 'See the Threat tab' }).getAttribute('href')).toBe(TAB_HREFS.threat);
  });

  it('should list the latest run\'s four outcomes costliest first, and open the Controls tab', async () => {
    await renderCard([run(), run({ createdAt: new Date(Date.now() - DAY_MS).toISOString(), outcomeBlocked: 0.9 })]);
    const card = factorCard('Effective susceptibility');
    expect(bodyLines(card)).toEqual([
      'Impact, unnoticed: 10.0%',
      'Impact, noticed: 30.0%',
      'Evicted in time: 20.0%',
      'Blocked before the objective: 40.0%',
    ]);
    expect(within(card).getByRole('link', { name: 'See the Controls tab' }).getAttribute('href')).toBe(TAB_HREFS.controls);
  });

  it('should list the two heaviest loss drivers then the others in one line, and open the Financial impact tab', async () => {
    await renderCard([run()]);
    const card = factorCard('Loss magnitude (LM)');
    expect(bodyLines(card)).toEqual(['Customer notification: $9.2M', 'Regulatory fines: $6.1M', '2 other drivers: $3.2M']);
    expect(within(card).getByRole('link', { name: 'See the Financial Impact tab' }).getAttribute('href')).toBe(TAB_HREFS.financialImpact);
  });

  it('should print the empty value for a composition with no data and keep its link', async () => {
    await renderCard([run({ outcomeBlocked: null })], false, () => {}, false, { threats: null, lossDrivers: null });
    for (const [title, link] of [
      ['Threat event frequency (TEF)', 'See the Threat tab'],
      ['Effective susceptibility', 'See the Controls tab'],
      ['Loss magnitude (LM)', 'See the Financial Impact tab'],
    ] as const) {
      const card = factorCard(title);
      expect(bodyLines(card)).toEqual([]);
      expect(within(card).getAllByText(EMPTY_VALUE).length).toBeGreaterThan(0);
      expect(within(card).getByRole('link', { name: link })).toBeDefined();
    }
  });

  it('should hold the place of a composition still loading', async () => {
    await renderCard([run()], false, () => {}, false, { threats: undefined, lossDrivers: undefined });
    expect(bodyLines(factorCard('Threat event frequency (TEF)'))).toEqual([]);
    expect(within(factorCard('Threat event frequency (TEF)')).queryByText(EMPTY_VALUE)).toBeNull();
    expect(within(factorCard('Threat event frequency (TEF)')).getByRole('link', { name: 'See the Threat tab' })).toBeDefined();
  });
});
