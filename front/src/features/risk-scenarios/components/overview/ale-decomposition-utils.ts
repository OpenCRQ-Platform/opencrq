import { t } from '@lingui/core/macro';
import { pricedFraction } from '@app/module/client';
import { roundToDecimals, toPercentPoints } from '@app/utils/decimals';
import type { CrqRun } from '../crq-run-cards';
import { computePert, formatFixed, formatPointsAsPercent } from '../../../../utils';

export type DecompositionRun = Pick<CrqRun,
  | 'id'
  | 'createdAt'
  | 'aleMean' | 'aleP10' | 'aleP90'
  | 'tefMin' | 'tefLikely' | 'tefMax'
  | 'outcomeBlocked' | 'outcomeEvicted' | 'outcomeImpactDetected' | 'outcomeImpactUndetected'
  | 'magnitudeMean'
>;

export interface RunTimeline {
  /** The scenario's latest two runs, newest first. */
  latest: ReadonlyArray<DecompositionRun>,
  /** Its quantified runs as of evenly spread dates, oldest first, the first being the period's first quantified run. */
  points: ReadonlyArray<DecompositionRun>,
  until: string | Date,
}

export interface TimeAxis {
  start: Date,
  end: Date,
}

export interface SeriesPoint {
  at: Date,
  value: number,
  /** From 0 to 1 across the axis. */
  x: number,
}

export interface FactorReading {
  value: number | null,
  change: number | null,
  series: Array<SeriesPoint>,
}

export interface AleDecomposition {
  loss: FactorReading & { p10: number | null, p90: number | null, previous: { value: number, at: Date } | null },
  threat: FactorReading,
  defences: FactorReading,
  business: FactorReading,
  /** From the period's first sampled run to `until`, null without one. */
  axis: TimeAxis | null,
}

export const threatOf = (run: DecompositionRun): number | null =>
  (run.tefMin === null || run.tefLikely === null || run.tefMax === null
    ? null
    : computePert(run.tefMin, run.tefLikely, run.tefMax));

export const defencesOf = (run: DecompositionRun): number | null =>
  (run.outcomeEvicted === null || run.outcomeImpactDetected === null || run.outcomeImpactUndetected === null
    ? null
    : toPercentPoints(pricedFraction({
      evicted: run.outcomeEvicted,
      impactDetected: run.outcomeImpactDetected,
      impactUndetected: run.outcomeImpactUndetected,
    })));

const businessOf = (run: DecompositionRun): number | null => run.magnitudeMean;

/** A series whose last point is the run in force now is held to the axis end: that value is still the current one. */
const buildSeries = (
  points: ReadonlyArray<DecompositionRun>,
  axis: TimeAxis | null,
  currentRunId: string | undefined,
  valueOf: (run: DecompositionRun) => number | null,
): Array<SeriesPoint> => {
  if (axis === null) {
    return [];
  }
  const start = axis.start.getTime();
  const span = axis.end.getTime() - start;
  const xOf = (at: Date): number => (span <= 0 ? 1 : (at.getTime() - start) / span);

  const plotted = points.flatMap((run) => {
    const value = valueOf(run);
    const at = new Date(run.createdAt);
    return value === null || Number.isNaN(at.getTime()) ? [] : [{ runId: run.id, at, value }];
  });
  const series = plotted.map(({ at, value }) => ({ at, value, x: xOf(at) }));
  const last = plotted.at(-1);
  if (last !== undefined && last.runId === currentRunId && xOf(last.at) < 1) {
    series.push({ at: axis.end, value: last.value, x: 1 });
  }
  return series;
};

const axisOf = (timeline: RunTimeline): TimeAxis | null => {
  const first = timeline.points[0];
  if (first === undefined) {
    return null;
  }
  const start = new Date(first.createdAt);
  const end = new Date(timeline.until);
  return Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) ? null : { start, end };
};

const buildFactorReading = (
  timeline: RunTimeline,
  axis: TimeAxis | null,
  valueOf: (run: DecompositionRun) => number | null,
): FactorReading => {
  const [latest, previous] = timeline.latest;
  const latestValue = latest === undefined ? null : valueOf(latest);
  const previousValue = previous === undefined ? null : valueOf(previous);
  return {
    value: latestValue,
    change: latestValue === null || previousValue === null ? null : latestValue - previousValue,
    series: buildSeries(timeline.points, axis, latest?.id, valueOf),
  };
};

