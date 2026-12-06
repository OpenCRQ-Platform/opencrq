import { Chip, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { useNavigate } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FixGainTotal } from '../../finding-detail/misconfiguration-reading-utils';
import type { UniqueMisconfigurationAsset } from '../unique-misconfiguration-finding-utils';
import type { MisconfigurationOperatorFilter } from '../unique-misconfiguration-finding-list-search';
import type { EvidenceStateFilter } from '../../../utils/evidence-state-utils';
import { SectionCard } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/ui/select';
import { usePersistedPageSize } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDate, formatDollarChange, getAssetCategoryLabel, isEvidenceStateFilter } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { daysSince } from '../../../utils/date-utils';
import { dismissedStateFilterLabel } from '../../finding-detail/dismissal-vocabulary';
import { fixGainTotalOf } from '../../finding-detail/misconfiguration-reading-utils';
import { MISCONFIGURATION_FLAW_KIND } from '../../finding-detail/misconfiguration-vocabulary';
import { EvidenceStateChip } from '../../finding-detail/ui/finding-chips';
import { fixGainValue } from '../../finding-detail/ui/misconfiguration-finding-dossier';
import { isMisconfigurationOperatorFilter, MISCONFIGURATION_OPERATOR_FILTERS } from '../unique-misconfiguration-finding-list-search';

const TABLE_ID = 'unique-misconfiguration-finding.assets';
const PAGE_LIMIT = 50;

type AssetRow = UniqueMisconfigurationAsset & { id: string, gain: FixGainTotal | null };

const ShareCell: FunctionComponent<{ row: AssetRow }> = ({ row }) => {
  if (row.gain === null) {
    return <EmptyValue />;
  }
  if (row.gain.state !== 'amount') {
    return <span className="text-default-secondary">{fixGainValue(row.gain)}</span>;
  }
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="font-medium tabular-nums">{formatDollarChange(-row.gain.mean)}</span>
      {row.thirdParties.length > 0 && <Text as="span" variant="content-compact" className="text-default-secondary">{t`to ask`}</Text>}
    </span>
  );
};

const columns = (): Array<ColumnDefWithOptionsHeader<AssetRow, unknown>> => [
  {
    id: 'assetName',
    accessorFn: (row) => assetNameText({ name: row.assetName, derivedName: row.assetDerivedName }, t`Unnamed asset`),
    header: t`Asset`,
    size: 240,
    cell: ({ row }): ReactElement => <AssetName name={row.original.assetName} derivedName={row.original.assetDerivedName} className="truncate font-medium" />,
  },
  {
    id: 'assetCategoryId',
    accessorFn: (row) => row.assetCategoryId,
    header: t`Asset type`,
    size: 150,
    cell: ({ row }): ReactElement => <Chip label={getAssetCategoryLabel(row.original.assetCategoryId)} />,
  },
  {
    id: 'port',
    accessorFn: (row) => row.port,
    header: t`Port`,
    size: 90,
    cell: ({ row }): ReactElement => (row.original.port === null ? <EmptyValue /> : <span className="font-mono">{row.original.port}</span>),
  },
  {
    id: 'operatedBy',
    accessorFn: (row) => row.thirdParties.map((thirdParty) => thirdParty.name).join(', '),
    header: t`Operated by`,
    size: 200,
    cell: ({ row }): ReactElement => (row.original.thirdParties.length === 0
      ? <span>{t`You`}</span>
      : <span className="flex flex-wrap gap-1.5">{row.original.thirdParties.map((thirdParty) => <Chip key={thirdParty.id} label={thirdParty.name} />)}</span>),
  },
  {
    id: 'gain',
    accessorFn: (row) => (row.gain?.state === 'amount' ? row.gain.mean : null),
    header: t`Fix gain (share)`,
    size: 190,
    cell: ({ row }): ReactElement => <ShareCell row={row.original} />,
  },
  {
    id: 'currentState',
    accessorFn: (row) => row.currentState,
    header: t`State`,
    size: 200,
    cell: ({ row }): ReactElement => {
      const days = daysSince(row.original.stateChangedAt ?? row.original.createdAt);
      return (
        <span className="flex items-center gap-2">
          <EvidenceStateChip state={row.original.currentState} kind={MISCONFIGURATION_FLAW_KIND} origin={null} dismissalType={null} />
          {days !== null && <span className="whitespace-nowrap text-default-secondary">{plural(days, { one: '# day', other: '# days' })}</span>}
        </span>
      );
    },
  },
  {
    id: 'evaluatedAt',
    accessorFn: (row) => row.evaluatedAt,
    header: t`Last seen`,
    size: 140,
    cell: ({ row }): ReactElement => (row.original.evaluatedAt === null ? <EmptyValue /> : <span>{formatDate(row.original.evaluatedAt)}</span>),
  },
];

