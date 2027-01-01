import type { ChipSeverity } from '@filigran/design-system';
import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { explainAssetPosture, postureBandForScore, postureSeverityBand } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PostureCause } from '../posture-lifeline-utils';
import type { AssetEvent, FindingInCause, FindingInCauseRole, PostureEvent, PostureEventKind } from '../posture-events-utils';
import { AuditLogTable, changePointsLabel, CutText, DisplayDrawer, EVENT_DATE_WIDTH, EventCount, TooltipHintProvider } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { cn, formatCompactCount, formatDateMinute } from '../../../utils';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { severityBandFigureColor } from '../../finding-score';
import { buildPostureEvents, findingsInCause, postureEventPoints } from '../posture-events-utils';
import { GapIcon } from '../../../components/ui/gap-icon';
import { postureBandLabel } from './posture-band-word';
import { postureCauseDetail } from './posture-cause-sentence';
import { PostureReading } from './posture-reading';

interface AssetEventsProps {
  tenantId: string,
  supportingAssetId: string,
}

/** A higher posture is the safer one. */
const KIND_TONE: Record<PostureEventKind, string> = {
  rise: 'text-feedback-success-primary',
  fall: 'text-feedback-error-primary',
  lost: 'text-default-secondary',
  first: 'text-feedback-info-primary',
  regained: 'text-feedback-info-primary',
};

/** The same reading as KIND_TONE, on the design-system chip: its fill and hairline in the tone's own colour. */
const KIND_SEVERITY: Record<PostureEventKind, ChipSeverity> = {
  rise: 'low',
  fall: 'critical',
  lost: 'neutral',
  first: 'info',
  regained: 'info',
};

const KindIcon: FunctionComponent<{ kind: PostureEventKind }> = ({ kind }) => {
  const icons: Record<PostureEventKind, ReactNode> = {
    rise: <GapIcon name="trending-up" size={16} />,
    fall: <GapIcon name="trending-down" size={16} />,
    lost: <Icon name="ban" size={16} />,
    first: <GapIcon name="circle-dot" size={16} />,
    regained: <GapIcon name="circle-dot" size={16} />,
  };
  return (
    <span aria-hidden className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-current/15', KIND_TONE[kind])}>
      {icons[kind]}
    </span>
  );
};

const postureEventTitle = (event: PostureEvent): string => {
  const { score } = event;
  const from = event.previous?.score ?? null;
  if (score === null) {
    return t`Posture lost.`;
  }
  if (from === null) {
    return event.kind === 'regained' ? t`Posture regained at ${score}.` : t`First posture: ${score}.`;
  }
  return t`Posture changed from ${from} to ${score}.`;
};

const postureEventCause = (event: PostureEvent, formatCount?: (count: number) => string): string | null => {
  if (event.kind !== 'lost') {
    return postureCauseDetail(event.cause, formatCount);
  }
  const left = event.previous?.cause?.worstFinding ?? null;
  if (left === null) {
    return t`No applicable finding left.`;
  }
  const { name } = left;
  return t`No applicable finding left: ${name} no longer applies.`;
};

const PointsChip: FunctionComponent<{ event: PostureEvent }> = ({ event }) => {
  const points = postureEventPoints(event);
  if (points === null) {
    return null;
  }
  return <Chip severity={KIND_SEVERITY[event.kind]} label={changePointsLabel(points)} />;
};

const EventRow: FunctionComponent<{ event: AssetEvent }> = ({ event }) => {
  const cause = postureEventCause(event);
  const compactCause = postureEventCause(event, formatCompactCount);
  return (
    <div className="flex items-center gap-4">
      <KindIcon kind={event.kind} />
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className="flex items-center gap-2">
          {postureEventTitle(event)}
          <PointsChip event={event} />
        </span>
        {cause !== null && (
          <Text as="span" variant="content-compact" className="text-default-secondary">
            <CutText value={cause} focusable={compactCause !== cause}>{compactCause}</CutText>
          </Text>
        )}
      </span>
    </div>
  );
};

interface PostureSideProps {
  label: ReactNode,
  score: number | null,
  cause: PostureCause | null,
}

const PostureSide: FunctionComponent<PostureSideProps> = ({ label, score, cause }) => {
  const band = score === null ? null : postureBandForScore(score);
  const bandLabel = band === null ? null : postureBandLabel(band);
  const worst = cause?.worstFinding ?? null;
  return (
    <div className="flex flex-1 basis-0 flex-col gap-2 rounded-sm border border-elevation-subtle bg-[var(--bg-elevation-default-layer-2)] p-3">
      <Text as="span" variant="content-compact-bold" className="uppercase text-default-secondary">{label}</Text>
      <span className="flex items-baseline gap-1.5">
        <Text
          as="span"
          variant="title-md"
          className="font-bold tabular-nums"
          style={band === null ? undefined : { color: severityBandFigureColor(postureSeverityBand(band)) }}
        >
          {score ?? EMPTY_VALUE}
        </Text>
        {bandLabel !== null && <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>out of 100 · {bandLabel}</Trans></Text>}
      </span>
      {score !== null && cause !== null && worst !== null && (
        <Text as="span" variant="content-compact">
          <PostureReading
            name={worst.name}
            exploitability={cause.worstExploitability}
            countsByBand={cause.countsByBand}
            tailPoints={explainAssetPosture(cause.worstExploitability, cause.countsByBand).composition.tailPoints}
          />
        </Text>
      )}
    </div>
  );
};

