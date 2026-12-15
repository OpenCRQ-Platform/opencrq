import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useForm } from 'react-hook-form';
import type { PrimaryAssetFormPart, PrimaryAssetFormValues } from './primary-asset-form-fields';
import { DrawerForm, DrawerFormActions, FormDrawer, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { businessFunctionSuggestions, isReferenceTaken } from '../primary-asset-fields-utils';
import {
  businessResourceOptionsFrom,
  emptyPrimaryAssetFormValues,
  PrimaryAssetFormFields,
  primaryAssetFormValuesFrom,
  primaryAssetPartInputFrom,
  primaryAssetPartResolver,
} from './primary-asset-form-fields';

interface PrimaryAssetUpdateSheetProps {
  primaryAssetId: string,
  /** The card of the page whose fields the drawer edits, and the only ones it saves. */
  part: PrimaryAssetFormPart,
  open: boolean,
  onClose: () => void,
}

const PrimaryAssetUpdateForm: FunctionComponent<{ primaryAssetId: string, part: PrimaryAssetFormPart }> = ({ primaryAssetId, part }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: primaryAsset } = useQuery(trpc.primaryAssets.getPrimaryAsset.queryOptions({ id: primaryAssetId }));
  const { data: businessValueCategories } = useQuery(trpc.businessValueCategories.getBusinessValueCategories.queryOptions());
  const { data: scopeAssets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions(
    primaryAsset ? { organizationId: primaryAsset.organizationId } : skipToken,
  ));

  const updatePrimaryAsset = useMutation(trpc.primaryAssets.updatePrimaryAsset.mutationOptions({
    meta: { successMessage: msg`Primary asset updated successfully.` },
    onSuccess: () => {
      closeDrawer();
    },
  }));

  const form = useForm<PrimaryAssetFormValues>({
    resolver: primaryAssetPartResolver(part),
    // The fields read the durations on the render that receives the asset, before `values` is applied.
    defaultValues: emptyPrimaryAssetFormValues(),
    values: primaryAsset ? primaryAssetFormValuesFrom(primaryAsset) : undefined,
  });

  const onSubmit = (values: PrimaryAssetFormValues) => {
    if (part === 'details' && isReferenceTaken(scopeAssets ?? [], values.reference, primaryAssetId)) {
      form.setError('reference', { message: t`Another primary asset of this risk scope already uses this reference.` });
      return;
    }
    updatePrimaryAsset.mutate({
      id: primaryAssetId,
      ...primaryAssetPartInputFrom(values, part),
    });
  };

  if (!primaryAsset) {
    return null;
  }

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={updatePrimaryAsset.isPending} />}
    >
      <PrimaryAssetFormFields
        control={form.control}
        businessResourceOptions={businessResourceOptionsFrom(businessValueCategories ?? [])}
        businessFunctionSuggestions={businessFunctionSuggestions(scopeAssets ?? [])}
        part={part}
      />
    </DrawerForm>
  );
};

const updateSheetTitle = (part: PrimaryAssetFormPart, name: string): string => {
  switch (part) {
    case 'details': return i18n._({ id: 'Edit the details of {name}', message: 'Edit the details of {name}', values: { name } });
    case 'securityNeeds': return i18n._({ id: 'Edit the security needs of {name}', message: 'Edit the security needs of {name}', values: { name } });
    case 'recoveryObjectives': return i18n._({ id: 'Edit the recovery objectives of {name}', message: 'Edit the recovery objectives of {name}', values: { name } });
  }
};

export const PrimaryAssetUpdateSheet: FunctionComponent<PrimaryAssetUpdateSheetProps> = ({
  primaryAssetId,
  part,
  open,
  onClose,
}) => {
  const trpc = useTRPC();
  const { data: primaryAsset } = useQuery(trpc.primaryAssets.getPrimaryAsset.queryOptions({ id: primaryAssetId }));

  return (
    <FormDrawer
      title={updateSheetTitle(part, primaryAsset?.name ?? '')}
      open={open}
      onClose={onClose}
    >
      <PrimaryAssetUpdateForm primaryAssetId={primaryAssetId} part={part} />
    </FormDrawer>
  );
};
