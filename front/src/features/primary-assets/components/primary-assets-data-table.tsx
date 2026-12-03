import type { SecurityNeedLevel } from '@app/module/client';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Icon } from '@filigran/design-system';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { List, Network } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { OverallLevelId } from '../primary-asset-fields-utils';
import { DebouncedSearchField } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { BadgeGroup } from '../../../components/ui/badge-group';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { InfoTooltip } from '../../../components/shared/info-tooltip';
import { outageReachCounts } from '../../asset-dependencies/downstream-impact-utils';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { scenarioCounts } from '../primary-asset-page-utils';
import { formatNumber } from '../../../utils/format-number';
import { DataPageToolbar } from '../../../components/ui/data-page-toolbar';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useConfirmationDialog, usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { hiddenExcept, resolveHidden, shownChoice, toggleHidden } from '../../../utils/hidden-options-utils';
import { formatDuration } from '../primary-asset-fields-labels';
import { businessFunctionKey, businessFunctionOptions, filterByNativeFields, nativeFieldCounts, OVERALL_LEVEL_IDS, overallSecurityNeed, securityNeedRank } from '../primary-asset-fields-utils';
import { businessResourceName } from '../../business-value-categories';
import { PRIMARY_ASSETS_LIST_SEARCH_DEFAULTS, primaryAssetsListSearchSchema } from '../primary-assets-list-search';
import { filterPrimaryAssets } from '../primary-assets-utils';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { graphWrite } from '../../asset-dependencies/graph-view-address-utils';
import { ANY_RESOURCE_TYPE } from '../../asset-dependencies/primary-to-primary-links-utils';
import { PrimaryAssetCreateSheet } from './primary-asset-create-sheet';
import { SecurityNeedChip } from './security-need-chip';
import { ALL_BUSINESS_FUNCTIONS, businessFunctionFilter, businessFunctionLabel, overallLevelFilter, overallLevelLabel, SEVERAL_VALUE } from './primary-assets-graph-filters';

interface PrimaryAsset {
  id: string,
  name: string,
  description: string | null,
  reference: string | null,
  businessFunction: string | null,
  availability: SecurityNeedLevel | null,
  integrity: SecurityNeedLevel | null,
  confidentiality: SecurityNeedLevel | null,
  traceability: SecurityNeedLevel | null,
  rtoMinutes: number | null,
  owner: { name: string | null } | null,
  businessValueCategories: Array<{ id: string, code: string, name: string }>,
}

interface PrimaryAssetsDataTableProps {
  organizationId: string,
}

/**
 * `BadgeGroup` keeps the resources on the row's single line and collapses the rest into a `+n`.
 * Wrapping them instead lets the cell drive both the height of every row and, since the table sizes
 * its columns from their content, the column's own width.
 */
const BusinessResourceChips: FunctionComponent<{ categories: PrimaryAsset['businessValueCategories'] }> = ({ categories }) => {
  if (categories.length === 0) {
    return <EmptyValue />;
  }
  return (
    <BadgeGroup
      chipClassName="max-w-[200px]"
      items={categories.map((category) => ({ title: businessResourceName(category) }))}
    />
  );
};

