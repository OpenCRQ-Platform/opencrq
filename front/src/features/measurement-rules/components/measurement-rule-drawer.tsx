import {
  CATALOGUE_EDGE_FUNCTIONS,
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_KIND_VALUES,
  hasRegularExpressionBackreference,
  MAPPING_RULE_MODES,
  MAPPING_RULE_SOURCE_MAX_LENGTH,
  MAPPING_RULE_TEXT_MATCHES,
  MAPPING_RULE_TEXT_MAX_LENGTH,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
} from '@app/module/client';
import type { MappingRuleMode, MappingRuleTextMatch } from '@app/module/client';
import { Button, Icon, IconButton, Input, Switch, Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import type { Control, UseFormSetValue } from 'react-hook-form';
import { z } from 'zod';
import type { MeasurementRule, MeasurementRulePrefill } from '../measurement-rules-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, NumberFormInput, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { useToast, useTRPC } from '../../../lib';
import { definitionKindLabel, testsFunctionLabel } from '../../definition-mapping/definition-mapping-vocabulary';
import { conditionOfDraft, draftOf, emptyControlDraft, hasCondition, targetLabel } from '../measurement-rules-utils';
import { ruleTimeoutMessage } from '../measurement-rule-refusals';
import { MeasurementRulePreview } from './measurement-rule-preview';
import { MeasurementRuleTechniques } from './measurement-rule-techniques';

const backreferenceRefusal = (): string => t`An expression cannot refer back to an earlier group, which would slow every sync.`;

const CONTROL_SCHEMA = z.object({
  capabilityId: z.uuid().nullable(),
  measures: z.boolean(),
  reachPercent: z.number().min(0).max(100).nullable(),
  techniques: z.array(z.object({ techniqueExternalId: z.string(), function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })),
});

const buildFormSchema = () => z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  enabled: z.boolean(),
  source: z.string().max(MAPPING_RULE_SOURCE_MAX_LENGTH),
  subSource: z.string().max(MAPPING_RULE_SOURCE_MAX_LENGTH),
  kind: z.enum(FINDING_DEFINITION_KIND_VALUES).nullable(),
  codeMatch: z.enum(MAPPING_RULE_TEXT_MATCHES),
  code: z.string().max(MAPPING_RULE_TEXT_MAX_LENGTH),
  nameMatch: z.enum(MAPPING_RULE_TEXT_MATCHES),
  nameValue: z.string().max(MAPPING_RULE_TEXT_MAX_LENGTH),
  testsFamily: z.string().nullable(),
  testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
  mode: z.enum(MAPPING_RULE_MODES),
  controls: z.array(CONTROL_SCHEMA.refine((control) => control.capabilityId !== null, { path: ['capabilityId'], error: t`Choose the control or layer the rule maps` })
    .refine((control) => !control.measures || control.reachPercent !== null, { path: ['reachPercent'], error: t`Give the share of the asset a pass speaks for` })).min(1),
}).refine((values) => hasCondition(conditionOfDraft(values)), { path: ['kind'], error: t`Set at least one condition` })
  .refine((values) => values.codeMatch !== 'regex' || !hasRegularExpressionBackreference(values.code), { path: ['code'], error: backreferenceRefusal() })
  .refine((values) => values.nameMatch !== 'regex' || !hasRegularExpressionBackreference(values.nameValue), { path: ['nameValue'], error: backreferenceRefusal() });

type FormValues = z.infer<ReturnType<typeof buildFormSchema>>;

/** The member of `values` a select answered, or null: a select hands back a plain string. */
const oneOf = <T extends string>(values: ReadonlyArray<T>, next: string | null): T | null =>
  values.find((value) => value === next) ?? null;

const textMatchLabel = (match: MappingRuleTextMatch): string => (match === 'exact' ? t`Is exactly` : t`Matches the expression`);

const modeLabel = (mode: MappingRuleMode): string => (mode === 'add' ? t`Adds to what the sources say` : t`Replaces what the sources say`);

interface ControlFieldsProps {
  index: number,
  control: Control<FormValues>,
  setValue: UseFormSetValue<FormValues>,
  targetOptions: Array<{ value: string, label: string }>,
  locked: boolean,
  testable: boolean,
  onRemove: (() => void) | null,
}

