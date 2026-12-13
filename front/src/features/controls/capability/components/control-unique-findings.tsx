import { FINDINGS_SEARCH_MAX_LENGTH } from '@app/module/client';
import { Chip, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlRef } from '../types/capability';
import type { ControlUniqueFindingRow } from '../utils/control-finding-rows';
import { DebouncedSearchField } from '../../../../components/shared';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { useUrlListFilters } from '../../../../hooks';
import { useTRPC } from '../../../../lib';
import { formatFindingListStates } from '../../../../utils';
import { formatNumber } from '../../../../utils/format-number';
import { FindingListStateFilter } from '../../../findings-home';
import { findingTypeLabel } from '../../../findings-home/ui/finding-type-filter';
import { SourceStack } from '../../../integrations/components/source-stack';
import { controlFindingsListSearchSchema } from '../control-findings-list-search';
import { useControlFindingsQueryInput } from '../hooks/use-control-findings-query-input';
import { checkFindingType } from '../../../finding-detail/misconfiguration-vocabulary';
import { controlMembersOf, controlUniqueFindingName, toControlUniqueFindingRow } from '../utils/control-finding-rows';
import { cellLinkClassName, CountsAgainstCell, CountsAgainstFilter, stopRowClick } from './control-finding-cells';

const TABLE_ID = 'control-unique-findings';

/** An asset count opening the unique finding's assets in one state on the families the control protects, nothing to open at zero. */
const AssetCountLink: FunctionComponent<{ row: ControlUniqueFindingRow, count: number, state: 'applicable' | 'passed', protectedBy: string, label: string }> = ({ row, count, state, protectedBy, label }) => (count === 0
  ? <span className="tabular-nums text-default-secondary">0</span>
  : (
    <Link
      from="/$tenantId/{-$organizationId}/controls/$controlId"
      to="/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/assets"
      params={{ findingType: checkFindingType(row.check, row.kind), check: row.check, kind: row.kind }}
      search={{ detail: row.detail ?? undefined, state, protectedBy }}
      className={`${cellLinkClassName} tabular-nums`}
      aria-label={label}
      onClick={stopRowClick}
    >
      {formatNumber(count)}
    </Link>
  ));

/** The control's findings grouped by check, kind and wording, whatever the port. */
export const ControlUniqueFindings: FunctionComponent<{ capability: ControlRef & { layers: ReadonlyArray<ControlRef> } }> = ({ capability }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { filters, setFilters } = useUrlListFilters(controlFindingsListSearchSchema);
  const input = useControlFindingsQueryInput(capability);
  const members = controlMembersOf(capability);
  const { data, isLoading, isError } = useQuery(trpc.findingScore.listControlUniqueFindings.queryOptions(input, { placeholderData: keepPreviousData }));

  if (isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The findings of this control could not be read. Reload the page to try again.</Trans>
      </Text>
    );
  }

  const rows = (data ?? []).map(toControlUniqueFindingRow);
  const protectedByOf = (row: ControlUniqueFindingRow) => members.filter((member) => row.countsAgainst.includes(member.id)).map((member) => member.externalId).join(',');

  const columns: Array<ColumnDefWithOptionsHeader<ControlUniqueFindingRow, unknown>> = [
    {
      id: 'name',
      accessorFn: (row) => controlUniqueFindingName(row),
      header: t`Finding`,
      size: 260,
      cell: ({ row }): ReactElement => {
        const name = controlUniqueFindingName(row.original);
        return (
          <Link
            from="/$tenantId/{-$organizationId}/controls/$controlId"
            to="/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview"
            params={{ findingType: checkFindingType(row.original.check, row.original.kind), check: row.original.check, kind: row.original.kind }}
            search={{ detail: row.original.detail ?? undefined }}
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
      enableSorting: false,
      cell: ({ row }): ReactElement => <Chip label={findingTypeLabel(row.original.type)} />,
    },
    {
      id: 'countsAgainst',
      header: t`Counts against`,
      size: 280,
      enableSorting: false,
      cell: ({ row }): ReactElement => <CountsAgainstCell ids={row.original.countsAgainst} members={members} controlId={capability.id} />,
    },
    {
      id: 'affectedAssetCount',
      accessorKey: 'affectedAssetCount',
      header: t`Affected assets`,
      size: 130,
      cell: ({ row }): ReactElement => {
        const name = controlUniqueFindingName(row.original);
        return <AssetCountLink row={row.original} count={row.original.affectedAssetCount} state="applicable" protectedBy={protectedByOf(row.original)} label={t`The assets ${name} applies to`} />;
      },
    },
    {
      id: 'passedAssetCount',
      accessorKey: 'passedAssetCount',
      header: t`Passed on`,
      size: 110,
      cell: ({ row }): ReactElement => {
        const name = controlUniqueFindingName(row.original);
        return <AssetCountLink row={row.original} count={row.original.passedAssetCount} state="passed" protectedBy={protectedByOf(row.original)} label={t`The assets ${name} passed on`} />;
      },
    },
    {
      id: 'sources',
      header: t`Sources`,
      size: 90,
      enableSorting: false,
      cell: ({ row }): ReactElement => <SourceStack sources={row.original.sources} />,
    },
    {
      id: 'ageDays',
      accessorFn: (row) => row.ageDays ?? undefined,
      sortUndefined: 'last',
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
    <DataPageLayout
      data={rows}
      columns={columns}
      isLoading={isLoading}
      storageKey={TABLE_ID}
      initialSorting={[{ id: 'affectedAssetCount', desc: true }]}
      fixedColumnWidths
      callerFilters={{
        active: filters.search !== '' || input.countsAgainst !== null,
        onClearAll: () => setFilters({ search: '', countsAgainst: undefined }),
      }}
      emptyState={(
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No finding a measurement rule counts against this control stands in this state.</Trans>
        </Text>
      )}
      leftHeaderContent={(
        <div className="flex flex-wrap items-center gap-3">
          <DebouncedSearchField
            placeholder={t`Search unique findings...`}
            value={filters.search}
            onCommit={(committed) => setFilters({ search: committed })}
            clearLabel={t`Clear search`}
            maxLength={FINDINGS_SEARCH_MAX_LENGTH}
            className="w-64"
          />
          <FindingListStateFilter
            value={input.states}
            counts={undefined}
            onChange={(checked) => setFilters({ state: formatFindingListStates(checked) })}
          />
          <CountsAgainstFilter value={input.countsAgainst ?? undefined} members={members} onChange={(countsAgainst) => setFilters({ countsAgainst })} />
        </div>
      )}
      onClickRow={(row) => {
        void navigate({
          from: '/$tenantId/{-$organizationId}/controls/$controlId',
          to: '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview',
          params: { findingType: checkFindingType(row.original.check, row.original.kind), check: row.original.check, kind: row.original.kind },
          search: { detail: row.original.detail ?? undefined },
        });
      }}
    />
  );
};
