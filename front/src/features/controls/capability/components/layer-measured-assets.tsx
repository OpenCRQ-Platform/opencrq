import { Chip, Text } from '@filigran/design-system';
import type { ControlAssetVerdict } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import { AssetName } from '../../../../components/shared/asset-name';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { SegmentedCounts } from '../../../../components/ui/segmented-counts';
import { useTRPC } from '../../../../lib';
import { assetNameText, EMPTY_VALUE, formatDate } from '../../../../utils';
import { SourceStack } from '../../../integrations/components/source-stack';
import { VERDICT_SEVERITY, verdictLabel } from './control-assets';

const PAGE_SIZE = 10;

type ResultFilter = 'all' | 'failed' | 'passed' | 'untested';

const RESULT_FILTERS: ReadonlyArray<ResultFilter> = ['all', 'failed', 'passed', 'untested'];

const isResultFilter = (key: string): key is ResultFilter => RESULT_FILTERS.some((filter) => filter === key);

/** An expired result counts as not tested, as the measurement does. */
const filterOf = (verdict: ControlAssetVerdict): Exclude<ResultFilter, 'all'> => (verdict === 'expired' ? 'untested' : verdict);

const filterLabel = (filter: ResultFilter): string => {
  switch (filter) {
    case 'all': return t({ message: 'All', context: 'control asset result filter' });
    case 'failed': return t({ message: 'Failed', context: 'control asset result' });
    case 'passed': return t({ message: 'Passed', context: 'control asset result' });
    case 'untested': return t({ message: 'Not tested', context: 'control asset result filter' });
  }
};

/**
 * The assets inside the measure's scope, those a finding measures the layer on, so the table agrees with
 * the figures above it; kept in the server's order, the failed assets first.
 */
export const LayerMeasuredAssets: FunctionComponent<{ layerId: string, layerExternalId: string }> = ({ layerId, layerExternalId }) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const [filter, setFilter] = useState<ResultFilter>('all');
  const { data, isLoading, isError } = useQuery(trpc.crqIndicators.getControlAssets.queryOptions({ capabilityId: layerId, organizationId }));

  if (isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The assets of this layer could not be read. Reload the page to try again.</Trans>
      </Text>
    );
  }

  const assets = (data?.assets ?? []).filter((asset) => asset.result !== 'untested');
  type Row = (typeof assets)[number] & { id: string };
  const rows: Array<Row> = assets
    .filter((asset) => filter === 'all' || filterOf(asset.result) === filter)
    .map((asset) => ({ ...asset, id: asset.supportingAssetId }));
  const countOf = (key: ResultFilter): number => (key === 'all' ? assets.length : assets.filter((asset) => filterOf(asset.result) === key).length);

  const columns: Array<ColumnDefWithOptionsHeader<Row, unknown>> = [
    {
      id: 'asset',
      accessorFn: (row) => assetNameText(row, t`Unnamed asset`),
      header: t`Asset`,
      size: 260,
      cell: ({ row }): ReactElement => (
        <Link
          to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId: row.original.supportingAssetId })}
          className="block min-w-0 truncate text-filigran-brand-primary underline-offset-4 hover:underline"
        >
          <AssetName name={row.original.name} derivedName={row.original.derivedName} titleOnName />
        </Link>
      ),
    },
    {
      id: 'result',
      accessorKey: 'result',
      header: t({ message: 'Result', context: 'control asset column' }),
      size: 120,
      cell: ({ row }): ReactElement => <Chip severity={VERDICT_SEVERITY[row.original.result]} label={verdictLabel(row.original.result)} />,
    },
    {
      id: 'defects',
      accessorKey: 'applicableFindingCount',
      header: t`Defects`,
      size: 100,
      cell: ({ row }): ReactElement => {
        const count = row.original.applicableFindingCount;
        if (row.original.result === 'expired' || count === 0) {
          return <span className="tabular-nums text-default-secondary">{row.original.result === 'expired' ? EMPTY_VALUE : 0}</span>;
        }
        const name = assetNameText(row.original, t`Unnamed asset`);
        return (
          <Link
            to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/findings"
            params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId: row.original.supportingAssetId })}
            search={{ control: layerExternalId, state: 'applicable' }}
            className="tabular-nums text-filigran-brand-primary underline-offset-4 hover:underline"
            aria-label={t`The failing findings of ${name} on ${layerExternalId}`}
          >
            {count}
          </Link>
        );
      },
    },
    {
      id: 'lastSeenAt',
      accessorFn: (row) => row.lastSeenAt ?? undefined,
      header: t`Last seen`,
      size: 120,
      cell: ({ row }): ReactElement => <span>{row.original.lastSeenAt === null ? EMPTY_VALUE : formatDate(row.original.lastSeenAt)}</span>,
    },
    {
      id: 'sources',
      header: t`Sources`,
      size: 90,
      cell: ({ row }): ReactElement => (row.original.sources.length === 0
        ? <span className="text-default-secondary">{EMPTY_VALUE}</span>
        : <SourceStack sources={row.original.sources} />),
    },
  ];

  return (
    <DataPageLayout
      data={rows}
      columns={columns}
      storageKey="layer-measured-assets"
      isLoading={isLoading}
      enableSorting={false}
      fixedColumnWidths
      initialPageSize={PAGE_SIZE}
      search={{ placeholder: t`Search assets...`, texts: (row) => [row.name, row.derivedName] }}
      leftHeaderContent={(
        <SegmentedCounts
          segments={RESULT_FILTERS.map((key) => ({ key, label: filterLabel(key), count: countOf(key) }))}
          value={filter}
          onChange={(key) => {
            if (isResultFilter(key)) {
              setFilter(key);
            }
          }}
          ariaLabel={t`Filter by result`}
        />
      )}
      callerFilters={{ active: filter !== 'all', onClearAll: () => setFilter('all') }}
      emptyState={(
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No asset carries a finding that measures this layer.</Trans>
        </Text>
      )}
    />
  );
};
