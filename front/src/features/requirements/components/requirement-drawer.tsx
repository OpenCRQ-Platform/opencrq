import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import type { RequirementFormValues } from './requirement-form-fields';
import { DrawerForm, DrawerFormActions, FormDrawer, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { businessResourceName } from '../../business-value-categories';
import { emptyRequirementFormValues, RequirementFormFields, requirementFormSchema, requirementFormValuesFrom } from './requirement-form-fields';

const useRequirementOptions = (organizationId: string) => {
  const trpc = useTRPC();
  const { data: primaryAssets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const { data: categories } = useQuery(trpc.businessValueCategories.getBusinessValueCategories.queryOptions());
  const { data: lossDrivers } = useQuery(trpc.lossDrivers.getLossDrivers.queryOptions());
  return {
    primaryAssetOptions: (primaryAssets ?? []).map((asset) => ({ label: asset.name, value: asset.id })),
    businessResourceOptions: (categories ?? []).map((category) => ({ label: businessResourceName(category), value: category.id })),
    lossDriverOptions: (lossDrivers ?? []).map((driver) => ({ label: driver.name, value: driver.id })),
  };
};

interface RequirementCreateFormProps {
  organizationId: string,
  /** The targets the new requirement starts with. */
  primaryAssetIds: Array<string>,
  /** Set above the fields. */
  lead?: ReactNode,
}

/** Must be mounted inside a `FormDrawer`, which it closes once the requirement is created. */
export const RequirementCreateForm: FunctionComponent<RequirementCreateFormProps> = ({ organizationId, primaryAssetIds, lead }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const options = useRequirementOptions(organizationId);
  const form = useForm<RequirementFormValues>({
    resolver: zodResolver(requirementFormSchema),
    defaultValues: { ...emptyRequirementFormValues(), primaryAssetIds },
  });

  const createRequirement = useMutation(trpc.requirements.createRequirement.mutationOptions({
    meta: { successMessage: msg`Requirement created successfully.` },
    onSuccess: () => closeDrawer(),
  }));

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => createRequirement.mutate({ id: uuidv7(), organizationId, ...values })}
      footer={<DrawerFormActions isPending={createRequirement.isPending} submitLabel={t`Create`} pendingLabel={t`Creating...`} />}
    >
      {lead}
      <RequirementFormFields control={form.control} organizationId={organizationId} {...options} />
    </DrawerForm>
  );
};

/**
 * Mounted once the requirement is loaded: a form built before it would render its fields with no
 * value. `values` then follows a refetch, which a cached copy opened right after a save is waiting on.
 */
const RequirementUpdateFormFields: FunctionComponent<{ requirementId: string, organizationId: string, stored: RequirementFormValues }> = ({
  requirementId, organizationId, stored,
}) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const options = useRequirementOptions(organizationId);
  const form = useForm<RequirementFormValues>({
    resolver: zodResolver(requirementFormSchema),
    defaultValues: stored,
    values: stored,
    resetOptions: { keepDirtyValues: true },
  });

  const updateRequirement = useMutation(trpc.requirements.updateRequirement.mutationOptions({
    meta: { successMessage: msg`Requirement updated successfully.` },
    onSuccess: () => closeDrawer(),
  }));

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => updateRequirement.mutate({ id: requirementId, ...values })}
      footer={<DrawerFormActions isPending={updateRequirement.isPending} />}
    >
      <RequirementFormFields control={form.control} organizationId={organizationId} {...options} />
    </DrawerForm>
  );
};

const RequirementUpdateForm: FunctionComponent<{ requirementId: string, organizationId: string }> = ({ requirementId, organizationId }) => {
  const trpc = useTRPC();
  const { data: requirement } = useQuery(trpc.requirements.getRequirement.queryOptions({ id: requirementId }));
  if (!requirement) {
    return null;
  }
  return (
    <RequirementUpdateFormFields
      requirementId={requirementId}
      organizationId={organizationId}
      stored={requirementFormValuesFrom(requirement)}
    />
  );
};

const NO_PRIMARY_ASSETS: Array<string> = [];

interface RequirementDrawerProps {
  organizationId: string,
  /** Absent to create one. */
  requirement?: { id: string, name: string },
  open: boolean,
  onClose: () => void,
}

export const RequirementDrawer: FunctionComponent<RequirementDrawerProps> = ({ organizationId, requirement, open, onClose }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={requirement === undefined
      ? t`Create a new requirement`
      : i18n._({ id: 'Edit {name}', message: 'Edit {name}', values: { name: requirement.name } })}
  >
    {requirement === undefined
      ? <RequirementCreateForm organizationId={organizationId} primaryAssetIds={NO_PRIMARY_ASSETS} />
      : <RequirementUpdateForm requirementId={requirement.id} organizationId={organizationId} />}
  </FormDrawer>
);
