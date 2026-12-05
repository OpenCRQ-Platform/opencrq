import { Paper, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BuildFigure, BuildMove, BuildMoveLine, RiskPoint, WithoutBuildGap } from '../budget-review-utils';
import type { TimeSeries, TimeSeriesMark, TimeSeriesRange, TimeSeriesXLine } from '../../../components/shared/time-series-chart';
import { MetricInfo } from '../../../components/shared';
import { ChartTooltip, chartTooltipDay } from '../../../components/shared/chart-tooltip';
import { chartSeriesColors, chartVerdictColor } from '../../../components/shared/chart-utils';
import { TimeSeriesChart } from '../../../components/shared/time-series-chart';
import { useTRPC } from '../../../lib';
import { useTheme } from '../../../providers';
import { formatDate } from '../../../utils';
import { formatDollar } from '../../../utils/format-currency';
import { LegendSwatch } from '../ui/legend-swatch';
import {
  buildMovesWithin,
  dayTimestamp,
  labelRows,
  monthsAfterPeriod,
  pointLabelSide,
  reviewPeriod,
  timelineMargin,
  withoutBuildGap,
} from '../budget-review-utils';

const CHART_HEIGHT = 260;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Pixels right of the last day: the bracket, then its labels, their width guessed from a generous
 * glyph width per font size.
 */
const GAP_LAYOUT = { bracketFrom: 8, bracketTo: 16, labels: 24, end: 8, titleCharPx: 7.5, noteCharPx: 5.5 };
/** Hundredths of the period drawn right of the last day when no bracket needs the room. */
const PLAIN_MARGIN = 3;
/** The plot is the chart's measured width less its y axis and right margin, a common width until it is measured. */
const PLOT_LAYOUT = { axesPx: 76, defaultPx: 720 };
const VALUE_LABEL_SIZE = 12;
/** The move labels stack upward from just above the approximation label, their width guessed from a generous glyph width. */
const MOVE_LABEL_LAYOUT = { baseOffsetY: -18, rowHeight: 14, charPx: 6.5, gapPx: 12 };

/** A translucent series colour: the p10 to p90 band is a wide line drawn see-through. */
const withAlpha = (hex: string, alpha: number): string => {
  const value = Number.parseInt(hex.slice(1), 16);
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS colour expression, not copy
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};

interface LabelOptions {
  color: string,
  textAnchor: 'start' | 'end',
  offsetX?: number,
  offsetY?: number,
  fontSize?: number,
  fontWeight?: number,
  marker?: number,
}

const pointLabel = (
  x: number,
  y: number,
  text: string,
  { color, textAnchor, offsetX = 0, offsetY = 0, fontSize = VALUE_LABEL_SIZE, fontWeight = 500, marker = 0 }: LabelOptions,
): TimeSeriesMark => ({
  x,
  y,
  color,
  marker,
  label: { text, textAnchor, offsetX, offsetY, fontSize, fontWeight },
});

const approximationLabel = (pricedAt: Date, periodEnd: string): string => {
  const model = formatDate(pricedAt);
  const months = monthsAfterPeriod(periodEnd, pricedAt);
  if (months === 0) {
    return t`Approximated, on the model of ${model}`;
  }
  const drift = plural(months, { one: '# month', other: '# months' });
  return t`Approximated, on the model of ${model}: ${drift} after the fiscal year's end`;
};

const moveLabel = (lines: ReadonlyArray<BuildMoveLine>): string =>
  (lines.length === 1 ? lines[0].lineName : plural(lines.length, { one: '# build line', other: '# build lines' }));

const moveValue = ({ lineName, controlNames }: BuildMoveLine): string =>
  (controlNames.length === 0 ? lineName : `${lineName} (${controlNames.join(', ')})`);

interface RiskChartProps {
  points: Array<RiskPoint>,
  gap: WithoutBuildGap | null,
  moves: Array<BuildMove>,
  periodStart: string,
  periodEnd: string,
  approximatedOn: Date | null,
}

