import { SUPPLIER_DESCRIPTION_MAX_LENGTH, SUPPLIER_NAME_MAX_LENGTH } from '@app/module/client';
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

const getSupplierSchema = () => z.object({
  name: z.string().trim().min(1, t`Enter a name`).max(SUPPLIER_NAME_MAX_LENGTH),
  description: z.string().max(SUPPLIER_DESCRIPTION_MAX_LENGTH).nullable(),
  organization: z.object({ stixId: z.string(), name: z.string() }).nullable(),
});

type SupplierValues = z.infer<ReturnType<typeof getSupplierSchema>>;

export interface EditedSupplier {
  id: string,
  name: string,
  description: string | null,
  openctiOrganizationStixId: string | null,
  organizationName: string | null,
}

const valuesOf = (supplier: EditedSupplier | null): SupplierValues => ({
  name: supplier?.name ?? '',
  description: supplier?.description ?? null,
  organization: supplier?.openctiOrganizationStixId == null
    ? null
    : { stixId: supplier.openctiOrganizationStixId, name: supplier.organizationName ?? supplier.openctiOrganizationStixId },
});

const SupplierForm: FunctionComponent<{
  supplier: EditedSupplier | null,
  onSaved?: (id: string) => void,
}> = ({ supplier, onSaved }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<SupplierValues>({
    resolver: zodResolver(getSupplierSchema()),
    defaultValues: valuesOf(supplier),
  });

  const createSupplier = useMutation(trpc.suppliers.createSupplier.mutationOptions({
    meta: { successMessage: msg`Supplier created successfully.` },
  }));
  const updateSupplier = useMutation(trpc.suppliers.updateSupplier.mutationOptions({
    meta: { successMessage: msg`Supplier updated successfully.` },
  }));

  const onSubmit = ({ name, description, organization }: SupplierValues) => {
    const values = { name, description, openctiOrganizationStixId: organization?.stixId ?? null };
    const done = (id: string) => {
      closeDrawer();
      onSaved?.(id);
    };
    if (supplier === null) {
      const id = uuidv7();
      createSupplier.mutate({ id, ...values }, { onSuccess: () => done(id) });
    } else {
      updateSupplier.mutate({ id: supplier.id, ...values }, { onSuccess: () => done(supplier.id) });
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={(
        <DrawerFormActions
          isPending={createSupplier.isPending || updateSupplier.isPending}
          submitLabel={supplier === null ? t`Create` : t`Save`}
        />
      )}
    >
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Input {...field} label={t`Name`} required maxLength={SUPPLIER_NAME_MAX_LENGTH} error={fieldState.error?.message} />
        )}
      />
      <Controller
        control={form.control}
        name="description"
        render={({ field, fieldState }) => (
          <NullableTextarea {...field} rows={4} label={t`Description`} placeholder={t`What the supplier does for you, and which data it receives.`} error={fieldState.error?.message} />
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

/** Creates a supplier when given none, edits it otherwise. */
export const SupplierFormDrawer: FunctionComponent<{
  open: boolean,
  onClose: () => void,
  supplier: EditedSupplier | null,
  onSaved?: (id: string) => void,
}> = ({ open, onClose, supplier, onSaved }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={supplier === null ? t`Create a supplier` : t`Edit the supplier`}
  >
    {open && <SupplierForm supplier={supplier} onSaved={onSaved} />}
  </FormDrawer>
);
