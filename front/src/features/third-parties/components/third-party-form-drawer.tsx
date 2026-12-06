import {
  normalizeThirdPartyDomain,
  normalizeThirdPartyDomains,
  THIRD_PARTY_DESCRIPTION_MAX_LENGTH,
  THIRD_PARTY_DOMAINS_MAX_COUNT,
  THIRD_PARTY_NAME_MAX_LENGTH,
  THIRD_PARTY_RELATIONSHIPS,
} from '@app/module/client';
import type { ThirdPartyRelationship } from '@app/module/client';
import {
  Combobox,
  ComboboxChips,
  ComboboxClear,
  ComboboxControls,
  ComboboxField,
  ComboboxHelperText,
  ComboboxInput,
  ComboboxLabel,
  Input,
} from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { ComboboxPanel, DrawerForm, DrawerFormActions, FormDrawer, NullableTextarea, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { filterOptionsByLabel } from '../../../utils';
import { thirdPartyRelationshipOptions } from '../third-party-relationship-label';
import { ThreatIntelOrganizationField } from './threat-intel-organization-field';

const getThirdPartySchema = () => z.object({
  name: z.string().trim().min(1, t`Enter a name`).max(THIRD_PARTY_NAME_MAX_LENGTH),
  description: z.string().max(THIRD_PARTY_DESCRIPTION_MAX_LENGTH).nullable(),
  relationship: z.enum(THIRD_PARTY_RELATIONSHIPS).nullable().refine((relationship): boolean => relationship !== null, t`Choose a relationship`),
  domains: z.array(z.string()).max(THIRD_PARTY_DOMAINS_MAX_COUNT).superRefine((domains, context) => {
    const { invalid } = normalizeThirdPartyDomains(domains);
    if (invalid.length > 0) {
      const names = invalid.join(', ');
      context.addIssue({ code: 'custom', message: t`Not a domain name: ${names}` });
    }
  }),
  organization: z.object({ stixId: z.string(), name: z.string() }).nullable(),
});

type ThirdPartyValues = z.infer<ReturnType<typeof getThirdPartySchema>>;

export interface EditedThirdParty {
  id: string,
  name: string,
  description: string | null,
  relationship: ThirdPartyRelationship,
  domains: Array<string>,
  openctiOrganizationStixId: string | null,
  organizationName: string | null,
}

const valuesOf = (thirdParty: EditedThirdParty | null): ThirdPartyValues => ({
  name: thirdParty?.name ?? '',
  description: thirdParty?.description ?? null,
  relationship: thirdParty?.relationship ?? null,
  domains: thirdParty?.domains ?? [],
  organization: thirdParty?.openctiOrganizationStixId == null
    ? null
    : { stixId: thirdParty.openctiOrganizationStixId, name: thirdParty.organizationName ?? thirdParty.openctiOrganizationStixId },
});

const ThirdPartyForm: FunctionComponent<{
  thirdParty: EditedThirdParty | null,
  onSaved?: (id: string) => void,
}> = ({ thirdParty, onSaved }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<ThirdPartyValues>({
    resolver: zodResolver(getThirdPartySchema()),
    defaultValues: valuesOf(thirdParty),
  });

  const createThirdParty = useMutation(trpc.thirdParties.createThirdParty.mutationOptions({
    meta: { successMessage: msg`Third party created successfully.` },
  }));
  const updateThirdParty = useMutation(trpc.thirdParties.updateThirdParty.mutationOptions({
    meta: { successMessage: msg`Third party updated successfully.` },
  }));

  const onSubmit = ({ name, description, relationship, domains, organization }: ThirdPartyValues) => {
    if (relationship === null) {
      return;
    }
    const values = {
      name,
      description,
      relationship,
      domains: normalizeThirdPartyDomains(domains).domains,
      openctiOrganizationStixId: organization?.stixId ?? null,
    };
    const done = (id: string) => {
      closeDrawer();
      onSaved?.(id);
    };
    if (thirdParty === null) {
      const id = uuidv7();
      createThirdParty.mutate({ id, ...values }, { onSuccess: () => done(id) });
    } else {
      updateThirdParty.mutate({ id: thirdParty.id, ...values }, { onSuccess: () => done(thirdParty.id) });
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={(
        <DrawerFormActions
          isPending={createThirdParty.isPending || updateThirdParty.isPending}
          submitLabel={thirdParty === null ? t`Create` : t`Save`}
        />
      )}
    >
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Input {...field} label={t`Name`} required maxLength={THIRD_PARTY_NAME_MAX_LENGTH} error={fieldState.error?.message} />
        )}
      />
      <Controller
        control={form.control}
        name="relationship"
        render={({ field, fieldState }) => (
          <SingleSelectField
            label={t`Relationship`}
            required
            clearable={false}
            options={thirdPartyRelationshipOptions()}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            placeholder={t`Select a relationship`}
            helperText={t`A provider covers suppliers of goods and service providers alike.`}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={form.control}
        name="domains"
        render={({ field, fieldState }) => (
          <Combobox
            multiple
            options={[]}
            value={field.value}
            onValueChange={(next) => field.onChange(next ?? [])}
            getOptionLabel={(domain) => domain}
            filterOptions={filterOptionsByLabel((domain) => domain)}
            isOptionEqualToValue={(a, b) => a === b}
            allowCustomValue
            createValueFromInput={(input) => normalizeThirdPartyDomain(input) ?? input.trim()}
            createOptionLabel={(input) => t`Add “${input}”`}
            createHintLabel={(input) => t`Press Enter to add “${input}”`}
            error={fieldState.invalid}
          >
            <ComboboxLabel>{t`Domains`}</ComboboxLabel>
            <ComboboxField>
              <ComboboxChips aria-label={t`Domains`} />
              <ComboboxInput ref={field.ref} onBlur={field.onBlur} placeholder={t`e.g. example.com`} />
              <ComboboxControls>
                <ComboboxClear aria-label={t`Clear the selection`} />
              </ComboboxControls>
            </ComboboxField>
            <ComboboxPanel emptyMessage={t`Type a domain name`} listAriaLabel={t`Suggestions`} />
            <ComboboxHelperText>{fieldState.error?.message ?? t`The domain names the third party owns.`}</ComboboxHelperText>
          </Combobox>
        )}
      />
      <Controller
        control={form.control}
        name="description"
        render={({ field, fieldState }) => (
          <NullableTextarea {...field} rows={4} label={t`Description`} placeholder={t`What the third party does for you, and which data it receives.`} error={fieldState.error?.message} />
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

/** Creates a third party when given none, edits it otherwise. */
export const ThirdPartyFormDrawer: FunctionComponent<{
  open: boolean,
  onClose: () => void,
  thirdParty: EditedThirdParty | null,
  onSaved?: (id: string) => void,
}> = ({ open, onClose, thirdParty, onSaved }) => (
  <FormDrawer
    open={open}
    onClose={onClose}
    title={thirdParty === null ? t`Create a third party` : t`Edit the third party`}
  >
    {open && <ThirdPartyForm thirdParty={thirdParty} onSaved={onSaved} />}
  </FormDrawer>
);
