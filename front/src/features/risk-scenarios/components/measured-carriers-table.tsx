import { Chip, Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { AssetName } from '../../../components/shared/asset-name';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDate } from '../../../utils';
import { coveragePercent } from '../measured-controls-utils';

type MeasuredCarrier = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredControls'][number]['carriers'][number];
type CarrierRow = MeasuredCarrier & { id: string };

const VerdictChip: FunctionComponent<{ carrier: MeasuredCarrier }> = ({ carrier }) => {
  switch (carrier.verdict) {
    case 'passed': return <Chip severity="low" label={t({ message: 'Passed', context: 'post-quantum TLS check verdict' })} />;
    case 'failed': return <Chip severity="high" label={t({ message: 'Failed', context: 'post-quantum TLS check verdict' })} />;
    case null: return carrier.skipped
      ? <Chip label={t({ message: 'Skipped (counts as untested)', context: 'post-quantum TLS check verdict' })} />
      : <Chip label={t({ message: 'Untested', context: 'post-quantum TLS check verdict' })} />;
  }
};

interface MeasuredCarriersTableProps {
  carriers: ReadonlyArray<MeasuredCarrier>,
  /** The share of an untested asset counted as protected, in [0, 1]. */
  declaredCoverage: number,
}

/** Every asset carrying the scenario's data, with what its latest test says and how the coverage counts it. */
export const MeasuredCarriersTable: FunctionComponent<MeasuredCarriersTableProps> = ({ carriers, declaredCoverage }) => {
  const declared = coveragePercent(declaredCoverage);
  const rows: Array<CarrierRow> = carriers.map((carrier) => ({ ...carrier, id: carrier.supportingAssetId }));
  const columns: Array<ColumnDefWithOptionsHeader<CarrierRow, unknown>> = [
    {
      id: 'asset',
      header: t`Supporting Asset`,
      size: 280,
      cell: ({ row }): ReactElement => {
        const supplierNames = row.original.suppliers.map((supplier) => supplier.name).join(', ');
        return (
          <div className="flex flex-col items-start gap-0.5">
            <AssetName name={row.original.name} derivedName={row.original.derivedName} className="font-medium" />
            {supplierNames !== '' && (
              <Text variant="content-caption" className="text-default-secondary"><Trans>Endpoint of {supplierNames}</Trans></Text>
            )}
          </div>
        );
      },
    },
    {
      id: 'verdict',
      header: t`Verdict`,
      size: 200,
      cell: ({ row }): ReactElement => <VerdictChip carrier={row.original} />,
    },
    {
      id: 'checkedAt',
      header: t`Checked on`,
      size: 140,
      cell: ({ row }): ReactElement => (row.original.checkedAt === null ? <EmptyValue /> : <span>{formatDate(row.original.checkedAt)}</span>),
    },
    {
      id: 'countsAs',
      header: t`Counts as`,
      size: 260,
      cell: ({ row }): ReactElement => {
        switch (row.original.verdict) {
          case 'passed': return <span><Trans>Protected, by its OpenAEV test</Trans></span>;
          case 'failed': return <span><Trans>Not protected, by its OpenAEV test</Trans></span>;
          case null: return <span><Trans>{declared}% protected, the declared coverage</Trans></span>;
        }
      },
    },
  ];
  return (
    <div className="flex flex-col gap-2">
      <Text as="h3" variant="title-xs"><Trans>Assets carrying the data</Trans></Text>
      <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioMeasuredCarriers" enableSorting={false} hideToolbar />
    </div>
  );
};
