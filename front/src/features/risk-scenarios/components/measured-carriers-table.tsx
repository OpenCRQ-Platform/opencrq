import { Chip, Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { AssetName } from '../../../components/shared/asset-name';
import { CutText, TooltipHintProvider } from '../../../components/shared';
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
    case null: return carrier.stale
      ? <Chip label={t({ message: 'Expired (counts as untested)', context: 'post-quantum TLS check verdict' })} />
      : carrier.skipped
        ? <Chip label={t({ message: 'Skipped (counts as untested)', context: 'post-quantum TLS check verdict' })} />
        : <Chip label={t({ message: 'Untested', context: 'post-quantum TLS check verdict' })} />;
  }
};

interface MeasuredCarriersTableProps {
  carriers: ReadonlyArray<MeasuredCarrier>,
  /** The share of an untested asset counted as protected, in [0, 1]. */
  declaredCoverage: number,
  /** The share of a passed asset its test proves, in [0, 1]. */
  reach: number,
}

/**
 * The column widths of Assets carrying the data. The table is laid out fixed (`DataPageLayout`
 * `fixedColumnWidths`) and the widths add up to the card at a 1080 px screen (796 px), so it never
 * scrolls sideways (Design standards s.3); a cut value is shown whole in a tooltip.
 */
const CARRIER_COLUMN_SIZES = { asset: 206, verdict: 250, checkedAt: 110, countsAs: 230 } as const;

/** Every asset carrying the scenario's data, with what its latest test says and how the coverage counts it. */
export const MeasuredCarriersTable: FunctionComponent<MeasuredCarriersTableProps> = ({ carriers, declaredCoverage, reach }) => {
  const declared = coveragePercent(declaredCoverage);
  const proven = coveragePercent(reach);
  const rows: Array<CarrierRow> = carriers.map((carrier) => ({ ...carrier, id: carrier.supportingAssetId }));
  const columns: Array<ColumnDefWithOptionsHeader<CarrierRow, unknown>> = [
    {
      id: 'asset',
      header: t`Supporting Asset`,
      size: CARRIER_COLUMN_SIZES.asset,
      cell: ({ row }): ReactElement => {
        const thirdPartyNames = row.original.thirdParties.map((thirdParty) => thirdParty.name).join(', ');
        return (
          <div className="flex min-w-0 flex-col items-start gap-0.5">
            <AssetName name={row.original.name} derivedName={row.original.derivedName} className="font-medium" />
            {thirdPartyNames !== '' && (
              <CutText value={t`Endpoint of ${thirdPartyNames}`} className="max-w-full text-xs text-default-secondary" />
            )}
          </div>
        );
      },
    },
    {
      id: 'verdict',
      header: t`Verdict`,
      size: CARRIER_COLUMN_SIZES.verdict,
      cell: ({ row }): ReactElement => <VerdictChip carrier={row.original} />,
    },
    {
      id: 'checkedAt',
      header: t`Checked on`,
      size: CARRIER_COLUMN_SIZES.checkedAt,
      cell: ({ row }): ReactElement => (row.original.checkedAt === null ? <EmptyValue /> : <span>{formatDate(row.original.checkedAt)}</span>),
    },
    {
      id: 'countsAs',
      header: t`Counts as`,
      size: CARRIER_COLUMN_SIZES.countsAs,
      cell: ({ row }): ReactElement => {
        switch (row.original.verdict) {
          case 'passed': return <CutText value={t`${proven}% by its OpenAEV test, the rest at ${declared}%`} />;
          case 'failed': return <CutText value={t`Not protected, by its OpenAEV test`} />;
          case null: return <CutText value={t`${declared}% protected, the declared coverage`} />;
        }
      },
    },
  ];
  return (
    <div className="flex flex-col gap-2">
      <Text as="h3" variant="title-xs"><Trans>Assets carrying the data</Trans></Text>
      <TooltipHintProvider>
        <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioMeasuredCarriers" enableSorting={false} hideToolbar fixedColumnWidths />
      </TooltipHintProvider>
    </div>
  );
};
