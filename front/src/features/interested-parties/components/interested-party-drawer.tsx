import type { InterestedPartyKind } from '@app/module/client';
import { Input } from '@filigran/design-system';
import { useToast } from '@filigran/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { DrawerForm, DrawerFormActions, FormDrawer, NullableTextarea, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { interestedPartyKindOptions } from '../interested-party-kind-labels';

const formSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().nullable(),
  kind: z.string().min(1),
});

type FormValues = z.infer<typeof formSchema>;

interface StoredInterestedParty {
  id: string,
  name: string,
  description: string | null,
  kind: InterestedPartyKind,
}

const InterestedPartyForm: FunctionComponent<{ organizationId: string, stored?: StoredInterestedParty }> = ({ organizationId, stored }) => {
  const trpc = useTRPC();
  const { toast } = useToast();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: stored?.name ?? '', description: stored?.description ?? null, kind: stored?.kind ?? 'customer' },
  });
  const options = interestedPartyKindOptions();
  const onError = (error: { data?: { reason?: string | null } | null, message: string }) => {
    toast({
      title: t`Error`,
      description: error.data?.reason === 'INTERESTED_PARTY_NAME_TAKEN'
        ? t`An interested party with this name already exists in the risk scope.`
        : error.message,
      variant: 'destructive',
      duration: 2000,
    });
  };

  const create = useMutation(trpc.interestedParties.createInterestedParty.mutationOptions({
    meta: { successMessage: msg`Interested party created successfully.`, skipErrorToast: true },
    onSuccess: () => closeDrawer(),
    onError,
  }));
  const update = useMutation(trpc.interestedParties.updateInterestedParty.mutationOptions({
    meta: { successMessage: msg`Interested party updated successfully.`, skipErrorToast: true },
    onSuccess: () => closeDrawer(),
    onError,
  }));
  const pending = create.isPending || update.isPending;

  const onSubmit = (values: FormValues) => {
    const kind = options.find((option) => option.value === values.kind)?.value ?? 'other';
    const fields = { name: values.name, description: values.description, kind };
    if (stored === undefined) {
      create.mutate({ id: uuidv7(), organizationId, ...fields });
    } else {
      update.mutate({ id: stored.id, ...fields });
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={stored === undefined
        ? <DrawerFormActions isPending={pending} submitLabel={t`Create`} pendingLabel={t`Creating...`} />
        : <DrawerFormActions isPending={pending} />}
    >
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Input {...field} label={t`Name`} placeholder={t`e.g. key customers`} required error={fieldState.error?.message} />
        )}
      />
      <Controller
        control={form.control}
        name="kind"
        render={({ field, fieldState }) => (
          <SingleSelectField
            options={options}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            clearable={false}
            required
            label={t`Kind`}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={form.control}
        name="description"
        render={({ field, fieldState }) => (
          <NullableTextarea value={field.value} onChange={field.onChange} label={t`Description`} error={fieldState.error?.message} />
        )}
      />
    </DrawerForm>
  );
};

interface InterestedPartyDrawerProps {
  organizationId: string,
  /** Absent to create one. */
  interestedParty?: StoredInterestedParty,
  open: boolean,
  onClose: () => void,
}

export const InterestedPartyDrawer: FunctionComponent<InterestedPartyDrawerProps> = ({ organizationId, interestedParty, open, onClose }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={interestedParty === undefined
      ? t`Create a new interested party`
      : i18n._({ id: 'Edit {name}', message: 'Edit {name}', values: { name: interestedParty.name } })}
  >
    <InterestedPartyForm organizationId={organizationId} stored={interestedParty} />
  </FormDrawer>
);
