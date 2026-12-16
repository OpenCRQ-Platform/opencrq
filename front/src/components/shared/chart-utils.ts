type ChartMode = 'light' | 'dark';

// FDS-WORKAROUND #9 (fds-migration/LIBRARY-FEEDBACK.md)
/**
 * The series colours of the dashboards' charts, as values rather than `var()`: the design system's,
 * copied from its tokens (named beside each), and to be re-read at a version bump. The second series
 * has no token, the design system shipping no data-visualisation palette: Tailwind's violet.
 */
const CHART_SERIES_COLORS: Record<ChartMode, Array<string>> = {
  // --color-filigran-brand-primary
  light: ['#0015A8', '#7C3AED'],
  dark: ['#42CAFF', '#A78BFA'],
};

/**
 * The two series colours, shared by the time-series charts and the hand-rolled SVG visualizations
 * (the exposure-flow Sankey) so they never drift apart.
 */
export const chartSeriesColors = (mode: ChartMode): Array<string> => CHART_SERIES_COLORS[mode];

/** How many hues `categoricalChartColor` alternates before it moves a step toward the card surface. */
export const CATEGORICAL_CHART_HUES = CHART_SERIES_COLORS.light.length;

/** The lightness step of the Nth categorical colour: colours sharing a step differ by hue alone. */
export const categoricalChartStep = (index: number): number => Math.floor(index / CATEGORICAL_CHART_HUES);

/** Which of the hues the Nth categorical colour takes: colours sharing one differ by lightness alone. */
export const categoricalChartHue = (index: number): number => index % CATEGORICAL_CHART_HUES;

/**
 * A fill for the Nth slice of a categorical, non-time-series chart (a pie, a segmented bar): the
 * two chart series hues alternated and ramped toward the card surface with `color-mix`, the same
 * technique the exposure Sankey already ramps a column's nodes with (`nodeColor`), so a new chart
 * never invents a palette of its own.
 */
export const categoricalChartColor = (mode: ChartMode, index: number, count: number): string => {
  const series = CHART_SERIES_COLORS[mode];
  const hue = series[categoricalChartHue(index)];
  const pairIndex = categoricalChartStep(index);
  const steps = Math.max(Math.ceil(count / series.length), 1);
  const ramp = 88 - (pairIndex / Math.max(steps - 1, 1)) * 48;
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS colour expression, not copy
  return `color-mix(in srgb, ${hue} ${Math.round(ramp)}%, var(--bg-elevation-default-layer-1))`;
};

export type ChartVerdict = 'good' | 'bad' | 'neutral';

/**
 * Colours that state a JUDGEMENT about a series, not its identity. Only ever applied where the
 * direction of the number has an agreed meaning (a shrinking backlog, a projected reduction), so
 * that colour stays a verdict and never becomes decoration.
 *
 * A projection is `good`: it is only ever drawn for an IMPROVEMENT, so it carries the same verdict
 * as a falling exposure delta and must not get a colour of its own.
 */
// --color-feedback-success-primary, --color-feedback-error-primary, --color-feedback-neutral-primary
const CHART_VERDICT_COLORS: Record<ChartMode, Record<ChartVerdict, string>> = {
  light: { good: '#117916', bad: '#B8180A', neutral: '#62636A' },
  dark: { good: '#17AB1F', bad: '#F14337', neutral: '#95969D' },
};

export const chartVerdictColor = (mode: ChartMode, verdict: ChartVerdict): string =>
  CHART_VERDICT_COLORS[mode][verdict];

/** Neutral wash marking the region that holds projections rather than measurements. */
// --color-feedback-neutral-primary
const CHART_FORECAST_ZONE_COLOR: Record<ChartMode, string> = {
  light: '#62636A',
  dark: '#95969D',
};
const CHART_FORECAST_ZONE_OPACITY = 0.09;

// --text-default-secondary
const CHART_FORE_COLOR: Record<ChartMode, string> = {
  light: '#494A50',
  dark: '#AFB0B6',
};

/** The wash of the region that holds projections rather than measurements. */
export const chartForecastZone = (mode: ChartMode): { fill: string, opacity: number } => ({
  fill: CHART_FORECAST_ZONE_COLOR[mode],
  opacity: CHART_FORECAST_ZONE_OPACITY,
});

/** The colour of a chart's secondary text and of the rules it labels. */
export const chartForeColor = (mode: ChartMode): string => CHART_FORE_COLOR[mode];
