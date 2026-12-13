import { FINDINGS_SEARCH_MAX_LENGTH } from '@app/module/client';
import { Chip, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlRef } from '../types/capability';
import type { ControlFindingRow } from '../utils/control-finding-rows';
import { DebouncedSearchField, TooltipHint, TooltipHintProvider } from '../../../../components/shared';
import { AssetName } from '../../../../components/shared/asset-name';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { usePersistedPageSize, usePersistedSorting, useUrlListFilters } from '../../../../hooks';
import { useTRPC } from '../../../../lib';
import { formatDate, formatFindingListStates } from '../../../../utils';
import { EvidenceStateChip } from '../../../finding-detail';
import { FindingListStateFilter, toFindingSort } from '../../../findings-home';
import { findingTypeLabel } from '../../../findings-home/ui/finding-type-filter';
import { SourceStack } from '../../../integrations/components/source-stack';
import { controlFindingsListSearchSchema } from '../control-findings-list-search';
import { useControlFindingsQueryInput } from '../hooks/use-control-findings-query-input';
import { controlFindingFlawKind, controlFindingName, controlFindingType, controlMembersOf, toControlFindingRow } from '../utils/control-finding-rows';
import { cellLinkClassName, CountsAgainstCell, CountsAgainstFilter, stopRowClick } from './control-finding-cells';

const TABLE_ID = 'control-findings';
const PAGE_LIMIT = 50;
const DEFAULT_SORTING = [{ id: 'lastEvaluatedAt', desc: true }];

