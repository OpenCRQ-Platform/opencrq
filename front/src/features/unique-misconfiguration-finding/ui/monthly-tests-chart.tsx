import { t } from '@lingui/core/macro';
import type { FindingDefinitionKind } from '@app/module/client';
import type { FunctionComponent } from 'react';
import type { MonthlyTests } from '../unique-misconfiguration-finding-utils';
import { ChartTooltip } from '../../../components/shared/chart-tooltip';
import { chartVerdictColor } from '../../../components/shared/chart-utils';
import { TimeSeriesChart } from '../../../components/shared/time-series-chart';
import { useTheme } from '../../../providers';
import { formatDateWith, formatNumber } from '../../../utils';
import { monthStartTimestamp } from '../../dashboard/remediation-pace-utils';
import { applicableStateLabel } from '../../finding-detail/dismissal-vocabulary';

const CHART_HEIGHT = 220;

/** How many assets the check's runs tested each month, those it failed apart from those it passed. */
export const MonthlyTestsChart: FunctionComponent<{
  months: ReadonlyArray<MonthlyTests>,
  type: Extract<FindingDefinitionKind, 'misconfiguration' | 'compliance_check'>,
}> = ({ months, type }) => {
  const { effectiveTheme } = useTheme();
  const failedName = applicableStateLabel(type);
  const passedName = t`Passed`;
  return (
    <TimeSeriesChart
      ariaLabel={type === 'compliance_check'
        ? t`Assets the check tested per month over the last 12 months, failed and passed`
        : t`Assets the check tested per month over the last 12 months, applicable and passed`}
      height={CHART_HEIGHT}
      yFormatter={(value) => formatNumber(Math.round(value))}
      xTickFormat={{ month: 'short', year: '2-digit' }}
      yMin={0}
      legend
      series={[
        { kind: 'bar', name: failedName, color: chartVerdictColor(effectiveTheme, 'bad'), data: months.map((month) => ({ x: monthStartTimestamp(month.month), y: month.failed })) },
        { kind: 'bar', name: passedName, color: chartVerdictColor(effectiveTheme, 'good'), data: months.map((month) => ({ x: monthStartTimestamp(month.month), y: month.passed })) },
      ]}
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
              { label: failedName, value: formatNumber(month.failed) },
              { label: passedName, value: formatNumber(month.passed) },
            ]}
          />
        );
      }}
    />
  );
};
