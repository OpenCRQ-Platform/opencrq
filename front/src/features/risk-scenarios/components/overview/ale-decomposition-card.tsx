import { Button, Icon, Paper, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import type { ChangeTab } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link, linkOptions } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { PeriodWindowId } from '../../../../components/shared';
import type { RelevantThreatCounts } from '../../relevant-threat-counts-utils';
import type { AleDecomposition, FactorReading, LossDriverBreakdown, OutcomeShare, RunOutcome, RunTimeline, TimeAxis } from './ale-decomposition-utils';
import { directionBetween, Lifeline, LIFELINE_TONE_CLASS, PeriodSelect } from '../../../../components/shared';
import { useDelayedFlag } from '../../../../hooks';
import { cn, formatDate, formatDollar, formatDollarChange, formatFractionAsPercent, formatNumber, formatSignedNumber } from '../../../../utils';
import { EMPTY_VALUE } from '../../../../utils/empty-value';
import {
  buildAleDecomposition,
  DEFENCES_DIGITS,
  formatDefences,
  formatThreat,
  outcomeSharesOf,
  pointsLabel,
  printedChange,
  THREAT_DIGITS,
} from './ale-decomposition-utils';
import { NoDataOverlay } from './no-data-overlay';

interface AleDecompositionCardProps {
  /** Undefined while loading. */
  timeline: RunTimeline | undefined,
  compositions: FactorCompositions,
  unavailable: boolean,
  /** The curves on screen belong to the previously selected period, the new ones are on their way. */
  pending: boolean,
  windowId: PeriodWindowId,
  onWindowChange: (windowId: PeriodWindowId) => void,
  /** Why the figure reads as it does, under it. */
  notice?: ReactNode,
}

const changesLink = (tab: ChangeTab) => linkOptions({
  from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
  to: 'changes',
  search: { tab },
});

const ChangesEntry: FunctionComponent<{ tab: ChangeTab, enabled: boolean, className?: string, children: ReactNode }> = ({ tab, enabled, className, children }) => (
  enabled
    ? <Link {...changesLink(tab)} className={cn('rounded-sm focus-visible:outline-none focus-visible:ring-2 ring-focus', className)}>{children}</Link>
    : children
);

interface CurveEnd {
  value: string,
  date: string,
}

type CurveLabel = (oldest: CurveEnd, latest: CurveEnd) => string;

const lossCurveLabel: CurveLabel = ({ value: oldestValue, date: oldestDate }, { value: latestValue, date: latestDate }) =>
  t`Annual loss exposure over time, from ${oldestValue} on ${oldestDate} to ${latestValue} on ${latestDate}`;
const threatCurveLabel: CurveLabel = ({ value: oldestValue, date: oldestDate }, { value: latestValue, date: latestDate }) =>
  t`Threat event frequency over time, from ${oldestValue} on ${oldestDate} to ${latestValue} on ${latestDate}`;
const defencesCurveLabel: CurveLabel = ({ value: oldestValue, date: oldestDate }, { value: latestValue, date: latestDate }) =>
  t`Effective susceptibility over time, from ${oldestValue} on ${oldestDate} to ${latestValue} on ${latestDate}`;
const businessCurveLabel: CurveLabel = ({ value: oldestValue, date: oldestDate }, { value: latestValue, date: latestDate }) =>
  t`Loss magnitude over time, from ${oldestValue} on ${oldestDate} to ${latestValue} on ${latestDate}`;

/**
 * A rise costs more for every factor, exactly as it does for the loss: the tone follows the same
 * direction call. It reads the change as printed, so a change that rounds to zero stays toneless.
 */
const changeTone = (value: number | null, change: number | null): string => {
  if (value === null || change === null) {
    return LIFELINE_TONE_CLASS.bad.flat;
  }
  return LIFELINE_TONE_CLASS.bad[directionBetween(value - change, value)];
};

const PENDING_DELAY_MS = 250;
const PENDING_MIN_DURATION_MS = 200;
const PENDING_CLASS = 'opacity-40';

const AxisEnds: FunctionComponent<{ axis: TimeAxis, className?: string }> = ({ axis, className }) => (
  <Text as="div" variant="content-caption" className={cn('flex justify-between text-default-secondary', className)}>
    <span>{formatDate(axis.start)}</span>
    <span>{formatDate(axis.end)}</span>
  </Text>
);