/** Every finding a measurement rule counts against the control or one of its layers, one row per finding on an asset. */
export const ControlAllFindings: FunctionComponent<{ capability: ControlRef & { layers: ReadonlyArray<ControlRef> } }> = ({ capability }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { filters, setFilters } = useUrlListFilters(controlFindingsListSearchSchema);
  const input = useControlFindingsQueryInput(capability);
  const { pageSize } = usePersistedPageSize(TABLE_ID, PAGE_LIMIT);
  const { sorting } = usePersistedSorting(TABLE_ID, DEFAULT_SORTING);
  const [page, setPage] = useState(1);
  const [activeSort] = sorting;
  const members = controlMembersOf(capability);

  const { data, isLoading, isPlaceholderData, isFetching, isError } = useQuery(trpc.findingScore.listControlFindings.queryOptions(
    { ...input, page, limit: pageSize, ...toFindingSort(activeSort ?? DEFAULT_SORTING[0]) },
    { placeholderData: keepPreviousData },
  ));

  if (isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The findings of this control could not be read. Reload the page to try again.</Trans>
      </Text>
    );
  }

  const rows: Array<ControlFindingRow> = (data?.items ?? []).map(toControlFindingRow);

  const columns: Array<ColumnDefWithOptionsHeader<ControlFindingRow, unknown>> = [
    {
      id: 'currentState',
      header: t`State`,
      size: 150,
      cell: ({ row }): ReactElement => (
        <EvidenceStateChip
          state={row.original.currentState}
          kind={controlFindingFlawKind(row.original)}
          origin={row.original.stateOrigin}
          dismissalType={row.original.dismissalType}
        />
      ),
    },
    {
      id: 'assetName',
      header: t`Asset`,
      size: 220,
      cell: ({ row }): ReactElement => (
        <Link
          from="/$tenantId/{-$organizationId}/controls/$controlId"
          to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
          params={{ supportingAssetId: row.original.supportingAssetId }}
          className={cellLinkClassName}
          onClick={stopRowClick}
        >
          <AssetName name={row.original.assetName} derivedName={row.original.assetDerivedName} titleOnName />
        </Link>
      ),
    },
    {
      id: 'name',
      header: t`Finding`,
      size: 280,
      cell: ({ row }): ReactElement => {
        const name = controlFindingName(row.original);
        return name === null
          ? <EmptyValue />
          : (
            <Link
              from="/$tenantId/{-$organizationId}/controls/$controlId"
              to="/$tenantId/{-$organizationId}/findings/$evidenceId"
              params={{ evidenceId: row.original.evidenceId }}
              className={cellLinkClassName}
              title={name}
              onClick={stopRowClick}
            >
              {name}
            </Link>
          );
      },
    },
    {
      id: 'kind',
      header: t`Type`,
      size: 190,
      cell: ({ row }): ReactElement => <Chip label={findingTypeLabel(controlFindingType(row.original))} />,
    },
    {
      id: 'countsAgainst',
      header: t`Counts against`,
      size: 220,
      enableSorting: false,
      cell: ({ row }): ReactElement => <CountsAgainstCell ids={row.original.countsAgainst} members={members} controlId={capability.id} />,
    },
    {
      id: 'connectorSource',
      header: t`Source`,
      size: 90,
      enableSorting: false,
      cell: ({ row }): ReactElement => <SourceStack sources={row.original.sources} />,
    },
    {
      id: 'lastEvaluatedAt',
      header: t`Last seen`,
      size: 190,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-2">
          {row.original.lastEvaluatedAt === null
            ? <EmptyValue />
            : <span className="text-default-secondary">{formatDate(row.original.lastEvaluatedAt)}</span>}
          {row.original.tooOldToCount && (
            <TooltipHint hint={t`Last seen before the validity of a test result: it does not count for the control.`}>
              <span><Chip label={t({ message: 'Too old', context: 'a finding last seen before the validity of a test result' })} /></span>
            </TooltipHint>
          )}
        </span>
      ),
    },
    {
      id: 'ageDays',
      header: t`Age`,
      size: 100,
      cell: ({ row }): ReactElement => {
        const days = row.original.ageDays;
        return days === null
          ? <EmptyValue />
          : <span className="text-default-secondary">{plural(days, { one: '# day', other: '# days' })}</span>;
      },
    },
  ];

  return (
    <TooltipHintProvider>
      <DataPageLayout
        data={rows}
        total={data?.total ?? 0}
        columns={columns}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        isFetching={isFetching}
        storageKey={TABLE_ID}
        initialPageSize={PAGE_LIMIT}
        initialSorting={DEFAULT_SORTING}
        pageIndex={page - 1}
        serverSorted
        fixedColumnWidths
        onServerPageChange={(pagination) => setPage(pagination.pageIndex + 1)}
        callerFilters={{
          active: filters.search !== '' || input.countsAgainst !== null,
          onClearAll: () => {
            setFilters({ search: '', countsAgainst: undefined });
            setPage(1);
          },
        }}
        emptyState={(
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>No finding a measurement rule counts against this control stands in this state.</Trans>
          </Text>
        )}
        leftHeaderContent={(
          <div className="flex flex-wrap items-center gap-3">
            <DebouncedSearchField
              placeholder={t`Search findings...`}
              value={filters.search}
              onCommit={(committed) => {
                setFilters({ search: committed });
                setPage(1);
              }}
              clearLabel={t`Clear search`}
              maxLength={FINDINGS_SEARCH_MAX_LENGTH}
              className="w-64"
            />
            <FindingListStateFilter
              value={input.states}
              counts={data?.stateCounts}
              onChange={(checked) => {
                setFilters({ state: formatFindingListStates(checked) });
                setPage(1);
              }}
            />
            <CountsAgainstFilter
              value={input.countsAgainst ?? undefined}
              members={members}
              onChange={(countsAgainst) => {
                setFilters({ countsAgainst });
                setPage(1);
              }}
            />
          </div>
        )}
        onClickRow={(row) => {
          void navigate({
            from: '/$tenantId/{-$organizationId}/controls/$controlId',
            to: '/$tenantId/{-$organizationId}/findings/$evidenceId',
            params: { evidenceId: row.original.evidenceId },
          });
        }}
      />
    </TooltipHintProvider>
  );
};