const RiskChart: FunctionComponent<RiskChartProps> = ({ points, gap, moves, periodStart, periodEnd, approximatedOn }) => {
  const { effectiveTheme } = useTheme();
  const chartRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(0);
  useEffect(() => {
    const chart = chartRef.current;
    if (chart === null) {
      return;
    }
    let frame: number | null = null;
    const observer = new ResizeObserver(() => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      frame = requestAnimationFrame(() => {
        frame = null;
        setChartWidth(chart.clientWidth);
      });
    });
    observer.observe(chart);
    return () => {
      observer.disconnect();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, []);
  const [lineColor] = chartSeriesColors(effectiveTheme);
  const counterfactualColor = chartVerdictColor(effectiveTheme, 'bad');
  const mutedColor = chartVerdictColor(effectiveTheme, 'neutral');
  const first = points[0];
  const last = points[points.length - 1];
  const xMin = dayTimestamp(periodStart);
  const firstX = dayTimestamp(first.date);
  const lastX = dayTimestamp(last.date);
  const spanMs = Math.max(lastX - xMin, 30 * DAY_MS);
  const plotPx = chartWidth > 0 ? chartWidth - PLOT_LAYOUT.axesPx : PLOT_LAYOUT.defaultPx;
  // A gap that raises the exposure puts the scope without the work under the curve's end, and the labels swap sides.
  const falls = gap === null || gap.reduction > 0;
  const arrow = falls ? '↓' : '↑';
  const amount = gap === null ? '' : formatDollar(Math.abs(gap.reduction));
  const spread = gap?.reductionSpread ?? null;
  const low = spread === null ? '' : formatDollar(spread.low);
  const high = spread === null ? '' : formatDollar(spread.high);
  const gapTitle = t`≈ ${arrow} ${amount} / year`;
  const gapNote = t`Build work of the period`;
  const gapSpread = spread === null ? null : t`${low} to ${high}`;
  const gapLabelPx = Math.max(
    gapTitle.length * GAP_LAYOUT.titleCharPx,
    gapNote.length * GAP_LAYOUT.noteCharPx,
    (gapSpread ?? '').length * GAP_LAYOUT.noteCharPx,
  );
  const { msPerPx, marginMs } = gap === null
    ? { msPerPx: 0, marginMs: (spanMs * PLAIN_MARGIN) / 100 }
    : timelineMargin(spanMs, plotPx, GAP_LAYOUT.labels + gapLabelPx + GAP_LAYOUT.end);
  const xMax = lastX + marginMs;

  /*
   * A series holds only its own days, never null padding, and the chart reports the hovered point
   * by its index in the series it hit: the tooltip reads its point from that series.
   */
  const pointsBySeries = [points, points.filter((point) => point.without !== null)];
  // A move day the curve has no point on shows on the next point it has.
  const movedBy = (series: ReadonlyArray<RiskPoint>, index: number): Array<BuildMoveLine> => {
    const after = series[index - 1]?.date ?? '';
    return moves.flatMap(({ date, lines }) => (date > after && date <= series[index].date ? lines : []));
  };
  const tooltip = ({ dataPointIndex, seriesIndex }: { dataPointIndex: number, seriesIndex: number }) => {
    const series = pointsBySeries[seriesIndex];
    const point = series?.[dataPointIndex] ?? last;
    const { without } = point;
    const moved = series?.[dataPointIndex] === undefined ? [] : movedBy(series, dataPointIndex);
    return (
      <ChartTooltip
        heading={chartTooltipDay(dayTimestamp(point.date))}
        caps
        rows={[
          { label: t`Simulated ALE`, value: formatDollar(point.ale), strong: without === null },
          ...(without === null
            ? []
            : [{ label: t`Without the period's work`, value: formatDollar(without), strong: true }]),
          ...moved.map((line) => ({ label: line.finished ? t`Build line finished` : t`Build work`, value: moveValue(line) })),
        ]}
      />
    );
  };

  const valueLabels: Array<TimeSeriesMark> = [
    pointLabel(firstX, first.ale, formatDollar(first.ale), { color: lineColor, textAnchor: 'start', offsetX: 6, marker: 4 }),
    ...(points.length > 1
      ? [pointLabel(lastX, last.ale, formatDollar(last.ale), { color: lineColor, textAnchor: 'end', offsetX: -8, offsetY: falls ? 30 : 0, marker: 4 })]
      : []),
  ];
  const aleSeries: TimeSeries = {
    kind: 'line',
    name: t`Simulated ALE`,
    data: points.map((point) => ({ x: dayTimestamp(point.date), y: point.ale })),
    color: lineColor,
    width: 2.5,
  };
  const chartProps = {
    height: CHART_HEIGHT,
    ariaLabel: t`Risk over the period`,
    yFormatter: formatDollar,
     
    xTickFormat: { month: 'short' } as const,
    xMin,
    xMax,
    yMin: 0,
    // The months right of the curve's end lie past the period, under the bracket's labels.
    xTicksUntil: lastX,
    tooltip,
  };

  if (gap === null) {
    return (
      <div ref={chartRef}>
        <TimeSeriesChart {...chartProps} series={[aleSeries]} marks={valueLabels} />
      </div>
    );
  }

  const [, withoutPoints] = pointsBySeries;
  const zone: Array<TimeSeriesRange> = approximatedOn === null
    ? []
    : [{
      from: xMin,
      to: lastX,
      fill: 'transparent',
      opacity: 0,
      label: { text: approximationLabel(approximatedOn, periodEnd), color: mutedColor },
    }];
  const moveRows = labelRows(moves.map(({ date, lines }) => ({
    start: dayTimestamp(date),
    width: (moveLabel(lines).length * MOVE_LABEL_LAYOUT.charPx + MOVE_LABEL_LAYOUT.gapPx) * msPerPx,
  })));
  const moveMarkers: Array<TimeSeriesXLine> = moves.map(({ date, lines }, index) => ({
    x: dayTimestamp(date),
    color: mutedColor,
    dash: 3,
    label: {
      text: moveLabel(lines),
      color: mutedColor,
      offsetY: MOVE_LABEL_LAYOUT.baseOffsetY - moveRows[index] * MOVE_LABEL_LAYOUT.rowHeight,
    },
  }));
  const moveDots = moves.flatMap(({ date }): Array<TimeSeriesMark> => {
    const without = withoutPoints.find((point) => point.date >= date)?.without ?? null;
    return without === null ? [] : [pointLabel(dayTimestamp(date), without, '', { color: mutedColor, textAnchor: 'start', marker: 3 })];
  });

  const gapColor = chartVerdictColor(effectiveTheme, falls ? 'good' : 'bad');
  const bracketFrom = lastX + msPerPx * GAP_LAYOUT.bracketFrom;
  const bracketTo = lastX + msPerPx * GAP_LAYOUT.bracketTo;
  const labelX = lastX + msPerPx * GAP_LAYOUT.labels;
  const middle = (gap.current + gap.without) / 2;
  const withoutSpread = gap.withoutSpread;

  const marks: Array<TimeSeriesMark> = [
    ...valueLabels,
    ...moveDots,
    pointLabel(lastX, gap.without, formatDollar(gap.without), {
      color: counterfactualColor,
      ...pointLabelSide(lastX, xMin),
      offsetY: falls ? 0 : 30,
      marker: 4,
    }),
    pointLabel(labelX, middle, gapTitle, {
      color: gapColor,
      textAnchor: 'start',
      offsetY: -6,
      fontSize: 14,
      fontWeight: 600,
    }),
    pointLabel(labelX, middle, gapNote, {
      color: mutedColor,
      textAnchor: 'start',
      offsetY: 9,
      fontSize: 11,
      fontWeight: 400,
    }),
    ...(gapSpread === null
      ? []
      : [pointLabel(labelX, middle, gapSpread, { color: mutedColor, textAnchor: 'start', offsetY: 23, fontSize: 11, fontWeight: 400 })]),
  ];

  return (
    <div ref={chartRef}>
      <TimeSeriesChart
        {...chartProps}
        ranges={zone}
        xLines={moveMarkers}
        marks={marks}
        series={[
          aleSeries,
          {
            kind: 'line',
            name: t`Without the period's work`,
            data: withoutPoints.flatMap((point) => (point.without === null ? [] : [{ x: dayTimestamp(point.date), y: point.without }])),
            color: counterfactualColor,
            width: 2,
            dash: 5,
          },
          // Drawings carried as series: no hover dot and no tooltip of their own.
          {
            kind: 'line',
            name: t`Without the period's work, p10 to p90`,
            data: withoutSpread === null ? [] : [{ x: lastX, y: withoutSpread.low }, { x: lastX, y: withoutSpread.high }],
            color: withAlpha(counterfactualColor, 0.18),
            width: 12,
            inert: true,
          },
          {
            kind: 'line',
            name: t`Build work of the period`,
            data: [
              { x: bracketFrom, y: gap.current },
              { x: bracketTo, y: gap.current },
              { x: bracketTo, y: gap.without },
              { x: bracketFrom, y: gap.without },
            ],
            color: gapColor,
            width: 1.5,
            dash: 3,
            inert: true,
          },
        ]}
      />
    </div>
  );
};

const WithoutBuildInfo: FunctionComponent = () => (
  <MetricInfo
    title={t`Without the period's work`}
    what={t`The build work's effect applied to each day's ALE. Each move of a build line's control counts from its day.`}
    how={t`On each of those days, the latest simulation prices the scope at that day's posture, with and without the build work done by then, and the gap is read as a share of that day's ALE. From the last of those days on, the share is the build figure's.`}
    caveat={t`Past threats, assets and loss estimates are not kept, only postures are, so every day is priced on the latest simulation's model. The further that model is from the fiscal year's end, the less precise the curve.`}
  />
);

interface BudgetReviewRiskChartProps {
  reviewId: string,
  periodStart: string,
  periodEnd: string,
  /** The build lines' figure together, null with no build line. */
  buildFigure: BuildFigure | null,
  lines: ReadonlyArray<{ id: string, name: string }>,
  controls: ReadonlyArray<{ capabilityId: string, name: string }>,
}

const MoveSwatch: FunctionComponent<{ color: string }> = ({ color }) => (
  <Text as="span" variant="content-compact" className="inline-flex items-center gap-2 text-default-secondary">
    <span aria-hidden="true" className="inline-block h-3" style={{ borderLeft: `1.5px dashed ${color}` }} />
    <Trans>A build line's work</Trans>
  </Text>
);

/**
 * The scope's real ALE over the period, as context only: it mixes the controls with the threat, the
 * assets and the estimates, which is why the review's figures are counterfactuals rather than a
 * reading of this curve.
 */
export const BudgetReviewRiskChart: FunctionComponent<BudgetReviewRiskChartProps> = ({ reviewId, periodStart, periodEnd, buildFigure, lines, controls }) => {
  const trpc = useTRPC();
  const { effectiveTheme: theme } = useTheme();
  const { data, isLoading } = useQuery(trpc.budgetReviews.getBudgetReviewRiskSeries.queryOptions({ reviewId }));
  const period = reviewPeriod(periodStart, periodEnd);
  const series = data?.points ?? [];
  // The counterfactual is the build lines' figure drawn on the curve: with none, only the real ALE is.
  const points = buildFigure === null ? series.map((point) => ({ ...point, without: null })) : series;
  const gap = withoutBuildGap(points, buildFigure);
  const moves = gap === null ? [] : buildMovesWithin(data?.moves ?? [], lines, controls, period.from, gap.date);
  const approximatedOn = buildFigure === null || data?.pricedAt == null ? null : new Date(data.pricedAt);
  const counterfactualColor = chartVerdictColor(theme, 'bad');

  return (
    <Paper elevation={2} padding={16} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Text as="span" variant="content-compact-medium" className="inline-flex items-center gap-1.5">
          <Trans>Risk over the period</Trans>
          {gap !== null && <WithoutBuildInfo />}
        </Text>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <LegendSwatch color={chartSeriesColors(theme)[0]} dashed={false} label={t`Simulated ALE`} />
          {gap !== null && <LegendSwatch color={counterfactualColor} dashed label={t`Without the period's work`} />}
          {moves.length > 0 && <MoveSwatch color={chartVerdictColor(theme, 'neutral')} />}
        </span>
      </div>
      {points.length === 0
        ? (
          <Text variant="content-compact" className="text-default-secondary">
            {isLoading ? <Trans>Loading...</Trans> : <Trans>No simulation of this scope's scenarios falls within this period.</Trans>}
          </Text>
        )
        : (
          <RiskChart points={points} gap={gap} moves={moves} periodStart={periodStart} periodEnd={periodEnd} approximatedOn={approximatedOn} />
        )}
    </Paper>
  );
};