export const PrimaryAssetsDataTable: FunctionComponent<PrimaryAssetsDataTableProps> = ({ organizationId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();

  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const confirmationDialog = useConfirmationDialog();
  const { confirm, requestConfirmation } = confirmationDialog;

  const { filters, setFilters } = useUrlListFilters(primaryAssetsListSearchSchema);
  const { view: persistedView, setView: persistView } = usePersistedView<'list' | 'graph'>('primaryAssets', 'list', ['list', 'graph']);

  const { data, isLoading } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const { data: links } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinksOfOrganization.queryOptions({ organizationId }));
  const { data: scenarios } = useScopeScenarios(organizationId, true);
  const assetIds = (data ?? []).map((asset) => asset.id);
  const outageReach = links === undefined ? undefined : outageReachCounts(links, assetIds);
  const scenarioCount = links === undefined || scenarios === undefined ? undefined : scenarioCounts(scenarios, links, assetIds);
  const functionOptions = data === undefined ? undefined : businessFunctionOptions(data);
  const hiddenFunctions = resolveHidden(filters.hiddenFunctions, filters.businessFunction === '' ? undefined : filters.businessFunction, functionOptions, businessFunctionKey);
  const hiddenLevels = resolveHidden(filters.hiddenLevels, filters.level === 'all' ? undefined : filters.level, OVERALL_LEVEL_IDS);
  const rows = filterByNativeFields(filterPrimaryAssets(data ?? [], filters.search), { hiddenFunctions, hiddenLevels });
  const counts = nativeFieldCounts(data ?? []);
  const setHiddenFunctions = (next: Array<string>, options?: { replace: boolean }): void => setFilters({ hiddenFunctions: next, businessFunction: '' }, options);
  const setHiddenLevels = (next: Array<OverallLevelId>, options?: { replace: boolean }): void => setFilters({ hiddenLevels: next, level: 'all' }, options);
  const functionChoice = shownChoice(functionOptions ?? [], hiddenFunctions);
  const levelChoice = shownChoice(OVERALL_LEVEL_IDS, hiddenLevels);

  const deletePrimaryAssets = useMutation(trpc.primaryAssets.deletePrimaryAssets.mutationOptions({
    meta: { successMessage: msg`Primary asset deleted successfully.` },
  }));

  const handleDeleteConfirm = () => {
    const id = confirm();
    if (id) {
      deletePrimaryAssets.mutate([id]);
    }
  };

  const columns: Array<ColumnDefWithOptionsHeader<PrimaryAsset, unknown>> = [
    {
      id: 'reference',
      accessorFn: (row) => row.reference ?? undefined,
      sortUndefined: 'last',
      header: t`Reference`,
      size: 120,
      cell: ({ row }): ReactElement => (
        <span className="text-muted-foreground">
          {row.original.reference ?? <EmptyValue />}
        </span>
      ),
    },
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: 200,
      cell: ({ row }): ReactElement => (
        <span className="font-medium">
          {row.original.name}
        </span>
      ),
    },
    {
      id: 'businessFunction',
      accessorFn: (row) => row.businessFunction ?? undefined,
      sortUndefined: 'last',
      header: t`Business function`,
      size: 160,
      cell: ({ row }): ReactElement => (
        <span className="text-muted-foreground">
          {row.original.businessFunction ?? <EmptyValue />}
        </span>
      ),
    },
    {
      id: 'overallLevel',
      accessorFn: (row) => securityNeedRank(overallSecurityNeed(row)),
      header: t`Overall level`,
      size: 130,
      cell: ({ row }): ReactElement => {
        const level = overallSecurityNeed(row.original);
        return level === null ? <EmptyValue /> : <SecurityNeedChip level={level} />;
      },
    },
    {
      id: 'outageReach',
      accessorFn: (row) => outageReach?.get(row.id)?.count,
      sortUndefined: 'last',
      header: (): ReactElement => (
        <span className="flex items-center gap-1.5">
          {t`If it stops`}
          <InfoTooltip label={t`About what stops`}>
            <Trans>
              The primary assets that stop with this one, at any distance, loops included, and in brackets those it stops through
              Critical or Important links alone. A high count marks a point of failure.
            </Trans>
          </InfoTooltip>
        </span>
      ),
      size: 140,
      cell: ({ row }): ReactElement => {
        const reach = outageReach?.get(row.original.id);
        if (reach === undefined) {
          return <EmptyValue />;
        }
        const { count, strong } = reach;
        return <span className="tabular-nums">{t`${count} (${strong} critical)`}</span>;
      },
    },
    {
      id: 'riskScenarios',
      accessorFn: (row) => scenarioCount?.get(row.id),
      sortUndefined: 'last',
      header: (): ReactElement => (
        <span className="flex items-center gap-1.5">
          {t`Risk scenarios`}
          <InfoTooltip label={t`About the risk scenarios counted`}>
            <Trans>The risk scenarios targeting this primary asset, or a primary asset it depends on at any distance.</Trans>
          </InfoTooltip>
        </span>
      ),
      size: 130,
      cell: ({ row }): ReactElement => {
        const count = scenarioCount?.get(row.original.id);
        return count === undefined ? <EmptyValue /> : <span className="tabular-nums">{formatNumber(count)}</span>;
      },
    },
    {
      id: 'businessValueCategories',
      header: t`Business resources`,
      size: 240,
      cell: ({ row }): ReactElement => (
        <BusinessResourceChips categories={row.original.businessValueCategories} />
      ),
    },
    {
      id: 'rto',
      accessorFn: (row) => row.rtoMinutes ?? undefined,
      sortUndefined: 'last',
      header: t`RTO`,
      size: 90,
      cell: ({ row }): ReactElement => (
        <span>
          {row.original.rtoMinutes === null ? <EmptyValue /> : formatDuration(row.original.rtoMinutes)}
        </span>
      ),
    },
    {
      id: 'owner',
      header: t`Owner`,
      size: 150,
      cell: ({ row }): ReactElement => (
        <span className="text-muted-foreground">
          {row.original.owner?.name ?? <EmptyValue />}
        </span>
      ),
    },
    {
      id: 'description',
      header: t`Description`,
      cell: ({ row }): ReactElement => (
        <span className="text-muted-foreground">
          {row.original.description ?? <EmptyValue />}
        </span>
      ),
    },
    {
      id: 'actions',
      enableHiding: false,
      enableResizing: false,
      cell: ({ row }): ReactElement => (
        <div className="flex items-center justify-end">
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-primary" />}>
            <IconActionsItem
              onClick={(e) => {
                e.stopPropagation();
                requestConfirmation(row.original.id);
              }}
            >
              {t`Delete`}
            </IconActionsItem>
          </IconActions>
        </div>
      ),
    },
  ];

  const searchField = (
    <DebouncedSearchField
      placeholder={t`Search primary assets...`}
      value={filters.search}
      onCommit={(search) => setFilters({ search })}
      clearLabel={t`Clear search`}
      className="w-80"
    />
  );
  const filterControls = (
    <>
      {searchField}
      <Select
        value={functionChoice.kind === 'all' ? ALL_BUSINESS_FUNCTIONS : functionChoice.kind === 'one' ? functionChoice.id : SEVERAL_VALUE}
        onValueChange={(value) => {
          if (value !== SEVERAL_VALUE) {
            setHiddenFunctions(value === ALL_BUSINESS_FUNCTIONS ? [] : hiddenExcept(functionOptions ?? [], value));
          }
        }}
      >
        <SelectTrigger className="w-56" aria-label={t`Filter by business function`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_BUSINESS_FUNCTIONS}><Trans>All business functions</Trans></SelectItem>
          {(functionOptions ?? []).map((option) => (
            <SelectItem key={option} value={option}>{businessFunctionLabel(option)}</SelectItem>
          ))}
          {functionChoice.kind === 'several' && <SelectItem value={SEVERAL_VALUE} disabled><Trans>Several business functions</Trans></SelectItem>}
        </SelectContent>
      </Select>
      <Select
        value={levelChoice.kind === 'all' ? 'all' : levelChoice.kind === 'one' ? levelChoice.id : SEVERAL_VALUE}
        onValueChange={(value) => {
          if (value !== SEVERAL_VALUE) {
            setHiddenLevels(value === 'all' ? [] : hiddenExcept(OVERALL_LEVEL_IDS, OVERALL_LEVEL_IDS.find((level) => level === value) ?? 'not_set'));
          }
        }}
      >
        <SelectTrigger className="w-48" aria-label={t`Filter by overall level`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all"><Trans>All levels</Trans></SelectItem>
          {OVERALL_LEVEL_IDS.map((level) => (
            <SelectItem key={level} value={level}>{overallLevelLabel(level)}</SelectItem>
          ))}
          {levelChoice.kind === 'several' && <SelectItem value={SEVERAL_VALUE} disabled><Trans>Several levels</Trans></SelectItem>}
        </SelectContent>
      </Select>
    </>
  );

  const viewItems: Array<IconButtonGroupItem<'list' | 'graph'>> = [
    { value: 'list', icon: <List className="h-4 w-4" />, tooltip: t`List view` },
    { value: 'graph', icon: <Network className="h-4 w-4" />, tooltip: t`Graph view` },
  ];
  const { focus } = filters;
  // An address centred on an asset is a link to the graph, whichever view the reader last left.
  const view = focus === undefined ? persistedView : 'graph';
  const setView = (next: 'list' | 'graph'): void => {
    persistView(next);
    if (focus !== undefined) {
      setFilters({ focus: undefined });
    }
  };
  const viewToggle = <IconButtonGroup items={viewItems} value={view} onChange={setView} />;

  return (
    <>
      {view === 'graph' ? (
        <div className="flex flex-col gap-4">
          <DataPageToolbar leftHeaderContent={searchField} viewToggle={viewToggle} onCreate={() => setCreateSheetOpen(true)} />
          <PrimaryAssetGraphCard
            organizationId={organizationId}
            assets={data}
            keptIds={new Set(rows.map((row) => row.id))}
            hiddenStrengths={filters.hiddenStrengths}
            onHiddenStrengthsChange={(hiddenStrengths) => setFilters({ hiddenStrengths }, graphWrite('filter'))}
            hiddenResourceTypes={filters.hiddenResourceTypes}
            onHiddenResourceTypesChange={(hiddenResourceTypes) => setFilters({ hiddenResourceTypes, resourceType: ANY_RESOURCE_TYPE }, graphWrite('filter'))}
            legacyResourceType={filters.resourceType}
            requirementsLayer={filters.requirements}
            onRequirementsLayerChange={(requirements) => setFilters({ requirements }, graphWrite('filter'))}
            hiddenCriteria={filters.hiddenCriteria}
            onHiddenCriteriaChange={(hiddenCriteria) => setFilters({ hiddenCriteria }, graphWrite('filter'))}
            focusHops={{ value: filters.hops, onChange: (hops) => setFilters({ hops }, graphWrite('depth')) }}
            focusOn={focus === undefined ? undefined : [focus]}
            extraFilters={[
              ...((functionOptions ?? []).length === 0
                ? []
                : [businessFunctionFilter(
                  functionOptions ?? [],
                  hiddenFunctions,
                  counts.functions,
                  (option) => setHiddenFunctions(toggleHidden(hiddenFunctions, functionOptions ?? [], option), graphWrite('filter')),
                )]),
              overallLevelFilter(hiddenLevels, counts.levels, (level) => setHiddenLevels(toggleHidden(hiddenLevels, OVERALL_LEVEL_IDS, level), graphWrite('filter'))),
            ]}
            onClearFilters={() => setFilters({
              hiddenStrengths: [],
              hiddenResourceTypes: [],
              resourceType: ANY_RESOURCE_TYPE,
              requirements: false,
              hiddenCriteria: [],
              hiddenFunctions: [],
              businessFunction: '',
              hiddenLevels: [],
              level: 'all',
              hops: PRIMARY_ASSETS_LIST_SEARCH_DEFAULTS.hops,
            }, graphWrite('filter'))}
          />
        </div>
      ) : (
        <DataPageLayout
          data={rows}
          columns={columns}
          isLoading={isLoading}
          storageKey="primaryAssets"
          initialColumnVisibility={{ description: false }}
          leftHeaderContent={filterControls}
          viewToggle={viewToggle}
          onCreate={() => setCreateSheetOpen(true)}
          onClickRow={(row) => {
            void navigate({
              from: '/$tenantId/{-$organizationId}/primary-assets',
              to: '$primaryAssetId',
              params: { primaryAssetId: row.original.id },
            })
          }}
          onDeleteItems={(ids) => deletePrimaryAssets.mutate(ids)}
        />
      )}

      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete primary asset</Trans>}
        description={<Trans>This will permanently delete this primary asset and everything attached to it. This action cannot be undone.</Trans>}
      />

      <PrimaryAssetCreateSheet
        organizationId={organizationId}
        open={createSheetOpen}
        onOpenChange={setCreateSheetOpen}
      />
    </>
  );
};
