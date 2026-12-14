import { Chip, Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { AssetName } from '../../../components/shared/asset-name';
import { CutText, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDate } from '../../../utils';
import { misconfigurationDefectLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { carrierShare, coveragePercent } from '../measured-controls-utils';

type MeasuredCarrier = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredControls'][number]['carriers'][number];
type CarrierRow = MeasuredCarrier & { id: string };

const VerdictChip: FunctionComponent<{ carrier: MeasuredCarrier }> = ({ carrier }) => {
  switch (carrier.verdict) {
    case 'passed': return <Chip severity="low" label={t({ message: 'Passed', context: 'post-quantum TLS check verdict' })} />;
    case 'failed': return <Chip severity="high" label={t({ message: 'Failed', context: 'post-quantum TLS check verdict' })} />;
    case null: return carrier.stale
      ? <Chip label={t({ message: 'Expired (counts as untested)', context: 'post-quantum TLS check verdict' })} />
      : <Chip label={t({ message: 'Untested', context: 'post-quantum TLS check verdict' })} />;
  }
};

const shareReason = (verdict: MeasuredCarrier['verdict'], proven: number, declared: number): string => {
  switch (verdict) {
    case 'passed': return t`${proven}% by its test, the rest at ${declared}%`;
    case 'failed': return t`Not protected, by its test`;
    case null: return t`The declared coverage`;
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
 * `fixedColumnWidths`) and the widths add up to a large drawer's body (912 px), so it never scrolls
 * sideways (Design standards s.3); a cut value is shown whole in a tooltip.
 */
const CARRIER_COLUMN_SIZES = { asset: 200, verdict: 200, checkedAt: 110, finding: 190, countsFor: 200 } as const;

/** Every asset carrying the scenario's data, with what its findings say, the finding that decided it and the share the coverage counts it for. */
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
      id: 'finding',
      header: t`Finding`,
      size: CARRIER_COLUMN_SIZES.finding,
      cell: ({ row }): ReactElement => {
        const { finding } = row.original;
        if (finding === null) {
          return <EmptyValue />;
        }
        const name = finding.kind === null ? finding.name : misconfigurationDefectLabel(finding.kind, finding.port);
        return (
          <Link
            to="/$tenantId/{-$organizationId}/findings/$evidenceId"
            params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', evidenceId: finding.evidenceId })}
            title={name}
            className="block min-w-0 truncate text-filigran-brand-primary hover:underline focus-visible:underline"
          >
            {name}
          </Link>
        );
      },
    },
    {
      id: 'countsFor',
      header: t`Counts for`,
      size: CARRIER_COLUMN_SIZES.countsFor,
      cell: ({ row }): ReactElement => {
        const share = coveragePercent(carrierShare(row.original.verdict, reach, declaredCoverage));
        const why = shareReason(row.original.verdict, proven, declared);
        return (
          <div className="flex min-w-0 flex-col items-start gap-0.5">
            <span className="tabular-nums">{t`${share}%`}</span>
            <CutText value={why} className="max-w-full text-xs text-default-secondary" />
          </div>
        );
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
