import { Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useParams } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PeriodWindowId } from '../../../../components/shared';
import type { LifelineGuide } from '../hooks/use-lifeline-guide';
import type { EffectivenessMark } from '../utils/effectiveness-lifeline-utils';
import {
  DEFAULT_PERIOD_WINDOW,
  directionBetween,
  formatSignedPoints,
  guideFraction,
  LIFELINE_TONE_CLASS,
  LifelinePlot,
  PeriodSelect,
} from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { cn, formatDate } from '../../../../utils';
import { useGuidedMark } from '../hooks/use-lifeline-guide';
import { capabilityEventSentence } from '../utils/capability-event-sentence';
import { buildEffectivenessLifeline } from '../utils/effectiveness-lifeline-utils';
import {
  effectivenessInheritedLine,
  effectivenessMarkAnnouncement,
  effectivenessSourceLine,
  formatEffectivenessPoints,
  previousLabel,
} from '../utils/effectiveness-mark-text';

const curveLabel = (oldest: string, oldestDate: string, latest: string, latestDate: string): string =>
  t`Effectiveness over time, from ${oldest} on ${oldestDate} to ${latest} on ${latestDate}`;

const MarkTooltip: FunctionComponent<{ mark: EffectivenessMark, inScope: boolean }> = ({ mark, inScope }) => {
  const inherited = effectivenessInheritedLine(mark.event, inScope);
  return (
    <>
      <Text as="span" variant="content-compact" className="text-default-secondary">{formatDate(mark.at)}</Text>
      <div className="flex items-baseline gap-2">
        <Text as="span" variant="title-sm" className="tabular-nums">{mark.value === null ? t`Not assessed` : formatEffectivenessPoints(mark.value)}</Text>
        {mark.value !== null && mark.previous !== null && (
          <Text as="span" variant="content-compact-medium" className={cn('tabular-nums', LIFELINE_TONE_CLASS.good[directionBetween(mark.previous, mark.value)])}>
            {formatSignedPoints(mark.value - mark.previous)}
          </Text>
        )}
        {mark.previous !== null && <Text as="span" variant="content-compact" className="text-default-secondary">{previousLabel(formatEffectivenessPoints(mark.previous))}</Text>}
      </div>
      <Text as="span" variant="content-compact">{capabilityEventSentence(mark.event)}</Text>
      <Text as="span" variant="content-compact" className="text-default-secondary">{effectivenessSourceLine(mark.event)}</Text>
      {inherited !== null && <Text as="span" variant="content-compact" className="text-default-secondary">{inherited}</Text>}
    </>
  );
};

const PLOT_HEIGHT = 'h-36';

interface EffectivenessLifelineProps {
  capabilityId: string,
  guide: LifelineGuide,
}

export const EffectivenessLifeline: FunctionComponent<EffectivenessLifelineProps> = ({ capabilityId, guide }) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const inScope = organizationId !== undefined;
  const [windowId, setWindowId] = useState<PeriodWindowId>(DEFAULT_PERIOD_WINDOW);
  // Frozen on mount: reading the clock during render is impure.
  const [now] = useState(() => new Date());
  const { data: lines, isError } = useQuery(trpc.controlCapabilities.getEffectivenessHistory.queryOptions({ capabilityId, organizationId }));

  const lifeline = lines === undefined ? null : buildEffectivenessLifeline(lines, windowId, now);

  const { active, changeActive } = useGuidedMark(guide, lifeline?.marks);
  const oldestValue = lifeline === null ? null : formatEffectivenessPoints(lifeline.oldest.value);
  const oldestDate = lifeline === null ? null : formatDate(lifeline.start);
  const latestDate = lifeline === null ? null : formatDate(lifeline.end);
  const latestValue = lifeline?.latest == null ? null : formatEffectivenessPoints(lifeline.latest);

  let body: ReactNode;
  if (lines === undefined) {
    body = isError
      ? (
        <Text variant="content-compact" className={cn('flex items-center justify-center text-default-secondary', PLOT_HEIGHT)}>
          <Trans>The effectiveness history could not be loaded.</Trans>
        </Text>
      )
      : <SkeletonGroup label={t`Loading`} loading><Skeleton className={cn('w-full', PLOT_HEIGHT)} /></SkeletonGroup>;
  } else if (lifeline === null || oldestValue === null || oldestDate === null || latestDate === null) {
    body = (
      <Text variant="content-compact" className={cn('flex items-center justify-center text-default-secondary', PLOT_HEIGHT)}>
        <Trans>No effectiveness recorded over this period.</Trans>
      </Text>
    );
  } else {
    body = (
      <div className="flex flex-col gap-1">
        <LifelinePlot
          values={lifeline.values}
          xs={lifeline.xs}
          marks={lifeline.marks}
          active={active}
          onActiveChange={changeActive}
          ariaLabel={curveLabel(oldestValue, oldestDate, latestValue ?? t`Not assessed`, latestDate)}
          groupLabel={t`Effectiveness changes, use the arrow keys to move between them`}
          renderTooltip={(index) => <MarkTooltip mark={lifeline.marks[index]} inScope={inScope} />}
          announce={(index) => effectivenessMarkAnnouncement(lifeline.marks[index], inScope)}
          rise="good"
          axisLabels={{ min: formatEffectivenessPoints(lifeline.min), max: formatEffectivenessPoints(lifeline.max) }}
          guideAt={guide.guideAt === null ? null : guideFraction(guide.guideAt, lifeline.start, lifeline.end)}
          className={PLOT_HEIGHT}
        />
        <Text as="div" variant="content-caption" className="flex justify-between text-default-secondary">
          <span>{lifeline.single ? '' : oldestDate}</span>
          <span>{latestDate}</span>
        </Text>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <Text as="span" variant="content-compact" className="uppercase text-default-secondary"><Trans>Evolution</Trans></Text>
        <div className="flex items-center gap-3">
          {lifeline !== null && lifeline.change !== null && lifeline.latest !== null && oldestValue !== null && oldestDate !== null && (
            <Text as="span" variant="content-compact" className="text-default-secondary tabular-nums">
              <span className={cn('font-medium', LIFELINE_TONE_CLASS.good[directionBetween(lifeline.oldest.value, lifeline.latest)])}>
                {formatSignedPoints(lifeline.change)}
              </span>
              {' · '}
              <Trans>{oldestValue} on {oldestDate}</Trans>
            </Text>
          )}
          <PeriodSelect
            value={windowId}
            onChange={(next) => {
              setWindowId(next);
              changeActive(null);
            }}
            ariaLabel={t`Effectiveness time window`}
          />
        </div>
      </div>
      {body}
    </div>
  );
};
