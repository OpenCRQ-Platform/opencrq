import type { AssetMappingChange, EstateMode } from '@app/module/client';
import { Avatar, Chip, Icon, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDefWithOptionsHeader } from '../../components/ui/data-table-types';
import type { ServiceAccountActorRef } from '../../utils/actor-utils';
import type { DeclaredEstateMove, DeclaredEstateState } from '../declared-estate/declared-estate-utils';
import type { ScopeEventSource, ScopeEventType } from './scope-events-utils';
import { AuditLogTable, DisplayDrawer } from '../../components/shared';
import { ActorName } from '../../components/shared/actor-name';
import { SECURITY_ENTRY_ICONS } from '../../components/shared/security-scope-utils';
import { AssetName } from '../../components/shared/asset-name';
import { useTRPC } from '../../lib';
import { resolveActor } from '../../utils/actor-utils';
import { formatDateTime } from '../../utils/date-utils';
import { declaredEstateAnswerLabel, declaredEstateExposureLabel, declaredEstateKindLabel } from '../declared-estate/declared-estate-labels';
import { answerShapeOf, eventMovesOf, eventTypeOf } from '../declared-estate/declared-estate-utils';
import {
  estateModeLabel,
  financialFieldLabel,
  financialValueLabel,
  identityFieldLabel,
  identityValueLabel,
  scopeEventSourceLabel,
} from './scope-event-labels';
import { deletedSinceCount, mappingEventTypeOf, mergeScopeEvents, valueEventTypeOf } from './scope-events-utils';

interface ScopeEventMove {
  label: string,
  from: string,
  to: string,
}

interface ScopeEventRow {
  id: string,
  source: ScopeEventSource,
  type: ScopeEventType,
  title: string,
  moves: Array<ScopeEventMove>,
  counts: Array<string>,
  createdAt: Date | string,
  userName: string | null,
  serviceAccount: ServiceAccountActorRef | null,
  mapping: { addedCount: number, removedCount: number } | null,
}

const serviceAccountOf = (event: { serviceAccountId: string | null, serviceAccountName: string | null }): ServiceAccountActorRef | null =>
  (event.serviceAccountId === null ? null : { id: event.serviceAccountId, name: event.serviceAccountName });

const declaredEstateMove = (move: DeclaredEstateMove, before: DeclaredEstateState, after: DeclaredEstateState): ScopeEventMove => (move === 'count'
  ? { label: t`Count`, from: declaredEstateAnswerLabel(answerShapeOf(before.bounds)), to: declaredEstateAnswerLabel(answerShapeOf(after.bounds)) }
  : { label: t`Reachable from the Internet`, from: declaredEstateExposureLabel(before.internetFacing), to: declaredEstateExposureLabel(after.internetFacing) });

const mappingCounts = (addedCount: number, removedCount: number): Array<string> => [
  ...(addedCount > 0 ? [plural(addedCount, { one: '# asset added', other: '# assets added' })] : []),
  ...(removedCount > 0 ? [plural(removedCount, { one: '# asset removed', other: '# assets removed' })] : []),
];

const estateModeMove = (estateMode: { from: EstateMode, to: EstateMode } | null): Array<ScopeEventMove> => (estateMode === null
  ? []
  : [{ label: t`Estate measured`, from: estateModeLabel(estateMode.from), to: estateModeLabel(estateMode.to) }]);

