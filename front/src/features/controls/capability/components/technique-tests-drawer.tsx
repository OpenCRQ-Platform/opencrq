import { Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import type { CapabilityFunction } from '@app/module/client';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlTechniqueTestReading } from '../types/validation';
import { CutText, DisplayDrawer, DrawerLoading, TooltipHintProvider } from '../../../../components/shared';
import { AssetName } from '../../../../components/shared/asset-name';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { useTRPC } from '../../../../lib';
import { formatDate, formatNumber } from '../../../../utils';
import { assetNameText } from '../../../../utils/asset-name-utils';
import { FindingListStateChip } from '../../../finding-detail/ui/finding-chips';
import { SourceStack } from '../../../integrations/components/source-stack';
import { testsHeldLabel } from '../ui/function-test-text';
import { heldOfTestsText } from '../ui/test-result-text';
import { EngineEfficacyBody } from './engine-efficacy-explanation';

const Tile: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Paper elevation={1} className="flex min-w-0 flex-col gap-2 p-4">
    <Text as="span" variant="content-caption" className="uppercase text-default-secondary">{label}</Text>
    <Text as="span" variant="title-md" className="tabular-nums">{children}</Text>
  </Paper>
);

const Section: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-3">
    <Text as="h3" variant="title-xs">{title}</Text>
    {children}
  </section>
);

export interface DrawerTechnique {
  id: string,
  externalId: string,
  name: string,
}

type TechniqueTests = NonNullable<ReturnType<typeof useTechniqueTests>['data']>;
type ProcedureRow = TechniqueTests['procedures'][number] & { id: string };
type FindingRow = TechniqueTests['findings'][number] & { id: string };

const useTechniqueTests = (capabilityId: string, capabilityFunction: CapabilityFunction, techniqueId: string) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  return useQuery(trpc.controlValidation.getControlTechniqueTests.queryOptions({
    capabilityId,
    function: capabilityFunction,
    techniqueId,
    organizationId,
  }));
};

const ProcedureName: FunctionComponent<{ name: string | null }> = ({ name }) =>
  (name === null ? <EmptyValue /> : <CutText value={name}><span>{name}</span></CutText>);

const procedureColumns = (capabilityFunction: CapabilityFunction): Array<ColumnDefWithOptionsHeader<ProcedureRow, unknown>> => [
  {
    id: 'procedure',
    accessorFn: (row) => row.procedureName ?? '',
    header: t`Procedure`,
    size: 300,
    cell: ({ row }): ReactElement => <ProcedureName name={row.original.procedureName} />,
  },
  {
    id: 'source',
    accessorFn: (row) => row.sources.join(','),
    enableSorting: false,
    header: t`Source`,
    size: 100,
    cell: ({ row }): ReactElement => <SourceStack sources={row.original.sources} />,
  },
  {
    id: 'tests',
    accessorFn: (row) => row.tests,
    header: testsHeldLabel(capabilityFunction),
    size: 150,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{heldOfTestsText(row.original)}</span>,
  },
  {
    id: 'assetsTested',
    accessorFn: (row) => row.assetsTested,
    header: t`Assets tested`,
    size: 130,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{formatNumber(row.original.assetsTested)}</span>,
  },
];

const findingColumns = (capabilityFunction: CapabilityFunction): Array<ColumnDefWithOptionsHeader<FindingRow, unknown>> => [
  {
    id: 'asset',
    accessorFn: (row) => assetNameText({ name: row.assetName, derivedName: row.assetDerivedName }, t`Unnamed asset`),
    header: t`Asset`,
    size: 200,
    cell: ({ row }): ReactElement => <AssetName name={row.original.assetName} derivedName={row.original.assetDerivedName} className="truncate font-medium" />,
  },
  {
    id: 'procedure',
    accessorFn: (row) => row.procedureName ?? '',
    header: t`Procedure`,
    size: 240,
    cell: ({ row }): ReactElement => <ProcedureName name={row.original.procedureName} />,
  },
  {
    id: 'tests',
    accessorFn: (row) => row.tests,
    header: testsHeldLabel(capabilityFunction),
    size: 140,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{heldOfTestsText(row.original)}</span>,
  },
  {
    id: 'finding',
    accessorFn: (row) => row.listState,
    header: t`Finding`,
    size: 130,
    cell: ({ row }): ReactElement => <FindingListStateChip state={row.original.listState} type="attack_simulation" dismissalType={null} />,
  },
  {
    id: 'lastTestAt',
    accessorFn: (row) => row.lastTestAt,
    header: t`Last test`,
    size: 130,
    cell: ({ row }): ReactElement => <span>{formatDate(row.original.lastTestAt)}</span>,
  },
];

const latestOf = (dates: ReadonlyArray<string | Date>): string | Date | null => dates.reduce<string | Date | null>(
  (latest, date) => (latest === null || new Date(date) > new Date(latest) ? date : latest),
  null,
);

