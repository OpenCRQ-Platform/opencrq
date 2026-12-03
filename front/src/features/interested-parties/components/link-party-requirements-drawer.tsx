import { useToast } from '../../../lib/toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { GraphRequirement } from '../../requirements/requirements-graph-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, MultiSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { useHoldDoorbells } from '../../../providers/event-stream-provider';

const linkSchema = z.object({ requirementIds: z.array(z.string()).min(1) });
type LinkValues = z.infer<typeof linkSchema>;

interface LinkFormProps {
  partyId: string,
  candidates: ReadonlyArray<GraphRequirement>,
}

const LinkForm: FunctionComponent<LinkFormProps> = ({ partyId, candidates }) => {
  const trpc = useTRPC();
  const { toast } = useToast();
  const holdDoorbells = useHoldDoorbells();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<LinkValues>({ resolver: zodResolver(linkSchema), defaultValues: { requirementIds: [] } });
  const update = useMutation(trpc.requirements.updateRequirementLinks.mutationOptions({ meta: { skipSuccessToast: true } }));

  const link = async (values: LinkValues): Promise<void> => {
    const chosen = candidates.filter((requirement) => values.requirementIds.includes(requirement.id));
    const release = holdDoorbells();
    await Promise.all(chosen.map(async (requirement) => update.mutateAsync({
      id: requirement.id,
      interestedPartyIds: [...requirement.interestedParties.map((party) => party.id), partyId],
    }))).finally(release);
    toast({ description: t`Requirements linked successfully.`, duration: 2000 });
    closeDrawer();
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => void link(values).catch(() => undefined)}
      footer={<DrawerFormActions isPending={update.isPending} submitLabel={t`Link`} pendingLabel={t`Linking...`} />}
    >
      <Controller
        control={form.control}
        name="requirementIds"
        render={({ field, fieldState }) => (
          <MultiSelectField
            options={candidates.map((requirement) => ({ label: requirement.name, value: requirement.id }))}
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

interface LinkPartyRequirementsDrawerProps {
  open: boolean,
  onClose: () => void,
  partyId: string,
  partyName: string,
  /** The requirements of the risk scope not owed to the party yet. */
  candidates: ReadonlyArray<GraphRequirement>,
}

/** Makes existing requirements owed to the party, several at once. */
export const LinkPartyRequirementsDrawer: FunctionComponent<LinkPartyRequirementsDrawerProps> = ({ open, onClose, partyId, partyName, candidates }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={i18n._({ id: 'Link requirements to {name}', message: 'Link requirements to {name}', values: { name: partyName } })}
  >
    {open && <LinkForm partyId={partyId} candidates={candidates} />}
  </FormDrawer>
);
