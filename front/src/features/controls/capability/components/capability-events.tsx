import { useState } from 'react';
import type { FunctionComponent, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import { Avatar, Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useParams } from '@tanstack/react-router';
import { Trans } from '@lingui/react/macro';
import type { CapabilityEvent } from '../types/capability';
import { COVERAGE_BUCKETS, DERIVATION_WRITER, STRENGTH_RUNGS } from '@app/module/client';
import { useQuery } from '@tanstack/react-query';
import { AuditLogTable, DisplayDrawer } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { formatDateTime } from '../../../../utils';
import { capabilityEventHeadline, capabilityEventSentence } from '../utils/capability-event-sentence';
import { eventAxisMoves } from '../utils/capability-event-utils';
import { AxisMovePill } from '../ui/axis-move-pill';
import { eventSourceNamesByAxis, joinSourceNames } from '../utils/assessment-axes-utils';
import { formatConnectorName } from '../utils/connector-name';
import { CoverageBadge } from '../ui/coverage-badge';
import { StrengthBadge } from '../ui/strength-badge';
import { CoverageChangeBadges } from '../ui/coverage-change-badges';
import { StrengthChangeBadges } from '../ui/strength-change-badges';

interface CapabilityEventsProps {
  capabilityId: string,
  controlExternalId: string,
}

// A scope line stores null for an axis the scope does not declare, so its type says less than its
// values: the first declaration of one axis is an `assessment_set` that leaves the other null.
const isScopeEvent = (event: CapabilityEvent) => event.organizationId !== null;

const showsStrength = (event: CapabilityEvent) => (isScopeEvent(event)
  ? event.oldStrength !== event.newStrength
  : event.type === 'strength_change' || event.type === 'assessment_set' || event.type === 'assessment_change');
const showsCoverage = (event: CapabilityEvent) => (isScopeEvent(event)
  ? event.oldCoverage !== event.newCoverage
  : event.type === 'coverage_change' || event.type === 'assessment_set' || event.type === 'assessment_change');

const Inherited = () => <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Inherited from the tenant</Trans></Text>;

const ScopeAxisChange = ({ from, to }: { from: ReactNode, to: ReactNode }) => (
  <div className="flex items-center gap-x-2">
    {from}
    <Text as="span" variant="content-compact" className="text-default-secondary">→</Text>
    {to}
  </div>
);

const EventSources = ({ sources }: { sources: CapabilityEvent['sources'] }) => {
  const byAxis = eventSourceNamesByAxis(sources);
  if (byAxis.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1">
      <Text variant="content-compact"><Trans>Sources</Trans></Text>
      {byAxis.map(({ axis, names: axisNames }) => {
        // In French, joinSourceNames only reads after "de", which "derived from" ends in.
        const names = joinSourceNames(axisNames);
        return (
          <p key={axis}>
            {axis === 'strength' ? <Trans>Strength derived from {names}</Trans> : <Trans>Coverage derived from {names}</Trans>}
          </p>
        );
      })}
    </div>
  );
};

const EventContent = ({ event, controlExternalId }: { event: CapabilityEvent, controlExternalId: string }) => (
  <div className="space-y-4">
    {showsStrength(event) && (
      <div className="space-y-2">
        <Text variant="content-compact"><Trans>Strength</Trans></Text>
        {isScopeEvent(event)
          ? (
            <ScopeAxisChange
              from={event.oldStrength === null ? <Inherited /> : <StrengthBadge value={event.oldStrength} controlExternalId={controlExternalId} />}
              to={event.newStrength === null ? <Inherited /> : <StrengthBadge value={event.newStrength} controlExternalId={controlExternalId} />}
            />
          )
          : <StrengthChangeBadges oldValue={event.oldStrength} newValue={event.newStrength} controlExternalId={controlExternalId} />}
      </div>
    )}
    {showsCoverage(event) && (
      <div className="space-y-2">
        <Text variant="content-compact"><Trans>Coverage</Trans></Text>
        {isScopeEvent(event)
          ? (
            <ScopeAxisChange
              from={event.oldCoverage === null ? <Inherited /> : <CoverageBadge value={event.oldCoverage} />}
              to={event.newCoverage === null ? <Inherited /> : <CoverageBadge value={event.newCoverage} />}
            />
          )
          : <CoverageChangeBadges oldValue={event.oldCoverage} newValue={event.newCoverage} />}
      </div>
    )}
    <EventSources sources={event.sources} />
    {event.comment && (
      <div>
        <Text variant="content-compact"><Trans>Comment</Trans></Text>
        <p className="mt-1 italic">"{event.comment}"</p>
      </div>
    )}
  </div>
);

const EventIcon = ({ event }: { event: CapabilityEvent }) => {
  const { type, oldStrength, newStrength, oldCoverage, newCoverage } = event;
  let glyph = <Icon name="pencil" size={16} />;
  let borderColor = 'border-feedback-success-primary';
  if (type === 'assessment_set') {
    glyph = <Icon name="plus" size={16} />;
  } else if (isScopeEvent(event)) {
    // A null side is the tenant's value, not the undeclared default, so only a move between two declared values has a direction.
    const strengthDown = oldStrength !== null && newStrength !== null && STRENGTH_RUNGS.indexOf(newStrength) < STRENGTH_RUNGS.indexOf(oldStrength);
    const coverageDown = oldCoverage !== null && newCoverage !== null && COVERAGE_BUCKETS.indexOf(newCoverage) < COVERAGE_BUCKETS.indexOf(oldCoverage);
    if (strengthDown || coverageDown) {
      borderColor = 'border-feedback-error-primary';
    }
  } else {
    // Any risk-increasing rollback (strength or coverage lowered) is painted destructive,
    // including a combined change that moves one axis down.
    const strengthDiff = STRENGTH_RUNGS.indexOf(newStrength ?? 'L0') - STRENGTH_RUNGS.indexOf(oldStrength ?? 'L0');
    const coverageDiff = COVERAGE_BUCKETS.indexOf(newCoverage ?? 'L0') - COVERAGE_BUCKETS.indexOf(oldCoverage ?? 'L0');
    if (strengthDiff < 0 || coverageDiff < 0) {
      borderColor = 'border-feedback-error-primary';
    }
  }
  return (
    <div className={`shrink-0 p-2 rounded-full border ${borderColor}`}>
      {glyph}
    </div>
  );
};

const EventLevelTag = ({ event }: { event: CapabilityEvent }) => (
  (event.organizationId === null
    ? <Chip label={t`tenant`} />
    : <Chip severity="info" label={t`scope`} />)
);

const EventAuthor = ({ event }: { event: CapabilityEvent }) => (
  <>
    {event.userId !== null && event.userName && <Avatar name={event.userName} showName />}
    {event.connector !== null && <Chip label={event.connector === DERIVATION_WRITER ? t`Derivation` : formatConnectorName(event.connector)} />}
    {/* `user_id` is set null when the user is deleted, and a null connector means a user wrote the line. */}
    {event.userId === null && event.connector === null && <Text as="span" variant="content-compact" className="text-default-secondary">{t`Deleted user`}</Text>}
  </>
);

export const CapabilityEvents: FunctionComponent<CapabilityEventsProps> = ({ capabilityId, controlExternalId }) => {
  const trpc = useTRPC();
  const [selectedEvent, setSelectedEvent] = useState<CapabilityEvent | null>(null);
  const { organizationId } = useParams({ strict: false });
  const inScope = organizationId !== undefined;
  const columns: Array<ColumnDefWithOptionsHeader<CapabilityEvent, unknown>> = [
    {
      id: 'name',
      cell: ({ row }) => {
        const event = row.original;
        const moves = eventAxisMoves(event);
        return (
          <div className="flex items-start gap-3 py-3">
            <EventIcon event={event} />
            <div className="flex min-w-0 grow flex-col gap-2">
              <div className="flex min-h-7 flex-wrap items-center gap-2">
                {inScope && <EventAuthor event={event} />}
                <p>{moves.length === 0 ? capabilityEventSentence(event, controlExternalId) : capabilityEventHeadline(event, controlExternalId)}</p>
                {inScope && <EventLevelTag event={event} />}
              </div>
              {moves.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {moves.map((move) => <AxisMovePill key={move.axis} move={move} inScope={isScopeEvent(event)} controlExternalId={controlExternalId} />)}
                </div>
              )}
              {event.comment && <Text variant="content-compact" className="italic text-default-secondary">"{event.comment}"</Text>}
            </div>
          </div>
        );
      },
    },
    {
      id: 'createdAt',
      cell: ({ row }) => {
        const event = row.original;
        return (
          <div className="py-3">
            <Text variant="content-compact" className="flex h-7 items-center justify-end whitespace-nowrap text-default-secondary">
              {formatDateTime(event.createdAt)}
            </Text>
          </div>
        );
      },
    },
  ];
  const { data: events, isLoading } = useQuery(trpc.controlCapabilities.getCapabilityEvents.queryOptions({
    capabilityId,
    organizationId,
  }));

  if (isLoading) {
    return <p className="text-default-secondary"><Trans>Loading history…</Trans></p>;
  }

  if (!events || events.length === 0) {
    return <p className="text-default-secondary"><Trans>No history yet. Changes will appear here after the first save.</Trans></p>;
  }

  return (
    <>
      <div className="[&_td]:align-top!">
        <AuditLogTable
          data={events}
          columns={columns}
          title={<Trans>Events</Trans>}
          onClickRow={(row) => setSelectedEvent(row.original)}
        />
      </div>

      {selectedEvent && (
        <DisplayDrawer
          open
          onClose={() => setSelectedEvent(null)}
          overline={t`Event`}
          title={capabilityEventSentence(selectedEvent, controlExternalId)}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <EventAuthor event={selectedEvent} />
                {inScope && <EventLevelTag event={selectedEvent} />}
              </span>
              <Text variant="content-compact" className="text-default-secondary">
                {formatDateTime(selectedEvent.createdAt)}
              </Text>
            </div>
            <EventContent event={selectedEvent} controlExternalId={controlExternalId} />
          </div>
        </DisplayDrawer>
      )}
    </>
  );
};
