import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';
import { IconButton, Text } from '@filigran/design-system';
import { useToast } from '@filigran/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRightLeft } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import type { DrawnDependency } from '../drawn-dependency-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { useHoldDoorbells } from '../../../providers/event-stream-provider';
import { drawnDependencyEnds, reversedDependency } from '../drawn-dependency-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { LinkRolesField } from './link-roles-field';

const formSchema = z.object({
  roles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)),
  strength: z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS).nullable(),
  resourceTypeId: z.uuid().nullable(),
});

type FormValues = z.infer<typeof formSchema>;

/** What each kind of link asks for: roles on a link to a primary asset, a strength between two of them. */
const buildFormSchema = (kind: DrawnDependency['kind']) => formSchema
  .refine((values) => kind !== 'support_to_primary' || values.roles.length > 0, { path: ['roles'], message: t`Choose at least one role` })
  .refine((values) => kind !== 'primary_to_primary' || values.strength !== null, { path: ['strength'], message: t`Choose a strength` });

/** The drawer tells the outcome itself, a skip or a deleted asset included. */
const WRITE_OPTIONS = { meta: { skipSuccessToast: true } };

export interface DeclaredDependency {
  dependency: DrawnDependency,
  /** The name of each end, by asset id. */
  names: ReadonlyMap<string, string>,
}

interface DeclareDependencyFormProps extends DeclaredDependency {
  /** Handed the dependency as saved, in the direction the reader left it. */
  onDeclared: (dependency: DrawnDependency) => void,
}

