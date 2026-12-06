import { Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { TimeSeriesMark } from '../../../../components/shared/time-series-chart';
import type { WorldOdds } from './harvest-loss-odds-utils';
import { CardField, MetricInfo, SectionCard } from '../../../../components/shared';
import { ChartTooltip } from '../../../../components/shared/chart-tooltip';
import { chartForeColor, chartSeriesColors } from '../../../../components/shared/chart-utils';
import { TimeSeriesChart } from '../../../../components/shared/time-series-chart';
import { useTRPC } from '../../../../lib';
import { useTheme } from '../../../../providers';
import { formatDateWith } from '../../../../utils';
import { formatFractionAsPercent, formatNumber } from '../../../../utils/format-number';
import { curveEndYear, labelReadsLeft, markerYear, neverShare, worldOdds, yearTimestamp } from './harvest-loss-odds-utils';

const CHART_HEIGHT = 240;
const LINE_WIDTH = 2;
const BAND_OPACITY = 0.16;
const RANGE_WIDTH = 4;
const MARKER_RADIUS = 5;
const MARKER_DASH = 4;
const LABEL_FONT_SIZE = 11;
const PRIMARY_TEXT = 'var(--text-default-primary)';

const percent = (share: number): string => formatFractionAsPercent(share, 0);

const oddsSentence = (odds: WorldOdds, year: number): string => {
  const worlds = 'worlds' in odds ? odds.worlds : 0;
  switch (odds.kind) {
    case 'none':
      return t`No simulated world sees the quantum computer arrive before ${year}, the end of the data's sensitivity.`;
    case 'one-in':
      return t`About 1 simulated world in ${worlds} sees the quantum computer arrive before ${year}, the end of the data's sensitivity.`;
    case 'in-ten':
      return t`About ${worlds} simulated worlds in 10 see the quantum computer arrive before ${year}, the end of the data's sensitivity.`;
    case 'nearly-all':
      return t`Nearly every simulated world sees the quantum computer arrive before ${year}, the end of the data's sensitivity.`;
  }
};

const foreverSentence = (odds: WorldOdds, year: number): string => {
  const worlds = 'worlds' in odds ? odds.worlds : 0;
  switch (odds.kind) {
    case 'none':
      return t`No simulated world sees the quantum computer arrive by ${year}, the end of the survey, and the data stays sensitive forever.`;
    case 'one-in':
      return t`About 1 simulated world in ${worlds} sees the quantum computer arrive by ${year}, the end of the survey, and the data stays sensitive forever.`;
    case 'in-ten':
      return t`About ${worlds} simulated worlds in 10 see the quantum computer arrive by ${year}, the end of the survey, and the data stays sensitive forever.`;
    case 'nearly-all':
      return t`Nearly every simulated world sees the quantum computer arrive by ${year}, the end of the survey, and the data stays sensitive forever.`;
  }
};

/**
 * Why the loss of a harvest now, decrypt later scenario is all or nothing: the share of the simulated
 * worlds that decrypt the data while it is still sensitive, read on the survey's arrival curve at the
 * end of that sensitivity. Nothing for a scenario of another outcome.
 */
export const HarvestLossOddsCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { effectiveTheme } = useTheme();
  const { data } = useQuery(trpc.crqIndicators.getScenarioRetentionWhatIf.queryOptions({ riskScenarioId }));
  if (!data) {
    return null;
  }
  const { arrival } = data;
  const share = data.decryptedWhileSensitiveShare;
  const years = arrival.sensitivityLifetimeYears === null ? null : formatNumber(arrival.sensitivityLifetimeYears);
  const yearsToday = data.lifetimeYears === null ? null : formatNumber(data.lifetimeYears);
  const firstYear = arrival.surveyYear;
  const lastYear = curveEndYear(arrival.surveyYear, arrival.curve);
  const atYear = markerYear(arrival.surveyYear, arrival.curve, arrival.sensitivityEndYear);
  const atEnd = arrival.atSensitivityEnd;
  const never = percent(neverShare(arrival.curve));
  const lastHorizon = arrival.curve.at(-1);
  const horizons = new Intl.ListFormat(i18n.locale || 'en', { type: 'conjunction' })
    .format(arrival.curve.filter((horizon) => horizon.years > 0).map((horizon) => formatNumber(horizon.years)));
  const publishedOn = formatDateWith(`${arrival.source.publishedOn}-01T00:00:00Z`, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const { label: sourceLabel, respondents } = arrival.source;

  const [seriesColor] = chartSeriesColors(effectiveTheme);
  const foreColor = chartForeColor(effectiveTheme);
  const leftward = labelReadsLeft(atYear, firstYear, lastYear);
  const markerX = yearTimestamp(atYear);
  const lastX = yearTimestamp(lastYear);
  const curvePoints = arrival.curve.map((horizon) => ({ x: yearTimestamp(firstYear + horizon.years), horizon }));
  const sideLabel = (text: string, offsetY: number) => ({
    text,
    textAnchor: leftward ? 'end' as const : 'start' as const,
    offsetX: leftward ? -10 : 10,
    offsetY,
    fontSize: LABEL_FONT_SIZE,
    fontWeight: 600,
  });
  const endYear = arrival.sensitivityEndYear;
  const endLabel = (): string => {
    if (endYear === null) {
      return t`Sensitive forever`;
    }
    return endYear > lastYear ? t`End of sensitivity: ${endYear}, past the survey` : t`End of sensitivity: ${endYear}`;
  };
  const point = atEnd === null ? '' : percent(atEnd.middle);
  const pessimistic = atEnd === null ? '' : percent(atEnd.pessimistic);
  const optimistic = atEnd === null ? '' : percent(atEnd.optimistic);
  const marks: Array<TimeSeriesMark> = [
    ...(lastHorizon === undefined ? [] : [{
      x: lastX,
      y: lastHorizon.optimistic,
      color: foreColor,
      marker: 0,
      label: { text: t`${never} of the worlds: never, or after ${lastYear}`, textAnchor: 'end' as const, offsetX: 0, offsetY: 0, fontSize: LABEL_FONT_SIZE, fontWeight: 400 },
    }]),
    ...(atEnd === null ? [] : [
      {
        x: markerX,
        y: 0,
        color: PRIMARY_TEXT,
        marker: 0,
        label: sideLabel(endLabel(), -2),
      },
      { x: markerX, y: atEnd.middle, color: seriesColor, marker: MARKER_RADIUS },
      {
        x: markerX,
        y: atEnd.middle,
        color: PRIMARY_TEXT,
        marker: 0,
        label: sideLabel(t`${point} (${pessimistic} to ${optimistic})`, 24),
      },
    ]),
  ];

  return (
    <SectionCard
      title={(
        <span className="flex items-center gap-1.5">
          {t`Decrypted while still sensitive`}
          <MetricInfo
            title={t`Decrypted while still sensitive`}
            what={t`The probability, over the simulated worlds, that a quantum computer able to decrypt the harvested data arrives before the end of its sensitivity lifetime.`}
            how={t`Each world draws the year such a computer arrives from the survey cited on this card: ${respondents} experts give the probability of an arrival within ${horizons} years, and the curve is the middle of their pessimistic and optimistic readings. Between two of those timeframes the curve is a straight line, a choice made by OpenCRQ, not by the report. Past the last one, no arrival comes. A world whose arrival comes before the harvest year plus the lifetime counts.`}
            caveat={t`The loss counts in full in the worlds where that computer arrives in time, and not at all in the others: the annual loss exposure is the average over all of them. The post-quantum control lowers the likelihood that a harvest is decrypted, not this amount.`}
          />
        </span>
      )}
      contentClassName="flex flex-col gap-4"
    >
      {share === null
        ? (
          <div className="flex flex-col gap-1">
            <Text as="span" variant="content-compact-bold">{t`Not computed yet`}</Text>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Run a CRQ simulation to compute this probability.</Trans>
            </Text>
          </div>
        )
        : (
          <div className="flex flex-wrap items-baseline gap-3">
            <Text as="span" variant="title-xl" className="tabular-nums">{percent(share)}</Text>
            <Text as="span" variant="content-compact" className="text-default-primary">
              {arrival.sensitivityEndYear === null ? foreverSentence(worldOdds(share), lastYear) : oddsSentence(worldOdds(share), arrival.sensitivityEndYear)}
            </Text>
          </div>
        )}
      {arrival.lifetimeChangedSinceRun && (
        <Text variant="content-compact" className="text-default-secondary">
          {yearsToday === null
            ? t`The sensitivity lifetime changed since the last run (now forever): run a CRQ simulation to update this probability.`
            : t`The sensitivity lifetime changed since the last run (now ${yearsToday} years): run a CRQ simulation to update this probability.`}
        </Text>
      )}
      <div className="flex flex-col gap-1.5">
        <Text variant="content-compact" className="text-default-secondary">
          {t`Probability that a quantum computer breaks RSA-2048 in under 24 hours, year after year`}
        </Text>
        <TimeSeriesChart
          height={CHART_HEIGHT}
          ariaLabel={atEnd === null
            ? t`Cumulative arrival curve of a quantum computer from ${firstYear} to ${lastYear}`
            : t`Cumulative arrival curve of a quantum computer from ${firstYear} to ${lastYear}, read at ${point} in ${atYear}`}
          yFormatter={percent}
          xTickFormat={{ year: 'numeric' }}
          xMin={yearTimestamp(firstYear)}
          xMax={lastX}
          yMin={0}
          yAtLeast={1}
          bands={[{
            data: curvePoints.map(({ x, horizon }) => ({ x, low: horizon.pessimistic, high: horizon.optimistic })),
            fill: seriesColor,
            opacity: BAND_OPACITY,
          }]}
          series={[
            { kind: 'line', name: t`Retained estimate`, data: curvePoints.map(({ x, horizon }) => ({ x, y: horizon.middle })), color: seriesColor, width: LINE_WIDTH },
            // A drop line rather than a full-height rule, so that nothing crosses the labels above the reading.
            ...(atEnd === null ? [] : [{
              kind: 'line' as const,
              name: t`End of sensitivity`,
              data: [{ x: markerX, y: 0 }, { x: markerX, y: atEnd.middle }],
              color: foreColor,
              width: 1,
              dash: MARKER_DASH,
              inert: true,
            }, {
              kind: 'line' as const,
              name: t`Range at the end of sensitivity`,
              data: [{ x: markerX, y: atEnd.pessimistic }, { x: markerX, y: atEnd.optimistic }],
              color: `color-mix(in srgb, ${seriesColor} 50%, transparent)`,
              width: RANGE_WIDTH,
              inert: true,
            }]),
          ]}
          marks={marks}
          tooltip={({ dataPointIndex }) => {
            const hovered = curvePoints[dataPointIndex];
            return hovered === undefined ? null : (
              <ChartTooltip
                heading={String(firstYear + hovered.horizon.years)}
                rows={[
                  { label: t`Retained estimate`, value: percent(hovered.horizon.middle), strong: true },
                  { label: t`Most pessimistic reading`, value: percent(hovered.horizon.pessimistic) },
                  { label: t`Most optimistic reading`, value: percent(hovered.horizon.optimistic) },
                ]}
              />
            );
          }}
        />
        <div className="flex flex-wrap gap-5">
          <Text as="span" variant="content-compact" className="inline-flex items-center gap-1.5 text-default-secondary">
            <span aria-hidden className="inline-block h-0.5 w-4" style={{ background: seriesColor }} />
            {t`Retained estimate`}
          </Text>
          <Text as="span" variant="content-compact" className="inline-flex items-center gap-1.5 text-default-secondary">
            <span aria-hidden className="inline-block h-2.5 w-4" style={{ background: seriesColor, opacity: BAND_OPACITY }} />
            {t`From the most pessimistic to the most optimistic reading of the experts`}
          </Text>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <CardField title={t`Harvest year`}>
          <Text as="span" variant="content-compact" className="tabular-nums">
            {arrival.harvestYear === null ? t`Not computed yet` : String(arrival.harvestYear)}
          </Text>
        </CardField>
        <CardField title={t`Sensitivity lifetime`}>
          <Text as="span" variant="content-compact">
            {years === null ? <Trans>Forever</Trans> : <Trans>{years} years</Trans>}
          </Text>
        </CardField>
        <CardField title={t`End of sensitivity`}>
          <Text as="span" variant="content-compact" className="tabular-nums">
            {arrival.sensitivityLifetimeYears === null ? <Trans>Never</Trans> : arrival.sensitivityEndYear === null ? t`Not computed yet` : String(arrival.sensitivityEndYear)}
          </Text>
        </CardField>
      </div>
      <Text variant="content-compact" className="text-default-secondary">
        {t`Source: ${sourceLabel}, ${respondents} experts surveyed, published in ${publishedOn}.`}
      </Text>
    </SectionCard>
  );
};
