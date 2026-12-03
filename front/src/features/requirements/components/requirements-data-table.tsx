import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import { Icon } from '@filigran/design-system';
import { DebouncedSearchField } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { BadgeGroup } from '../../../components/ui/badge-group';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { DataPageToolbar } from '../../../components/ui/data-page-toolbar';
import { EmptyValue } from '../../../components/ui/empty-value';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { useConfirmationDialog, useEditSelection, usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { resolveOptionFilter } from '../../../utils';
import { useTenant } from '../../../providers/tenant-provider';
import { businessResourceName } from '../../business-value-categories';
import { ANY_INTERESTED_PARTY } from '../../interested-parties/interested-parties-utils';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { graphWrite } from '../../asset-dependencies/graph-view-address-utils';
import { requirementsListSearchSchema } from '../requirements-list-search';
import { filterRequirements, protectedCriteria } from '../requirements-utils';
import { RequirementDrawer } from './requirement-drawer';
import { RequirementsGraphCard } from './requirements-graph-card';

type RequirementRow = inferRouterOutputs<TRPCRouter>['requirements']['getRequirements'][number];

const Chips: FunctionComponent<{ titles: Array<string> }> = ({ titles }) => (titles.length === 0
  ? <EmptyValue />
  : <BadgeGroup chipClassName="max-w-[200px]" items={titles.map((title) => ({ title }))} />);

export const RequirementsDataTable: FunctionComponent<{ organizationId: string }> = ({ organizationId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [createOpen, setCreateOpen] = useState(false);
  const { editId, openEdit, closeEdit } = useEditSelection();
  const confirmationDialog = useConfirmationDialog();
  const { confirm, requestConfirmation } = confirmationDialog;
  const { filters, setFilters } = useUrlListFilters(requirementsListSearchSchema);
  const { view, setView } = usePersistedView<'list' | 'graph'>('requirements', 'list', ['list', 'graph']);

  const { data, isLoading } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }));
  const { data: broken } = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }));
  const brokenBy = new Map((broken ?? []).map((row) => [row.requirementId, row.riskScenarios]));
  const { data: parties } = useQuery(trpc.interestedParties.getInterestedParties.queryOptions({ organizationId }));
  const partyFilterValue = resolveOptionFilter(filters.party, parties?.map((option) => option.id), ANY_INTERESTED_PARTY);
  const rows = filterRequirements(data ?? [], filters.search, partyFilterValue);
  const editing = editId === undefined ? undefined : data?.find((row) => row.id === editId);

  const deleteRequirements = useMutation(trpc.requirements.deleteRequirements.mutationOptions({
    meta: { successMessage: msg`Requirement deleted successfully.` },
  }));

  const columns: Array<ColumnDefWithOptionsHeader<RequirementRow, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: 240,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.name}</span>,
    },
    {
      id: 'interestedParties',
      header: t`Interested parties`,
      size: 240,
      cell: ({ row }): ReactElement => <Chips titles={row.original.interestedParties.map((party) => party.name)} />,
    },
    {
      id: 'protects',
      header: t`Protects`,
      size: 220,
      cell: ({ row }): ReactElement => <Chips titles={protectedCriteria(row.original).map(securityCriterionLabel)} />,
    },
    {
      id: 'targets',
      header: t`Targets`,
      size: 280,
      cell: ({ row }): ReactElement => (
        <Chips
          titles={[
            ...row.original.primaryAssets.map((asset) => asset.name),
            ...row.original.businessValueCategories.map((category) => businessResourceName(category)),
          ]}
        />
      ),
    },
    {
      id: 'brokenBy',
      header: t`Broken by`,
      size: 240,
      enableSorting: false,
      cell: ({ row }): ReactElement => {
        const scenarios = brokenBy.get(row.original.id) ?? [];
        if (scenarios.length === 0) {
          return <EmptyValue />;
        }
        return (
          <span className="flex flex-col gap-0.5">
            {scenarios.map((scenario) => (
              <Link
                key={scenario.id}
                to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
                params={{ tenantId, organizationId, riskScenarioId: scenario.id }}
                className="text-primary hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                {scenario.name}
              </Link>
            ))}
          </span>
        );
      },
    },
    {
      id: 'lossDrivers',
      header: t`Loss drivers`,
      size: 280,
      cell: ({ row }): ReactElement => <Chips titles={row.original.lossDrivers.map((driver) => driver.name)} />,
    },
    {
      id: 'description',
      header: t`Description`,
      cell: ({ row }): ReactElement => (
        <span className="text-default-secondary">{row.original.description ?? <EmptyValue />}</span>
      ),
    },
    {
      id: 'actions',
      enableHiding: false,
      enableResizing: false,
      cell: ({ row }): ReactElement => (
        <div className="flex items-center justify-end">
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="h-4 w-4 text-primary" />}>
            <IconActionsItem
              onClick={(e) => {
                e.stopPropagation();
                openEdit(row.original.id);
              }}
            >
              {t`Edit`}
            </IconActionsItem>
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
      placeholder={t`Search requirements...`}
      value={filters.search}
      onCommit={(search) => setFilters({ search })}
      clearLabel={t`Clear search`}
      className="w-80"
    />
  );
  const partyFilter = (
    <FilterPill
      label={t`Interested party`}
      valueLabel={partyFilterValue === ANY_INTERESTED_PARTY ? undefined : parties?.find((option) => option.id === partyFilterValue)?.name}
    >
      <FilterPillItem selected={partyFilterValue === ANY_INTERESTED_PARTY} onSelect={() => setFilters({ party: ANY_INTERESTED_PARTY })}>
        <Trans>All interested parties</Trans>
      </FilterPillItem>
      {(parties ?? []).map((option) => (
        <FilterPillItem key={option.id} selected={partyFilterValue === option.id} onSelect={() => setFilters({ party: option.id })}>
          {option.name}
        </FilterPillItem>
      ))}
    </FilterPill>
  );
  const filtersField = <>{searchField}{partyFilter}</>;

  const viewItems: Array<IconButtonGroupItem<'list' | 'graph'>> = [
    { value: 'list', icon: <Icon name="list" size={16} className="h-4 w-4" />, tooltip: t`List view` },
    { value: 'graph', icon: <Icon name="network" size={16} className="h-4 w-4" />, tooltip: t`Graph view` },
  ];
  const viewToggle = <IconButtonGroup items={viewItems} value={view} onChange={setView} />;

  return (
    <>
      {view === 'graph' ? (
        <div className="flex flex-col gap-4">
          <DataPageToolbar leftHeaderContent={filtersField} viewToggle={viewToggle} onCreate={() => setCreateOpen(true)} />
          <RequirementsGraphCard
            organizationId={organizationId}
            requirements={data === undefined ? undefined : rows}
            hiddenCriteria={filters.hiddenCriteria}
            onHiddenCriteriaChange={(hiddenCriteria) => setFilters({ hiddenCriteria }, graphWrite('filter'))}
            hops={filters.hops}
            onHopsChange={(hops) => setFilters({ hops }, graphWrite('depth'))}
            search={filters.search}
          />
        </div>
      ) : (
        <DataPageLayout
          data={rows}
          columns={columns}
          isLoading={isLoading}
          storageKey="requirements"
          initialColumnVisibility={{ description: false }}
          leftHeaderContent={filtersField}
          viewToggle={viewToggle}
          onCreate={() => setCreateOpen(true)}
          onClickRow={(row) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/requirements/$requirementId',
              params: { tenantId, organizationId, requirementId: row.original.id },
            });
          }}
          onDeleteItems={(ids) => deleteRequirements.mutate(ids)}
        />
      )}

      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={() => {
          const id = confirm();
          if (id) {
            deleteRequirements.mutate([id]);
          }
        }}
        title={<Trans>Delete requirement</Trans>}
        description={<Trans>This will permanently delete this requirement. The scenarios that break it stop proposing its loss drivers. This action cannot be undone.</Trans>}
      />

      <RequirementDrawer organizationId={organizationId} open={createOpen} onClose={() => setCreateOpen(false)} />
      {editing !== undefined && (
        <RequirementDrawer organizationId={organizationId} requirement={editing} open onClose={closeEdit} />
      )}
    </>
  );
};
