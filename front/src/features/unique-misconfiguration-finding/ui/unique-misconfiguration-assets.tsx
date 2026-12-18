import { Chip } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { UniqueMisconfigurationAsset } from '../unique-misconfiguration-finding-utils';
import type { MisconfigurationAssetStateFilter, MisconfigurationOperatorFilter } from '../unique-misconfiguration-finding-list-search';
import type { CheckRef } from '../../finding-detail/check-ref';
import type { FlawKind } from '../../finding-detail/dismissal-vocabulary';
import { SectionCard } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { usePersistedPageSize } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDate, getAssetCategoryLabel } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { daysSince } from '../../../utils/date-utils';
import { applicableStateLabel, dismissedStateFilterLabel } from '../../finding-detail/dismissal-vocabulary';
import { checkRefInput } from '../../finding-detail/check-ref';
import { checkRefFlawKind } from '../../finding-detail/misconfiguration-vocabulary';
import { EvidenceStateChip } from '../../finding-detail/ui/finding-chips';
import { controlFilterIds } from '../../supporting-assets/supporting-asset-findings-list-search';
import { MISCONFIGURATION_ASSET_STATE_FILTERS, MISCONFIGURATION_OPERATOR_FILTERS } from '../unique-misconfiguration-finding-list-search';

const TABLE_ID = 'unique-misconfiguration-finding.assets';
const PAGE_LIMIT = 50;

type AssetRow = UniqueMisconfigurationAsset & { id: string };

const assetOrigin = ({ undetermined, passed }: { undetermined: boolean, passed: boolean }): 'undetermined' | 'not_exposed' | null => {
  if (undetermined) {
    return 'undetermined';
  }
  return passed ? 'not_exposed' : null;
};

const columns = (flawKind: FlawKind): Array<ColumnDefWithOptionsHeader<AssetRow, unknown>> => [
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
    id: 'operatedBy',
    accessorFn: (row) => row.thirdParty?.name ?? null,
    header: t`Operated by`,
    size: 200,
    cell: ({ row }): ReactElement => (row.original.thirdParty === null
      ? <span>{t`You`}</span>
      : <Chip label={row.original.thirdParty.name} />),
  },
  {
    id: 'currentState',
    accessorFn: (row) => row.currentState,
    header: t`State`,
    size: 150,
    // A passed or undetermined asset reads as its test left it; a finding set aside by a person reads as set aside.
    cell: ({ row }): ReactElement => <EvidenceStateChip state={row.original.currentState} kind={flawKind} origin={assetOrigin(row.original)} dismissalType={null} />,
  },
  {
    id: 'duration',
    accessorFn: (row) => daysSince(row.stateChangedAt ?? row.createdAt),
    header: t`Duration`,
    size: 110,
    cell: ({ row }): ReactElement => {
      const days = daysSince(row.original.stateChangedAt ?? row.original.createdAt);
      return days === null ? <EmptyValue /> : <span className="whitespace-nowrap">{plural(days, { one: '# day', other: '# days' })}</span>;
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

/** Undefined for every state, which the pill shows as its bare label. */
const stateLabel = (state: MisconfigurationAssetStateFilter, flawKind: FlawKind): string | undefined => {
  switch (state) {
    case 'applicable': return applicableStateLabel(flawKind);
    case 'dismissed': return dismissedStateFilterLabel(flawKind);
    case 'undetermined': return t({ message: 'Undetermined, to check', context: 'misconfiguration asset state' });
    case 'passed': return t({ message: 'Passed', context: 'misconfiguration asset state' });
    case 'all': return undefined;
  }
};

interface UniqueMisconfigurationAssetsProps {
  checkRef: CheckRef,
  organizationId: string | null,
  state: MisconfigurationAssetStateFilter,
  operatedBy: MisconfigurationOperatorFilter,
  /** Controls' catalogue ids, comma-separated, whose protected families alone are listed. */
  protectedBy: string | undefined,
  onFiltersChange: (filters: { state?: MisconfigurationAssetStateFilter, operatedBy?: MisconfigurationOperatorFilter, protectedBy?: undefined }) => void,
}

/** Each asset the check covers, in the state of its worst port; a row opens that port's finding. */
export const UniqueMisconfigurationAssets: FunctionComponent<UniqueMisconfigurationAssetsProps> = ({
  checkRef, organizationId, state, operatedBy, protectedBy, onFiltersChange,
}) => {
  const flawKind = checkRefFlawKind(checkRef);
  const protectingControls = protectedBy === undefined ? null : controlFilterIds(protectedBy);
  const protectingLabel = protectingControls?.join(', ') ?? '';
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { pageSize } = usePersistedPageSize(TABLE_ID, PAGE_LIMIT);
  const [page, setPage] = useState(1);

  const { data, isLoading, isPlaceholderData, isFetching } = useQuery(trpc.findingScore.listUniqueMisconfigurationAssets.queryOptions(
    {
      ...checkRefInput(checkRef),
      organizationId,
      page,
      limit: pageSize,
      state: state === 'all' ? null : state,
      operatedBy,
      protectedBy: protectingControls,
    },
    { placeholderData: keepPreviousData },
  ));
  const rows: Array<AssetRow> = (data?.items ?? []).map((item) => ({ ...item, id: item.evidenceId }));

  return (
    <SectionCard title={t`Tested assets`}>
      <DataPageLayout
        data={rows}
        total={data?.total ?? 0}
        columns={columns(flawKind)}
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
            <FilterPill label={t`State`} valueLabel={stateLabel(state, flawKind)}>
              {MISCONFIGURATION_ASSET_STATE_FILTERS.map((option) => (
                <FilterPillItem
                  key={option}
                  selected={state === option}
                  onSelect={() => {
                    onFiltersChange({ state: option });
                    setPage(1);
                  }}
                >
                  {stateLabel(option, flawKind) ?? t`All states`}
                </FilterPillItem>
              ))}
            </FilterPill>
            <FilterPill label={t`Operated by`} valueLabel={operatedBy === 'all' ? undefined : operatorLabel(operatedBy)}>
              {MISCONFIGURATION_OPERATOR_FILTERS.map((operator) => (
                <FilterPillItem
                  key={operator}
                  selected={operatedBy === operator}
                  onSelect={() => {
                    onFiltersChange({ operatedBy: operator });
                    setPage(1);
                  }}
                >
                  {operatorLabel(operator)}
                </FilterPillItem>
              ))}
            </FilterPill>
            {protectingControls !== null && (
              <Chip
                label={t`Assets ${protectingLabel} protects`}
                deleteLabel={t`Clear the control filter`}
                onDelete={() => {
                  onFiltersChange({ protectedBy: undefined });
                  setPage(1);
                }}
              />
            )}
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
