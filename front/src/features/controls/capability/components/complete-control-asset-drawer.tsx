import { Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, Ref } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import {
  DrawerForm,
  DrawerFormActions,
  FormDrawer,
  MultiSelectField,
  SingleSelectField,
  useFormDrawerContext,
} from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { getLinkRoleLabel } from '../../../asset-dependencies/link-role-labels';
import { SupportingAssetUpdateSheet } from '../../../supporting-assets/components/supporting-asset-update-sheet';

type ToComplete = NonNullable<inferRouterOutputs<TRPCRouter>['crqIndicators']['getControlAssets']['assets'][number]['toComplete']>;
type UnqualifiedLink = Extract<ToComplete, { action: 'role' }>['links'][number];

/** An asset of a control's Assets tab and the one action that brings it into the harvest scenarios' figures. */
export interface AssetToComplete {
  supportingAssetId: string,
  name: string,
  toComplete: ToComplete,
}

const DATA_CARRIER_ROLES = ['transmits', 'stores'] as const;

const rolesSchema = z.object({ roles: z.array(z.enum(DATA_CARRIER_ROLES)).min(1) });

type DataCarrierRole = (typeof DATA_CARRIER_ROLES)[number];

const RolesSelect: FunctionComponent<{
  field: { value: Array<DataCarrierRole>, onChange: (next: Array<string>) => void, onBlur: () => void, ref: Ref<HTMLInputElement> },
  error: string | undefined,
}> = ({ field, error }) => (
  <MultiSelectField
    options={DATA_CARRIER_ROLES.map((role) => ({ label: getLinkRoleLabel(role), value: role }))}
    value={field.value}
    onChange={field.onChange}
    onBlur={field.onBlur}
    inputRef={field.ref}
    label={t`Roles`}
    required
    helperText={t`How this asset carries the data: on the wire, or at rest.`}
    emptyMessage={t`No role found`}
    error={error}
  />
);

const linkSchema = rolesSchema.extend({ primaryAssetId: z.string().min(1) });

type LinkValues = z.infer<typeof linkSchema>;

const LinkToDataForm: FunctionComponent<{ supportingAssetId: string }> = ({ supportingAssetId }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: primaryAssets } = useQuery(trpc.primaryAssets.getPrimaryAssetsWithScope.queryOptions());
  const scopeOf = new Map((primaryAssets ?? []).map((primaryAsset) => [primaryAsset.id, primaryAsset.organization.name]));
  const form = useForm<LinkValues>({ resolver: zodResolver(linkSchema), defaultValues: { primaryAssetId: '', roles: ['transmits'] } });
  const createLink = useMutation(trpc.assetDependencies.createSupportToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Asset linked to the data.` },
    onSuccess: () => closeDrawer(),
  }));

  return (
    <DrawerForm
      form={form}
      onSubmit={({ primaryAssetId, roles }) => createLink.mutate([{ id: uuidv7(), supportingAssetId, primaryAssetId, roles }])}
      footer={<DrawerFormActions isPending={createLink.isPending} submitLabel={t`Link`} />}
    >
      <Controller
        control={form.control}
        name="primaryAssetId"
        render={({ field, fieldState }) => (
          <SingleSelectField
            options={(primaryAssets ?? []).map((primaryAsset) => ({ label: primaryAsset.name, value: primaryAsset.id }))}
            value={field.value === '' ? null : field.value}
            onChange={(next) => field.onChange(next ?? '')}
            onBlur={field.onBlur}
            inputRef={field.ref}
            label={t`Primary asset`}
            required
            placeholder={t`Select a primary asset`}
            emptyMessage={t`No primary asset found`}
            error={fieldState.error?.message}
            renderOption={(option) => (
              <span className="flex flex-col py-1">
                <span>{option.label}</span>
                <Text as="span" variant="content-compact" className="text-default-secondary">{scopeOf.get(option.value)}</Text>
              </span>
            )}
          />
        )}
      />
      <Controller
        control={form.control}
        name="roles"
        render={({ field, fieldState }) => <RolesSelect field={field} error={fieldState.error?.message} />}
      />
    </DrawerForm>
  );
};

const roleSchema = rolesSchema.extend({ linkId: z.string().min(1) });

type RoleValues = z.infer<typeof roleSchema>;

const ChooseRoleForm: FunctionComponent<{ links: ReadonlyArray<UnqualifiedLink> }> = ({ links }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<RoleValues>({ resolver: zodResolver(roleSchema), defaultValues: { linkId: links[0]?.id ?? '', roles: ['transmits'] } });
  const updateLink = useMutation(trpc.assetDependencies.updateSupportToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Role of the link set.` },
    onSuccess: () => closeDrawer(),
  }));
  const [only] = links;
  const primaryAssetName = only?.primaryAssetName ?? '';

  return (
    <DrawerForm
      form={form}
      onSubmit={({ linkId, roles }) => updateLink.mutate([{ id: linkId, roles }])}
      footer={<DrawerFormActions isPending={updateLink.isPending} submitLabel={t`Set the role`} />}
    >
      {links.length === 1
        ? (
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>This asset is linked to {primaryAssetName} with no role, so no harvest scenario can tell whether it carries the data. Say how it does.</Trans>
          </Text>
        )
        : (
          <Controller
            control={form.control}
            name="linkId"
            render={({ field, fieldState }) => (
              <SingleSelectField
                options={links.map((link) => ({ label: link.primaryAssetName, value: link.id }))}
                value={field.value === '' ? null : field.value}
                onChange={(next) => field.onChange(next ?? '')}
                onBlur={field.onBlur}
                inputRef={field.ref}
                label={t`Primary asset`}
                required
                clearable={false}
                helperText={t`This asset is linked to each of these primary assets with no role.`}
                error={fieldState.error?.message}
              />
            )}
          />
        )}
      <Controller
        control={form.control}
        name="roles"
        render={({ field, fieldState }) => <RolesSelect field={field} error={fieldState.error?.message} />}
      />
    </DrawerForm>
  );
};

/**
 * Completes one asset a harvest scenario leaves out: links it to a primary asset of the tenant's,
 * sets the role of a link it has with none, or opens its edit sheet for the exposure. Nothing
 * changes until the reader confirms.
 */
export const CompleteControlAssetDrawer: FunctionComponent<{ asset: AssetToComplete | null, onClose: () => void }> = ({ asset, onClose }) => {
  if (asset?.toComplete.action === 'exposure') {
    return <SupportingAssetUpdateSheet supportingAssetId={asset.supportingAssetId} open onClose={onClose} />;
  }
  const name = asset?.name ?? '';
  return (
    <FormDrawer
      open={asset !== null}
      onClose={onClose}
      title={asset?.toComplete.action === 'role' ? t`Choose the role of ${name}` : t`Link ${name} to the data`}
    >
      {asset?.toComplete.action === 'link' && <LinkToDataForm supportingAssetId={asset.supportingAssetId} />}
      {asset?.toComplete.action === 'role' && <ChooseRoleForm links={asset.toComplete.links} />}
    </FormDrawer>
  );
};