const TechniqueTestTiles: FunctionComponent<{
  capabilityFunction: CapabilityFunction,
  tests: TechniqueTests,
  /** The hosts of the scope, which the stored result counts the tested ones against. */
  scopeHosts: number | undefined,
}> = ({ capabilityFunction, tests, scopeHosts }) => {
  const { assetsTested } = tests;
  const lastTestAt = latestOf(tests.procedures.map((procedure) => procedure.lastTestAt));
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile label={testsHeldLabel(capabilityFunction)}>{tests.tests === 0 ? t`No test` : heldOfTestsText(tests)}</Tile>
      <Tile label={t`Assets tested`}>{scopeHosts === undefined ? formatNumber(assetsTested) : t`${assetsTested} of ${scopeHosts}`}</Tile>
      <Tile label={t`Procedures`}>{formatNumber(tests.procedures.length)}</Tile>
      <Tile label={t`Last test`}>{lastTestAt === null ? <EmptyValue /> : formatDate(lastTestAt)}</Tile>
    </div>
  );
};

const FirstFindingsNote: FunctionComponent<{ shown: number, total: number }> = ({ shown, total }) => (
  <Text variant="content-compact" className="text-default-secondary">
    <Trans>The {shown} findings where a test got through first, of {total}.</Trans>
  </Text>
);

interface TechniqueTestsDrawerProps {
  capabilityId: string,
  /** The control's catalogue id, which the drawer and the calculation name it by. */
  controlExternalId: string,
  capabilityFunction: CapabilityFunction,
  technique: DrawerTechnique,
  /** The technique's stored result, which the engine efficacy is computed from; absent where none is shown. */
  reading: ControlTechniqueTestReading | undefined,
  /** The calculation's way on: the evidence behind the result, or declaring the technique. */
  footerAction?: ReactNode,
  onClose: () => void,
}

/**
 * One technique of a control's function, down to the procedure: its tests counted together, per
 * procedure, then per asset, each row leading to the finding of that cell on that asset, and the
 * engine efficacy's calculation.
 */
export const TechniqueTestsDrawer: FunctionComponent<TechniqueTestsDrawerProps> = ({
  capabilityId,
  controlExternalId,
  capabilityFunction,
  technique,
  reading,
  footerAction,
  onClose,
}) => {
  const navigate = useNavigate();
  const { data, isLoading, isError } = useTechniqueTests(capabilityId, capabilityFunction, technique.id);
  const functionName = capabilityFunction === 'prevent' ? t`Prevention` : t`Detection`;

  const unreadable = (
    <Text variant="content-compact" role="alert" className="text-default-secondary">
      <Trans>The tests of this technique could not be read. Close the drawer and open it again to try again.</Trans>
    </Text>
  );
  const body = data === undefined
    ? (isError ? unreadable : null)
    : (
      <div className="flex flex-col gap-6">
        <Link
          to="/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', techniqueExternalId: technique.externalId })}
          className="self-start text-filigran-brand-primary underline-offset-4 hover:underline"
        >
          <Text as="span" variant="content-compact"><Trans>Open the technique</Trans></Text>
        </Link>
        <TechniqueTestTiles capabilityFunction={capabilityFunction} tests={data} scopeHosts={reading?.tested?.scopeHosts} />

        <Section title={t`Procedures`}>
          <DataPageLayout
            data={data.procedures.map((procedure) => ({ ...procedure, id: procedure.definitionId }))}
            columns={procedureColumns(capabilityFunction)}
            storageKey="capability-technique-procedures"
            hideToolbar
            emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>No open test of this control reached this technique.</Trans></Text>}
          />
        </Section>

        <Section title={t`By asset`}>
          <DataPageLayout
            data={data.findings.map((finding) => ({ ...finding, id: finding.findingId }))}
            columns={findingColumns(capabilityFunction)}
            storageKey="capability-technique-findings"
            hideToolbar
            onClickRow={(row) => void navigate({
              to: '/$tenantId/{-$organizationId}/findings/$evidenceId',
              params: (prev) => ({ ...prev, tenantId: prev.tenantId ?? '', evidenceId: row.original.findingId }),
            })}
            emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>No asset was tested on this technique.</Trans></Text>}
          />
          {data.findingCount > data.findings.length && <FirstFindingsNote shown={data.findings.length} total={data.findingCount} />}
        </Section>

        {reading !== undefined && (
          <Section title={t`Engine efficacy`}>
            <EngineEfficacyBody reading={reading} control={controlExternalId} techniqueExternalId={technique.externalId} />
            {footerAction !== undefined && <div className="flex flex-wrap justify-end gap-2">{footerAction}</div>}
          </Section>
        )}
      </div>
    );

  return (
    <DisplayDrawer
      open
      onClose={onClose}
      size="lg"
      title={technique.name}
      overline={t`${controlExternalId} · ${functionName}`}
      badge={<Text as="span" variant="content-compact" className="font-mono text-default-secondary">{technique.externalId}</Text>}
    >
      <TooltipHintProvider>
        {isLoading ? <DrawerLoading /> : body}
      </TooltipHintProvider>
    </DisplayDrawer>
  );
};
