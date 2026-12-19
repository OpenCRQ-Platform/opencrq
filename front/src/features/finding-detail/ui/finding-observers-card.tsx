import { Chip, Icon } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { isTestFindingKind } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { EvidenceObservations, Observation } from './observation-cells';
import { TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDate, sourceLinkOf } from '../../../utils';
import { ReportingSourceLabel } from '../../integrations/components/source-stack';
import { LastSeenCell } from '../../findings-home/ui/last-seen-cell';
import { isClosedObservation, observationMetadataLine, observationMetadataParts } from '../observations-utils';
import { observersOf } from '../three-blocks-utils';
import { DossierCard } from './dossier-card';
import { Muted, ObservationSourceMark, valueCell } from './observation-cells';
import { ObservationDrawer, reportedSeverityText } from './observation-drawer';
import { observationResultLabel, observationResultSeverity, observationStatusLabel } from './observation-labels';

type Line = Observation & {
  says: string,
  metadataLine: string | null,
  link: string | null,
};

type Kind = 'defect' | 'attack' | 'check';

/** What a source says of a defect it reports, in its own words: how severe, what fixes it, what it saw. */
const saysOf = (observation: Observation, person: string | null): string => {
  const severity = reportedSeverityText(observation);
  const fixedIn = observation.fixedVersion;
  const parts = [
    severity,
    fixedIn === null ? null : t`fixed in ${fixedIn}`,
    observation.source === 'manual' ? observation.description : null,
    observation.evidence,
    observationMetadataLine(observationMetadataParts(observation.metadata, { yes: t`Yes`, no: t`No`, formatDate })),
  ].filter((part): part is string => part !== null && part !== '');
  if (parts.length > 0) {
    return parts.join(' · ');
  }
  return observation.source === 'manual' ? (person ?? t`Added by hand`) : t`Reported`;
};

const kindOf = (findingKind: EvidenceObservations['findingKind'] | undefined): Kind => {
  if (findingKind === undefined) {
    return 'defect';
  }
  if (findingKind === 'compliance_check') {
    return 'check';
  }
  return isTestFindingKind(findingKind) ? 'attack' : 'defect';
};

interface ObserversColumnsParams {
  kind: Kind,
  person: string | null,
  onOpen: (observationId: string) => void,
}

const observersColumns = ({ kind, person, onOpen }: ObserversColumnsParams): Array<ColumnDefWithOptionsHeader<Line & { id: string }, unknown>> => {
  const closed = (line: Line): boolean => isClosedObservation(line.status);
  const test = kind !== 'defect';
  const source: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'source',
    header: t`Source`,
    size: 200,
    cell: ({ row }) => (
      <Muted closed={closed(row.original)}>
        <span className="flex min-w-0 items-center gap-2">
          <ObservationSourceMark source={row.original.source} person={person} />
          {row.original.source !== 'manual' && row.original.subSource !== null && <ReportingSourceLabel source={row.original.subSource} />}
        </span>
      </Muted>
    ),
  };
  const says: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'says',
    header: t`What it says`,
    size: 320,
    cell: ({ row }) => valueCell(row.original.says, closed(row.original)),
  };
  const campaign: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'campaign',
    header: t`Campaign`,
    size: 220,
    cell: ({ row }) => valueCell(row.original.campaign, closed(row.original)),
  };
  const metadata: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'metadata',
    header: t`Metadata`,
    size: 160,
    cell: ({ row }) => valueCell(row.original.metadataLine, closed(row.original)),
  };
  const result: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'result',
    header: t`Result`,
    size: 120,
    cell: ({ row }) => (
      <Muted closed={closed(row.original)}>
        {row.original.result === null
          ? <EmptyValue />
          : <Chip severity={observationResultSeverity(row.original.result)} label={observationResultLabel(row.original.result)} />}
      </Muted>
    ),
  };
  const status: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'status',
    header: t`Status`,
    size: 120,
    cell: ({ row }) => <Muted closed={closed(row.original)}><span>{observationStatusLabel(row.original.status)}</span></Muted>,
  };
  const date: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = test
    ? {
      id: 'lastSeen',
      header: t`Last test`,
      size: 190,
      cell: ({ row }) => (
        <Muted closed={closed(row.original)}>
          <LastSeenCell lastEvaluatedAt={row.original.staleTest === null ? row.original.evaluatedAt ?? row.original.observedAt : row.original.evaluatedAt} staleTest={row.original.staleTest} />
        </Muted>
      ),
    }
    : {
      id: 'lastSeen',
      header: t`Last received`,
      size: 150,
      cell: ({ row }) => <Muted closed={closed(row.original)}><span>{formatDate(row.original.lastReceivedAt)}</span></Muted>,
    };
  const link: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'link',
    header: () => <span className="sr-only">{t`Open in its source`}</span>,
    optionsHeader: () => t`Open in its source`,
    size: 56,
    cell: ({ row }) => (row.original.link === null ? null : (
      <a
        href={row.original.link}
        target="_blank"
        rel="noreferrer"
        title={t`Open in its source`}
        aria-label={t`Open in its source`}
        className="flex text-filigran-brand-primary"
        onClick={(event) => event.stopPropagation()}
      >
        <Icon name="external-link" size={16} />
      </a>
    )),
  };
  const details: ColumnDefWithOptionsHeader<Line & { id: string }, unknown> = {
    id: 'details',
    header: () => <span className="sr-only">{t`Details`}</span>,
    optionsHeader: () => t`Details`,
    size: 90,
    cell: ({ row }) => (
      <button
        type="button"
        className="text-filigran-brand-primary underline-offset-4 hover:underline"
        onClick={(event) => {
          event.stopPropagation();
          onOpen(row.original.id);
        }}
      >
        {t`Details`}
      </button>
    ),
  };
  switch (kind) {
    case 'defect': return [source, says, status, date, link, details];
    case 'attack': return [source, campaign, result, status, date, link, details];
    case 'check': return [source, campaign, metadata, result, status, date, link, details];
  }
};

