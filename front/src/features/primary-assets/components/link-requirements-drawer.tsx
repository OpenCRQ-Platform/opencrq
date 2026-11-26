import { Button, Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Plus } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { SelectFieldOption } from '../../../components/shared';
import { DrawerForm, DrawerFormActions, FormDrawer, MultiSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { RequirementCreateForm } from '../../requirements/components/requirement-drawer';

const linkRequirementsSchema = z.object({ requirementIds: z.array(z.string()).min(1) });
type LinkRequirementsValues = z.infer<typeof linkRequirementsSchema>;

interface LinkRequirementsFormProps {
  primaryAssetId: string,
  options: Array<SelectFieldOption>,
  onCreate: () => void,
}

const LinkRequirementsForm: FunctionComponent<LinkRequirementsFormProps> = ({ primaryAssetId, options, onCreate }) => {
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
      <div className="flex flex-wrap items-center gap-x-1">
        <Text variant="content-compact" className="whitespace-nowrap text-muted-foreground"><Trans>The requirement does not exist yet?</Trans></Text>
        <Button type="button" priority="tertiary" size="sm" startIcon={<Plus className="size-4" aria-hidden />} onClick={onCreate}>
          <Trans>Create a requirement</Trans>
        </Button>
      </div>
    </DrawerForm>
  );
};

interface LinkRequirementsDrawerProps {
  open: boolean,
  onClose: () => void,
  organizationId: string,
  primaryAssetId: string,
  primaryAssetName: string,
  /** The requirements of the risk scope not naming the asset yet. */
  candidates: ReadonlyArray<{ id: string, name: string }>,
}

type Mode = 'link' | 'create';

const drawerTitle = (mode: Mode, name: string): string => (mode === 'link'
  ? i18n._({ id: 'Link requirements to {name}', message: 'Link requirements to {name}', values: { name } })
  : i18n._({ id: 'Create a requirement for {name}', message: 'Create a requirement for {name}', values: { name } }));

/** Makes existing requirements name the asset, several at once, or creates one naming it. */
export const LinkRequirementsDrawer: FunctionComponent<LinkRequirementsDrawerProps> = ({ open, onClose, organizationId, primaryAssetId, primaryAssetName, candidates }) => {
  const [mode, setMode] = useState<Mode>('link');
  const close = (): void => {
    setMode('link');
    onClose();
  };
  return (
    <FormDrawer open={open} onClose={close} title={drawerTitle(mode, primaryAssetName)}>
      {open && mode === 'link' && (
        <LinkRequirementsForm
          primaryAssetId={primaryAssetId}
          options={candidates.map((candidate) => ({ label: candidate.name, value: candidate.id }))}
          onCreate={() => setMode('create')}
        />
      )}
      {open && mode === 'create' && (
        <RequirementCreateForm
          organizationId={organizationId}
          primaryAssetIds={[primaryAssetId]}
          lead={(
            <div>
              <Button type="button" priority="tertiary" size="sm" startIcon={<ArrowLeft className="size-4" aria-hidden />} onClick={() => setMode('link')}>
                <Trans>Link an existing requirement</Trans>
              </Button>
            </div>
          )}
        />
      )}
    </FormDrawer>
  );
};
