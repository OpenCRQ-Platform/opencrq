import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Button, Icon } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { CutText, TooltipHintProvider } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { ListEmptyCard } from '../../../components/ui/list-empty-card';
import { useConfirmationDialog } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { thirdPartyRelationshipLabel, thirdPartyRelationshipOptions } from '../third-party-relationship-label';
import { ThirdPartyFormDrawer } from './third-party-form-drawer';

type ThirdPartyRow = inferRouterOutputs<TRPCRouter>['thirdParties']['getThirdParties'][number];

export const ThirdPartiesDataTable: FunctionComponent = () => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const confirmationDialog = useConfirmationDialog();
  const { confirm, requestConfirmation } = confirmationDialog;
  const [isCreateOpen, setCreateOpen] = useState(false);

  const { data, isLoading } = useQuery(trpc.thirdParties.getThirdParties.queryOptions());
  const deleteThirdParties = useMutation(trpc.thirdParties.deleteThirdParties.mutationOptions({
    meta: { successMessage: msg`Third party deleted successfully.` },
  }));

  const handleDeleteConfirm = () => {
    const id = confirm();
    if (id) {
      deleteThirdParties.mutate([id]);
    }
  };

  const handleNavigate = (id: string) => {
    void navigate({ from: '/$tenantId/{-$organizationId}', to: 'third-parties/$thirdPartyId', params: { thirdPartyId: id } });
  };

  const columns: Array<ColumnDefWithOptionsHeader<ThirdPartyRow, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: 260,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.name}</span>,
    },
    {
      id: 'relationship',
      header: t`Relationship`,
      size: 160,
      accessorFn: (row) => thirdPartyRelationshipLabel(row.relationship),
    },
    {
      id: 'organization',
      header: t`Threat intelligence organization`,
      size: 240,
      accessorFn: (row) => row.organizationName ?? '',
      cell: ({ row }): ReactElement => <span>{row.original.organizationName ?? <EmptyValue />}</span>,
    },
    {
      id: 'endpointCount',
      accessorKey: 'endpointCount',
      header: t`Endpoints`,
      size: 120,
    },
    {
      id: 'description',
      header: t`Description`,
      size: 320,
      accessorFn: (row) => row.description ?? '',
      cell: ({ row }): ReactElement => {
        const description = row.original.description ?? '';
        return description === '' ? <EmptyValue /> : <CutText value={description} className="max-w-[288px]" />;
      },
    },
    {
      id: 'actions',
      enableHiding: false,
      enableResizing: false,
      cell: ({ row }): ReactElement => (
        <div className="flex items-center justify-end">
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
            <IconActionsItem
              onClick={(event) => {
                event.stopPropagation();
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

  return (
    <>
      <TooltipHintProvider>
        <DataPageLayout
          data={data ?? []}
          columns={columns}
          isLoading={isLoading}
          storageKey="thirdParties"
          search={{
            placeholder: t`Search third parties...`,
            texts: (thirdParty) => [thirdParty.name, thirdParty.organizationName, thirdParty.description, ...thirdParty.domains],
          }}
          filters={[{
            id: 'relationship',
            label: t`Relationship`,
            allLabel: t`All relationships`,
            options: thirdPartyRelationshipOptions(),
            valueOf: (thirdParty) => thirdParty.relationship,
          }]}
          onCreate={() => setCreateOpen(true)}
          onClickRow={(row) => handleNavigate(row.original.id)}
          onDeleteItems={(ids) => deleteThirdParties.mutate(ids)}
          emptyState={(
            <ListEmptyCard
              title={<Trans>Record your first third party</Trans>}
              body={(
                <Trans>
                  Data sent to a third party leaves your perimeter. Record the third party, choose its endpoints among the assets
                  OpenAEV tests, and see which data reaches it.
                </Trans>
              )}
              actions={(
                <Button onClick={() => setCreateOpen(true)}>
                  <Trans>Create a third party</Trans>
                </Button>
              )}
            />
          )}
        />
      </TooltipHintProvider>
      <ThirdPartyFormDrawer open={isCreateOpen} onClose={() => setCreateOpen(false)} thirdParty={null} onSaved={handleNavigate} />
      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete third party</Trans>}
        description={<Trans>This will permanently delete this third party. Its endpoints and their links to primary assets stay in place.</Trans>}
      />
    </>
  );
};
