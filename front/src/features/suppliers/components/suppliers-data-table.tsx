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
import { SupplierFormDrawer } from './supplier-form-drawer';

type SupplierRow = inferRouterOutputs<TRPCRouter>['suppliers']['getSuppliers'][number];

export const SuppliersDataTable: FunctionComponent = () => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const confirmationDialog = useConfirmationDialog();
  const { confirm, requestConfirmation } = confirmationDialog;
  const [isCreateOpen, setCreateOpen] = useState(false);

  const { data, isLoading } = useQuery(trpc.suppliers.getSuppliers.queryOptions());
  const deleteSuppliers = useMutation(trpc.suppliers.deleteSuppliers.mutationOptions({
    meta: { successMessage: msg`Supplier deleted successfully.` },
  }));

  const handleDeleteConfirm = () => {
    const id = confirm();
    if (id) {
      deleteSuppliers.mutate([id]);
    }
  };

  const handleNavigate = (id: string) => {
    void navigate({ from: '/$tenantId/{-$organizationId}', to: 'suppliers/$supplierId', params: { supplierId: id } });
  };

  const columns: Array<ColumnDefWithOptionsHeader<SupplierRow, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: 260,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.name}</span>,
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
          storageKey="suppliers"
          search={{ placeholder: t`Search suppliers...`, texts: (supplier) => [supplier.name, supplier.organizationName, supplier.description] }}
          onCreate={() => setCreateOpen(true)}
          onClickRow={(row) => handleNavigate(row.original.id)}
          onDeleteItems={(ids) => deleteSuppliers.mutate(ids)}
          emptyState={(
            <ListEmptyCard
              title={<Trans>Record your first supplier</Trans>}
              body={(
                <Trans>
                  Data sent to a supplier leaves your perimeter. Record the supplier, choose its endpoints among the assets
                  OpenAEV tests, and see which data reaches it.
                </Trans>
              )}
              actions={(
                <Button onClick={() => setCreateOpen(true)}>
                  <Trans>Create a supplier</Trans>
                </Button>
              )}
            />
          )}
        />
      </TooltipHintProvider>
      <SupplierFormDrawer open={isCreateOpen} onClose={() => setCreateOpen(false)} supplier={null} onSaved={handleNavigate} />
      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete supplier</Trans>}
        description={<Trans>This will permanently delete this supplier. Its endpoints and their links to primary assets stay in place.</Trans>}
      />
    </>
  );
};
