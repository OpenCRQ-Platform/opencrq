import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import {
  DrawerFormActions,
  DrawerFormBody,
  DrawerLoading,
  FormDrawer,
  isDeliberateSubmit,
  useFormDrawerContext,
  useFormDrawerDirtyState,
} from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { DeclaredEstateQuestionnaire, useDeclaredEstateForm } from '../../declared-estate';

const DeclaredEstateBody: FunctionComponent<{ organizationId: string }> = ({ organizationId }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const estate = useDeclaredEstateForm(organizationId);
  const { data: comparison } = useQuery(trpc.declaredEstate.comparison.queryOptions({ organizationId }));
  useFormDrawerDirtyState(estate.isDirty);

  // The drafts start empty and take the stored rows only when they land: a save before then
  // would not know what the reader changed.
  if (estate.isLoading) {
    return <DrawerLoading />;
  }

  return (
    <DrawerFormBody
      onSubmit={(event) => {
        event.preventDefault();
        if (!isDeliberateSubmit(event.nativeEvent.submitter) || estate.hasErrors) {
          return;
        }
        // The write raises its own error toast; catching here only keeps the rejection handled.
        void estate.save().then(closeDrawer).catch(() => undefined);
      }}
    >
      <DeclaredEstateQuestionnaire
        drafts={estate.drafts}
        onChange={estate.setDraft}
        measured={comparison === undefined ? undefined : new Map(comparison.kinds.map((entry) => [entry.kind, entry.measured]))}
      />
      <DrawerFormActions isPending={estate.isSaving} disabled={!estate.isDirty || estate.hasErrors} submitLabel={t`Save`} />
    </DrawerFormBody>
  );
};

interface DeclaredEstateSourceDrawerProps {
  organizationId: string,
  open: boolean,
  onClose: () => void,
}

/** The scope's declared estate, saved the way the scope drawer's Declared estate tab saves it. */
export const DeclaredEstateSourceDrawer: FunctionComponent<DeclaredEstateSourceDrawerProps> = ({ organizationId, open, onClose }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={t`Declared estate`}
    size="lg"
  >
    {open && <DeclaredEstateBody organizationId={organizationId} />}
  </FormDrawer>
);
