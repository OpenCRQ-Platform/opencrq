import type { DependencyRuleNamePatternKind, MeasurementRuleType } from '@app/module/client';
import {
  CATALOGUE_EDGE_FUNCTIONS,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
  MEASUREMENT_RULE_PATTERN_MAX_LENGTH,
  MEASUREMENT_RULE_TYPES,
  MISCONFIGURATION_CHECK_VALUES,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
} from '@app/module/client';
import { Input, RadioGroup, Switch, Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { MeasurementRule } from '../measurement-rules-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { RadioCard } from '../../../components/shared/radio-card';
import { useTRPC } from '../../../lib';
import { isReadableRegex } from '../../asset-dependencies/dependency-rules-utils';
import { misconfigurationCheckLabel, misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { draftOf, hasScenarioCondition, targetLabel, targetsFor, toScenarioConditions } from '../measurement-rules-utils';
import { MeasurementRulePreview } from './measurement-rule-preview';
import { MeasurementRuleTechniques } from './measurement-rule-techniques';

const PATTERN_KIND_OPTIONS: ReadonlyArray<DependencyRuleNamePatternKind> = ['glob', 'regex'];

const buildFormSchema = () => z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  type: z.enum(MEASUREMENT_RULE_TYPES),
  capabilityId: z.uuid().nullable(),
  enabled: z.boolean(),
  namePattern: z.string().max(MEASUREMENT_RULE_PATTERN_MAX_LENGTH),
  namePatternKind: z.enum(['glob', 'regex']),
  tag: z.string().nullable(),
  injectorType: z.string().nullable(),
  check: z.enum(MISCONFIGURATION_CHECK_VALUES),
  kind: z.enum(MISCONFIGURATION_DEFECT_KIND_VALUES).nullable(),
  techniques: z.array(z.object({ techniqueExternalId: z.string(), function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })),
}).refine((values) => values.capabilityId !== null, { path: ['capabilityId'], error: t`Choose the control or layer the rule measures` })
  .refine((values) => values.type !== 'openaev_scenario' || values.namePatternKind !== 'regex' || values.namePattern.trim() === '' || isReadableRegex(values.namePattern.trim()), {
    path: ['namePattern'],
    error: t`This regular expression cannot be read`,
  })
  .refine((values) => values.type !== 'openaev_scenario' || hasScenarioCondition(values), {
    path: ['namePattern'],
    error: t`A rule needs at least one condition`,
  })
  .refine((values) => values.type !== 'misconfiguration' || values.kind !== null, { path: ['kind'], error: t`Choose a kind of misconfiguration` });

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
  const type = draft.type ?? 'openaev_scenario';
  const namePatternKind = draft.namePatternKind ?? 'glob';

  const meta = rule === null
    ? { successMessage: msg`Rule created. It applies now and at every sync.` }
    : { successMessage: msg`Rule saved. It applies now and at every sync.` };
  const createScenarioRule = useMutation(trpc.measurementRules.createScenarioRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const updateScenarioRule = useMutation(trpc.measurementRules.updateScenarioRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const createMisconfigurationRule = useMutation(trpc.measurementRules.createMisconfigurationRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const updateMisconfigurationRule = useMutation(trpc.measurementRules.updateMisconfigurationRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const isPending = createScenarioRule.isPending || updateScenarioRule.isPending || createMisconfigurationRule.isPending || updateMisconfigurationRule.isPending;

  const onSubmit = (values: FormValues) => {
    if (values.capabilityId === null) {
      return;
    }
    const base = { name: values.name, capabilityId: values.capabilityId, enabled: values.enabled };
    if (values.type === 'openaev_scenario') {
      const input = { ...base, ...toScenarioConditions(values) };
      if (rule === null) {
        createScenarioRule.mutate(input);
      } else {
        updateScenarioRule.mutate({ id: rule.id, ...input });
      }
      return;
    }
    if (values.kind === null) {
      return;
    }
    const input = { ...base, check: values.check, kind: values.kind, techniques: values.techniques };
    if (rule === null) {
      createMisconfigurationRule.mutate(input);
    } else {
      updateMisconfigurationRule.mutate({ id: rule.id, ...input });
    }
  };

  const targetOptions = targetsFor(options, type).map((target) => ({ value: target.id, label: targetLabel(target) }));
  const tagOptions = (options?.tags ?? []).map((tag) => ({ value: tag, label: tag }));
  const injectorOptions = (options?.injectorTypes ?? []).map((injectorType) => ({ value: injectorType, label: injectorType }));
  const kindOptions = PATTERN_KIND_OPTIONS.map((value) => ({ value, label: value === 'glob' ? t`Wildcard (* and ?)` : t`Regular expression` }));
  const checkOptions = MISCONFIGURATION_CHECK_VALUES.map((value) => ({ value, label: misconfigurationCheckLabel(value) }));
  const misconfigurationOptions = MISCONFIGURATION_DEFECT_KIND_VALUES.map((value) => ({ value, label: misconfigurationKindLabel(value) }));

  const switchType = (next: MeasurementRuleType) => {
    form.setValue('type', next, { shouldDirty: true });
    const capabilityId = form.getValues('capabilityId');
    if (capabilityId !== null && !targetsFor(options, next).some((target) => target.id === capabilityId)) {
      form.setValue('capabilityId', null);
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={isPending} submitLabel={rule === null ? t`Create` : t`Save`} />}
    >
      {locked && (
        <Text variant="content-compact" className="text-default-secondary">
          {type === 'misconfiguration'
            ? t`A built-in rule: only whether it is enabled and the techniques it opens can change.`
            : t`A built-in rule: only whether it is enabled can change.`}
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
        name="type"
        render={({ field }) => (
          <div className="flex flex-col gap-3">
            <Text as="span" variant="title-xs">{t`Type`}</Text>
            <RadioGroup
              value={field.value}
              onValueChange={(next) => {
                const value = oneOf(MEASUREMENT_RULE_TYPES, next);
                if (value !== null) {
                  switchType(value);
                }
              }}
              disabled={rule !== null}
              aria-label={t`Type`}
              className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3"
            >
              <RadioCard value="openaev_scenario" title={t`OpenAEV scenario`} description={t`Attaches the scenarios matching its conditions as control points.`} disabled={rule !== null} />
              <RadioCard value="misconfiguration" title={t`Misconfiguration`} description={t`Counts one kind of misconfiguration against the target.`} disabled={rule !== null} />
            </RadioGroup>
            {rule !== null && <Text variant="content-compact" className="text-default-secondary">{t`A rule keeps its type.`}</Text>}
          </div>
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
            helperText={type === 'openaev_scenario' ? t`Only the controls and layers an OpenAEV injector reads.` : undefined}
            error={fieldState.error?.message}
          />
        )}
      />

      <section className="flex flex-col gap-4" aria-labelledby="measurement-rule-conditions">
        <div className="flex flex-col gap-1">
          <Text as="h3" variant="title-xs" id="measurement-rule-conditions">{t`Conditions`}</Text>
          <Text variant="content-compact" className="text-default-secondary">
            {type === 'openaev_scenario'
              ? t`An OpenAEV scenario matches when it meets every condition set here.`
              : t`A finding counts when its source reported this kind.`}
          </Text>
        </div>
        {type === 'openaev_scenario' ? (
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
            <Controller
              control={form.control}
              name="namePattern"
              render={({ field, fieldState }) => (
                <Input
                  {...field}
                  label={t`Name or pattern`}
                  disabled={locked}
                  placeholder={namePatternKind === 'glob' ? 'pqc-*' : '^pqc-[0-9]+$'}
                  maxLength={MEASUREMENT_RULE_PATTERN_MAX_LENGTH}
                  helperText={t`Case-insensitive. A wildcard pattern matches the whole name.`}
                  error={fieldState.error?.message}
                />
              )}
            />
            <Controller
              control={form.control}
              name="namePatternKind"
              render={({ field }) => (
                <SingleSelectField
                  options={kindOptions}
                  value={field.value}
                  onChange={(next) => field.onChange(oneOf(PATTERN_KIND_OPTIONS, next) ?? 'glob')}
                  label={t`Pattern kind`}
                  disabled={locked}
                  clearable={false}
                />
              )}
            />
            <Controller
              control={form.control}
              name="tag"
              render={({ field }) => (
                <SingleSelectField
                  options={tagOptions}
                  value={field.value}
                  onChange={field.onChange}
                  label={t`Tag`}
                  disabled={locked}
                  placeholder={t`Any tag`}
                  emptyMessage={t`No tags found`}
                />
              )}
            />
            <Controller
              control={form.control}
              name="injectorType"
              render={({ field }) => (
                <SingleSelectField
                  options={injectorOptions}
                  value={field.value}
                  onChange={field.onChange}
                  label={t`Contains an inject of the injector`}
                  disabled={locked}
                  placeholder={t`Any injector`}
                  emptyMessage={t`No injectors found`}
                />
              )}
            />
          </div>
        ) : (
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
        )}
      </section>

      {type === 'misconfiguration' && (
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
      )}

      <MeasurementRulePreview
        draft={{
          type,
          capabilityId: draft.capabilityId ?? null,
          namePattern: draft.namePattern ?? '',
          namePatternKind,
          tag: draft.tag ?? null,
          injectorType: draft.injectorType ?? null,
          check: draft.check ?? 'tls-pqc',
          kind: draft.kind ?? null,
        }}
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
