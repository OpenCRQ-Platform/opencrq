import { FINDINGS_SEARCH_MAX_LENGTH } from '@app/module/client';
import { Button, Chip, Text } from '@filigran/design-system';
import { createFileRoute, Link, stripSearchParams, useNavigate, useParams } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { DataPageLayout } from '../../../../../components/ui/data-page-layout';
import { ListEmptyCard } from '../../../../../components/ui/list-empty-card';
import { DebouncedSearchField } from '../../../../../components/shared';
import { FINDINGS_LIST_SEARCH_DEFAULTS, findingsListSearchSchema, findingSourceSearchParam } from '../../../../../features/findings-home/findings-list-search';
import {
  FindingListStateFilter,
  FindingsListShell,
  FindingSourceFilter,
  findingsTableColumns,
  FindingTagFilter,
  FindingTypeFilter,
  parseVulnerabilityToken,
  toFindingSort,
  toFindingTableRow,
  vulnerabilityFilterLabel,
} from '../../../../../features/findings-home';
import { ManageScopeAssetsButton } from '../../../../../features/organizations';
import { usePersistedPageSize, usePersistedSorting, useUrlListFilters } from '../../../../../hooks';
import { useTRPC } from '../../../../../lib';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesForType, formatFindingListStates, listsBeyondApplicable, parseFindingListStates, resolveOptionFilter } from '../../../../../utils';

const TABLE_ID = 'findings';
const PAGE_LIMIT = 50;

const DEFAULT_SORTING = [{ id: 'score', desc: true }];

const FindingsEmptyState = (): ReactElement => (
  <ListEmptyCard
    title={<Trans>Start collecting evidence</Trans>}
    body={(
      <Trans>
        A finding is what an integration reports about your estate: a vulnerability on an asset, a check that did
        not hold, a control someone assessed. Connect one and its findings land here.
      </Trans>
    )}
    actions={(
      <Button asChild>
        <Link from="/$tenantId/{-$organizationId}/findings" to="/$tenantId/{-$organizationId}/integrations/available">
          <Trans>Connect an integration</Trans>
        </Link>
      </Button>
    )}
  />
);

const NoFindingInStateEmptyState = ({ searched }: { searched: boolean }): ReactElement => (
  <div className="flex flex-col items-center gap-2 py-12 text-center text-default-secondary">
    <p>{searched ? <Trans>No finding matches this search.</Trans> : <Trans>No finding stands in this state.</Trans>}</p>
  </div>
);