const operatorLabel = (operator: MisconfigurationOperatorFilter): string => {
  switch (operator) {
    case 'all': return t`Operated by anyone`;
    case 'tenant': return t`Operated by you`;
    case 'third-party': return t`Operated by a third party`;
  }
};

interface UniqueMisconfigurationAssetsProps {
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  organizationId: string | null,
  state: EvidenceStateFilter,
  operatedBy: MisconfigurationOperatorFilter,
  onFiltersChange: (filters: { state?: EvidenceStateFilter, operatedBy?: MisconfigurationOperatorFilter }) => void,
}

/** Every finding of the kind, one per asset and port; a row opens that finding. */
export const UniqueMisconfigurationAssets: FunctionComponent<UniqueMisconfigurationAssetsProps> = ({
  check, kind, organizationId, state, operatedBy, onFiltersChange,
}) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { pageSize } = usePersistedPageSize(TABLE_ID, PAGE_LIMIT);
  const [page, setPage] = useState(1);

  const { data, isLoading, isPlaceholderData, isFetching } = useQuery(trpc.findingScore.listUniqueMisconfigurationAssets.queryOptions(
    {
      check,
      kind,
      organizationId,
      page,
      limit: pageSize,
      state: state === 'all' ? null : state,
      operatedBy,
    },
    { placeholderData: keepPreviousData },
  ));
  const assetIds = [...new Set((data?.items ?? []).map((item) => item.supportingAssetId))];
  const { data: gains } = useQuery(trpc.crqIndicators.getFixAssetsGains.queryOptions(
    { supportingAssetIds: assetIds, checkName: check, kind },
    { enabled: assetIds.length > 0, placeholderData: keepPreviousData },
  ));
  const gainByAsset = new Map((gains ?? []).map((entry) => [entry.supportingAssetId, entry.scenarios]));
  const rows: Array<AssetRow> = (data?.items ?? []).map((item) => {
    const scenarios = gainByAsset.get(item.supportingAssetId);
    return { ...item, id: item.evidenceId, gain: scenarios === undefined ? null : fixGainTotalOf(scenarios) };
  });

  return (
    <SectionCard title={t`Affected assets`}>
      <DataPageLayout
        data={rows}
        total={data?.total ?? 0}
        columns={columns()}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        isFetching={isFetching}
        storageKey={TABLE_ID}
        initialPageSize={PAGE_LIMIT}
        pageIndex={page - 1}
        enableSorting={false}
        onServerPageChange={(pagination) => setPage(pagination.pageIndex + 1)}
        emptyState={(
          <div className="flex flex-col items-center gap-2 py-12 text-center text-default-secondary">
            <p><Trans>No finding matches these filters.</Trans></p>
          </div>
        )}
        leftHeaderContent={(
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={state}
              onValueChange={(value) => {
                if (isEvidenceStateFilter(value)) {
                  onFiltersChange({ state: value });
                  setPage(1);
                }
              }}
            >
              <SelectTrigger className="w-64" aria-label={t`Filter by state`}>
                <SelectValue placeholder={t`Filter by state`} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="applicable"><Trans>Applicable</Trans></SelectItem>
                <SelectItem value="dismissed">{dismissedStateFilterLabel('cve')}</SelectItem>
                <SelectItem value="all"><Trans>All states</Trans></SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={operatedBy}
              onValueChange={(value) => {
                if (isMisconfigurationOperatorFilter(value)) {
                  onFiltersChange({ operatedBy: value });
                  setPage(1);
                }
              }}
            >
              <SelectTrigger className="w-64" aria-label={t`Filter by operator`}>
                <SelectValue placeholder={t`Filter by operator`} />
              </SelectTrigger>
              <SelectContent>
                {MISCONFIGURATION_OPERATOR_FILTERS.map((operator) => (
                  <SelectItem key={operator} value={operator}>{operatorLabel(operator)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        onClickRow={(row) => {
          void navigate({
            from: '/$tenantId/{-$organizationId}',
            to: 'findings/$evidenceId',
            params: { evidenceId: row.original.evidenceId },
          });
        }}
      />
    </SectionCard>
  );
};
