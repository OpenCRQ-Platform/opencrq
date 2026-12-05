import { Icon } from '@filigran/design-system';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { useConfirmationDialog } from '../../../hooks/utils/use-confirmation-dialog';
import { useTRPC } from '../../../lib';

export const SupplierActionsMenu: FunctionComponent<{ supplierId: string }> = ({ supplierId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const deleteConfirmation = useConfirmationDialog();

  const deleteSuppliers = useMutation(trpc.suppliers.deleteSuppliers.mutationOptions({
    meta: { successMessage: msg`Supplier deleted successfully.` },
    onSuccess: () => {
      void navigate({ from: '/$tenantId/{-$organizationId}', to: 'suppliers' });
    },
  }));

  return (
    <>
      <IconActions className="h-9 w-9" icon={<Icon name="ellipsis-vertical" size={20} className="text-filigran-brand-primary" />} priority="secondary">
        <IconActionsItem
          startIcon={<Icon name="trash-2" size={16} />}
          onClick={() => deleteConfirmation.requestConfirmation(supplierId)}
        >
          <Trans>Delete</Trans>
        </IconActionsItem>
      </IconActions>
      <DeleteConfirmDialog
        open={deleteConfirmation.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            deleteConfirmation.cancel();
          }
        }}
        onConfirm={() => {
          const id = deleteConfirmation.confirm();
          if (id !== null) {
            deleteSuppliers.mutate([id]);
          }
        }}
        title={<Trans>Delete supplier</Trans>}
        description={<Trans>This will permanently delete this supplier. Its endpoints and their links to primary assets stay in place.</Trans>}
      />
    </>
  );
};