/** On the design-system chip: its fill and hairline in the tone's own colour. */
const ROLE_SEVERITY: Record<FindingInCauseRole, ChipSeverity> = {
  noLongerApplies: 'neutral',
  newWorst: 'high',
  worst: 'neutral',
};

const roleLabel = (role: FindingInCauseRole): string => {
  const labels: Record<FindingInCauseRole, string> = {
    noLongerApplies: t`No longer applies`,
    newWorst: t`New worst`,
    worst: t`Worst`,
  };
  return labels[role];
};

const FindingInCauseRow: FunctionComponent<{ tenantId: string, finding: FindingInCause }> = ({ tenantId, finding }) => (
  <div className="flex items-center gap-3 py-2.5 not-first:border-t not-first:border-elevation-subtle">
    <Chip severity={ROLE_SEVERITY[finding.role]} label={roleLabel(finding.role)} />
    <Link
      to="/$tenantId/{-$organizationId}/findings/$evidenceId"
      params={{ tenantId, evidenceId: finding.evidenceId }}
      className="min-w-0 grow truncate text-filigran-brand-primary underline-offset-4 hover:underline"
    >
      {finding.name}
    </Link>
    <span className="flex flex-col items-end gap-0.5">
      <span className="font-semibold tabular-nums">
        {finding.from === null ? finding.exploitability : `${finding.from} → ${finding.exploitability}`}
      </span>
      <Text variant="content-caption" className="text-default-secondary"><Trans>Exploitability</Trans></Text>
    </span>
  </div>
);

const EventDetail: FunctionComponent<{ tenantId: string, event: AssetEvent }> = ({ tenantId, event }) => {
  const findings = findingsInCause(event);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <Text as="span" variant="content-compact" className="text-default-secondary">{formatDateMinute(event.at)}</Text>
        <PointsChip event={event} />
      </div>
      <div className="flex gap-3">
        {event.previous !== null && <PostureSide label={<Trans>Before</Trans>} score={event.previous.score} cause={event.previous.cause} />}
        <PostureSide label={<Trans>After</Trans>} score={event.score} cause={event.cause} />
      </div>
      {findings.length > 0 && (
        <section className="flex flex-col gap-1">
          <Text as="h3" variant="title-sm"><Trans>Findings in cause</Trans></Text>
          <div className="flex flex-col">
            {findings.map((finding) => <FindingInCauseRow key={`${finding.role}-${finding.evidenceId}`} tenantId={tenantId} finding={finding} />)}
          </div>
        </section>
      )}
    </div>
  );
};

export const AssetEvents: FunctionComponent<AssetEventsProps> = ({ tenantId, supportingAssetId }) => {
  const trpc = useTRPC();
  const [selected, setSelected] = useState<AssetEvent | null>(null);
  // Frozen on mount: reading the clock during render is impure.
  const [now] = useState(() => new Date());
  const { data: lines, isError } = useQuery(trpc.findingScore.getAssetPostureHistory.queryOptions({ supportingAssetId }));

  if (lines === undefined) {
    return isError
      ? <p className="text-default-secondary"><Trans>The posture history could not be loaded.</Trans></p>
      : <p className="text-default-secondary"><Trans>Loading history…</Trans></p>;
  }

  const events = buildPostureEvents(lines, now);
  if (events.length === 0) {
    return <p className="text-default-secondary"><Trans>No history yet.</Trans></p>;
  }

  const columns: Array<ColumnDefWithOptionsHeader<AssetEvent, unknown>> = [
    { id: 'event', size: -1, cell: ({ row }) => <EventRow event={row.original} /> },
    {
      id: 'at',
      size: EVENT_DATE_WIDTH,
      cell: ({ row }) => <Text variant="content-compact" className="whitespace-nowrap text-right text-default-secondary">{formatDateMinute(row.original.at)}</Text>,
    },
  ];

  return (
    <>
      <TooltipHintProvider>
        <AuditLogTable
          data={events}
          columns={columns}
          title={<Trans>Events</Trans>}
          headerActions={<EventCount count={events.length} />}
          onClickRow={(row) => setSelected(row.original)}
          fixedColumnWidths
        />
      </TooltipHintProvider>

      {selected !== null && (
        <DisplayDrawer
          open
          onClose={() => setSelected(null)}
          overline={t`Event`}
          title={postureEventTitle(selected)}
        >
          <EventDetail tenantId={tenantId} event={selected} />
        </DisplayDrawer>
      )}
    </>
  );
};