export const buildAleDecomposition = (timeline: RunTimeline): AleDecomposition => {
  const [latest, previous] = timeline.latest;
  const axis = axisOf(timeline);
  return {
    loss: {
      ...buildFactorReading(timeline, axis, (run) => run.aleMean),
      p10: latest?.aleP10 ?? null,
      p90: latest?.aleP90 ?? null,
      previous: previous === undefined || previous.aleMean === null
        ? null
        : { value: previous.aleMean, at: new Date(previous.createdAt) },
    },
    threat: buildFactorReading(timeline, axis, threatOf),
    defences: buildFactorReading(timeline, axis, defencesOf),
    business: buildFactorReading(timeline, axis, businessOf),
    axis,
  };
};

/**
 * The change between the previous reading and `value`, each rounded to `fractionDigits` first, so
 * the printed change is the difference of the two printed figures.
 */
export const printedChange = (value: number, change: number, fractionDigits: number): number =>
  roundToDecimals(roundToDecimals(value, fractionDigits) - roundToDecimals(value - change, fractionDigits), fractionDigits);

export const THREAT_DIGITS = 2;
export const DEFENCES_DIGITS = 1;

export const formatThreat = (value: number): string => formatFixed(value, THREAT_DIGITS);

/** The effective susceptibility, held in percentage points. */
export const formatDefences = (percentPoints: number): string => formatPointsAsPercent(percentPoints, DEFENCES_DIGITS);

export const pointsLabel = (signedPoints: string): string => t`${signedPoints} pts`;

export type RunOutcome = 'impactUndetected' | 'impactDetected' | 'evicted' | 'blocked';

export interface OutcomeShare {
  outcome: RunOutcome,
  /** A fraction of the attacks, the four summing to one. */
  share: number,
}

/** The run's four outcomes, costliest first; null without a run or when it misses one of them. */
export const outcomeSharesOf = (run: DecompositionRun | undefined): Array<OutcomeShare> | null => {
  if (run === undefined) {
    return null;
  }
  const shares: Array<[RunOutcome, number | null]> = [
    ['impactUndetected', run.outcomeImpactUndetected],
    ['impactDetected', run.outcomeImpactDetected],
    ['evicted', run.outcomeEvicted],
    ['blocked', run.outcomeBlocked],
  ];
  const known = shares.flatMap(([outcome, share]) => (share === null ? [] : [{ outcome, share }]));
  return known.length === shares.length ? known : null;
};

export interface PricedLossEstimate {
  minValue: number | null,
  likelyValue: number | null,
  maxValue: number | null,
  lossDriver: { id: string, name: string },
}

export interface LossDriverCost {
  id: string,
  name: string,
  /** The PERT mean of the driver's estimate, per attack that lands. */
  expectedCost: number,
}

export interface LossDriverBreakdown {
  heaviest: Array<LossDriverCost>,
  others: { count: number, total: number } | null,
}

export const HEAVIEST_LOSS_DRIVERS_SHOWN = 2;

export const expectedCostOf = ({ minValue, likelyValue, maxValue }: PricedLossEstimate): number | null =>
  (minValue === null || likelyValue === null || maxValue === null ? null : computePert(minValue, likelyValue, maxValue));

/** The drivers of largest expected cost by name, the rest summed; null when no estimate is complete. */
export const breakDownLossDrivers = (estimates: ReadonlyArray<PricedLossEstimate>): LossDriverBreakdown | null => {
  const costs = estimates
    .flatMap((estimate) => {
      const expectedCost = expectedCostOf(estimate);
      return expectedCost === null ? [] : [{ id: estimate.lossDriver.id, name: estimate.lossDriver.name, expectedCost }];
    })
    .sort((a, b) => b.expectedCost - a.expectedCost || a.name.localeCompare(b.name));
  if (costs.length === 0) {
    return null;
  }
  const rest = costs.slice(HEAVIEST_LOSS_DRIVERS_SHOWN);
  return {
    heaviest: costs.slice(0, HEAVIEST_LOSS_DRIVERS_SHOWN),
    others: rest.length === 0 ? null : { count: rest.length, total: rest.reduce((sum, driver) => sum + driver.expectedCost, 0) },
  };
};
