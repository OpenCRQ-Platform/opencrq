import type { ScenarioFindingOperatorFilter, ScenarioFindingSortKey } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { inferRouterOutputs } from '@trpc/server';
import { Button, Chip, Icon, Paper, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { isTestFindingKind, SCENARIO_FINDING_OPERATOR_FILTERS, SCENARIO_FINDING_SORT_KEYS, SCENARIO_FINDING_TYPE_FILTERS } from '@app/module/client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import { riskScenarioFindingsListSearchSchema } from '../risk-scenario-findings-list-search';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/ui/select';
import { SourceStack } from '../../integrations/components/source-stack';
import { AssetName } from '../../../components/shared/asset-name';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { EmptyValue } from '../../../components/ui/empty-value';
import { dismissedStateFilterLabel, EvidenceStateChip, findingListStateFilterLabel } from '../../finding-detail';
import { ScoreGaugeMark, severityBandLabel } from '../../finding-score';
import { usePersistedPageSize, usePersistedSorting, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { daysSince, formatDate, getAssetCategoryLabel, isEvidenceStateFilter } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { misconfigurationLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { findingTypeLabel } from '../../findings-home/ui/finding-type-filter';
import { RiskScenarioFixes } from './risk-scenario-fixes';
import { FigureFamilyDate } from './figure-family-date';
import { isFindingsSeverityFilter } from './risk-scenario-findings-utils';

type RiskScenarioFinding = inferRouterOutputs<TRPCRouter>['riskScenarios']['listFindingsForRiskScenario']['items'][number];

const TABLE_ID = 'riskScenario.scoredFindings';
const PAGE_LIMIT = 50;
const DEFAULT_SORTING = [{ id: 'score', desc: true }];

const toSortKey = (columnId: string | undefined): ScenarioFindingSortKey | undefined =>
  SCENARIO_FINDING_SORT_KEYS.find((key) => key === columnId);

const operatorLabel = (operatedBy: Exclude<ScenarioFindingOperatorFilter, 'all'>): string =>
  (operatedBy === 'own' ? t`Your assets` : t`Third parties`);

const findingText = (finding: RiskScenarioFinding): string => {
  if (finding.checkTitle !== null) {
    return finding.checkTitle;
  }
  return finding.misconfigurationKind === null ? finding.cveId ?? '' : misconfigurationLabel(finding.misconfigurationKind);
};

interface RiskScenarioFindingsProps {
  riskScenarioId: string,
}

const NoFinding: FunctionComponent = () => (
  <Paper className="flex flex-col items-center gap-4 p-[48px_24px]">
    <Icon name="shield-check" size={24} className="text-default-secondary" />
    <div className="text-center">
      <Text as="p" variant="title-sm" className="font-medium">
        <Trans>No findings on this scenario</Trans>
      </Text>
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>No finding affects the assets in this scenario's blast radius.</Trans>
      </Text>
    </div>
  </Paper>
);

const RiskScenarioAllFindings: FunctionComponent<RiskScenarioFindingsProps> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { filters, setFilters } = useUrlListFilters(riskScenarioFindingsListSearchSchema);
  const { pageSize } = usePersistedPageSize(TABLE_ID, PAGE_LIMIT);
  const { sorting } = usePersistedSorting(TABLE_ID, DEFAULT_SORTING);
  const [page, setPage] = useState(1);
  const [activeSort] = sorting;
  // A scenario reaching no third-party asset hides the operator pill, so an operator the address
  // still names would empty the list with no way to lift it.
  const [reachesThirdPartyAsset, setReachesThirdPartyAsset] = useState<boolean | null>(null);
  const operatedBy = reachesThirdPartyAsset === false ? 'all' : filters.operatedBy;

  // The walk below a primary asset can reach hundreds of thousands of findings, so the server filters, orders and pages them.
  const { data, isError, isPlaceholderData, isFetching, refetch } = useQuery(trpc.riskScenarios.listFindingsForRiskScenario.queryOptions(
    {
      riskScenarioId,
      page,
      limit: pageSize,
      sortBy: toSortKey(activeSort?.id),
      sortDesc: activeSort?.desc ?? true,
      state: filters.state,
      severity: filters.severity,
      type: filters.type,
      operatedBy,
    },
    { placeholderData: keepPreviousData },
  ));
  const rows = data?.items ?? [];
  if (data !== undefined && data.reachesThirdPartyAsset !== reachesThirdPartyAsset) {
    setReachesThirdPartyAsset(data.reachesThirdPartyAsset);
  }
  const applyFilters = (patch: Partial<Pick<typeof filters, 'type' | 'operatedBy'>>) => {
    setFilters(patch);
    setPage(1);
  };

  // The state column only earns its width when the filter lets a dismissed finding through, whose
  // chip names what dismissed it. Under the applicable filter, every row would repeat the filter.
  const stateColumns: Array<ColumnDefWithOptionsHeader<RiskScenarioFinding, unknown>> = filters.state !== 'applicable'
    ? [{
      id: 'currentState',
      accessorFn: (row) => row.currentState ?? 'applicable',
      header: t`State`,
      size: 170,
      cell: ({ row }): ReactElement => (
        <EvidenceStateChip
          state={row.original.currentState ?? 'applicable'}
          kind={isTestFindingKind(row.original.findingType) ? 'technique' : 'cve'}
          origin={row.original.stateOrigin}
          dismissalType={row.original.dismissalType}
        />
      ),
    }]
    : [];

  // Only a scenario reaching an asset a third party operates has two operators to tell apart.
  const operatorColumns: Array<ColumnDefWithOptionsHeader<RiskScenarioFinding, unknown>> = reachesThirdPartyAsset
    ? [{
      id: 'operatedBy',
      accessorFn: (row) => row.thirdParties.map((thirdParty) => thirdParty.name).join(', '),
      enableSorting: false,
      header: t`Operated by`,
      size: 180,
      cell: ({ row }): ReactElement => {
        const [first, ...others] = row.original.thirdParties;
        if (first === undefined) {
          return <span><Trans>You</Trans></span>;
        }
        return (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-medium">{first.name}</span>
            {others.length > 0 && (
              <Text as="span" variant="content-compact" className="text-default-secondary">+{others.length}</Text>
            )}
          </div>
        );
      },
    }]
    : [];

  const columns: Array<ColumnDefWithOptionsHeader<RiskScenarioFinding, unknown>> = [
    {
      id: 'name',
      accessorFn: findingText,
      header: t`Finding`,
      size: 280,
      cell: ({ row }): ReactElement => {
        const { misconfigurationKind, checkTitle, cveId, cveTitle } = row.original;
        if (checkTitle !== null || misconfigurationKind !== null) {
          return <span className="truncate">{findingText(row.original)}</span>;
        }
        return (
          <span className="flex items-baseline gap-2 min-w-0">
            <span className="font-mono font-medium shrink-0">{cveId}</span>
            {cveTitle && (
              <Text as="span" variant="content-compact" className="text-default-secondary truncate">{cveTitle}</Text>
            )}
          </span>
        );
      },
    },
    {
      id: 'type',
      accessorFn: (row) => findingTypeLabel(row.findingType),
      enableSorting: false,
      header: t`Type`,
      size: 160,
      cell: ({ row }): ReactElement => <Chip label={findingTypeLabel(row.original.findingType)} />,
    },
    ...stateColumns,
    {
      id: 'score',
      accessorFn: (row) => row.score ?? undefined,
      sortUndefined: 'last',
      header: t`Score`,
      size: 90,
      cell: ({ row }): ReactElement => {
        const { score, band } = row.original;
        if (score === null || band === null) {
          return <EmptyValue />;
        }
        const bandWord = severityBandLabel(band);
        return (
          <ScoreGaugeMark
            score={score}
            band={band}
            label={t`Finding score: ${score} out of 100, ${bandWord} band`}
          />
        );
      },
    },
    {
      id: 'assetName',
      accessorFn: (row) => assetNameText({ name: row.supportingAssetName, derivedName: row.supportingAssetDerivedName }, t`Unnamed asset`),
      header: t`Asset`,
      size: 220,
      cell: ({ row }): ReactElement => (
        <AssetName name={row.original.supportingAssetName} derivedName={row.original.supportingAssetDerivedName} className="font-medium truncate" />
      ),
    },
    ...operatorColumns,
    {
      id: 'assetCategoryId',
      accessorFn: (row) => row.assetCategoryId ?? undefined,
      sortUndefined: 'last',
      header: t`Asset type`,
      size: 150,
      cell: ({ row }): ReactElement => (
        row.original.assetCategoryId === null
          ? <EmptyValue />
          : <Chip label={getAssetCategoryLabel(row.original.assetCategoryId)} />
      ),
    },
    {
      id: 'connectorSource',
      accessorFn: (row) => row.sources?.join(','),
      enableSorting: false,
      header: t`Source`,
      size: 100,
      cell: ({ row }): ReactElement => (
        row.original.sources === null ? <EmptyValue /> : <SourceStack sources={row.original.sources} />
      ),
    },
    {
      id: 'path',
      enableSorting: false,
      header: t`Attack Path`,
      size: 220,
      cell: ({ row }): ReactElement => {
        const { firstPath: first, pathCount } = row.original;
        if (first === null) {
          return <EmptyValue />;
        }
        const depth = first.depth;
        return (
          <div className="flex items-center gap-2 min-w-0">
            <Chip label={depth === 0 ? t`Direct` : t`Transitive (${depth})`} />
            <AssetName name={first.viaAssetName} derivedName={first.viaAssetDerivedName} className="text-default-secondary truncate" />
            {pathCount > 1 && (
              <Text as="span" variant="content-compact" className="text-default-secondary">+{pathCount - 1}</Text>
            )}
          </div>
        );
      },
    },
    {
      id: 'exploitedBy',
      enableSorting: false,
      header: t`Exploited By`,
      size: 200,
      cell: ({ row }): ReactElement => {
        const threats = row.original.exploitedBy;
        if (threats.length === 0) {
          return <EmptyValue />;
        }
        return (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-medium">{threats[0].name}</span>
            {threats.length > 1 && (
              <Text as="span" variant="content-compact" className="text-default-secondary">+{threats.length - 1}</Text>
            )}
          </div>
        );
      },
    },
    {
      id: 'lastEvaluatedAt',
      accessorFn: (row) => row.lastEvaluatedAt ?? undefined,
      sortUndefined: 'last',
      header: t`Last seen`,
      size: 140,
      cell: ({ row }): ReactElement => (
        row.original.lastEvaluatedAt === null
          ? <EmptyValue />
          : <span className="text-default-secondary">{formatDate(row.original.lastEvaluatedAt)}</span>
      ),
    },
    {
      id: 'ageDays',
      accessorFn: (row) => daysSince(row.firstSeenAt) ?? undefined,
      sortUndefined: 'last',
      header: t`Age`,
      size: 120,
      cell: ({ row }): ReactElement => {
        const days = daysSince(row.original.firstSeenAt);
        if (days === null) {
          return <EmptyValue />;
        }
        return (
          <span className="text-default-secondary">
            {plural(days, { one: '# day', other: '# days' })}
          </span>
        );
      },
    },
  ];

  // No data and no error is still waiting, a retry paused in a background tab included: never an empty scenario.
  if (data === undefined && !isError) {
    return (
      <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-6 w-24" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </SkeletonGroup>
    );
  }

  if (isError) {
    return (
      <Paper className="flex flex-col items-center gap-4 p-[48px_24px]">
        <Icon name="triangle-alert" size={24} className="text-feedback-error-primary" />
        <div className="text-center">
          <Text as="p" variant="title-sm" className="font-medium">
            <Trans>Findings could not be loaded</Trans>
          </Text>
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>The findings for this scenario are unavailable, so this is not a clean scenario.</Trans>
          </Text>
        </div>
        <Button priority="secondary" onClick={() => void refetch()}>
          <Trans>Retry</Trans>
        </Button>
      </Paper>
    );
  }

  if (data === undefined || data.summary.unfiltered === 0) {
    return <NoFinding />;
  }

  const { critical, high, medium, low, unscored, dismissed, total } = data.summary;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 flex-wrap">
        <Chip severity="critical" label={t`Critical: ${critical}`} />
        <Chip severity="high" label={t`High: ${high}`} />
        <Chip severity="medium" label={t`Medium: ${medium}`} />
        <Chip severity="low" label={t`Low: ${low}`} />
        {unscored > 0 && <Chip label={t`Unscored: ${unscored}`} />}
        <Chip label={t`Set aside or no longer reported: ${dismissed}`} />
      </div>

      <DataPageLayout
        data={rows}
        total={total}
        columns={columns}
        isPlaceholderData={isPlaceholderData}
        isFetching={isFetching}
        storageKey={TABLE_ID}
        initialPageSize={PAGE_LIMIT}
        initialSorting={DEFAULT_SORTING}
        pageIndex={page - 1}
        serverSorted
        onServerPageChange={(pagination) => setPage(pagination.pageIndex + 1)}
        onClickRow={(row) => {
          void navigate({
            from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
            to: '/$tenantId/{-$organizationId}/findings/$evidenceId',
            params: { evidenceId: row.original.id },
          });
        }}
        leftHeaderContent={(
          <>
            <Select
              value={filters.state}
              onValueChange={(value) => {
                if (isEvidenceStateFilter(value)) {
                  setFilters({ state: value });
                  setPage(1);
                }
              }}
            >
              <SelectTrigger className="w-56" aria-label={t`Filter by state`}>
                <SelectValue placeholder={t`Filter by state`} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="applicable">{findingListStateFilterLabel('applicable', filters.type)}</SelectItem>
                <SelectItem value="dismissed">{dismissedStateFilterLabel('cve')}</SelectItem>
                <SelectItem value="all"><Trans>All states</Trans></SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filters.severity}
              onValueChange={(value) => {
                if (isFindingsSeverityFilter(value)) {
                  setFilters({ severity: value });
                  setPage(1);
                }
              }}
            >
              <SelectTrigger className="w-44" aria-label={t`Filter by severity`}>
                <SelectValue placeholder={t`Filter by severity`} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all"><Trans>All severities</Trans></SelectItem>
                <SelectItem value="critical"><Trans>Critical</Trans></SelectItem>
                <SelectItem value="high"><Trans>High</Trans></SelectItem>
                <SelectItem value="medium"><Trans>Medium</Trans></SelectItem>
                <SelectItem value="low"><Trans>Low</Trans></SelectItem>
                <SelectItem value="unscored"><Trans>Unscored</Trans></SelectItem>
              </SelectContent>
            </Select>
            <FilterPill label={t`Type`} valueLabel={filters.type === 'all' ? undefined : findingTypeLabel(filters.type)}>
              {SCENARIO_FINDING_TYPE_FILTERS.map((type) => (
                <FilterPillItem key={type} selected={filters.type === type} onSelect={() => applyFilters({ type })}>
                  {type === 'all' ? <Trans>All types</Trans> : findingTypeLabel(type)}
                </FilterPillItem>
              ))}
            </FilterPill>
            {reachesThirdPartyAsset && (
              <FilterPill label={t`Operated by`} valueLabel={filters.operatedBy === 'all' ? undefined : operatorLabel(filters.operatedBy)}>
                {SCENARIO_FINDING_OPERATOR_FILTERS.map((operator) => (
                  <FilterPillItem key={operator} selected={filters.operatedBy === operator} onSelect={() => applyFilters({ operatedBy: operator })}>
                    {operator === 'all' ? <Trans>All operators</Trans> : operatorLabel(operator)}
                  </FilterPillItem>
                ))}
              </FilterPill>
            )}
          </>
        )}
      />
    </div>
  );
};