const DeclareDependencyForm: FunctionComponent<DeclareDependencyFormProps> = ({ dependency: drawn, names, onDeclared }) => {
  const trpc = useTRPC();
  const { toast } = useToast();
  const { closeDrawer } = useFormDrawerContext();
  const holdDoorbells = useHoldDoorbells();
  const [dependency, setDependency] = useState(drawn);
  const [isSaving, setIsSaving] = useState(false);
  const reversed = reversedDependency(dependency);
  const form = useForm<FormValues>({
    resolver: zodResolver(buildFormSchema(dependency.kind)),
    defaultValues: { roles: [], strength: null, resourceTypeId: null },
  });
  const { data: resourceTypes } = useQuery(trpc.assetDependencies.listDependencyResourceTypes.queryOptions(
    undefined,
    { enabled: dependency.kind === 'primary_to_primary' },
  ));
  const createPrimaryLinks = useMutation(trpc.assetDependencies.createSupportToPrimaryLinks.mutationOptions(WRITE_OPTIONS));
  const createSupportLinks = useMutation(trpc.assetDependencies.createSupportToSupportLinks.mutationOptions(WRITE_OPTIONS));
  const createPrimaryToPrimaryLinks = useMutation(trpc.assetDependencies.createPrimaryToPrimaryLinks.mutationOptions(WRITE_OPTIONS));

  const create = async (values: FormValues): Promise<{ skipped: boolean, gone: boolean }> => {
    const id = uuidv7();
    switch (dependency.kind) {
      case 'support_to_primary': {
        const { supportingAssetId, primaryAssetId } = dependency;
        const { skippedIds, goneIds } = await createPrimaryLinks.mutateAsync([{ id, supportingAssetId, primaryAssetId, roles: values.roles }]);
        return { skipped: skippedIds.length > 0, gone: goneIds.length > 0 };
      }
      case 'support_to_support': {
        const { dependentAssetId, providerAssetId } = dependency;
        const { goneIds } = await createSupportLinks.mutateAsync([{ id, dependentAssetId, providerAssetId }]);
        return { skipped: false, gone: goneIds.length > 0 };
      }
      case 'primary_to_primary': {
        const { dependentAssetId, providerAssetId } = dependency;
        const { skippedIds, goneIds } = await createPrimaryToPrimaryLinks.mutateAsync([{
          id,
          dependentAssetId,
          providerAssetId,
          strength: values.strength ?? undefined,
          dependencyResourceTypeId: values.resourceTypeId,
        }]);
        return { skipped: skippedIds.length > 0, gone: goneIds.length > 0 };
      }
    }
  };

  /** Held until the call settles, so the refresh it rings reaches the graph after `onDeclared` asked it to keep its nodes in place. */
  const onSubmit = async (values: FormValues) => {
    setIsSaving(true);
    const release = holdDoorbells();
    try {
      const { skipped, gone } = await create(values).finally(release);
      if (gone) {
        toast({ description: t`The dependency was not declared, as one of its assets was deleted in the meantime.`, variant: 'info' });
      } else if (skipped) {
        toast({ description: t`This dependency was already declared.`, variant: 'info' });
      } else {
        toast({ description: t`Dependency declared successfully.` });
        onDeclared(dependency);
      }
      closeDrawer();
    } catch {
      setIsSaving(false);
    }
  };

  const { dependentId, providerId } = drawnDependencyEnds(dependency);
  const dependent = <strong>{names.get(dependentId) ?? ''}</strong>;
  const provider = <strong>{names.get(providerId) ?? ''}</strong>;
  const resourceTypeOptions = (resourceTypes ?? []).map((type) => ({ value: type.id, label: type.name }));
  const strengthOptions = PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((value) => ({ value, label: getLinkStrengthLabel(value) }));

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={isSaving} submitLabel={t`Declare`} />}
    >
      <div className="flex items-center gap-2">
        <Text as="p" variant="content-base" className="flex-1">
          {dependency.kind === 'support_to_primary'
            ? <Trans>{provider} supports {dependent}</Trans>
            : <Trans>{dependent} depends on {provider}</Trans>}
        </Text>
        {reversed !== null && (
          <IconButton
            priority="secondary"
            aria-label={t`Swap the direction`}
            icon={<ArrowRightLeft className="size-4" aria-hidden />}
            onClick={() => setDependency(reversed)}
          />
        )}
      </div>
      {dependency.kind === 'support_to_primary' && (
        <Controller
          control={form.control}
          name="roles"
          render={({ field, fieldState }) => (
            <div className="flex flex-col gap-2">
              <LinkRolesField value={field.value} onChange={field.onChange} />
              {fieldState.error !== undefined && <Text as="p" variant="content-compact" className="text-[var(--fds-color-feedback-error-primary)]">{fieldState.error.message}</Text>}
            </div>
          )}
        />
      )}
      {dependency.kind === 'primary_to_primary' && (
        <>
          <Controller
            control={form.control}
            name="strength"
            render={({ field, fieldState }) => (
              <SingleSelectField
                options={strengthOptions}
                value={field.value}
                onChange={(next) => field.onChange(PRIMARY_TO_PRIMARY_LINK_STRENGTHS.find((strength) => strength === next) ?? null)}
                onBlur={field.onBlur}
                label={t({ message: 'Strength', context: 'of a dependency' })}
                required
                placeholder={t`Choose a strength`}
                error={fieldState.error?.message}
              />
            )}
          />
          <Controller
            control={form.control}
            name="resourceTypeId"
            render={({ field }) => (
              <SingleSelectField
                options={resourceTypeOptions}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                label={t`Runs through`}
                placeholder={t`No type`}
                emptyMessage={t`No resource type yet`}
              />
            )}
          />
        </>
      )}
    </DrawerForm>
  );
};

interface DeclareDependencyDrawerProps {
  declared: DeclaredDependency | null,
  onClose: () => void,
  onDeclared: (dependency: DrawnDependency) => void,
}

/** Opened by a link drawn on a dependency graph, with both ends filled in the direction of the drag. */
export const DeclareDependencyDrawer: FunctionComponent<DeclareDependencyDrawerProps> = ({ declared, onClose, onDeclared }) => (
  <FormDrawer open={declared !== null} onClose={onClose} title={t`Declare a dependency`}>
    {declared !== null && (
      <DeclareDependencyForm
        key={Object.values(drawnDependencyEnds(declared.dependency)).join()}
        dependency={declared.dependency}
        names={declared.names}
        onDeclared={onDeclared}
      />
    )}
  </FormDrawer>
);
