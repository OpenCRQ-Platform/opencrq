import { Button, Chip, Icon, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FindingDefinitionKind, ObservationSeverityLevel } from '@app/module/client';
import { isTestFindingKind } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { HistoryLine, JournalValueText } from '../observation-history-utils';
import { CutText, DisplayDrawer, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate, formatDateTime, formatNumber, sourceLinkOf } from '../../../utils';
import { ReportingSourceIcon, reportingSourceName } from '../../integrations/components/source-stack';
import { historyLinesOf, JOURNAL_PAGE_LIMIT } from '../observation-history-utils';
import { observationMetadataParts, observationSourceSlug, standardText } from '../observations-utils';
import {
  observationResultLabel,
  observationResultSeverity,
  observationSourceName,
  observationStatusLabel,
  techniqueRoleLabel,
  testedFunctionLabel,
} from './observation-labels';

type EvidenceObservations = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['listEvidenceObservations']>;
export type DrawnObservation = EvidenceObservations['observations'][number];
type AttackCell = NonNullable<EvidenceObservations['attackCell']>;

export const severityLevelLabel = (level: ObservationSeverityLevel): string => {
  switch (level) {
    case 'critical': return t({ message: 'Critical', context: 'reported severity' });
    case 'high': return t({ message: 'High', context: 'reported severity' });
    case 'medium': return t({ message: 'Medium', context: 'reported severity' });
    case 'low': return t({ message: 'Low', context: 'reported severity' });
    case 'info': return t({ message: 'Info', context: 'reported severity' });
  }
};

/** The severity as the source graded it, its own wording when it gave no level. */
export const reportedSeverityText = (observation: Pick<DrawnObservation, 'severityLevel' | 'reportedSeverity'>): string | null =>
  (observation.severityLevel === null ? observation.reportedSeverity : severityLevelLabel(observation.severityLevel));

/** The tool behind the source, which the source names, else the source itself. */
export const observationToolName = (observation: Pick<DrawnObservation, 'source' | 'subSource'>): string =>
  (observation.subSource === null ? observationSourceName(observation.source) : reportingSourceName(observation.subSource));

const Tile: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Paper elevation={1} className="flex min-w-0 flex-col gap-1 p-4">
    <Text as="span" variant="content-caption" className="uppercase text-default-secondary">{label}</Text>
    {children}
  </Paper>
);

const Section: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-3">
    <Text as="h3" variant="title-xs">{title}</Text>
    {children}
  </section>
);

/** A row of what the source says: its label, then its value, which wraps rather than being cut. */
const Said: FunctionComponent<{ label: string, value: string | ReadonlyArray<string>, asChips?: boolean }> = ({ label, value, asChips }) => (
  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,3fr)] gap-4 border-b border-elevation-subtle py-2 last:border-b-0">
    <Text as="dt" variant="content-compact" className="text-default-secondary">{label}</Text>
    {asChips === true && typeof value !== 'string'
      ? <dd className="flex min-w-0 flex-wrap items-center gap-2">{value.map((chip) => <Chip key={chip} label={chip} />)}</dd>
      : <Text as="dd" variant="content-compact" className="min-w-0 whitespace-pre-line break-words">{typeof value === 'string' ? value : value.join('\n')}</Text>}
  </div>
);

type SaidRow = { label: string, value: string | ReadonlyArray<string>, asChips?: boolean };

const saidOf = (label: string, value: string | null | ReadonlyArray<string>, asChips = false): Array<SaidRow> =>
  (value === null || value.length === 0 ? [] : [{ label, value, asChips }]);

type CellRow = { id: string, control: string | null, function: string | null, technique: string | null, procedure: string | null };
type CheckRow = DrawnObservation['checks'][number] & { id: string };
type StandardRow = { id: string, name: string, version: string | null, reference: string };
type MetadataRow = { id: string, label: string, text: string, href: string | null };

const textCell = (value: string | null): ReactElement => (value === null ? <EmptyValue /> : <CutText value={value} />);

