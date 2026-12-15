import { Button, Icon } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ConfirmDialog } from '../../../components/shared';
import { EvidenceStateDialog } from '../../supporting-assets/components/evidence-state-dialog';
import { WithdrawEntryDialog } from '../../supporting-assets/components/withdraw-entry-dialog';
import { useConfirmationDialog } from '../../../hooks/utils/use-confirmation-dialog';
import { useTRPC } from '../../../lib';

interface FindingStateActionsProps {
  evidenceId: string,
  currentState: 'applicable' | 'dismissed',
  /** True once a person has set the state by hand, which is what a resync hands back to automation. */
  isManuallySet: boolean,
  /** A finding nobody syncs has no automation to hand control back to, so it is offered no resync. */
  isConnectorBacked: boolean,
  /** True while the observation a person entered by hand is open, whoever else reports the finding. */
  hasOpenHandEntry: boolean,
}

/** Set aside, mark applicable, resync and close an entry by hand, acting in place on whichever finding page hosts them. */
export const FindingStateActions: FunctionComponent<FindingStateActionsProps> = ({
  evidenceId,
  currentState,
  isManuallySet,
  isConnectorBacked,
  hasOpenHandEntry,
}) => {
  const trpc = useTRPC();
  const [stateDialogOpen, setStateDialogOpen] = useState(false);
  const resetConfirmation = useConfirmationDialog();
  const closeEntryConfirmation = useConfirmationDialog();

  const resetEvidenceState = useMutation(trpc.supportingAssets.resetEvidenceState.mutationOptions({
    meta: { successMessage: msg`Finding resynced with the connector successfully.` },
  }));

  const closeEvidenceEntry = useMutation(trpc.supportingAssets.closeEvidenceEntry.mutationOptions({
    meta: { successMessage: msg`Entry by hand withdrawn successfully.` },
  }));

  const toggleTarget = currentState === 'applicable' ? 'dismissed' : 'applicable';

  return (
    <>
      {isManuallySet && isConnectorBacked && (
        <Button
          size="sm"
          priority="tertiary"
          startIcon={<Icon name="rotate-ccw" size={16} />}
          onClick={() => resetConfirmation.requestConfirmation(evidenceId)}
        >
          <Trans>Resync with connector</Trans>
        </Button>
      )}
      <Button
        size="sm"
        priority="secondary"
        startIcon={<Icon name={currentState === 'applicable' ? 'circle-x' : 'circle-check'} size={16} />}
        onClick={() => setStateDialogOpen(true)}
      >
        {currentState === 'applicable' ? t({ message: 'Set aside', context: 'action' }) : t`Mark applicable`}
      </Button>
      {hasOpenHandEntry && (
        <Button
          size="sm"
          priority="tertiary"
          startIcon={<Icon name="circle-check" size={16} />}
          onClick={() => closeEntryConfirmation.requestConfirmation(evidenceId)}
        >
          <Trans>Withdraw entry by hand</Trans>
        </Button>
      )}

      <EvidenceStateDialog
        open={stateDialogOpen}
        onOpenChange={setStateDialogOpen}
        evidenceId={evidenceId}
        targetState={toggleTarget}
      />

      <ConfirmDialog
        open={resetConfirmation.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            resetConfirmation.cancel();
          }
        }}
        onConfirm={() => {
          resetConfirmation.confirm();
          resetEvidenceState.mutate({ evidenceId });
        }}
        title={<Trans>Resync with connector</Trans>}
        description={<Trans>The next connector sync will be free to update this finding's state again.</Trans>}
        submitButtonText={<Trans>Resync</Trans>}
      />

      <WithdrawEntryDialog
        open={closeEntryConfirmation.isOpen}
        onCancel={closeEntryConfirmation.cancel}
        onConfirm={() => {
          closeEntryConfirmation.confirm();
          closeEvidenceEntry.mutate({ evidenceId });
        }}
      />
    </>
  );
};
