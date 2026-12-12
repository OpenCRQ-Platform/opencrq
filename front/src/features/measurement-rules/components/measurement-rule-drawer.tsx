import {
  CATALOGUE_EDGE_FUNCTIONS,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
  MISCONFIGURATION_CHECK_VALUES,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
} from '@app/module/client';
import { Input, Switch, Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { MeasurementRule } from '../measurement-rules-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { misconfigurationCheckLabel, misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { draftOf, targetLabel } from '../measurement-rules-utils';
import { MeasurementRulePreview } from './measurement-rule-preview';
import { MeasurementRuleTechniques } from './measurement-rule-techniques';

const buildFormSchema = () => z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  capabilityId: z.uuid().nullable(),
  enabled: z.boolean(),
  check: z.enum(MISCONFIGURATION_CHECK_VALUES),
  kind: z.enum(MISCONFIGURATION_DEFECT_KIND_VALUES).nullable(),
  techniques: z.array(z.object({ techniqueExternalId: z.string(), function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })),
}).refine((values) => values.capabilityId !== null, { path: ['capabilityId'], error: t`Choose the control or layer the rule measures` })
  .refine((values) => values.kind !== null, { path: ['kind'], error: t`Choose a kind of misconfiguration` });

type FormValues = z.infer<ReturnType<typeof buildFormSchema>>;

/** The member of `values` a select answered, or null: a select hands back a plain string. */
const oneOf = <T extends string>(values: ReadonlyArray<T>, next: string | null): T | null =>
  values.find((value) => value === next) ?? null;

const RuleForm: FunctionComponent<{ rule: MeasurementRule | null }> = ({ rule }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: options } = useQuery(trpc.measurementRules.getMeasurementRuleOptions.queryOptions());
  const locked = rule?.isDefault ?? false;

  const form = useForm<FormValues>({ resolver: zodResolver(buildFormSchema()), defaultValues: draftOf(rule) });
  const draft = useWatch({ control: form.control });

  const meta = rule === null
    ? { successMessage: msg`Rule created. It applies now and at every sync.` }
    : { successMessage: msg`Rule saved. It applies now and at every sync.` };
  const createMisconfigurationRule = useMutation(trpc.measurementRules.createMisconfigurationRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const updateMisconfigurationRule = useMutation(trpc.measurementRules.updateMisconfigurationRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const isPending = createMisconfigurationRule.isPending || updateMisconfigurationRule.isPending;

  const onSubmit = (values: FormValues) => {
    if (values.capabilityId === null || values.kind === null) {
      return;
    }
    const input = { name: values.name, capabilityId: values.capabilityId, enabled: values.enabled, check: values.check, kind: values.kind, techniques: values.techniques };
    if (rule === null) {
      createMisconfigurationRule.mutate(input);
    } else {
      updateMisconfigurationRule.mutate({ id: rule.id, ...input });
    }
  };

  const targetOptions = (options?.targets ?? []).map((target) => ({ value: target.id, label: targetLabel(target) }));
  const checkOptions = MISCONFIGURATION_CHECK_VALUES.map((value) => ({ value, label: misconfigurationCheckLabel(value) }));
  const misconfigurationOptions = MISCONFIGURATION_DEFECT_KIND_VALUES.map((value) => ({ value, label: misconfigurationKindLabel(value) }));

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={isPending} submitLabel={rule === null ? t`Create` : t`Save`} />}
    >
      {locked && (
        <Text variant="content-compact" className="text-default-secondary">
          {t`A built-in rule: only whether it is enabled and the techniques it opens can change.`}
        </Text>
      )}
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Input {...field} label={t`Name`} required disabled={locked} maxLength={MEASUREMENT_RULE_NAME_MAX_LENGTH} error={fieldState.error?.message} />
        )}
      />
      <Controller
        control={form.control}
        name="capabilityId"
        render={({ field, fieldState }) => (
          <SingleSelectField
            options={targetOptions}
            value={field.value}
            onChange={(next) => {
              if (next !== field.value) {
                form.setValue('techniques', [], { shouldDirty: true });
              }
              field.onChange(next);
            }}
            onBlur={field.onBlur}
            label={t`Control or layer`}
            required
            disabled={locked}
            placeholder={t`Select a control or layer`}
            emptyMessage={t`No control or layer found`}
            error={fieldState.error?.message}
          />
        )}
      />

      <section className="flex flex-col gap-4" aria-labelledby="measurement-rule-conditions">
        <div className="flex flex-col gap-1">
          <Text as="h3" variant="title-xs" id="measurement-rule-conditions">{t`Conditions`}</Text>
          <Text variant="content-compact" className="text-default-secondary">
            {t`A finding counts when its source reported this kind.`}
          </Text>
        </div>
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
          <Controller
            control={form.control}
            name="check"
            render={({ field }) => (
              <SingleSelectField
                options={checkOptions}
                value={field.value}
                onChange={(next) => field.onChange(oneOf(MISCONFIGURATION_CHECK_VALUES, next) ?? 'tls-pqc')}
                label={t`Source`}
                required
                disabled={locked}
                clearable={false}
              />
            )}
          />
          <Controller
            control={form.control}
            name="kind"
            render={({ field, fieldState }) => (
              <SingleSelectField
                options={misconfigurationOptions}
                value={field.value}
                onChange={(next) => field.onChange(oneOf(MISCONFIGURATION_DEFECT_KIND_VALUES, next))}
                onBlur={field.onBlur}
                label={t`Kind`}
                required
                disabled={locked}
                placeholder={t`Select a kind`}
                error={fieldState.error?.message}
              />
            )}
          />
        </div>
      </section>

      <Controller
        control={form.control}
        name="techniques"
        render={({ field }) => (
          <MeasurementRuleTechniques
            capabilityId={draft.capabilityId ?? null}
            capabilityLabel={targetOptions.find((option) => option.value === draft.capabilityId)?.label ?? null}
            value={field.value}
            onChange={(next) => field.onChange(next)}
          />
        )}
      />

      <MeasurementRulePreview
        draft={{ check: draft.check ?? 'tls-pqc', kind: draft.kind ?? null }}
      />

      <Controller
        control={form.control}
        name="enabled"
        render={({ field }) => (
          <Switch checked={field.value} onCheckedChange={field.onChange} label={t`Enabled`} />
        )}
      />
    </DrawerForm>
  );
};

interface MeasurementRuleDrawerProps {
  open: boolean,
  rule: MeasurementRule | null,
  onClose: () => void,
}

export const MeasurementRuleDrawer: FunctionComponent<MeasurementRuleDrawerProps> = ({ open, rule, onClose }) => (
  <FormDrawer open={open} onClose={onClose} size="lg" title={rule === null ? t`Create a measurement rule` : t`Edit the measurement rule`}>
    {open && <RuleForm key={rule?.id ?? 'new'} rule={rule} />}
  </FormDrawer>
);