const cellColumns = (cell: AttackCell): Array<ColumnDefWithOptionsHeader<CellRow, unknown>> => [
  { id: 'control', header: t`Control`, size: 200, cell: ({ row }) => textCell(row.original.control) },
  ...(cell.function === null ? [] : [{ id: 'function', header: t`Function`, size: 140, cell: ({ row }: { row: { original: CellRow } }) => textCell(row.original.function) }]),
  ...(cell.techniqueExternalId === null ? [] : [{ id: 'technique', header: t`Technique`, size: 260, cell: ({ row }: { row: { original: CellRow } }) => textCell(row.original.technique) }]),
  ...(cell.procedureName === null ? [] : [{ id: 'procedure', header: t`Procedure`, size: 260, cell: ({ row }: { row: { original: CellRow } }) => textCell(row.original.procedure) }]),
];

const checkColumns = (): Array<ColumnDefWithOptionsHeader<CheckRow, unknown>> => [
  { id: 'control', header: t`Control`, size: 420, cell: ({ row }) => <CutText value={`${row.original.controlExternalId} ${row.original.controlName}`} /> },
  { id: 'reach', header: t`Reach`, size: 120, cell: ({ row }) => (row.original.reach === null ? <EmptyValue /> : <span className="tabular-nums">{formatNumber(row.original.reach)}</span>) },
];

const standardColumns = (): Array<ColumnDefWithOptionsHeader<StandardRow, unknown>> => [
  { id: 'name', header: t`Standard`, size: 200, cell: ({ row }) => <CutText value={row.original.name} /> },
  { id: 'version', header: t`Version`, size: 140, cell: ({ row }) => textCell(row.original.version) },
  { id: 'reference', header: t`Reference`, size: 200, cell: ({ row }) => <CutText value={row.original.reference} /> },
];

const metadataColumns = (): Array<ColumnDefWithOptionsHeader<MetadataRow, unknown>> => [
  { id: 'label', header: t`Label`, size: 240, cell: ({ row }) => <CutText value={row.original.label} /> },
  {
    id: 'value',
    header: t`Value`,
    size: 420,
    cell: ({ row }) => (row.original.href === null
      ? <CutText value={row.original.text} />
      : <a href={row.original.href} target="_blank" rel="noopener noreferrer" className="truncate text-filigran-brand-primary hover:underline">{row.original.text}</a>),
  },
];

const valueText = (value: JournalValueText): string | null => {
  switch (value.kind) {
    case 'none': return null;
    case 'text': return value.text;
    case 'yes': return t`Yes`;
    case 'no': return t`No`;
    case 'status': return observationStatusLabel(value.status);
    case 'result': return observationResultLabel(value.result);
    case 'severity': return severityLevelLabel(value.level);
    case 'technique': return `${value.techniqueExternalId} (${techniqueRoleLabel(value.role)})`;
  }
};

const changeLabel = (line: HistoryLine): string => {
  switch (line.change) {
    case 'first_received': return t({ message: 'First received', context: 'observation history' });
    case 'taken_over': return t({ message: 'Taken over', context: 'observation history' });
    case 'status': return t`Status`;
    case 'result': return t`Result`;
    case 'evidence': return t`Evidence`;
    case 'sub_source': return t`Sub-source`;
    case 'reads_version': return t`Reads installed versions`;
    case 'installed_version': return t`Installed version`;
    case 'fixed_version': return t`Fixed version`;
    case 'fix_available': return t`Fix available`;
    case 'reported_description': return t`Description`;
    case 'reported_severity': return t`Reported severity`;
    case 'severity_level': return t`Severity level`;
    case 'cvss_score': return t`CVSS score`;
    case 'remediation': return t`Remediation`;
    case 'tags': return t`Tags`;
    case 'reported_cwe_ids': return t`CWE`;
    case 'campaign_name': return t`Campaign`;
    case 'software': return t`Software`;
    case 'effects': return t`Controls`;
    case 'techniques': return t`Techniques`;
    case 'metadata': return t`Metadata`;
    case 'standards': return t`Standards`;
  }
};