const useScopeEventRows = (organizationId: string): { rows: Array<ScopeEventRow>, isLoading: boolean } => {
  const trpc = useTRPC();
  const input = { organizationId };
  const declaredEstate = useQuery(trpc.declaredEstate.history.queryOptions(input));
  const financialProfile = useQuery(trpc.financialProfiles.getFinancialProfileHistory.queryOptions(input));
  const identity = useQuery(trpc.organizations.getIdentityHistory.queryOptions(input));
  const assets = useQuery(trpc.organizations.getAssetMappingHistory.queryOptions(input));
  const { data: sectors } = useQuery(trpc.sectors.getSectors.queryOptions());
  const { data: countries } = useQuery(trpc.countries.getCountries.queryOptions());
  const namesById = new Map([...(sectors ?? []), ...(countries ?? [])].map((row) => [row.id, row.name]));

  const rows = mergeScopeEvents<ScopeEventRow>(
    (declaredEstate.data ?? []).map((event) => ({
      id: event.id,
      source: 'declaredEstate',
      type: eventTypeOf(event.before, event.after),
      title: declaredEstateKindLabel(event.kind),
      moves: eventMovesOf(event.before, event.after).map((move) => declaredEstateMove(move, event.before, event.after)),
      counts: [],
      createdAt: event.createdAt,
      userName: event.userName,
      serviceAccount: serviceAccountOf(event),
      mapping: null,
    })),
    (financialProfile.data ?? []).map((event) => ({
      id: event.id,
      source: 'financialProfile',
      type: valueEventTypeOf(event.before, event.after),
      title: financialFieldLabel(event.field),
      moves: [{ label: t`Answer`, from: financialValueLabel(event.field, event.before), to: financialValueLabel(event.field, event.after) }],
      counts: [],
      createdAt: event.createdAt,
      userName: event.userName,
      serviceAccount: serviceAccountOf(event),
      mapping: null,
    })),
    (identity.data ?? []).map((event) => ({
      id: event.id,
      source: 'identity',
      type: valueEventTypeOf(event.before, event.after),
      title: identityFieldLabel(event.field),
      moves: [{ label: t`Value`, from: identityValueLabel(event.field, event.before, namesById), to: identityValueLabel(event.field, event.after, namesById) }],
      counts: [],
      createdAt: event.createdAt,
      userName: event.userName,
      serviceAccount: serviceAccountOf(event),
      mapping: null,
    })),
    (assets.data ?? []).map((event) => ({
      id: event.id,
      source: 'assets',
      type: mappingEventTypeOf(event),
      title: t`Mapped assets`,
      moves: estateModeMove(event.estateMode),
      counts: mappingCounts(event.addedCount, event.removedCount),
      createdAt: event.createdAt,
      userName: event.userName,
      serviceAccount: serviceAccountOf(event),
      mapping: { addedCount: event.addedCount, removedCount: event.removedCount },
    })),
  );
  return { rows, isLoading: declaredEstate.isLoading || financialProfile.isLoading || identity.isLoading || assets.isLoading };
};

const EventIcon: FunctionComponent<{ type: ScopeEventType }> = ({ type }) => {
  if (type === 'clear') {
    return <div className="shrink-0 rounded-full border border-elevation-default p-2"><Icon name="minus" size={16} /></div>;
  }
  return (
    <div className="shrink-0 rounded-full border border-feedback-success-primary p-2">
      {type === 'set' ? <Icon name="plus" size={16} /> : <Icon name="pencil" size={16} />}
    </div>
  );
};

const EventAuthor: FunctionComponent<{ event: ScopeEventRow }> = ({ event }) => {
  const actor = resolveActor(event.userName, event.serviceAccount);
  if (actor === null) {
    return <Text as="span" variant="content-compact" className="text-default-secondary">{t`Unknown user`}</Text>;
  }
  if (actor.kind === 'user') {
    return <Avatar name={actor.label} showName />;
  }
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-elevation-default" aria-hidden>
        <Icon name={SECURITY_ENTRY_ICONS['service-accounts']} size={16} />
      </span>
      <Text as="span" variant="content-base-bold" className="min-w-0 truncate text-default-primary"><ActorName actor={actor} showIcon={false} /></Text>
    </span>
  );
};

const SourceChip: FunctionComponent<{ source: ScopeEventSource }> = ({ source }) => <Chip severity="info" label={scopeEventSourceLabel(source)} />;

const pillClassName = 'inline-flex flex-wrap items-center gap-1.5 rounded-full border border-elevation-subtle-soft px-2.5 py-0.5';

const MovePill: FunctionComponent<{ move: ScopeEventMove }> = ({ move }) => {
  const { label, from, to } = move;
  return (
    <Text as="span" variant="content-compact" className={pillClassName}>
      <span className="text-default-secondary"><Trans>{label}: {from} → <strong>{to}</strong></Trans></span>
    </Text>
  );
};

const MoveDetail: FunctionComponent<{ move: ScopeEventMove }> = ({ move }) => (
  <div className="space-y-2">
    <Text variant="content-compact">{move.label}</Text>
    <div className="flex flex-wrap items-center gap-x-2">
      <Chip label={move.from} />
      <Text as="span" variant="content-compact" className="text-default-secondary">→</Text>
      <Chip severity="info" label={move.to} />
    </div>
  </div>
);

