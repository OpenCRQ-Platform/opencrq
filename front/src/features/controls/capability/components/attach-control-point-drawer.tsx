import {
  Combobox,
  ComboboxClear,
  ComboboxControls,
  ComboboxField,
  ComboboxHelperText,
  ComboboxInput,
  ComboboxLabel,
  ComboboxTrigger,
} from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, Ref } from 'react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useDebounce } from 'use-debounce';
import { z } from 'zod';
import type { ControlRef } from '../types/capability';
import { ComboboxPanel, DrawerForm, DrawerFormActions, FormDrawer, SingleSelectField, useFormDrawerContext } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { formatDate } from '../../../../utils/date-utils';

const SEARCH_DELAY_MS = 300;

interface ScenarioOption {
  id: string,
  name: string,
  injectorTypes: Array<string>,
  lastRunAt: string | null,
}

const buildFormSchema = () => z.object({
  capabilityId: z.uuid().nullable(),
  scenario: z.object({ id: z.uuid(), name: z.string() }).nullable(),
}).refine((values) => values.capabilityId !== null, { path: ['capabilityId'], error: t`Choose the control or layer it measures` })
  .refine((values) => values.scenario !== null, { path: ['scenario'], error: t`Choose an OpenAEV scenario` });

type FormValues = z.infer<ReturnType<typeof buildFormSchema>>;

const scenarioDetail = (scenario: ScenarioOption): string => {
  const injectors = scenario.injectorTypes.join(', ');
  if (scenario.lastRunAt === null) {
    return injectors === '' ? t`Never run` : t`${injectors}, never run`;
  }
  const lastRun = formatDate(scenario.lastRunAt);
  return injectors === '' ? t`Last run on ${lastRun}` : t`${injectors}, last run on ${lastRun}`;
};

/** An OpenAEV scenario the sync read, searched on the server by name, those already measuring the target left out. */
const ScenarioField: FunctionComponent<{
  capabilityId: string | null,
  value: { id: string, name: string } | null,
  onChange: (value: ScenarioOption | null) => void,
  onBlur: () => void,
  inputRef: Ref<HTMLInputElement>,
  error?: string,
}> = ({ capabilityId, value, onChange, onBlur, inputRef, error }) => {
  const trpc = useTRPC();
  const [draft, setDraft] = useState(value?.name ?? '');
  const [search] = useDebounce(draft.trim(), SEARCH_DELAY_MS);
  const found = useQuery(trpc.controlCapabilities.getAttachableControlPoints.queryOptions(
    { capabilityId: capabilityId ?? '', search: search === value?.name ? '' : search },
    { enabled: capabilityId !== null, placeholderData: keepPreviousData },
  ));
  const options: Array<ScenarioOption> = found.data ?? [];
  const selected = value === null ? null : options.find((option) => option.id === value.id) ?? { ...value, injectorTypes: [], lastRunAt: null };

  return (
    <Combobox
      options={options}
      value={selected}
      onValueChange={(next) => onChange(Array.isArray(next) ? null : next)}
      inputValue={draft}
      onInputChange={(next) => setDraft(next)}
      filterOptions={(all) => all}
      loading={found.isFetching}
      getOptionLabel={(scenario) => scenario.name}
      isOptionEqualToValue={(one, other) => one.id === other.id}
      renderOption={(scenario) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{scenario.name}</span>
          <span className="truncate text-xs text-default-secondary">{scenarioDetail(scenario)}</span>
        </span>
      )}
      disabled={capabilityId === null}
      required
      error={error !== undefined}
      labelPosition="top"
    >
      <ComboboxLabel required>{t`OpenAEV scenario`}</ComboboxLabel>
      <ComboboxField>
        <ComboboxInput ref={inputRef} onBlur={onBlur} placeholder={t`Search a scenario by name`} />
        <ComboboxControls>
          <ComboboxClear aria-label={t`Clear the selection`} />
          <ComboboxTrigger aria-label={t`Toggle the options`} />
        </ComboboxControls>
      </ComboboxField>
      <ComboboxPanel
        listAriaLabel={t`OpenAEV scenarios`}
        loadingMessage={t`Searching the OpenAEV scenarios…`}
        emptyMessage={t`No OpenAEV scenario left to attach: the connector knows only the scenarios a sync has read.`}
      />
      <ComboboxHelperText>
        {error ?? t`Its simulations measure the control from now on, whatever the measurement rules say.`}
      </ComboboxHelperText>
    </Combobox>
  );
};

const AttachForm: FunctionComponent<{ targets: ReadonlyArray<ControlRef> }> = ({ targets }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<FormValues>({
    resolver: zodResolver(buildFormSchema()),
    defaultValues: { capabilityId: targets.length === 1 ? targets[0]?.id ?? null : null, scenario: null },
  });
  const capabilityId = useWatch({ control: form.control, name: 'capabilityId' });
  const attach = useMutation(trpc.controlCapabilities.attachControlPoint.mutationOptions({
    meta: { successMessage: msg`OpenAEV scenario attached.` },
    onSuccess: closeDrawer,
  }));

  const onSubmit = (values: FormValues) => {
    if (values.capabilityId !== null && values.scenario !== null) {
      attach.mutate({ controlPointId: values.scenario.id, capabilityId: values.capabilityId });
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={attach.isPending} submitLabel={t`Attach`} />}
    >
      <Controller
        control={form.control}
        name="capabilityId"
        render={({ field, fieldState }) => (
          <SingleSelectField
            label={t`Measures`}
            required
            options={targets.map((target) => ({ value: target.id, label: target.name }))}
            value={field.value}
            onChange={(next) => {
              field.onChange(next);
              form.setValue('scenario', null);
            }}
            onBlur={field.onBlur}
            inputRef={field.ref}
            error={fieldState.error?.message}
            helperText={t`Only a control or layer an OpenAEV injector can read.`}
          />
        )}
      />
      <Controller
        control={form.control}
        name="scenario"
        render={({ field, fieldState }) => (
          <ScenarioField
            key={capabilityId ?? ''}
            capabilityId={capabilityId}
            value={field.value}
            onChange={(next) => field.onChange(next === null ? null : { id: next.id, name: next.name })}
            onBlur={field.onBlur}
            inputRef={field.ref}
            error={fieldState.error?.message}
          />
        )}
      />
    </DrawerForm>
  );
};

/** Attaching one OpenAEV scenario by hand to the control or one of its layers an injector reads. */
export const AttachControlPointDrawer: FunctionComponent<{ targets: ReadonlyArray<ControlRef>, onClose: () => void }> = ({ targets, onClose }) => (
  <FormDrawer open onClose={onClose} title={t`Attach an OpenAEV scenario`}>
    <AttachForm targets={targets} />
  </FormDrawer>
);