const historyColumns = (): Array<ColumnDefWithOptionsHeader<HistoryLine, unknown>> => [
  { id: 'when', header: t`When`, size: 170, cell: ({ row }) => <span className="tabular-nums">{formatDateTime(row.original.observedAt)}</span> },
  { id: 'change', header: t`Change`, size: 170, cell: ({ row }) => <CutText value={changeLabel(row.original)} /> },
  { id: 'before', header: t`Before`, size: 200, cell: ({ row }) => textCell(valueText(row.original.before)) },
  { id: 'after', header: t`After`, size: 200, cell: ({ row }) => textCell(valueText(row.original.after)) },
  { id: 'by', header: t`By`, size: 180, cell: ({ row }) => textCell(row.original.by) },
];

const ObservationHistory: FunctionComponent<{ observationId: string }> = ({ observationId }) => {
  const trpc = useTRPC();
  const { data, isLoading } = useQuery(trpc.supportingAssets.listObservationJournal.queryOptions({ observationId, newestFirst: true, limit: JOURNAL_PAGE_LIMIT }));
  const lines = data === null || data === undefined ? [] : historyLinesOf(data.items, data.total);
  const total = data?.total ?? 0;
  const shown = data?.items.length ?? 0;
  return (
    <Section title={t`History`}>
      <DataPageLayout data={lines} columns={historyColumns()} isLoading={isLoading} storageKey="observation-history" enableSorting={false} hideToolbar fixedColumnWidths />
      {total > shown && (
        <Text variant="content-compact" className="text-default-secondary">{t`The ${shown} most recent changes of ${total}.`}</Text>
      )}
    </Section>
  );
};

interface ObservationDrawerProps {
  observation: DrawnObservation,
  findingKind: FindingDefinitionKind,
  attackCell: EvidenceObservations['attackCell'],
  findingTitle: string,
  onClose: () => void,
}

