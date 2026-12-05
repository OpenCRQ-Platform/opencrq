import { i18n } from '@lingui/core';
import type { FunctionComponent, ReactNode } from 'react';

export interface ChartTooltipRowProps {
  label: string,
  value: string,
  /** The one figure the tooltip exists to state. */
  strong?: boolean,
}

/** One label/value line of a chart tooltip. */
export const ChartTooltipRow: FunctionComponent<ChartTooltipRowProps> = ({ label, value, strong = false }) => (
  <div className="flex justify-between gap-5">
    <span className="opacity-70">{label}</span>
    <span className="tabular-nums" style={{ fontWeight: strong ? 700 : 600 }}>{value}</span>
  </div>
);

interface ChartTooltipProps {
  heading: string,
  rows: ReadonlyArray<ChartTooltipRowProps>,
  /** Uppercase, spaced heading: the date heading of the dashboards' timelines. */
  caps?: boolean,
  minWidth?: number,
  /** Extra content under the rows, such as a projection block. */
  footer?: ReactNode,
}

/** The shell of every chart tooltip on the dashboards: a heading over a column of rows. */
export const ChartTooltip: FunctionComponent<ChartTooltipProps> = ({ heading, rows, caps = false, minWidth = 216, footer }) => (
  <div className="content-compact px-[11px] py-[9px]" style={{ minWidth }}>
    <div className={caps ? 'mb-[5px] font-semibold uppercase tracking-[0.04em]' : 'mb-[5px] font-semibold'}>{heading}</div>
    {rows.map((row) => <ChartTooltipRow key={row.label} {...row} />)}
    {footer}
  </div>
);

/**
 * The date heading of a timeline tooltip, formatted in UTC because the series it labels are keyed
 * by UTC day: the local date would put the tooltip a day off its own point west of GMT.
 */
export const chartTooltipDay = (timestamp: number): string => new Date(timestamp).toLocaleDateString(i18n.locale || 'en', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
});