const ControlFields: FunctionComponent<ControlFieldsProps> = ({ index, control, setValue, targetOptions, locked, testable, onRemove }) => {
  const draft = useWatch({ control, name: `controls.${index}` });
  return (
    <div className="flex flex-col gap-4 rounded border border-elevation-subtle p-4">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Controller
            control={control}
            name={`controls.${index}.capabilityId`}
            render={({ field, fieldState }) => (
              <SingleSelectField
                options={targetOptions}
                value={field.value}
                onChange={(next) => {
                  if (next !== field.value) {
                    setValue(`controls.${index}.techniques`, [], { shouldDirty: true });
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
        </div>
        {onRemove !== null && (
          <IconButton type="button" priority="tertiary" size="sm" icon={<Icon name="x" size={16} />} aria-label={t`Remove the control`} onClick={onRemove} />
        )}
      </div>
      {testable && (
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-end gap-4">
          <Controller
            control={control}
            name={`controls.${index}.measures`}
            render={({ field }) => (
              <Switch checked={field.value} onCheckedChange={field.onChange} disabled={locked} label={t`Measures the control or layer`} />
            )}
          />
          {draft.measures && (
            <Controller
              control={control}
              name={`controls.${index}.reachPercent`}
              render={({ field, fieldState }) => (
                <NumberFormInput
                  value={field.value ?? undefined}
                  onChange={(next) => field.onChange(next ?? null)}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  min={0}
                  max={100}
                  step={1}
                  label={t`Reach of a pass (%)`}
                  disabled={locked}
                  error={fieldState.error?.message}
                />
              )}
            />
          )}
        </div>
      )}
      <Controller
        control={control}
        name={`controls.${index}.techniques`}
        render={({ field }) => (
          <MeasurementRuleTechniques
            capabilityId={draft.capabilityId}
            capabilityLabel={targetOptions.find((option) => option.value === draft.capabilityId)?.label ?? null}
            value={field.value}
            onChange={(next) => field.onChange(next)}
          />
        )}
      />
    </div>
  );
};

const RuleForm: FunctionComponent<{ rule: MeasurementRule | null, prefill?: MeasurementRulePrefill }> = ({ rule, prefill }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: options } = useQuery(trpc.measurementRules.getMeasurementRuleOptions.queryOptions());
  const locked = rule?.isDefault ?? false;

  const form = useForm<FormValues>({ resolver: zodResolver(buildFormSchema()), defaultValues: draftOf(rule, prefill) });
  const draft = useWatch({ control: form.control });
  const controls = useFieldArray({ control: form.control, name: 'controls', keyName: 'fieldKey' });

  const meta = rule === null
    ? { successMessage: msg`Rule created. It applies now and at every sync.` }
    : { successMessage: msg`Rule saved. It applies now and at every sync.` };
  const { toast } = useToast();
  const onError = (error: { message: string, data?: { reason?: string | null } | null }) =>
    toast({ title: t`Error`, description: ruleTimeoutMessage(error.data?.reason) ?? error.message, variant: 'destructive' });
  const createMappingRule = useMutation(trpc.measurementRules.createMappingRule.mutationOptions({ meta: { ...meta, skipErrorToast: true }, onSuccess: closeDrawer, onError }));
  const updateMappingRule = useMutation(trpc.measurementRules.updateMappingRule.mutationOptions({ meta: { ...meta, skipErrorToast: true }, onSuccess: closeDrawer, onError }));
  const isPending = createMappingRule.isPending || updateMappingRule.isPending;

  const onSubmit = (values: FormValues) => {
    const condition = conditionOfDraft(values);
    const testable = condition.kind === 'expectation';
    const input = {
      name: values.name,
      enabled: values.enabled,
      condition,
      mode: values.mode,
      controls: values.controls.flatMap((control) => {
        const measures = testable && control.measures;
        return control.capabilityId === null ? [] : [{
          capabilityId: control.capabilityId,
          measures,
          reach: measures && control.reachPercent !== null ? control.reachPercent / 100 : null,
          techniques: control.techniques,
        }];
      }),
    };
    if (rule === null) {
      createMappingRule.mutate(input);
    } else {
      updateMappingRule.mutate({ id: rule.id, ...input });
    }
  };

  const targetOptions = (options?.targets ?? []).map((target) => ({ value: target.id, label: targetLabel(target) }));
  const kindOptions = FINDING_DEFINITION_KIND_VALUES.map((value) => ({ value, label: definitionKindLabel(value) }));
  const matchOptions = MAPPING_RULE_TEXT_MATCHES.map((value) => ({ value, label: textMatchLabel(value) }));
  const modeOptions = MAPPING_RULE_MODES.map((value) => ({ value, label: modeLabel(value) }));
  const familyOptions = (options?.families ?? []).map((family) => ({ value: family.platformTypeKey, label: family.name }));
  const functionOptions = EXPECTATION_FUNCTION_VALUES.map((value) => ({ value, label: testsFunctionLabel(value) }));
  const testable = draft.kind === 'expectation';
  const condition = conditionOfDraft({
    source: draft.source ?? '',
    subSource: draft.subSource ?? '',
    kind: draft.kind ?? null,
    codeMatch: draft.codeMatch ?? 'exact',
    code: draft.code ?? '',
    nameMatch: draft.nameMatch ?? 'exact',
    nameValue: draft.nameValue ?? '',
    testsFamily: draft.testsFamily ?? null,
    testsFunction: draft.testsFunction ?? null,
  });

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

      <section className="flex flex-col gap-4" aria-labelledby="measurement-rule-conditions">
        <div className="flex flex-col gap-1">
          <Text as="h3" variant="title-xs" id="measurement-rule-conditions">{t`Conditions`}</Text>
          <Text variant="content-compact" className="text-default-secondary">
            {t`The rule maps every finding definition that meets all of them. Exact ignores case and spaces, an expression ignores case.`}
          </Text>
        </div>
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
          <Controller
            control={form.control}
            name="source"
            render={({ field, fieldState }) => (
              <Input
                {...field}
                label={t`Source`}
                helperText={t`The source type of one of its observations. Empty, any source.`}
                disabled={locked}
                maxLength={MAPPING_RULE_SOURCE_MAX_LENGTH}
                error={fieldState.error?.message}
              />
            )}
          />
          <Controller
            control={form.control}
            name="subSource"
            render={({ field, fieldState }) => (
              <Input {...field} label={t`Sub-source`} disabled={locked} maxLength={MAPPING_RULE_SOURCE_MAX_LENGTH} error={fieldState.error?.message} />
            )}
          />
        </div>
        <Controller
          control={form.control}
          name="kind"
          render={({ field, fieldState }) => (
            <SingleSelectField
              options={kindOptions}
              value={field.value}
              onChange={(next) => field.onChange(oneOf(FINDING_DEFINITION_KIND_VALUES, next))}
              label={t`Type`}
              disabled={locked}
              placeholder={t`Any type`}
              error={fieldState.error?.message}
            />
          )}
        />
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4">
          <Controller
            control={form.control}
            name="codeMatch"
            render={({ field }) => (
              <SingleSelectField
                options={matchOptions}
                value={field.value}
                onChange={(next) => field.onChange(oneOf(MAPPING_RULE_TEXT_MATCHES, next) ?? 'exact')}
                label={t`Code`}
                disabled={locked}
                clearable={false}
              />
            )}
          />
          <Controller
            control={form.control}
            name="code"
            render={({ field, fieldState }) => (
              <Input {...field} label={t`Code value`} disabled={locked} maxLength={MAPPING_RULE_TEXT_MAX_LENGTH} error={fieldState.error?.message} />
            )}
          />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4">
          <Controller
            control={form.control}
            name="nameMatch"
            render={({ field }) => (
              <SingleSelectField
                options={matchOptions}
                value={field.value}
                onChange={(next) => field.onChange(oneOf(MAPPING_RULE_TEXT_MATCHES, next) ?? 'exact')}
                label={t`Name`}
                disabled={locked}
                clearable={false}
              />
            )}
          />
          <Controller
            control={form.control}
            name="nameValue"
            render={({ field, fieldState }) => (
              <Input {...field} label={t`Name value`} disabled={locked} maxLength={MAPPING_RULE_TEXT_MAX_LENGTH} error={fieldState.error?.message} />
            )}
          />
        </div>
        {testable && (
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
            <Controller
              control={form.control}
              name="testsFamily"
              render={({ field }) => (
                <SingleSelectField
                  options={familyOptions}
                  value={field.value}
                  onChange={(next) => field.onChange(next)}
                  label={t`Defence family tested`}
                  disabled={locked}
                  placeholder={t`Any family`}
                />
              )}
            />
            <Controller
              control={form.control}
              name="testsFunction"
              render={({ field }) => (
                <SingleSelectField
                  options={functionOptions}
                  value={field.value}
                  onChange={(next) => field.onChange(oneOf(EXPECTATION_FUNCTION_VALUES, next))}
                  label={t`Function tested`}
                  disabled={locked}
                  placeholder={t`Any function`}
                />
              )}
            />
          </div>
        )}
        <Controller
          control={form.control}
          name="mode"
          render={({ field }) => (
            <SingleSelectField
              options={modeOptions}
              value={field.value}
              onChange={(next) => field.onChange(oneOf(MAPPING_RULE_MODES, next) ?? 'add')}
              label={t`Mode`}
              disabled={locked}
              clearable={false}
            />
          )}
        />
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="measurement-rule-controls">
        <Text as="h3" variant="title-xs" id="measurement-rule-controls">{t`Controls and layers`}</Text>
        {controls.fields.map((field, index) => (
          <ControlFields
            key={field.fieldKey}
            index={index}
            control={form.control}
            setValue={form.setValue}
            targetOptions={targetOptions}
            locked={locked}
            testable={testable}
            onRemove={locked || controls.fields.length === 1 ? null : () => controls.remove(index)}
          />
        ))}
        {!locked && (
          <div>
            <Button type="button" priority="secondary" size="sm" startIcon={<Icon name="plus" size={16} />} onClick={() => controls.append(emptyControlDraft())}>
              {t`Add a control or layer`}
            </Button>
          </div>
        )}
      </section>

      {hasCondition(condition) && <MeasurementRulePreview condition={condition} />}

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
  prefill?: MeasurementRulePrefill,
  onClose: () => void,
}

export const MeasurementRuleDrawer: FunctionComponent<MeasurementRuleDrawerProps> = ({ open, rule, prefill, onClose }) => (
  <FormDrawer open={open} onClose={onClose} size="lg" title={rule === null ? t`Create a mapping rule` : t`Edit the mapping rule`}>
    {open && <RuleForm key={rule?.id ?? 'new'} rule={rule} prefill={prefill} />}
  </FormDrawer>
);