/** Everything an observation's source said and what changed it, each value only when the observation holds it. */
export const ObservationDrawer: FunctionComponent<ObservationDrawerProps> = ({ observation, findingKind, attackCell, findingTitle, onClose }) => {
  const test = isTestFindingKind(findingKind);
  const tool = observationToolName(observation);
  const link = sourceLinkOf(observation.link);
  const severity = reportedSeverityText(observation);
  const cvss = observation.cvssScore === null ? '' : formatNumber(observation.cvssScore);
  const cvssText = t`CVSS ${cvss}`;
  const parts = observationMetadataParts(observation.metadata, { yes: t`Yes`, no: t`No`, formatDate });
  const slug = observationSourceSlug(observation.source);
  const lastAt = test ? observation.evaluatedAt ?? observation.observedAt : observation.lastReceivedAt;
  const software = observation.software.map(({ vendor, name, version }) => [vendor, name, version].filter((part) => part !== null).join(' '));
  const techniques = observation.techniques.map(({ techniqueExternalId, role }) => `${techniqueExternalId} (${techniqueRoleLabel(role)})`);
  const said: Array<SaidRow> = [
    ...saidOf(t`Description`, observation.description),
    ...saidOf(t`Evidence`, observation.evidence),
    ...saidOf(t`CWE`, observation.cweIds, true),
    ...saidOf(t`Software`, software),
    ...saidOf(t`Installed version`, observation.installedVersion),
    ...saidOf(t`Fixed version`, observation.fixedVersion),
    ...saidOf(t`Fix available`, observation.fixAvailable === null ? null : (observation.fixAvailable ? t`Yes` : t`No`)),
    ...saidOf(t`Remediation`, observation.remediation),
    ...saidOf(t`Techniques`, techniques.length === 0 ? null : techniques.join(', ')),
    ...saidOf(t`Tags`, observation.tags, true),
  ];
  const cellRow: CellRow | null = attackCell === null ? null : {
    id: 'cell',
    control: attackCell.controlExternalId === null ? null : `${attackCell.controlExternalId} ${attackCell.controlName ?? ''}`.trim(),
    function: attackCell.function === null ? null : testedFunctionLabel(attackCell.function),
    technique: attackCell.techniqueExternalId === null ? null : `${attackCell.techniqueExternalId} ${attackCell.techniqueName ?? ''}`.trim(),
    procedure: attackCell.procedureName,
  };

  return (
    <DisplayDrawer
      open
      onClose={onClose}
      size="lg"
      overline={t`Observation`}
      title={observationSourceName(observation.source)}
      badge={<Chip label={observationStatusLabel(observation.status)} />}
      actions={link === null ? undefined : (
        <Button asChild priority="secondary" size="sm">
          <a href={link} target="_blank" rel="noopener noreferrer">
            {t`Open in ${tool}`}
            <Icon name="external-link" size={16} />
          </a>
        </Button>
      )}
    >
      <TooltipHintProvider>
        <div className="flex flex-col gap-6">
          <div className="flex min-w-0 items-center gap-2">
            {slug !== null && <ReportingSourceIcon source={observation.subSource ?? slug} size={20} />}
            <Text as="span" variant="content-compact" className="min-w-0 truncate text-default-secondary" title={`${tool} · ${findingTitle}`}>{`${tool} · ${findingTitle}`}</Text>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {observation.result !== null && (
              <Tile label={t`Result`}>
                <span><Chip severity={observationResultSeverity(observation.result)} label={observationResultLabel(observation.result)} /></span>
              </Tile>
            )}
            {severity !== null && (
              <Tile label={t`Reported severity`}>
                <Text as="span" variant="content-base-medium">{severity}</Text>
                {observation.cvssScore !== null && (
                  <Text as="span" variant="content-caption" className="text-default-secondary">{cvssText}</Text>
                )}
              </Tile>
            )}
            {observation.campaign !== null && (
              <Tile label={t`Campaign`}><Text as="span" variant="content-base-medium" className="break-words">{observation.campaign}</Text></Tile>
            )}
            <Tile label={t`First received`}><Text as="span" variant="content-base-medium">{formatDate(observation.firstReceivedAt)}</Text></Tile>
            <Tile label={test ? t`Last test` : t`Last received`}><Text as="span" variant="content-base-medium">{formatDate(lastAt)}</Text></Tile>
          </div>

          {cellRow !== null && attackCell !== null && (
            <Section title={t`What was tested`}>
              <DataPageLayout data={[cellRow]} columns={cellColumns(attackCell)} storageKey="observation-attack-cell" enableSorting={false} hideToolbar fixedColumnWidths />
            </Section>
          )}

          {said.length > 0 && (
            <Section title={t`What the source says`}>
              <dl className="flex flex-col">
                {said.map((row) => <Said key={row.label} {...row} />)}
              </dl>
            </Section>
          )}

          {observation.checks.length > 0 && (
            <Section title={t`Controls it checks`}>
              <DataPageLayout
                data={observation.checks.map((check) => ({ ...check, id: check.controlId }))}
                columns={checkColumns()}
                storageKey="observation-checks"
                enableSorting={false}
                hideToolbar
                fixedColumnWidths
              />
            </Section>
          )}

          {observation.standards.length > 0 && (
            <Section title={t`Standards`}>
              <DataPageLayout
                data={observation.standards.map((standard) => ({ id: standardText(standard), name: standard.name, version: standard.version, reference: standard.id }))}
                columns={standardColumns()}
                storageKey="observation-standards"
                enableSorting={false}
                hideToolbar
                fixedColumnWidths
              />
            </Section>
          )}

          {parts.length > 0 && (
            <Section title={t`Metadata`}>
              <DataPageLayout
                data={parts.map((part, index) => ({ ...part, id: `${part.label}:${index}` }))}
                columns={metadataColumns()}
                storageKey="observation-metadata"
                enableSorting={false}
                hideToolbar
                fixedColumnWidths
              />
            </Section>
          )}

          <ObservationHistory observationId={observation.id} />
        </div>
      </TooltipHintProvider>
    </DisplayDrawer>
  );
};
