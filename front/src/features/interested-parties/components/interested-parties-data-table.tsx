import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { includesFolded } from '@app/utils/text-fold';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import { Icon } from '@filigran/design-system';
import { useToast } from '../../../lib/toast';
import { DebouncedSearchField } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { DataPageToolbar } from '../../../components/ui/data-page-toolbar';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useConfirmationDialog, useEditSelection, usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { interestedPartiesListSearchSchema } from '../interested-parties-list-search';
import { graphWrite } from '../../asset-dependencies/graph-view-address-utils';
import { RequirementsGraphCard } from '../../requirements/components/requirements-graph-card';
import { InterestedPartyDrawer } from './interested-party-drawer';

type InterestedPartyRow = inferRouterOutputs<TRPCRouter>['interestedParties']['getInterestedParties'][number];

export const InterestedPartiesDataTable: FunctionComponent<{ organizationId: string }> = ({ organizationId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const { editId, openEdit, closeEdit } = useEditSelection();
  const confirmationDialog = useConfirmationDialog();
  const { confirm, requestConfirmation } = confirmationDialog;
  const { filters, setFilters } = useUrlListFilters(interestedPartiesListSearchSchema);
  const { view, setView } = usePersistedView<'list' | 'graph'>('interested-parties', 'list', ['list', 'graph']);

  const { data, isLoading } = useQuery(trpc.interestedParties.getInterestedParties.queryOptions({ organizationId }));
  const rows = (data ?? []).filter((row) => includesFolded(row.name, filters.search) || includesFolded(row.description, filters.search));
  const { data: requirements } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }, { enabled: view === 'graph' }));
  const listedIds = new Set(rows.map((row) => row.id));
  const owed = requirements?.filter((requirement) => requirement.interestedParties.some((party) => listedIds.has(party.id)));
  const editing = editId === undefined ? undefined : data?.find((row) => row.id === editId);

  const deleteParties = useMutation(trpc.interestedParties.deleteInterestedParties.mutationOptions({
    meta: { successMessage: msg`Interested party deleted successfully.`, skipErrorToast: true },
    onError: (error) => {
      toast({
        title: t`Error`,
        description: error.data?.reason === 'INTERESTED_PARTY_IS_ONLY_PARTY'
          ? t`A requirement is owed to nobody but this party. Give it another interested party first.`
          : error.message,
        variant: 'destructive',
        duration: 4000,
      });
    },
  }));

  const columns: Array<ColumnDefWithOptionsHeader<InterestedPartyRow, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: 280,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.name}</span>,
    },
    {
      id: 'requirementCount',
      accessorKey: 'requirementCount',
      header: t`Requirements`,
      size: 140,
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
      placeholder={t`Search interested parties...`}
      value={filters.search}
      onCommit={(search) => setFilters({ search })}
      clearLabel={t`Clear search`}
      className="w-80"
    />
  );
  const viewItems: Array<IconButtonGroupItem<'list' | 'graph'>> = [
    { value: 'list', icon: <Icon name="list" size={16} className="h-4 w-4" />, tooltip: t`List view` },
    { value: 'graph', icon: <Icon name="network" size={16} className="h-4 w-4" />, tooltip: t`Graph view` },
  ];
  const viewToggle = <IconButtonGroup items={viewItems} value={view} onChange={setView} />;

  return (
    <>
      {view === 'graph' ? (
        <div className="flex flex-col gap-4">
          <DataPageToolbar leftHeaderContent={searchField} viewToggle={viewToggle} onCreate={() => setCreateOpen(true)} />
          <RequirementsGraphCard
            organizationId={organizationId}
            requirements={data === undefined ? undefined : owed}
            parties={rows}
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
          storageKey="interested-parties"
          leftHeaderContent={searchField}
          viewToggle={viewToggle}
          onClickRow={({ original }) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId',
              params: { tenantId, organizationId, interestedPartyId: original.id },
            });
          }}
          onCreate={() => setCreateOpen(true)}
          onDeleteItems={(ids) => deleteParties.mutate(ids)}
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
            deleteParties.mutate([id]);
          }
        }}
        title={<Trans>Delete interested party</Trans>}
        description={<Trans>This will permanently delete this interested party and remove it from the requirements it is owed. It cannot be deleted while it is the only one of a requirement. This action cannot be undone.</Trans>}
      />

      <InterestedPartyDrawer organizationId={organizationId} open={createOpen} onClose={() => setCreateOpen(false)} />
      {editing !== undefined && (
        <InterestedPartyDrawer organizationId={organizationId} interestedParty={editing} open onClose={closeEdit} />
      )}
    </>
  );
};
