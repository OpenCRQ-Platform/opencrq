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

export const ThirdPartyActionsMenu: FunctionComponent<{ thirdPartyId: string }> = ({ thirdPartyId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const deleteConfirmation = useConfirmationDialog();

  const deleteThirdParties = useMutation(trpc.thirdParties.deleteThirdParties.mutationOptions({
    meta: { successMessage: msg`Third party deleted successfully.` },
    onSuccess: () => {
      void navigate({ from: '/$tenantId/{-$organizationId}', to: 'third-parties' });
    },
  }));

  return (
    <>
      <IconActions className="h-9 w-9" icon={<Icon name="ellipsis-vertical" size={20} className="text-filigran-brand-primary" />} priority="secondary">
        <IconActionsItem
          startIcon={<Icon name="trash-2" size={16} />}
          onClick={() => deleteConfirmation.requestConfirmation(thirdPartyId)}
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
            deleteThirdParties.mutate([id]);
          }
        }}
        title={<Trans>Delete third party</Trans>}
        description={<Trans>This will permanently delete this third party. Its endpoints and their links to primary assets stay in place.</Trans>}
      />
    </>
  );
};
