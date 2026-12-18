import { Chip, Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ObservationResult, ObservationSource, ObservationStatus, TechniqueRole } from '@app/module/client';
import { isTestFindingKind } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { Fragment } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ObservationChip, ObservationMetadataPart } from '../observations-utils';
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

type EvidenceObservations = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['listEvidenceObservations']>;
type Observation = EvidenceObservations['observations'][number];
type ObservationRow = Observation & {
  parts: Array<ObservationMetadataPart>,
  metadataLine: string | null,
  tagsText: string | null,
  techniquesText: string | null,
  standardsText: string | null,
  link: string | null,
};

const statusLabel = (status: ObservationStatus): string => {
  switch (status) {
    case 'open': return t({ message: 'Open', context: 'observation status' });
    case 'fixed': return t({ message: 'Fixed', context: 'observation status' });
    case 'withdrawn': return t({ message: 'Withdrawn', context: 'observation status' });
    case 'not_reported': return t({ message: 'Not reported', context: 'observation status' });
    case 'retired': return t({ message: 'Retired', context: 'observation status' });
  }
};

const techniqueRoleLabel = (role: TechniqueRole): string => {
  switch (role) {
    case 'exploitation': return t({ message: 'exploitation', context: 'technique role' });
    case 'primary_impact': return t({ message: 'primary impact', context: 'technique role' });
    case 'secondary_impact': return t({ message: 'secondary impact', context: 'technique role' });
  }
};

const listText = (values: ReadonlyArray<string>): string | null => (values.length === 0 ? null : values.join(', '));

const resultLabel = (result: ObservationResult): string => {
  switch (result) {
    case 'fail': return t({ message: 'Failed', context: 'observation result' });
    case 'warning': return t({ message: 'Undetermined', context: 'observation result' });
    case 'pass': return t({ message: 'Passed', context: 'observation result' });
  }
};

const resultSeverity = (result: ObservationResult): 'critical' | 'medium' | 'low' => {
  switch (result) {
    case 'fail': return 'critical';
    case 'warning': return 'medium';
    case 'pass': return 'low';
  }
};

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

const MetadataCell: FunctionComponent<{ parts: ReadonlyArray<ObservationMetadataPart>, line: string | null }> = ({ parts, line }) => {
  if (line === null) {
    return <EmptyValue />;
  }
  return (
    <span className="min-w-0 truncate" title={line}>
      {parts.map(({ label, text, href }, index) => (
        <Fragment key={`${label}:${index}`}>
          {index > 0 && ', '}
          {`${label}: `}
          {href === null ? text : (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-filigran-brand-primary hover:underline" onClick={(event) => event.stopPropagation()}>{text}</a>
          )}
        </Fragment>
      ))}
    </span>
  );
};

const observationColumns = (): Array<ColumnDefWithOptionsHeader<ObservationRow, unknown>> => [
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
    id: 'metadata',
    accessorFn: (row) => row.metadataLine ?? undefined,
    sortUndefined: 'last',
    header: t`Metadata`,
    size: 260,
    cell: ({ row }) => <Muted closed={isClosedObservation(row.original.status)}><MetadataCell parts={row.original.parts} line={row.original.metadataLine} /></Muted>,
  },
  {
    id: 'scope',
    accessorFn: (row) => row.scope ?? undefined,
    sortUndefined: 'last',
    header: t`Scope`,
    size: 220,
    cell: ({ row }) => valueCell(row.original.scope, isClosedObservation(row.original.status)),
  },
  {
    id: 'campaign',
    accessorFn: (row) => row.campaign ?? undefined,
    sortUndefined: 'last',
    header: t`Campaign`,
    size: 200,
    cell: ({ row }) => valueCell(row.original.campaign, isClosedObservation(row.original.status)),
  },
  {
    id: 'tags',
    accessorFn: (row) => row.tagsText ?? undefined,
    sortUndefined: 'last',
    header: t`Tags`,
    size: 180,
    cell: ({ row }) => valueCell(row.original.tagsText, isClosedObservation(row.original.status)),
  },
  {
    id: 'techniques',
    accessorFn: (row) => row.techniquesText ?? undefined,
    sortUndefined: 'last',
    header: t`Techniques`,
    size: 240,
    cell: ({ row }) => valueCell(row.original.techniquesText, isClosedObservation(row.original.status)),
  },
  {
    id: 'standards',
    accessorFn: (row) => row.standardsText ?? undefined,
    sortUndefined: 'last',
    header: t`Standards`,
    size: 220,
    cell: ({ row }) => valueCell(row.original.standardsText, isClosedObservation(row.original.status)),
  },
  {
    id: 'result',
    accessorFn: (row) => observationResultRank(row.result),
    header: t`Result`,
    size: 100,
    cell: ({ row }) => (
      <Muted closed={isClosedObservation(row.original.status)}>
        {row.original.result === null
          ? <EmptyValue />
          : <Chip severity={resultSeverity(row.original.result)} label={resultLabel(row.original.result)} />}
      </Muted>
    ),
  },
  {
    id: 'status',
    accessorFn: (row) => observationStatusRank(row.status),
    header: t`Status`,
    size: 130,
    cell: ({ row }) => <Muted closed={isClosedObservation(row.original.status)}><span>{statusLabel(row.original.status)}</span></Muted>,
  },
  {
    id: 'lastSeen',
    accessorFn: (row) => new Date(row.observedAt).getTime(),
    header: t`Last seen`,
    size: 200,
    cell: ({ row }) => (
      <Muted closed={isClosedObservation(row.original.status)}>
        {/* A stale reading says when the source last tested it, or that it never did. */}
        <LastSeenCell lastEvaluatedAt={row.original.staleTest === null ? row.original.observedAt : row.original.evaluatedAt} staleTest={row.original.staleTest} />
      </Muted>
    ),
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
}

/** One row per observation, one datum per cell, whatever the finding's type. */
export const FindingObservationsTable: FunctionComponent<FindingObservationsTableProps> = ({ data, isLoading, chip, onChipChange }) => {
  const expectation = isTestFindingKind(data?.findingKind);
  const rows: Array<ObservationRow> = (data?.observations ?? []).map((observation) => {
    const parts = observationMetadataParts(observation.metadata, { yes: t`Yes`, no: t`No`, formatDate });
    return {
      ...observation,
      parts,
      metadataLine: observationMetadataLine(parts),
      tagsText: listText(observation.tags),
      techniquesText: listText(observation.techniques.map(({ techniqueExternalId, role }) => `${techniqueExternalId} (${techniqueRoleLabel(role)})`)),
      standardsText: listText(observation.standards.map(standardText)),
      link: sourceLinkOf(observation.link),
    };
  }).sort(byObservationReading);
  const chips = observationChipsOf(expectation);
  // A link naming a chip this finding's type has not opens the whole list.
  const activeChip = chips.includes(chip) ? chip : 'all';
  const shown = rows.filter((row) => matchesObservationChip(row, activeChip));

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
          columns={observationColumns()}
          storageKey="finding-observations"
          isLoading={isLoading}
          initialPageSize={10}
          fixedColumnWidths
          search={{ placeholder: t`Search observations...`, texts: (row) => [row.metadataLine, row.scope, row.campaign, row.tagsText, row.techniquesText, row.standardsText] }}
        />
      </div>
    </TooltipHintProvider>
  );
};
