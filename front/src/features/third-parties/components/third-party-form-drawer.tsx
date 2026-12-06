import { THIRD_PARTY_DESCRIPTION_MAX_LENGTH, THIRD_PARTY_NAME_MAX_LENGTH } from '@app/module/client';
import { Input } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { DrawerForm, DrawerFormActions, FormDrawer, NullableTextarea, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { ThreatIntelOrganizationField } from './threat-intel-organization-field';

const getThirdPartySchema = () => z.object({
  name: z.string().trim().min(1, t`Enter a name`).max(THIRD_PARTY_NAME_MAX_LENGTH),
  description: z.string().max(THIRD_PARTY_DESCRIPTION_MAX_LENGTH).nullable(),
  organization: z.object({ stixId: z.string(), name: z.string() }).nullable(),
});

type ThirdPartyValues = z.infer<ReturnType<typeof getThirdPartySchema>>;

export interface EditedThirdParty {
  id: string,
  name: string,
  description: string | null,
  openctiOrganizationStixId: string | null,
  organizationName: string | null,
}

const valuesOf = (thirdParty: EditedThirdParty | null): ThirdPartyValues => ({
  name: thirdParty?.name ?? '',
  description: thirdParty?.description ?? null,
  organization: thirdParty?.openctiOrganizationStixId == null
    ? null
    : { stixId: thirdParty.openctiOrganizationStixId, name: thirdParty.organizationName ?? thirdParty.openctiOrganizationStixId },
});

const ThirdPartyForm: FunctionComponent<{
  thirdParty: EditedThirdParty | null,
  onSaved?: (id: string) => void,
}> = ({ thirdParty, onSaved }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<ThirdPartyValues>({
    resolver: zodResolver(getThirdPartySchema()),
    defaultValues: valuesOf(thirdParty),
  });

  const createThirdParty = useMutation(trpc.thirdParties.createThirdParty.mutationOptions({
    meta: { successMessage: msg`Third party created successfully.` },
  }));
  const updateThirdParty = useMutation(trpc.thirdParties.updateThirdParty.mutationOptions({
    meta: { successMessage: msg`Third party updated successfully.` },
  }));

  const onSubmit = ({ name, description, organization }: ThirdPartyValues) => {
    const values = { name, description, openctiOrganizationStixId: organization?.stixId ?? null };
    const done = (id: string) => {
      closeDrawer();
      onSaved?.(id);
    };
    if (thirdParty === null) {
      const id = uuidv7();
      createThirdParty.mutate({ id, ...values }, { onSuccess: () => done(id) });
    } else {
      updateThirdParty.mutate({ id: thirdParty.id, ...values }, { onSuccess: () => done(thirdParty.id) });
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={(
        <DrawerFormActions
          isPending={createThirdParty.isPending || updateThirdParty.isPending}
          submitLabel={thirdParty === null ? t`Create` : t`Save`}
        />
      )}
    >
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Input {...field} label={t`Name`} required maxLength={THIRD_PARTY_NAME_MAX_LENGTH} error={fieldState.error?.message} />
        )}
      />
      <Controller
        control={form.control}
        name="description"
        render={({ field, fieldState }) => (
          <NullableTextarea {...field} rows={4} label={t`Description`} placeholder={t`What the third party does for you, and which data it receives.`} error={fieldState.error?.message} />
        )}
      />
      <Controller
        control={form.control}
        name="organization"
        render={({ field, fieldState }) => (
          <ThreatIntelOrganizationField
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            error={fieldState.error?.message}
          />
        )}
      />
    </DrawerForm>
  );
};

/** Creates a third party when given none, edits it otherwise. */
export const ThirdPartyFormDrawer: FunctionComponent<{
  open: boolean,
  onClose: () => void,
  thirdParty: EditedThirdParty | null,
  onSaved?: (id: string) => void,
}> = ({ open, onClose, thirdParty, onSaved }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={thirdParty === null ? t`Create a third party` : t`Edit the third party`}
  >
    {open && <ThirdPartyForm thirdParty={thirdParty} onSaved={onSaved} />}
  </FormDrawer>
);
