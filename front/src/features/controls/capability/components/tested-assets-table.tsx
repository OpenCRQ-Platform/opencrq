import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { CapabilityFunction } from '@app/module/client';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { TestedAssetsQuery } from '../hooks/use-tested-assets';
import { DashboardGroup } from '../../../../components/shared';
import { AssetName } from '../../../../components/shared/asset-name';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { formatDate, formatNumber } from '../../../../utils';
import { assetNameText } from '../../../../utils/asset-name-utils';
import { TESTED_ASSETS_DEFAULT_SORTING, TESTED_ASSETS_PAGE_LIMIT, TESTED_ASSETS_TABLE_ID } from '../hooks/use-tested-assets';
import { testsHeldLabel, testsMissedLabel } from '../ui/function-test-text';
import { heldOfTestsText } from '../ui/test-result-text';

type TestedAssetRow = NonNullable<TestedAssetsQuery['data']>['items'][number];

const columns = (capabilityFunction: CapabilityFunction): Array<ColumnDefWithOptionsHeader<TestedAssetRow, unknown>> => [
  {
    id: 'asset',
    accessorFn: (row) => assetNameText(row, t`Unnamed asset`),
    header: t`Asset`,
    size: 300,
    cell: ({ row }): ReactElement => <AssetName name={row.original.name} derivedName={row.original.derivedName} className="truncate font-medium" />,
  },
  {
    id: 'tests',
    accessorFn: (row) => row.tests,
    header: testsHeldLabel(capabilityFunction),
    size: 160,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{heldOfTestsText(row.original)}</span>,
  },
  {
    id: 'techniques',
    accessorFn: (row) => row.techniques,
    header: t`Techniques tested`,
    size: 160,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{formatNumber(row.original.techniques)}</span>,
  },
  {
    id: 'missed',
    accessorFn: (row) => row.tests - row.heldTests,
    header: testsMissedLabel(capabilityFunction),
    size: 140,
    cell: ({ row }): ReactElement => {
      const missed = row.original.tests - row.original.heldTests;
      return <span className={missed > 0 ? 'font-medium tabular-nums text-feedback-error-primary' : 'tabular-nums'}>{formatNumber(missed)}</span>;
    },
  },
  {
    id: 'lastTestAt',
    accessorFn: (row) => row.lastTestAt,
    header: t`Last test`,
    size: 160,
    cell: ({ row }): ReactElement => <span>{formatDate(row.original.lastTestAt)}</span>,
  },
];

interface TestedAssetsTableProps {
  capabilityFunction: CapabilityFunction,
  query: TestedAssetsQuery,
}

/** The function's tests asset by asset, the detail of the figures counted together above it. */
export const TestedAssetsTable: FunctionComponent<TestedAssetsTableProps> = ({ capabilityFunction, query }) => {
  const navigate = useNavigate();
  return (
    <DashboardGroup icon="server" title={t`Tests by asset`}>
      <DataPageLayout
        data={query.data?.items ?? []}
        total={query.data?.total ?? 0}
        columns={columns(capabilityFunction)}
        storageKey={`${TESTED_ASSETS_TABLE_ID}-${capabilityFunction}`}
        isLoading={query.isLoading}
        isPlaceholderData={query.isPlaceholderData}
        isFetching={query.isFetching}
        initialPageSize={TESTED_ASSETS_PAGE_LIMIT}
        initialSorting={TESTED_ASSETS_DEFAULT_SORTING}
        serverSorted
        pageIndex={query.pageIndex}
        onServerPageChange={(pagination) => query.setPageIndex(pagination.pageIndex)}
        onClickRow={(row) => void navigate({
          to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
          params: (prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId: row.original.id }),
        })}
        emptyState={(
          <Text variant="content-compact" className="text-default-secondary">
            {capabilityFunction === 'prevent'
              ? <Trans>No open test of this control's prevention reached an asset.</Trans>
              : <Trans>No open test of this control's detection reached an asset.</Trans>}
          </Text>
        )}
      />
    </DashboardGroup>
  );
};
