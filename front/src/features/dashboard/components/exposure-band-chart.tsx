import type { FunctionComponent, ReactNode } from 'react';
import type { BandChartSeries } from '../exposure-band-utils';
import { bandAxisWindow, buildForecastSegment } from '../exposure-band-utils';
import { chartForecastZone, chartSeriesColors, chartVerdictColor } from '../../../components/shared/chart-utils';
import { TimeSeriesChart } from '../../../components/shared/time-series-chart';
import { useTheme } from '../../../providers';

const DEFAULT_HEIGHT = 300;
const LINE_WIDTH = 2.5;
const FORECAST_DASH = 5;
const FORECAST_MARKER = 5;

/**
 * History fills this share of the width; the rest is held open for forecast. The reserve only has
 * to separate the projected point from the last real one and leave it margin from the right edge —
 * sized past that, it reads as a gap in the data rather than as room for a hypothetical.
 */
const HISTORY_FILL_RATIO = 0.85;

/** The measured line. Anything at or past this index is the appended forecast. */
const HISTORY_SERIES_COUNT = 1;

interface ExposureBandChartProps {
  series: BandChartSeries,
  yFormatter: (value: number) => string,
  seriesNames: { line: string, forecast: string },
  /**
   * Receives an index into `series.points`, which the measured line shares. The forecast series is
   * mapped back onto that array by this component, so the contract holds whether or not a
   * projection is showing.
   */
  renderTooltip: (dataPointIndex: number) => ReactNode,
  /** Projected total after the hovered move. Null hides the series entirely. */
  forecastMean: number | null,
  ariaLabel: string,
  height?: number,
}

export const ExposureBandChart: FunctionComponent<ExposureBandChartProps> = ({
  series, yFormatter, seriesNames, renderTooltip, forecastMean, ariaLabel, height,
}) => {
  // Resolved in the body, not as a destructuring default: the React Compiler cannot lower an
  // AssignmentPattern in a component's parameter object.
  const chartHeight = height ?? DEFAULT_HEIGHT;
  const { effectiveTheme } = useTheme();
  const [seriesColor] = chartSeriesColors(effectiveTheme);
  const forecastColor = chartVerdictColor(effectiveTheme, 'good');
  const zone = chartForecastZone(effectiveTheme);
  const window = bandAxisWindow(series.points, HISTORY_FILL_RATIO);
  const forecastSegment = forecastMean === null
    ? []
    : buildForecastSegment(series.points, window, forecastMean);
  const forecastEnd = forecastSegment.at(-1);
  const zoneFrom = series.points.at(-1)?.x;

  return (
    <TimeSeriesChart
      ariaLabel={ariaLabel}
      height={chartHeight}
      yFormatter={yFormatter}
       
      xTickFormat={{ day: '2-digit', month: 'short' }}
      xMin={window?.min}
      xMax={window?.max}
      yMin={0}
      series={[
        { kind: 'line', name: seriesNames.line, data: series.line, color: seriesColor, width: LINE_WIDTH },
        ...(forecastSegment.length > 0
          ? [{ kind: 'line' as const, name: seriesNames.forecast, data: forecastSegment, color: forecastColor, width: LINE_WIDTH, dash: FORECAST_DASH }]
          : []),
      ]}
      // Marks the region as "not measured". Drawn whether or not a projection is showing, so the
      // empty right-hand side reads as reserved space rather than as missing data.
      ranges={zoneFrom === undefined || window === null ? [] : [{ from: zoneFrom, to: window.max, fill: zone.fill, opacity: zone.opacity }]}
      marks={forecastEnd === undefined ? [] : [{ x: forecastEnd.x, y: forecastEnd.y, color: forecastColor, marker: FORECAST_MARKER }]}
      /*
       * The forecast series carries two points on x values outside the history domain, so its
       * index is one of ITS array. Anchor it to the last measured point instead, which is where
       * the forecast segment starts and the only history the projection is a statement about.
       */
      tooltip={({ dataPointIndex, seriesIndex }) => renderTooltip(
        seriesIndex >= HISTORY_SERIES_COUNT ? series.points.length - 1 : dataPointIndex,
      )}
    />
  );
};