interface CurveProps {
  series: FactorReading['series'],
  axis: TimeAxis,
  ariaLabel: CurveLabel,
  formatValue: (value: number) => string,
  pending: boolean,
  className?: string,
}

const Curve: FunctionComponent<CurveProps> = ({ series, axis, ariaLabel, formatValue, pending, className }) => {
  const oldest = series[0];
  const latest = series[series.length - 1];
  if (oldest === undefined || latest === undefined) {
    return null;
  }
  const label = ariaLabel(
    { value: formatValue(oldest.value), date: formatDate(oldest.at) },
    { value: formatValue(latest.value), date: formatDate(latest.at) },
  );
  return (
    <>
      <Lifeline
        values={series.map((point) => point.value)}
        xs={series.map((point) => point.x)}
        rise="bad"
        ariaLabel={label}
        className={cn('transition-opacity', pending && PENDING_CLASS, className)}
      />
      <AxisEnds axis={axis} className={cn('transition-opacity', pending && PENDING_CLASS)} />
    </>
  );
};

export interface FactorCompositions {
  /** Undefined while loading, null when it could not be read. */
  threats: RelevantThreatCounts | null | undefined,
  /** Undefined while loading, null when no estimate is complete or they could not be read. */
  lossDrivers: LossDriverBreakdown | null | undefined,
}

interface CompositionLine {
  key: string,
  label: ReactNode,
  value: string,
}

type FactorTab = 'threat' | 'controls' | 'financial-impact';

const tabLink = (tab: FactorTab) => linkOptions({
  from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
  to: tab,
});

const tabLabel = (tab: FactorTab): string => {
  switch (tab) {
    case 'threat': return t`Threat`;
    case 'controls': return t`Controls`;
    case 'financial-impact': return t`Financial Impact`;
  }
};

const outcomeLabel = (outcome: RunOutcome): ReactNode => {
  switch (outcome) {
    case 'impactUndetected': return <Trans>Impact, unnoticed</Trans>;
    case 'impactDetected': return <Trans>Impact, noticed</Trans>;
    case 'evicted': return <Trans>Evicted in time</Trans>;
    case 'blocked': return <Trans>Blocked before the objective</Trans>;
  }
};

const threatLines = (counts: RelevantThreatCounts | null | undefined): Array<CompositionLine> | null | undefined => (
  counts == null ? counts : [
    { key: 'retained', label: <Trans>Retained threats</Trans>, value: formatNumber(counts.retained) },
    { key: 'strong', label: <Trans>Of strong relevance</Trans>, value: formatNumber(counts.strong) },
  ]
);

const OUTCOME_DIGITS = 1;

const outcomeLines = (shares: Array<OutcomeShare> | null): Array<CompositionLine> | null => (
  shares === null ? null : shares.map(({ outcome, share }) => ({
    key: outcome,
    label: outcomeLabel(outcome),
    value: formatFractionAsPercent(share, OUTCOME_DIGITS),
  }))
);

const lossDriverLines = (breakdown: LossDriverBreakdown | null | undefined): Array<CompositionLine> | null | undefined => {
  if (breakdown == null) {
    return breakdown;
  }
  const lines: Array<CompositionLine> = breakdown.heaviest.map((driver) => ({ key: driver.id, label: driver.name, value: formatDollar(driver.expectedCost) }));
  if (breakdown.others !== null) {
    const { count, total } = breakdown.others;
    lines.push({ key: 'others', label: plural(count, { one: '# other driver', other: '# other drivers' }), value: formatDollar(total) });
  }
  return lines;
};

const factorHeaderClassName = 'row-span-3 grid min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-subgrid gap-2 bg-[var(--bg-elevation-default-layer-3)] px-4 pt-4 pb-3';