export const RiskScenarioFindings: FunctionComponent<RiskScenarioFindingsProps> = ({ riskScenarioId }) => {
  const { filters, setFilters } = useUrlListFilters(riskScenarioFindingsListSearchSchema);
  const viewItems: Array<IconButtonGroupItem<'all' | 'fixes'>> = [
    { value: 'all', icon: <Icon name="list" size={16} />, tooltip: t`By finding` },
    { value: 'fixes', icon: <Icon name="wrench" size={16} />, tooltip: t`By fix` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 flex-wrap">
        <IconButtonGroup items={viewItems} value={filters.view} onChange={(view) => setFilters({ view })} />
        <Text as="span" variant="content-compact" className="text-default-secondary">
          {filters.view === 'fixes'
            ? <Trans>Fixes of the risk scope, ranked by what each one removes from the annual loss exposure.</Trans>
            : <Trans>Findings on the assets this scenario's primary assets depend on.</Trans>}
        </Text>
        {filters.view === 'fixes' && <div className="ml-auto"><FigureFamilyDate riskScenarioId={riskScenarioId} family="cves" /></div>}
      </div>
      {filters.view === 'fixes'
        ? <RiskScenarioFixes riskScenarioId={riskScenarioId} />
        : <RiskScenarioAllFindings riskScenarioId={riskScenarioId} />}
    </div>
  );
};
