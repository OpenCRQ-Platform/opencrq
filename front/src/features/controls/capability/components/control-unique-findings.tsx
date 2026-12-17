import { FINDINGS_SEARCH_MAX_LENGTH } from '@app/module/client';
import { Chip, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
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
import { NoFindingCountsState } from './no-finding-counts-state';

const TABLE_ID = 'control-unique-findings';

/** The unique finding page of a group: a CVE's, a technique's or a misconfiguration's. */
const GroupLink: FunctionComponent<{ row: ControlUniqueFindingRow, page: 'overview' | 'assets', search?: Record<string, string | undefined>, className?: string, label?: string, children: ReactNode }> = ({
  row, page, search, className, label, children,
}) => {
  const common = { from: '/$tenantId/{-$organizationId}/controls/$controlId' as const, className, 'aria-label': label, onClick: stopRowClick };
  if (row.cveId !== null) {
    return (
      <Link {...common} to={page === 'assets' ? '/$tenantId/{-$organizationId}/findings/cve/$cveId/assets' : '/$tenantId/{-$organizationId}/findings/cve/$cveId/overview'} params={{ cveId: row.cveId }}>
        {children}
      </Link>
    );
  }
  if (row.mitreTechniqueExternalId !== null && row.expectationType !== null) {
    return (
      <Link
        {...common}
        to={page === 'assets' ? '/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType/assets' : '/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType/overview'}
        params={{ externalId: row.mitreTechniqueExternalId, expectationType: row.expectationType }}
      >
        {children}
      </Link>
    );
  }
  if (row.check === null || row.kind === null) {
    return <span className={className}>{children}</span>;
  }
  return (
    <Link
      {...common}
      to={page === 'assets' ? '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/assets' : '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview'}
      params={{ findingType: checkFindingType(row.check, row.kind), check: row.check, kind: row.kind }}
      search={page === 'assets' ? search : { detail: row.detail ?? undefined }}
    >
      {children}
    </Link>
  );
};

/** An asset count opening the unique finding's assets in one state, on the families the control protects for a misconfiguration, nothing to open at zero. */
const AssetCountLink: FunctionComponent<{ row: ControlUniqueFindingRow, count: number, state: 'applicable' | 'passed', protectedBy: string, label: string }> = ({ row, count, state, protectedBy, label }) => (count === 0
  ? <span className="tabular-nums text-default-secondary">0</span>
  : (
    <GroupLink
      row={row}
      page="assets"
      search={{ detail: row.detail ?? undefined, state, protectedBy: protectedBy === '' ? undefined : protectedBy }}
      className={`${cellLinkClassName} tabular-nums`}
      label={label}
    >
      {formatNumber(count)}
    </GroupLink>
  ));

/** The control's findings grouped by check, kind and wording, whatever the port. */
export const ControlUniqueFindings: FunctionComponent<{ capability: ControlRef & { layers: ReadonlyArray<ControlRef> } }> = ({ capability }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { filters, setFilters } = useUrlListFilters(controlFindingsListSearchSchema);
  const input = useControlFindingsQueryInput(capability);
  const members = controlMembersOf(capability);
  const { data, isLoading, isError } = useQuery(trpc.findingScore.listControlUniqueFindings.queryOptions(input, { placeholderData: keepPreviousData }));
  const { data: all } = useQuery(trpc.findingScore.listControlFindings.queryOptions({ ...input, page: 1, limit: 1 }));
  const noFindingAtAll = all !== undefined && Object.values(all.stateCounts).every((count) => count === 0);

  if (isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The findings of this control could not be read. Reload the page to try again.</Trans>
      </Text>
    );
  }

  const rows = (data ?? []).map(toControlUniqueFindingRow);
  const protectedByOf = (row: ControlUniqueFindingRow) => (row.check === null ? '' : members.filter((member) => row.countsAgainst.includes(member.id)).map((member) => member.externalId).join(','));

  const columns: Array<ColumnDefWithOptionsHeader<ControlUniqueFindingRow, unknown>> = [
    {
      id: 'name',
      accessorFn: (row) => controlUniqueFindingName(row),
      header: t`Finding`,
      size: 260,
      cell: ({ row }): ReactElement => {
        const name = controlUniqueFindingName(row.original);
        return <GroupLink row={row.original} page="overview" className={cellLinkClassName}>{name}</GroupLink>;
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
      emptyState={noFindingAtAll
        ? <NoFindingCountsState controlId={capability.id} />
        : (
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
        const { cveId, mitreTechniqueExternalId, expectationType, check, kind, detail } = row.original;
        const from = '/$tenantId/{-$organizationId}/controls/$controlId' as const;
        if (cveId !== null) {
          void navigate({ from, to: '/$tenantId/{-$organizationId}/findings/cve/$cveId/overview', params: { cveId } });
        } else if (mitreTechniqueExternalId !== null && expectationType !== null) {
          void navigate({ from, to: '/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType/overview', params: { externalId: mitreTechniqueExternalId, expectationType } });
        } else if (check !== null && kind !== null) {
          void navigate({
            from,
            to: '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview',
            params: { findingType: checkFindingType(check, kind), check, kind },
            search: { detail: detail ?? undefined },
          });
        }
      }}
    />
  );
};