/** Undefined lines draw their placeholder, null the empty value. */
const Composition: FunctionComponent<{ lines: Array<CompositionLine> | null | undefined }> = ({ lines }) => {
  if (lines === undefined) {
    return (
      <div className="flex flex-col gap-2 px-4 py-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }
  if (lines === null) {
    return <Text variant="content-compact" className="px-4 py-3 text-default-secondary">{EMPTY_VALUE}</Text>;
  }
  return (
    <dl className="flex flex-col gap-1.5 px-4 py-3">
      {lines.map(({ key, label, value }) => (
        <div key={key} className="flex items-baseline justify-between gap-2">
          <Text as="dt" variant="content-compact" className="min-w-0 text-default-secondary">{label}</Text>
          <Text as="dd" variant="content-compact-bold" className="shrink-0">{value}</Text>
        </div>
      ))}
    </dl>
  );
};

interface FactorCardProps {
  tab: ChangeTab,
  explainChanges: boolean,
  title: ReactNode,
  displayValue: ReactNode,
  reading: FactorReading,
  axis: TimeAxis | null,
  shownChange: number | null,
  changeLabel: string | null,
  ariaLabel: CurveLabel,
  formatValue: (value: number) => string,
  pending: boolean,
  composition: Array<CompositionLine> | null | undefined,
  setIn: FactorTab,
}

/**
 * Spans the five rows the three factors share, so their titles, values, curves, bodies and footers
 * line up whatever each one holds.
 */
const FactorCard: FunctionComponent<FactorCardProps> = ({ tab, explainChanges, title, displayValue, reading, axis, shownChange, changeLabel, ariaLabel, formatValue, pending, composition, setIn }) => {
  const header = (
    <>
      <Text as="span" variant="title-xs" className="self-end">{title}</Text>
      <div className="flex items-baseline gap-2">
        <Text as="span" variant="title-sm">{reading.value === null ? EMPTY_VALUE : displayValue}</Text>
        {changeLabel !== null && (
          <Text as="span" variant="content-compact-medium" className={cn(changeTone(reading.value, shownChange))}>{changeLabel}</Text>
        )}
      </div>
      <div>
        {axis !== null && <Curve series={reading.series} axis={axis} ariaLabel={ariaLabel} formatValue={formatValue} pending={pending} />}
      </div>
    </>
  );
  const setInLabel = tabLabel(setIn);
  return (
    <Paper elevation={2} padding={0} className="row-span-5 grid min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-subgrid gap-0 overflow-hidden">
      {explainChanges
        ? <Link {...changesLink(tab)} className={cn(factorHeaderClassName, 'hover:bg-[var(--bg-elevation-hover-layer-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset ring-focus')}>{header}</Link>
        : <div className={factorHeaderClassName}>{header}</div>}
      <Composition lines={composition} />
      <Link
        {...tabLink(setIn)}
        className="flex items-center justify-between gap-2 bg-[var(--bg-elevation-default-layer-1)] px-4 py-2.5 text-filigran-brand-primary hover:bg-[var(--bg-elevation-hover-layer-1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset ring-focus"
      >
        <Text as="span" variant="content-compact-medium" className="min-w-0">{t`See the ${setInLabel} tab`}</Text>
        <Icon name="chevron-right" size={16} className="shrink-0" />
      </Link>
    </Paper>
  );
};

const Times: FunctionComponent = () => (
  <Text as="div" variant="title-md" className="row-span-5 flex items-center justify-center text-default-secondary" aria-hidden>×</Text>
);

const LoadingCard: FunctionComponent = () => (
  <Paper className="flex flex-col gap-4">
    <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-9 w-32" />
      </div>
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-[1fr_32px_1fr_32px_1fr] gap-2">
        <Skeleton className="h-64" />
        <div />
        <Skeleton className="h-64" />
        <div />
        <Skeleton className="h-64" />
      </div>
    </SkeletonGroup>
  </Paper>
);

export const AleDecompositionCard: FunctionComponent<AleDecompositionCardProps> = ({ timeline, compositions, unavailable, pending, windowId, onWindowChange, notice }) => {
  const showPending = useDelayedFlag(pending, { delay: PENDING_DELAY_MS, minDuration: PENDING_MIN_DURATION_MS });
  if (timeline === undefined) {
    return <LoadingCard />;
  }

  const opensChanges = timeline.latest.length >= 2;
  const decomposition: AleDecomposition = buildAleDecomposition(timeline);
  const { loss, threat, defences, business, axis } = decomposition;
  const threatChange = threat.value === null || threat.change === null
    ? null
    : printedChange(threat.value, threat.change, THREAT_DIGITS);
  const defencesChange = defences.value === null || defences.change === null
    ? null
    : printedChange(defences.value, defences.change, DEFENCES_DIGITS);
  const lossP10Label = loss.p10 === null ? EMPTY_VALUE : formatDollar(loss.p10);
  const lossP90Label = loss.p90 === null ? EMPTY_VALUE : formatDollar(loss.p90);
  const previousLossValueLabel = loss.previous === null ? null : formatDollar(loss.previous.value);
  const previousLossDateLabel = loss.previous === null ? null : formatDate(loss.previous.at);

  return (
    <div className="relative">
      {unavailable && <NoDataOverlay />}
      <Paper className="flex flex-col gap-4" inert={unavailable}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Text as="span" variant="title-xs">{t`Annual Loss Exposure`}</Text>
            <div className="flex items-baseline gap-3">
              <ChangesEntry tab="ale" enabled={opensChanges} className="hover:underline">
                <Text as="span" variant="title-md" className="font-bold">{loss.value === null ? EMPTY_VALUE : formatDollar(loss.value)}</Text>
              </ChangesEntry>
              {loss.change !== null && loss.previous !== null && loss.value !== null && (
                <Text as="span" variant="content-compact-medium" className={cn(LIFELINE_TONE_CLASS.bad[directionBetween(loss.previous.value, loss.value)])}>
                  {formatDollarChange(loss.change)}
                </Text>
              )}
            </div>
            {loss.p10 !== null && loss.p90 !== null && (
              <Text variant="content-compact" className="text-default-secondary">
                {previousLossValueLabel !== null && previousLossDateLabel !== null
                  ? <Trans>per year on average · {lossP10Label} to {lossP90Label} · {previousLossValueLabel} on {previousLossDateLabel}</Trans>
                  : <Trans>per year on average · {lossP10Label} to {lossP90Label}</Trans>}
              </Text>
            )}
            {notice}
          </div>
          <div className="flex items-center gap-2">
            {opensChanges && (
              <Button priority="secondary" size="sm" asChild endIcon={<Icon name="arrow-right" size={16} />}>
                <Link {...changesLink('ale')}>{t`What changed`}</Link>
              </Button>
            )}
            <span role="status" className="sr-only">{showPending ? t`Loading` : ''}</span>
            <PeriodSelect value={windowId} onChange={onWindowChange} />
          </div>
        </div>

        {axis !== null && (
          <Curve series={loss.series} axis={axis} ariaLabel={lossCurveLabel} formatValue={formatDollar} pending={showPending} className="h-24" />
        )}

        <div className="grid grid-cols-[minmax(0,1fr)_32px_minmax(0,1fr)_32px_minmax(0,1fr)]">
          <FactorCard
            tab="tef"
            explainChanges={opensChanges}
            title={<Trans>Threat event frequency (TEF)</Trans>}
            displayValue={threat.value === null ? EMPTY_VALUE : formatThreat(threat.value)}
            reading={threat}
            axis={axis}
            shownChange={threatChange}
            changeLabel={threatChange === null ? null : formatSignedNumber(threatChange, THREAT_DIGITS)}
            ariaLabel={threatCurveLabel}
            formatValue={formatThreat}
            pending={showPending}
            composition={threatLines(compositions.threats)}
            setIn="threat"
          />
          <Times />
          <FactorCard
            tab="susceptibility"
            explainChanges={opensChanges}
            title={<Trans>Effective susceptibility</Trans>}
            displayValue={defences.value === null ? EMPTY_VALUE : formatDefences(defences.value)}
            reading={defences}
            axis={axis}
            shownChange={defencesChange}
            changeLabel={defencesChange === null ? null : pointsLabel(formatSignedNumber(defencesChange, DEFENCES_DIGITS))}
            ariaLabel={defencesCurveLabel}
            formatValue={formatDefences}
            pending={showPending}
            composition={outcomeLines(outcomeSharesOf(timeline.latest[0]))}
            setIn="controls"
          />
          <Times />
          <FactorCard
            tab="magnitude"
            explainChanges={opensChanges}
            title={<Trans>Loss magnitude (LM)</Trans>}
            displayValue={business.value === null ? EMPTY_VALUE : formatDollar(business.value)}
            reading={business}
            axis={axis}
            shownChange={business.change}
            changeLabel={business.change === null ? null : formatDollarChange(business.change)}
            ariaLabel={businessCurveLabel}
            formatValue={formatDollar}
            pending={showPending}
            composition={lossDriverLines(compositions.lossDrivers)}
            setIn="financial-impact"
          />
        </div>
      </Paper>
    </div>
  );
};
