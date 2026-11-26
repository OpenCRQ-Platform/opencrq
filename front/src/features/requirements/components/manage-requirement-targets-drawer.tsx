import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { GraphRequirement } from '../requirements-graph-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, MultiSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { businessResourceName } from '../../business-value-categories';

const targetsSchema = z.object({
  primaryAssetIds: z.array(z.string()),
  businessValueCategoryIds: z.array(z.string()),
}).refine((values) => values.primaryAssetIds.length + values.businessValueCategoryIds.length > 0, { path: ['primaryAssetIds'] });
type TargetsValues = z.infer<typeof targetsSchema>;

interface TargetsFormProps {
  requirement: GraphRequirement,
  organizationId: string,
}

const TargetsForm: FunctionComponent<TargetsFormProps> = ({ requirement, organizationId }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: primaryAssets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const { data: categories } = useQuery(trpc.businessValueCategories.getBusinessValueCategories.queryOptions());
  const form = useForm<TargetsValues>({
    resolver: zodResolver(targetsSchema),
    defaultValues: {
      primaryAssetIds: requirement.primaryAssets.map((asset) => asset.id),
      businessValueCategoryIds: requirement.businessValueCategories.map((category) => category.id),
    },
  });
  const update = useMutation(trpc.requirements.updateRequirementLinks.mutationOptions({
    meta: { successMessage: msg`Targets updated successfully.` },
    onSuccess: () => closeDrawer(),
  }));

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => update.mutate({ id: requirement.id, targets: values })}
      footer={<DrawerFormActions isPending={update.isPending} submitLabel={t`Save`} pendingLabel={t`Saving...`} />}
    >
      <Controller
        control={form.control}
        name="primaryAssetIds"
        render={({ field, fieldState }) => (
          <MultiSelectField
            options={(primaryAssets ?? []).map((asset) => ({ label: asset.name, value: asset.id }))}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            label={t`Primary assets`}
            placeholder={t`Select primary assets`}
            emptyMessage={t`No primary assets found`}
            error={fieldState.error === undefined ? undefined : t`Choose at least one primary asset or business resource`}
          />
        )}
      />
      <Controller
        control={form.control}
        name="businessValueCategoryIds"
        render={({ field }) => (
          <MultiSelectField
            options={(categories ?? []).map((category) => ({ label: businessResourceName(category), value: category.id }))}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            label={t`Business resources`}
            placeholder={t`Every primary asset carrying one of them`}
            emptyMessage={t`No business resources found`}
          />
        )}
      />
    </DrawerForm>
  );
};

interface ManageRequirementTargetsDrawerProps {
  open: boolean,
  onClose: () => void,
  requirement: GraphRequirement,
  organizationId: string,
}

/** Adds or removes the primary assets and business resources a requirement targets, keeping at least one. */
export const ManageRequirementTargetsDrawer: FunctionComponent<ManageRequirementTargetsDrawerProps> = ({ open, onClose, requirement, organizationId }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={i18n._({ id: 'Targets of {name}', message: 'Targets of {name}', values: { name: requirement.name } })}
  >
    {open && <TargetsForm requirement={requirement} organizationId={organizationId} />}
  </FormDrawer>
);
