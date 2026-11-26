import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { GraphRequirement } from '../requirements-graph-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { InterestedPartiesField } from '../../interested-parties/components/interested-parties-field';

const partiesSchema = z.object({ interestedPartyIds: z.array(z.string()).min(1) });
type PartiesValues = z.infer<typeof partiesSchema>;

interface PartiesFormProps {
  requirement: GraphRequirement,
  organizationId: string,
}

const PartiesForm: FunctionComponent<PartiesFormProps> = ({ requirement, organizationId }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<PartiesValues>({
    resolver: zodResolver(partiesSchema),
    defaultValues: { interestedPartyIds: requirement.interestedParties.map((party) => party.id) },
  });
  const update = useMutation(trpc.requirements.updateRequirementLinks.mutationOptions({
    meta: { successMessage: msg`Interested parties updated successfully.` },
    onSuccess: () => closeDrawer(),
  }));

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => update.mutate({ id: requirement.id, interestedPartyIds: values.interestedPartyIds })}
      footer={<DrawerFormActions isPending={update.isPending} submitLabel={t`Save`} pendingLabel={t`Saving...`} />}
    >
      <Controller
        control={form.control}
        name="interestedPartyIds"
        render={({ field, fieldState }) => (
          <InterestedPartiesField
            organizationId={organizationId}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            error={fieldState.error === undefined ? undefined : t`Pick at least one interested party`}
          />
        )}
      />
    </DrawerForm>
  );
};

interface ManageRequirementPartiesDrawerProps {
  open: boolean,
  onClose: () => void,
  requirement: GraphRequirement,
  organizationId: string,
}

/** Who a requirement is owed to: links existing parties, unlinks them, or names a new one, keeping at least one. */
export const ManageRequirementPartiesDrawer: FunctionComponent<ManageRequirementPartiesDrawerProps> = ({ open, onClose, requirement, organizationId }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={i18n._({ id: 'Interested parties of {name}', message: 'Interested parties of {name}', values: { name: requirement.name } })}
  >
    {open && <PartiesForm requirement={requirement} organizationId={organizationId} />}
  </FormDrawer>
);
