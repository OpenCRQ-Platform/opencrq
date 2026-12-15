import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { ConfirmDialog } from '../../../components/shared/confirm-dialog';

interface NoLongerPresentDialogProps {
  open: boolean,
  onCancel: () => void,
  onConfirm: () => void,
}

/** Confirms that a finding entered by hand is no longer there, which keeps the finding and its history. */
export const NoLongerPresentDialog: FunctionComponent<NoLongerPresentDialogProps> = ({ open, onCancel, onConfirm }) => (
  <ConfirmDialog
    open={open}
    onOpenChange={(isOpen) => {
      if (!isOpen) {
        onCancel();
      }
    }}
    onConfirm={onConfirm}
    title={<Trans>No longer present</Trans>}
    description={(
      <Trans>
        The finding entered by hand is marked as no longer present. It stays on the asset with its
        history, and reads as resolved unless a connector still reports it. Entering it again reopens it.
      </Trans>
    )}
    submitButtonText={<Trans>No longer present</Trans>}
  />
);