interface FindingObserversCardProps {
  tenantId: string,
  evidenceId: string,
  data: EvidenceObservations | undefined,
  /** The person who entered the finding by hand, who names that line. */
  handEntryPerson: string | null,
  /** The observation whose drawer is open, as the address names it. */
  openObservationId: string | undefined,
  onOpenObservation: (observationId: string | undefined) => void,
  findingTitle: string,
}

export const FindingObserversCard: FunctionComponent<FindingObserversCardProps> = ({
  tenantId,
  evidenceId,
  data,
  handEntryPerson,
  openObservationId,
  onOpenObservation,
  findingTitle,
}) => {
  const kind = kindOf(data?.findingKind);
  const { shown, hiddenCount, hiddenClosedCount } = observersOf(data?.observations ?? []);
  const lines: Array<Line & { id: string }> = shown.map((observation) => ({
    ...observation,
    says: saysOf(observation, handEntryPerson),
    metadataLine: observationMetadataLine(observationMetadataParts(observation.metadata, { yes: t`Yes`, no: t`No`, formatDate })),
    link: sourceLinkOf(observation.link),
  }));
  const opened = data?.observations.find((observation) => observation.id === openObservationId);
  const others = hiddenClosedCount === 0
    ? plural(hiddenCount, { one: 'See the # other observation', other: 'See the # other observations' })
    : plural(hiddenCount, { one: `See the # other observation, ${hiddenClosedCount} closed`, other: `See the # other observations, ${hiddenClosedCount} closed` });
  return (
    <DossierCard label={t`Who observed it`}>
      <TooltipHintProvider>
        <DataPageLayout
          data={lines}
          columns={observersColumns({ kind, person: handEntryPerson, onOpen: onOpenObservation })}
          storageKey={`finding-observers-${kind}`}
          isLoading={data === undefined}
          enableSorting={false}
          hideToolbar
          hidePagination
          onClickRow={(row) => onOpenObservation(row.original.id)}
        />
      </TooltipHintProvider>
      {hiddenCount > 0 && (
        <Link
          to="/$tenantId/{-$organizationId}/findings/$evidenceId/observations"
          params={(previous) => ({ ...previous, tenantId, evidenceId })}
          className="text-filigran-brand-primary underline-offset-4 hover:underline"
        >
          {others}
        </Link>
      )}
      {data !== undefined && opened !== undefined && (
        <ObservationDrawer
          observation={opened}
          findingKind={data.findingKind}
          attackCell={data.attackCell}
          findingTitle={findingTitle}
          onClose={() => onOpenObservation(undefined)}
        />
      )}
    </DossierCard>
  );
};
