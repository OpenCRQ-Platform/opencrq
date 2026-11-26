import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { SelectFieldOption } from '../../../components/shared';
import { DrawerForm, DrawerFormActions, FormDrawer, MultiSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';

const linkRequirementsSchema = z.object({ requirementIds: z.array(z.string()).min(1) });
type LinkRequirementsValues = z.infer<typeof linkRequirementsSchema>;

interface LinkRequirementsFormProps {
  primaryAssetId: string,
  options: Array<SelectFieldOption>,
}

const LinkRequirementsForm: FunctionComponent<LinkRequirementsFormProps> = ({ primaryAssetId, options }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<LinkRequirementsValues>({
    resolver: zodResolver(linkRequirementsSchema),
    defaultValues: { requirementIds: [] },
  });
  const linkPrimaryAsset = useMutation(trpc.requirements.linkPrimaryAsset.mutationOptions({
    meta: { successMessage: msg`Requirements linked successfully.` },
    onSuccess: () => closeDrawer(),
  }));

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => linkPrimaryAsset.mutate({ primaryAssetId, requirementIds: values.requirementIds })}
      footer={<DrawerFormActions isPending={linkPrimaryAsset.isPending} submitLabel={t`Link`} pendingLabel={t`Linking...`} />}
    >
      <Controller
        control={form.control}
        name="requirementIds"
        render={({ field, fieldState }) => (
          <MultiSelectField
            options={options}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            label={t`Requirements`}
            placeholder={t`Search requirements`}
            emptyMessage={t`No requirement left to link`}
            error={fieldState.error === undefined ? undefined : t`Pick at least one requirement`}
            required
          />
        )}
      />
    </DrawerForm>
  );
};

interface LinkRequirementsDrawerProps {
  open: boolean,
  onClose: () => void,
  primaryAssetId: string,
  primaryAssetName: string,
  /** The requirements of the risk scope not naming the asset yet. */
  candidates: ReadonlyArray<{ id: string, name: string }>,
}

/** Makes existing requirements name the asset, several at once. */
export const LinkRequirementsDrawer: FunctionComponent<LinkRequirementsDrawerProps> = ({ open, onClose, primaryAssetId, primaryAssetName, candidates }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={i18n._({ id: 'Link requirements to {name}', message: 'Link requirements to {name}', values: { name: primaryAssetName } })}
  >
    {open && <LinkRequirementsForm primaryAssetId={primaryAssetId} options={candidates.map((candidate) => ({ label: candidate.name, value: candidate.id }))} />}
  </FormDrawer>
);
