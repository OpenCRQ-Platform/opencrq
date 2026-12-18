import { Chip, Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ObservationSource } from '@app/module/client';
import { isTestFindingKind } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ObservationChip } from '../observations-utils';
import { CutText, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { GapIcon } from '../../../components/ui/gap-icon';
import { cn, formatDate, sourceLinkOf } from '../../../utils';
import { LastSeenCell } from '../../findings-home/ui/last-seen-cell';
import { ReportingSourceLabel } from '../../integrations/components/source-stack';
import {
  byObservationReading,
  isClosedObservation,
  matchesObservationChip,
  observationChipCount,
  observationChipsOf,
  observationMetadataLine,
  observationMetadataParts,
  observationResultRank,
  observationSourceSlug,
  observationStatusRank,
  standardText,
} from '../observations-utils';
import { observationResultLabel, observationResultSeverity, observationStatusLabel, techniqueRoleLabel } from './observation-labels';
import { ObservationDrawer, reportedSeverityText } from './observation-drawer';

type EvidenceObservations = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['listEvidenceObservations']>;
type Observation = EvidenceObservations['observations'][number];
type ObservationRow = Observation & {
  metadataLine: string | null,
  tagsText: string | null,
  techniquesText: string | null,
  standardsText: string | null,
  severityText: string | null,
  link: string | null,
};

const listText = (values: ReadonlyArray<string>): string | null => (values.length === 0 ? null : values.join(', '));

const chipLabel = (chip: ObservationChip): string => {
  switch (chip) {
    case 'all': return t({ message: 'All', context: 'observation filter' });
    case 'open': return t({ message: 'Open', context: 'observation filter' });
    case 'closed': return t({ message: 'Closed', context: 'observation filter' });
    case 'fail': return t({ message: 'Failed', context: 'observation filter' });
    case 'warning': return t({ message: 'Undetermined', context: 'observation filter' });
    case 'pass': return t({ message: 'Passed', context: 'observation filter' });
  }
};

/** A closed observation stays listed, greyed: a reader checks what each source closed too. */
const Muted: FunctionComponent<{ closed: boolean, children: ReactNode }> = ({ closed, children }) => (
  <span className={cn('flex min-w-0 items-center', closed && 'opacity-60')}>{children}</span>
);

const ObservationSourceMark: FunctionComponent<{ source: ObservationSource }> = ({ source }) => {
  if (source === 'manual') {
    return (
      <span title={t`Added by hand`} className="flex">
        <GapIcon name="user-round" size={16} className="text-default-secondary" aria-label={t`Added by hand`} />
      </span>
    );
  }
  const slug = observationSourceSlug(source);
  if (slug === null) {
    return (
      <span title={t`Deleted connector`} className="flex">
        <Icon name="circle-alert" size={16} className="text-default-secondary" aria-label={t`Deleted connector`} />
      </span>
    );
  }
  return <ReportingSourceLabel source={slug} />;
};

const valueCell = (value: string | null, closed: boolean): ReactElement => (
  <Muted closed={closed}>{value === null ? <EmptyValue /> : <CutText value={value} />}</Muted>
);

type ObservationColumn = ColumnDefWithOptionsHeader<ObservationRow, unknown> & { id: string };

/** A column shows only when one of its observations fills it: a source, a status and a date every one has. */
const FILLED_BY: Readonly<Record<string, (row: ObservationRow) => boolean>> = {
  subSource: (row) => row.subSource !== null,
  campaign: (row) => row.campaign !== null,
  reportedSeverity: (row) => row.severityText !== null,
  result: (row) => row.result !== null,
  link: (row) => row.link !== null,
};

const observationColumns = (test: boolean): Array<ObservationColumn> => [
  {
    id: 'source',
    accessorKey: 'source',
    header: t`Source`,
    size: 170,
    cell: ({ row }) => <Muted closed={isClosedObservation(row.original.status)}><ObservationSourceMark source={row.original.source} /></Muted>,
  },
  {
    id: 'subSource',
    accessorFn: (row) => row.subSource ?? undefined,
    sortUndefined: 'last',
    header: t`Sub-source`,
    size: 150,
    cell: ({ row }) => (
      <Muted closed={isClosedObservation(row.original.status)}>
        {row.original.subSource === null ? <EmptyValue /> : <ReportingSourceLabel source={row.original.subSource} />}
      </Muted>
    ),
  },
  {
    id: 'campaign',
    accessorFn: (row) => row.campaign ?? undefined,
    sortUndefined: 'last',
    header: t`Campaign`,
    size: 240,
    cell: ({ row }) => valueCell(row.original.campaign, isClosedObservation(row.original.status)),
  },
  {
    id: 'reportedSeverity',
    accessorFn: (row) => row.severityText ?? undefined,
    sortUndefined: 'last',
    header: t`Reported severity`,
    size: 160,
    cell: ({ row }) => valueCell(row.original.severityText, isClosedObservation(row.original.status)),
  },
  {
    id: 'result',
    accessorFn: (row) => observationResultRank(row.result),
    header: t`Result`,
    size: 130,
    cell: ({ row }) => (
      <Muted closed={isClosedObservation(row.original.status)}>
        {row.original.result === null
          ? <EmptyValue />
          : <Chip severity={observationResultSeverity(row.original.result)} label={observationResultLabel(row.original.result)} />}
      </Muted>
    ),
  },
  {
    id: 'status',
    accessorFn: (row) => observationStatusRank(row.status),
    header: t`Status`,
    size: 130,
    cell: ({ row }) => <Muted closed={isClosedObservation(row.original.status)}><span>{observationStatusLabel(row.original.status)}</span></Muted>,
  },
  test
    ? {
      id: 'lastSeen',
      accessorFn: (row) => new Date(row.evaluatedAt ?? row.observedAt).getTime(),
      header: t`Last test`,
      size: 200,
      cell: ({ row }) => (
        <Muted closed={isClosedObservation(row.original.status)}>
          {/* A stale reading says when the source last tested it, or that it never did. */}
          <LastSeenCell lastEvaluatedAt={row.original.staleTest === null ? row.original.evaluatedAt ?? row.original.observedAt : row.original.evaluatedAt} staleTest={row.original.staleTest} />
        </Muted>
      ),
    }
    : {
      id: 'lastSeen',
      accessorFn: (row) => new Date(row.lastReceivedAt).getTime(),
      header: t`Last received`,
      size: 200,
      cell: ({ row }) => <Muted closed={isClosedObservation(row.original.status)}><span>{formatDate(row.original.lastReceivedAt)}</span></Muted>,
    },
  {
    id: 'link',
    header: () => <span className="sr-only">{t`Open in its source`}</span>,
    optionsHeader: () => t`Open in its source`,
    enableSorting: false,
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
  },
];

interface FindingObservationsTableProps {
  data: EvidenceObservations | undefined,
  isLoading: boolean,
  chip: ObservationChip,
  onChipChange: (chip: ObservationChip) => void,
  /** The observation whose drawer is open, as the address names it. */
  openObservationId: string | undefined,
  onOpenObservation: (observationId: string | undefined) => void,
  findingTitle: string,
}

/** One row per observation, one datum per cell, whatever the finding's type. */
export const FindingObservationsTable: FunctionComponent<FindingObservationsTableProps> = ({ data, isLoading, chip, onChipChange, openObservationId, onOpenObservation, findingTitle }) => {
  const attack = isTestFindingKind(data?.findingKind);
  const rows: Array<ObservationRow> = (data?.observations ?? []).map((observation) => {
    const parts = observationMetadataParts(observation.metadata, { yes: t`Yes`, no: t`No`, formatDate });
    return {
      ...observation,
      metadataLine: observationMetadataLine(parts),
      tagsText: listText(observation.tags),
      techniquesText: listText(observation.techniques.map(({ techniqueExternalId, role }) => `${techniqueExternalId} (${techniqueRoleLabel(role)})`)),
      standardsText: listText(observation.standards.map(standardText)),
      severityText: reportedSeverityText(observation),
      link: sourceLinkOf(observation.link),
    };
  }).sort(byObservationReading);
  const chips = observationChipsOf(attack);
  // A link naming a chip this finding's type has not opens the whole list.
  const activeChip = chips.includes(chip) ? chip : 'all';
  const shown = rows.filter((row) => matchesObservationChip(row, activeChip));
  // An address naming an observation the finding does not hold opens the list alone.
  const opened = data?.observations.find((observation) => observation.id === openObservationId);
  const columns = observationColumns(attack).filter((column) => {
    const filled = FILLED_BY[column.id];
    return filled === undefined || rows.some(filled);
  });

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((candidate) => (
            <Chip
              key={candidate}
              label={`${chipLabel(candidate)} ${observationChipCount(rows, candidate)}`}
              severity={activeChip === candidate ? 'info' : 'neutral'}
              aria-pressed={activeChip === candidate}
              onClick={() => onChipChange(candidate)}
            />
          ))}
        </div>
        <DataPageLayout
          data={shown}
          columns={columns}
          storageKey="finding-observations"
          isLoading={isLoading}
          initialPageSize={10}
          fixedColumnWidths
          search={{ placeholder: t`Search observations...`, texts: (row) => [row.campaign, row.severityText, row.metadataLine, row.tagsText, row.techniquesText, row.standardsText] }}
          onClickRow={(row) => onOpenObservation(row.original.id)}
        />
        {data !== undefined && opened !== undefined && (
          <ObservationDrawer
            observation={opened}
            findingKind={data.findingKind}
            attackCell={data.attackCell}
            findingTitle={findingTitle}
            onClose={() => onOpenObservation(undefined)}
          />
        )}
      </div>
    </TooltipHintProvider>
  );
};
