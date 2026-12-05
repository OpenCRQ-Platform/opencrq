import { Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { Control } from 'react-hook-form';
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
} from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { getLinkRoleLabel } from '../../asset-dependencies/link-role-labels';

const DATA_CARRIER_ROLES = ['transmits', 'stores'] as const;

const linkSchema = z.object({
  primaryAssetId: z.string().min(1),
  roles: z.array(z.enum(DATA_CARRIER_ROLES)).min(1),
});

type LinkValues = z.infer<typeof linkSchema>;

export interface DataCarrierCandidate {
  supportingAssetId: string,
  name: string,
  /** The link the asset already has to the scenario's data, with no role: qualifying it sets the role on it. */
  unqualifiedLink?: { id: string, primaryAssetName: string },
}

const rolesSchema = linkSchema.pick({ roles: true });

type RoleValues = z.infer<typeof rolesSchema>;

const RolesField: FunctionComponent<{ control: Control<RoleValues> }> = ({ control }) => (
  <Controller
    control={control}
    name="roles"
    render={({ field, fieldState }) => (
      <MultiSelectField
        options={DATA_CARRIER_ROLES.map((role) => ({ label: getLinkRoleLabel(role), value: role }))}
        value={field.value}
        onChange={(next) => field.onChange(next)}
        onBlur={field.onBlur}
        inputRef={field.ref}
        label={t`Roles`}
        required
        helperText={t`How this asset carries the data: on the wire, or at rest.`}
        emptyMessage={t`No role found`}
        error={fieldState.error?.message}
      />
    )}
  />
);

const QualifyLinkRoleForm: FunctionComponent<{ link: { id: string, primaryAssetName: string } }> = ({ link }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<RoleValues>({ resolver: zodResolver(rolesSchema), defaultValues: { roles: ['transmits'] } });
  const updateLink = useMutation(trpc.assetDependencies.updateSupportToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Role of the link set.` },
    onSuccess: () => closeDrawer(),
  }));
  const primaryAssetName = link.primaryAssetName;

  return (
    <DrawerForm
      form={form}
      onSubmit={({ roles }) => updateLink.mutate([{ id: link.id, roles }])}
      footer={<DrawerFormActions isPending={updateLink.isPending} submitLabel={t`Set the role`} />}
    >
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>This asset is linked to {primaryAssetName} with no role, so the scenario cannot tell whether it carries the data. Say how it does.</Trans>
      </Text>
      <RolesField control={form.control} />
    </DrawerForm>
  );
};

const LinkDataCarrierForm: FunctionComponent<{ riskScenarioId: string, asset: DataCarrierCandidate }> = ({ riskScenarioId, asset }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: scenario } = useQuery(trpc.riskScenarios.getRiskScenario.queryOptions({ id: riskScenarioId }));
  const primaryAssets = scenario?.primaryAssets ?? [];

  const form = useForm<LinkValues>({
    resolver: zodResolver(linkSchema),
    defaultValues: { primaryAssetId: primaryAssets.length === 1 ? primaryAssets[0].id : '', roles: ['transmits'] },
  });

  const createLink = useMutation(trpc.assetDependencies.createSupportToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Asset linked to the scenario's data.` },
    onSuccess: () => closeDrawer(),
  }));

  const onSubmit = ({ primaryAssetId, roles }: LinkValues) => {
    createLink.mutate([{ id: uuidv7(), supportingAssetId: asset.supportingAssetId, primaryAssetId, roles }]);
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={createLink.isPending} submitLabel={t`Link`} />}
    >
      <Controller
        control={form.control}
        name="primaryAssetId"
        render={({ field, fieldState }) => (
          <SingleSelectField
            options={primaryAssets.map((primaryAsset) => ({ label: primaryAsset.name, value: primaryAsset.id }))}
            value={field.value === '' ? null : field.value}
            onChange={(next) => field.onChange(next ?? '')}
            onBlur={field.onBlur}
            inputRef={field.ref}
            label={t`Primary asset`}
            required
            placeholder={t`Select a primary asset`}
            emptyMessage={t`No primary asset found`}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={form.control}
        name="roles"
        render={({ field, fieldState }) => (
          <MultiSelectField
            options={DATA_CARRIER_ROLES.map((role) => ({ label: getLinkRoleLabel(role), value: role }))}
            value={field.value}
            onChange={(next) => field.onChange(next)}
            onBlur={field.onBlur}
            inputRef={field.ref}
            label={t`Roles`}
            required
            helperText={t`How this asset carries the data: on the wire, or at rest.`}
            emptyMessage={t`No role found`}
            error={fieldState.error?.message}
          />
        )}
      />
    </DrawerForm>
  );
};

/**
 * Proposes one asset as a carrier of the scenario's data, by a new link or by the role of the one it
 * has with none: nothing changes until the reader confirms.
 */
export const LinkDataCarrierDrawer: FunctionComponent<{
  riskScenarioId: string,
  asset: DataCarrierCandidate | null,
  onClose: () => void,
}> = ({ riskScenarioId, asset, onClose }) => (
  <FormDrawer
    open={asset !== null}
    onClose={onClose}
    overline={asset?.unqualifiedLink === undefined ? t`Link to the scenario's data` : t`Qualify the role`}
    title={asset?.name ?? ''}
  >
    {asset !== null && (asset.unqualifiedLink === undefined
      ? <LinkDataCarrierForm riskScenarioId={riskScenarioId} asset={asset} />
      : <QualifyLinkRoleForm link={asset.unqualifiedLink} />)}
  </FormDrawer>
);
