import { i18n } from '@lingui/core';
import type { FunctionComponent, PointerEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { formatTimeTick, nearestIndex, niceTicks, rightGutter, timeTicks } from './time-series-chart-utils';

interface TimeSeriesPoint {
  x: number,
  y: number,
}

/** A line drawn straight between its points. */
interface TimeSeriesLine {
  kind: 'line',
  name: string,
  data: ReadonlyArray<TimeSeriesPoint>,
  color: string,
  width: number,
  /** Dash length, 0 or omitted for a solid line. */
  dash?: number,
  /** A drawing carried as a series (a band, a bracket): no hover dot, never answers the pointer. */
  inert?: boolean,
}

/** Columns grouped by x with the other bar series. */
interface TimeSeriesBars {
  kind: 'bar',
  name: string,
  data: ReadonlyArray<TimeSeriesPoint>,
  color: string,
}

export type TimeSeries = TimeSeriesLine | TimeSeriesBars;

interface ChartLabel {
  text: string,
  color: string,
}

/** A shaded stretch of the x axis, with an optional label at its bottom left. */
export interface TimeSeriesRange {
  from: number,
  to: number,
  fill: string,
  opacity: number,
  label?: ChartLabel,
}

/** A filled area between two values at each x, drawn under the series. */
export interface TimeSeriesBand {
  data: ReadonlyArray<{ x: number, low: number, high: number }>,
  fill: string,
  opacity: number,
}

/** A vertical rule at `x`, its label at the bottom of the plot, raised by `labelOffsetY`. */
export interface TimeSeriesXLine {
  x: number,
  color: string,
  dash: number,
  label?: ChartLabel & { offsetY: number },
}

/** A horizontal rule at `y`, its label above it at the right of the plot. */
interface TimeSeriesYLine {
  y: number,
  color: string,
  dash: number,
  label?: string,
}

/** A dot, a text, or both, at a point of the plot. */
export interface TimeSeriesMark {
  x: number,
  y: number,
  color: string,
  /** Dot radius in pixels, 0 for none. */
  marker: number,
  label?: {
    text: string,
    textAnchor: 'start' | 'end',
    offsetX: number,
    offsetY: number,
    fontSize: number,
    fontWeight: number,
  },
}

/** Which point of which series the pointer is on: the index is within that series' own data. */
interface TimeSeriesHover {
  seriesIndex: number,
  dataPointIndex: number,
}

interface TimeSeriesChartProps {
  series: ReadonlyArray<TimeSeries>,
  height: number,
  ariaLabel: string,
  yFormatter: (value: number) => string,
  /** How a tick of the time axis is written, read in UTC. */
  xTickFormat: Intl.DateTimeFormatOptions,
  xMin?: number,
  xMax?: number,
  /** Omitted rather than 0 by a chart whose values can go negative. */
  yMin?: number,
  /** The y axis reaches at least this value. */
  yAtLeast?: number,
  /** Ticks of the time axis past this x are not written: the stretch right of it is not time. */
  xTicksUntil?: number,
  ranges?: ReadonlyArray<TimeSeriesRange>,
  bands?: ReadonlyArray<TimeSeriesBand>,
  xLines?: ReadonlyArray<TimeSeriesXLine>,
  yLines?: ReadonlyArray<TimeSeriesYLine>,
  marks?: ReadonlyArray<TimeSeriesMark>,
  /** A legend of the series' names above the plot. */
  legend?: boolean,
  tooltip?: (hover: TimeSeriesHover) => ReactNode,
}

const MARGIN = { top: 12, right: 12, bottom: 28, left: 64 };
const LEGEND_HEIGHT = 24;
/**
 * Width budgeted per character of a rule label (caption size, rounded up), so the right gutter that
 * holds the label follows its length: a longer label or locale widens the gutter, never the text
 * running into the plot.
 */
const Y_LINE_LABEL_CHAR_PX = 7;
/** Space between the plot's right edge and a rule label, and after the label. */
const Y_LINE_LABEL_GAP_PX = 6;
const X_TICK_SPACING_PX = 72;
const Y_TICK_COUNT = 5;
const HOVER_DOT = 5;
/** Share of a bar group's band the columns fill. */
const BAR_GROUP_FILL = 0.6;
const BAR_RADIUS = 3;
const TOOLTIP_OFFSET_PX = 14;

const dataBounds = (series: ReadonlyArray<TimeSeries>, pick: (point: TimeSeriesPoint) => number): [number, number] => {
  const values = series.flatMap((entry) => entry.data.map(pick));
  return values.length === 0 ? [0, 1] : [Math.min(...values), Math.max(...values)];
};

/**
 * The time-series chart of the dashboards, drawn in SVG: lines and grouped columns over a dashed
 * grid, with shaded ranges, rules and labelled marks, and a tooltip that follows the nearest point.
 * It replaces ApexCharts, whose releases from 5.0 are under a dual licence (GDL-XTM-0002).
 */
export const TimeSeriesChart: FunctionComponent<TimeSeriesChartProps> = ({
  series, height, ariaLabel, yFormatter, xTickFormat, xMin, xMax, yMin, yAtLeast, xTicksUntil,
  ranges, bands, xLines, yLines, marks, legend, tooltip,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<(TimeSeriesHover & { x: number, y: number }) | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    let frame: number | null = null;
    const measure = (): void => {
      frame = null;
      setWidth(container.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(() => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      frame = requestAnimationFrame(measure);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, []);

  const locale = i18n.locale || 'en';
  const top = MARGIN.top + (legend === true ? LEGEND_HEIGHT : 0);
  // A rule label is drawn in a gutter right of the plot, outside every column.
  const marginRight = rightGutter((yLines ?? []).map((line) => line.label), MARGIN.right, Y_LINE_LABEL_CHAR_PX, Y_LINE_LABEL_GAP_PX);
  const plotWidth = Math.max(width - MARGIN.left - marginRight, 0);
  const plotHeight = Math.max(height - top - MARGIN.bottom, 0);

  const bars = series.filter((entry): entry is TimeSeriesBars => entry.kind === 'bar');
  const barXs = [...new Set(bars.flatMap((entry) => entry.data.map((point) => point.x)))].sort((a, b) => a - b);
  const [dataXMin, dataXMax] = dataBounds(series, (point) => point.x);
  // Columns are centred on their x: the axis is padded by half a band on each side to hold them.
  const halfBand = barXs.length > 1 ? (barXs[barXs.length - 1] - barXs[0]) / (barXs.length - 1) / 2 : 0;
  const domainXMin = xMin ?? dataXMin - halfBand;
  const domainXMax = Math.max(xMax ?? dataXMax + halfBand, domainXMin + 1);
  const [, dataYMax] = dataBounds(series, (point) => point.y);
  const [dataYMin] = dataBounds(series, (point) => point.y);
  const markYs = (marks ?? []).map((mark) => mark.y);
  const bandYs = (bands ?? []).flatMap((band) => band.data.flatMap((point) => [point.low, point.high]));
  const yTicks = niceTicks(
    yMin ?? Math.min(dataYMin, ...markYs, ...bandYs),
    Math.max(dataYMax, yAtLeast ?? Number.NEGATIVE_INFINITY, ...markYs, ...bandYs),
    Y_TICK_COUNT,
  );
  const domainYMin = yTicks[0];
  const domainYMax = yTicks[yTicks.length - 1];
  const x = (value: number): number => MARGIN.left + ((value - domainXMin) / (domainXMax - domainXMin)) * plotWidth;
  const y = (value: number): number => top + (1 - (value - domainYMin) / (domainYMax - domainYMin)) * plotHeight;
  const xTicks = timeTicks(domainXMin, Math.min(domainXMax, xTicksUntil ?? domainXMax), Math.max(Math.floor(plotWidth / X_TICK_SPACING_PX), 2));

  const bandPx = barXs.length > 0 ? (plotWidth / Math.max(barXs.length, 1)) * BAR_GROUP_FILL : 0;
  const barPx = bars.length > 0 ? bandPx / bars.length : 0;

  const onPointerMove = (event: PointerEvent<SVGRectElement>): void => {
    if (tooltip === undefined) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const pointerX = event.clientX - bounds.left + MARGIN.left;
    const pointerY = event.clientY - bounds.top + top;
    let best: (TimeSeriesHover & { x: number, y: number, distance: number }) | null = null;
    series.forEach((entry, seriesIndex) => {
      if (entry.kind === 'line' && entry.inert === true) {
        return;
      }
      const index = nearestIndex(entry.data.map((point) => x(point.x)), pointerX);
      if (index === -1) {
        return;
      }
      const point = entry.data[index];
      const distance = Math.abs(x(point.x) - pointerX) * 1000 + Math.abs(y(point.y) - pointerY);
      if (best === null || distance < best.distance) {
        best = { seriesIndex, dataPointIndex: index, x: point.x, y: point.y, distance };
      }
    });
    setHover(best);
  };

  const hoveredLines = hover === null ? [] : series.flatMap((entry, seriesIndex) => {
    if (entry.kind !== 'line' || entry.inert === true) {
      return [];
    }
    const point = entry.data.find((candidate) => candidate.x === hover.x);
    return point === undefined ? [] : [{ seriesIndex, point, color: entry.color }];
  });
  const tooltipContent = hover === null || tooltip === undefined ? null : tooltip(hover);
  const hoverLeft = hover === null || width === 0 ? 0 : x(hover.x) / width;

  return (
    <div ref={containerRef} className="relative w-full" style={{ height }} role="img" aria-label={ariaLabel}>
      {width > 0 && (
        <svg className="absolute inset-0 overflow-visible" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
          {legend === true && (
            <g className="font-content-caption text-content-caption text-default-secondary" fill="currentColor">
              {series.map((entry, index) => (
                <g key={entry.name} transform={`translate(${MARGIN.left + index * 120}, ${MARGIN.top + 6})`}>
                  <rect x={0} y={-5} width={10} height={10} rx={2} fill={entry.color} />
                  <text x={16} y={4}>{entry.name}</text>
                </g>
              ))}
            </g>
          )}
          {(ranges ?? []).map((range) => (
            <rect
              key={`range-${range.from}-${range.to}`}
              x={x(range.from)}
              y={top}
              width={Math.max(x(range.to) - x(range.from), 0)}
              height={plotHeight}
              fill={range.fill}
              fillOpacity={range.opacity}
            />
          ))}
          <g className="text-default-secondary" stroke="currentColor" strokeOpacity={0.2} strokeDasharray="3">
            {yTicks.map((tick) => <line key={tick} x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={y(tick)} y2={y(tick)} />)}
          </g>
          <g className="font-content-caption text-content-caption text-default-secondary" fill="currentColor">
            {yTicks.map((tick) => <text key={tick} x={MARGIN.left - 8} y={y(tick) + 4} textAnchor="end">{yFormatter(tick)}</text>)}
            {xTicks.map((tick) => (
              <text key={tick} x={x(tick)} y={top + plotHeight + 18} textAnchor="middle">{formatTimeTick(tick, locale, xTickFormat)}</text>
            ))}
          </g>
          {(bands ?? []).map((band, index) => (
            <polygon
              key={index}
              points={[...band.data.map((point) => `${x(point.x)},${y(point.high)}`), ...[...band.data].reverse().map((point) => `${x(point.x)},${y(point.low)}`)].join(' ')}
              fill={band.fill}
              fillOpacity={band.opacity}
            />
          ))}
          {bars.map((entry, barIndex) => (
            <g key={entry.name} fill={entry.color}>
              {entry.data.map((point) => {
                const left = x(point.x) - bandPx / 2 + barIndex * barPx;
                const barTop = y(Math.max(point.y, 0));
                const barHeight = Math.max(y(0) - barTop, 0);
                const radius = Math.min(BAR_RADIUS, barHeight, barPx / 2);
                // Rounded at the top only, the end the value is read from.
                return (
                  <path
                    key={point.x}
                    d={`M${left},${barTop + barHeight}V${barTop + radius}Q${left},${barTop} ${left + radius},${barTop}H${left + barPx - radius}Q${left + barPx},${barTop} ${left + barPx},${barTop + radius}V${barTop + barHeight}Z`}
                  />
                );
              })}
            </g>
          ))}
          {(yLines ?? []).map((line) => (
            <g key={`y-${line.y}`}>
              <line x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={y(line.y)} y2={y(line.y)} stroke={line.color} strokeDasharray={line.dash} />
              {line.label !== undefined && (
                // In the right gutter, outside the plot, so no column can run under the text.
                <text
                  className="font-content-caption text-content-caption"
                  x={MARGIN.left + plotWidth + Y_LINE_LABEL_GAP_PX}
                  y={y(line.y)}
                  textAnchor="start"
                  dominantBaseline="middle"
                  fill={line.color}
                >
                  {line.label}
                </text>
              )}
            </g>
          ))}
          {(xLines ?? []).map((line) => (
            <line key={`x-${line.x}`} x1={x(line.x)} x2={x(line.x)} y1={top} y2={top + plotHeight} stroke={line.color} strokeDasharray={line.dash} />
          ))}
          {series.map((entry) => (entry.kind !== 'line' || entry.data.length === 0 ? null : (
            <polyline
              key={entry.name}
              points={entry.data.map((point) => `${x(point.x)},${y(point.y)}`).join(' ')}
              fill="none"
              stroke={entry.color}
              strokeWidth={entry.width}
              strokeDasharray={entry.dash === undefined || entry.dash === 0 ? undefined : entry.dash}
              strokeLinejoin="round"
            />
          )))}
          <g style={{ fontSize: 11 }}>
            {[...(ranges ?? []).flatMap((range) => (range.label === undefined ? [] : [{ key: `range-label-${range.from}`, at: range.from, label: range.label, offsetY: 0 }])),
              ...(xLines ?? []).flatMap((line) => (line.label === undefined ? [] : [{ key: `x-label-${line.x}`, at: line.x, label: line.label, offsetY: line.label.offsetY }]))]
              .map(({ key, at, label, offsetY }) => (
                <text key={key} x={x(at) + 4} y={top + plotHeight - 4 + offsetY} fill={label.color}>{label.text}</text>
              ))}
          </g>
          {(marks ?? []).map((mark, index) => (
             
            <g key={index}>
              {mark.marker > 0 && <circle cx={x(mark.x)} cy={y(mark.y)} r={mark.marker} fill={mark.color} />}
              {mark.label !== undefined && mark.label.text !== '' && (
                <text
                  x={x(mark.x) + mark.label.offsetX}
                  y={y(mark.y) + mark.label.offsetY - Math.max(mark.marker, 2) - 4}
                  textAnchor={mark.label.textAnchor}
                  fill={mark.color}
                  style={{ fontSize: mark.label.fontSize, fontWeight: mark.label.fontWeight }}
                >
                  {mark.label.text}
                </text>
              )}
            </g>
          ))}
          {hoveredLines.map(({ seriesIndex, point, color }) => (
            <circle key={seriesIndex} cx={x(point.x)} cy={y(point.y)} r={HOVER_DOT} fill={color} />
          ))}
          {tooltip !== undefined && (
            <rect
              x={MARGIN.left}
              y={top}
              width={plotWidth}
              height={plotHeight}
              fill="transparent"
              onPointerMove={onPointerMove}
              onPointerLeave={() => setHover(null)}
            />
          )}
        </svg>
      )}
      {tooltipContent !== null && hover !== null && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10 rounded-sm text-default-primary border border-elevation-subtle bg-[var(--bg-elevation-default-layer-2)] shadow-lg"
          style={{
            left: `${hoverLeft * 100}%`,
            top: Math.max(y(hover.y) - TOOLTIP_OFFSET_PX, 0),
            transform: `translate(${hoverLeft > 0.6 ? `calc(-100% - ${TOOLTIP_OFFSET_PX}px)` : `${TOOLTIP_OFFSET_PX}px`}, -50%)`,
          }}
        >
          {tooltipContent}
        </div>
      )}
    </div>
  );
};