const FindingsPage = () => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { organizationId } = useParams({ strict: false });
  const { filters, setFilters } = useUrlListFilters(findingsListSearchSchema);
  // Read from the state the headers draw from: a copy drifts the moment the table writes a sort.
  const { pageSize } = usePersistedPageSize(TABLE_ID, PAGE_LIMIT);
  const { sorting } = usePersistedSorting(TABLE_ID, DEFAULT_SORTING);
  const [page, setPage] = useState(1);
  const [activeSort] = sorting;
  const { sortBy, sortDesc } = toFindingSort(activeSort);

  const { data: sourceCounts } = useQuery(trpc.findingScore.getFindingCountsBySource.queryOptions({
    organizationId: organizationId ?? null,
  }));
  // `sourceCounts` is `undefined` while its query is pending, not because the tenant has no
  // sources: that distinction is what tells a still-loading options list apart from a source a
  // shared link points to that no longer exists.
  const resolvedSource = resolveOptionFilter(filters.source, sourceCounts?.map((c) => c.source), 'all');
  const { data: tagCounts } = useQuery(trpc.findingScore.getFindingCountsByTag.queryOptions({ organizationId: organizationId ?? null }));
  const vulnerability = filters.vulnerability === undefined ? null : parseVulnerabilityToken(filters.vulnerability);
  const search = filters.search.trim();
  const states = parseFindingListStates(filters.state);

  const { data, isLoading, isPlaceholderData, isFetching } = useQuery(trpc.findingScore.listScoredFindings.queryOptions(
    {
      page,
      limit: pageSize,
      state: null,
      states,
      source: resolvedSource === 'all' ? null : resolvedSource,
      tags: filters.tags,
      vulnerability,
      type: filters.type === 'all' ? null : filters.type,
      search: search === '' ? null : search,
      organizationId: organizationId ?? null,
      sortBy,
      sortDesc,
    },
    { placeholderData: keepPreviousData },
  ));
  const { data: scope } = useQuery(trpc.organizations.getOrganization.queryOptions(
    { id: organizationId ?? '' },
    { enabled: organizationId !== undefined },
  ));

  const rows = (data?.items ?? []).map((finding) => toFindingTableRow(finding));
  const columns = findingsTableColumns({
    showState: listsBeyondApplicable(filters.state),
    showAsset: true,
    showReappearances: true,
    showAttackCell: filters.type === 'attack_simulation',
  });
  const total = data?.total ?? 0;
  const unscored = data?.unscored ?? 0;

  return (
    <FindingsListShell view="all">
      <DataPageLayout
        data={rows}
        total={total}
        columns={columns}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        isFetching={isFetching}
        storageKey={TABLE_ID}
        initialPageSize={PAGE_LIMIT}
        initialSorting={DEFAULT_SORTING}
        pageIndex={page - 1}
        serverSorted
        onServerPageChange={(pagination) => setPage(pagination.pageIndex + 1)}
        headerActions={scope && (
          <ManageScopeAssetsButton organizationId={scope.id} priority="secondary">
            <Trans>Manage assets</Trans>
          </ManageScopeAssetsButton>
        )}
        emptyState={unscored > 0
          ? undefined
          // `total` is narrowed by the state, the source, the type, the vulnerability, the search and the
          // scope alike, so only the view that narrows by none of them can say the tenant has collected nothing at all.
          : (filters.state === DEFAULT_FINDING_LIST_STATES && resolvedSource === 'all' && filters.type === 'all' && filters.tags.length === 0 && vulnerability === null && search === '' && organizationId === undefined && total === 0
            ? <FindingsEmptyState />
            : <NoFindingInStateEmptyState searched={search !== ''} />)}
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
              className="w-80"
            />
            {unscored > 0 && (
              <Text as="span" variant="content-compact" className="text-default-secondary">
                {plural(unscored, { one: '# finding is still being scored.', other: '# findings are still being scored.' })}
              </Text>
            )}
            <FindingListStateFilter
              value={states}
              counts={data?.stateCounts}
              type={filters.type}
              onChange={(checked) => {
                setFilters({ state: formatFindingListStates(checked) });
                // Page 3 of the old filter is a slice of a list that no longer exists.
                setPage(1);
              }}
            />
            <FindingTypeFilter
              value={filters.type}
              onChange={(type) => {
                setFilters({ type, state: formatFindingListStates(findingListStatesForType(states, type)) });
                setPage(1);
              }}
            />
            <FindingSourceFilter
              value={resolvedSource}
              sourceCounts={sourceCounts}
              onChange={(value) => {
                setFilters({ source: findingSourceSearchParam.parse(value) });
                setPage(1);
              }}
            />
            <FindingTagFilter
              value={filters.tags}
              tagCounts={tagCounts}
              onChange={(tags) => {
                setFilters({ tags });
                setPage(1);
              }}
            />
            {vulnerability !== null && (
              <Chip
                label={vulnerabilityFilterLabel(vulnerability)}
                deleteLabel={t`Remove the vulnerability filter`}
                onDelete={() => {
                  setFilters({ vulnerability: undefined });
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
            params: { evidenceId: row.original.id },
          });
        }}
      />
    </FindingsListShell>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/')({
  validateSearch: findingsListSearchSchema,
  search: { middlewares: [stripSearchParams(FINDINGS_LIST_SEARCH_DEFAULTS)] },
  component: FindingsPage,
});