const AssetList: FunctionComponent<{ title: string, assets: ReadonlyArray<{ id: string, name: string | null, derivedName: string | null }> }> = ({ title, assets }) => (assets.length === 0
  ? null
  : (
    <div className="space-y-2">
      <Text variant="content-compact">{title}</Text>
      <ul className="space-y-1">
        {assets.map((asset) => <li key={asset.id}><AssetName name={asset.name} derivedName={asset.derivedName} /></li>)}
      </ul>
    </div>
  ));

const MappingDetail: FunctionComponent<{ eventId: string, mapping: { addedCount: number, removedCount: number } }> = ({ eventId, mapping }) => {
  const trpc = useTRPC();
  const { data: assets, isLoading } = useQuery(trpc.organizations.getAssetMappingEventAssets.queryOptions({ eventId }));
  if (isLoading || assets === undefined) {
    return <p className="text-default-secondary"><Trans>Loading assets…</Trans></p>;
  }
  const ofChange = (change: AssetMappingChange) => assets.filter((asset) => asset.change === change);
  const deletedSince = deletedSinceCount(mapping, assets.length);
  return (
    <>
      <AssetList title={t`Assets added`} assets={ofChange('added')} />
      <AssetList title={t`Assets removed`} assets={ofChange('removed')} />
      {deletedSince > 0 && (
        <Text variant="content-compact" className="text-default-secondary">
          {plural(deletedSince, { one: '# asset deleted since is no longer listed.', other: '# assets deleted since are no longer listed.' })}
        </Text>
      )}
    </>
  );
};

const EventDetail: FunctionComponent<{ event: ScopeEventRow }> = ({ event }) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2">
        <EventAuthor event={event} />
        <SourceChip source={event.source} />
      </span>
      <Text variant="content-compact" className="text-default-secondary">{formatDateTime(event.createdAt)}</Text>
    </div>
    {event.moves.map((move) => <MoveDetail key={move.label} move={move} />)}
    {event.mapping !== null && <MappingDetail eventId={event.id} mapping={event.mapping} />}
  </div>
);

export const ScopeEvents: FunctionComponent<{ organizationId: string }> = ({ organizationId }) => {
  const [selected, setSelected] = useState<ScopeEventRow | null>(null);
  const { rows, isLoading } = useScopeEventRows(organizationId);

  const columns: Array<ColumnDefWithOptionsHeader<ScopeEventRow, unknown>> = [
    {
      id: 'name',
      cell: ({ row }) => {
        const event = row.original;
        return (
          <div className="flex items-start gap-3 py-3">
            <EventIcon type={event.type} />
            <div className="flex min-w-0 grow flex-col gap-2">
              <div className="flex min-h-7 flex-wrap items-center gap-2">
                <EventAuthor event={event} />
                <p className="font-semibold">{event.title}</p>
                <SourceChip source={event.source} />
              </div>
              <div className="flex flex-wrap gap-2">
                {event.counts.map((count) => <Text as="span" variant="content-compact" key={count} className={pillClassName}>{count}</Text>)}
                {event.moves.map((move) => <MovePill key={move.label} move={move} />)}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      id: 'createdAt',
      cell: ({ row }) => (
        <div className="py-3">
          <Text variant="content-compact" className="flex h-7 items-center justify-end whitespace-nowrap text-default-secondary">
            {formatDateTime(row.original.createdAt)}
          </Text>
        </div>
      ),
    },
  ];

  if (isLoading) {
    return <p className="text-default-secondary"><Trans>Loading history…</Trans></p>;
  }

  if (rows.length === 0) {
    return <p className="text-default-secondary"><Trans>No history yet. Changes will appear here after the first save.</Trans></p>;
  }

  return (
    <>
      <div className="[&_td]:align-top!">
        <AuditLogTable
          data={rows}
          columns={columns}
          title={<Trans>Events</Trans>}
          onClickRow={(row) => setSelected(row.original)}
        />
      </div>
      {selected && (
        <DisplayDrawer
          open
          onClose={() => setSelected(null)}
          overline={t`Event`}
          title={selected.title}
        >
          <EventDetail event={selected} />
        </DisplayDrawer>
      )}
    </>
  );
};
