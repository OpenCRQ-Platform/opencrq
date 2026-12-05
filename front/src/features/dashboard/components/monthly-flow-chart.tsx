import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { ChartTooltip } from '../../../components/shared/chart-tooltip';
import { chartForeColor, chartSeriesColors } from '../../../components/shared/chart-utils';
import { TimeSeriesChart } from '../../../components/shared/time-series-chart';
import { useTheme } from '../../../providers';
import { monthStartTimestamp } from '../remediation-pace-utils';
import { formatDateWith, formatNumber } from '../../../utils';
import { formatRate } from './remediation-pace-parts';

const CHART_HEIGHT = 260;
/** The y axis is stretched past the capacity, so its rule and label stay inside the plot. */
const CAPACITY_HEADROOM = 1.1;

interface MonthlyFlowChartProps {
  months: ReadonlyArray<{ month: string, newCount: number, closedCount: number }>,
  capacity: number,
}

export const MonthlyFlowChart: FunctionComponent<MonthlyFlowChartProps> = ({ months, capacity }) => {
  const { effectiveTheme } = useTheme();
  const [newColor, closedColor] = chartSeriesColors(effectiveTheme);
  const capacityLabel = formatRate(capacity);
  const newName = t({ message: 'New', context: 'findings that arrived' });
  const closedName = t`Closed`;
  return (
    <TimeSeriesChart
      ariaLabel={t`Findings new and closed per month over the last 12 months, against the closing capacity`}
      height={CHART_HEIGHT}
      yFormatter={(value) => formatNumber(Math.round(value))}
       
      xTickFormat={{ month: 'short', year: '2-digit' }}
      yMin={0}
      yAtLeast={capacity * CAPACITY_HEADROOM}
      legend
      series={[
        { kind: 'bar', name: newName, color: newColor, data: months.map((month) => ({ x: monthStartTimestamp(month.month), y: month.newCount })) },
        { kind: 'bar', name: closedName, color: closedColor, data: months.map((month) => ({ x: monthStartTimestamp(month.month), y: month.closedCount })) },
      ]}
      yLines={[{
        y: capacity,
        color: chartForeColor(effectiveTheme),
        dash: 6,
        label: i18n._({ id: 'Capacity {capacityLabel}', message: 'Capacity {capacityLabel}', values: { capacityLabel } }),
      }]}
      tooltip={({ dataPointIndex }) => {
        const month = months[dataPointIndex];
        if (month === undefined) {
          return null;
        }
        return (
          <ChartTooltip
            heading={formatDateWith(monthStartTimestamp(month.month), { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            minWidth={180}
            rows={[
              { label: newName, value: formatNumber(month.newCount) },
              { label: closedName, value: formatNumber(month.closedCount) },
              { label: t`Capacity`, value: capacityLabel },
            ]}
          />
        );
      }}
    />
  );
};
