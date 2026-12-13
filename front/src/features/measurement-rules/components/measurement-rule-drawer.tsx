import {
  CATALOGUE_EDGE_FUNCTIONS,
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_KIND_VALUES,
  FINDING_DEFINITION_NAMESPACE_VALUES,
  MAPPING_RULE_CODE_PATTERN_MAX_LENGTH,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
} from '@app/module/client';
import { Input, Switch, Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { MeasurementRule, MeasurementRulePrefill } from '../measurement-rules-utils';
import { DrawerForm, DrawerFormActions, FormDrawer, NumberFormInput, SingleSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { definitionKindLabel, testsFunctionLabel } from '../../definition-mapping/definition-mapping-vocabulary';
import { conditionOfDraft, draftOf, targetLabel } from '../measurement-rules-utils';
import { MeasurementRulePreview } from './measurement-rule-preview';
import { MeasurementRuleTechniques } from './measurement-rule-techniques';

const buildFormSchema = () => z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  capabilityId: z.uuid().nullable(),
  enabled: z.boolean(),
  kind: z.enum(FINDING_DEFINITION_KIND_VALUES),
  namespace: z.string().trim().min(1),
  codePattern: z.string().max(MAPPING_RULE_CODE_PATTERN_MAX_LENGTH),
  testsFamily: z.string().nullable(),
  testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
  measures: z.boolean(),
  reachPercent: z.number().min(0).max(100).nullable(),
  techniques: z.array(z.object({ techniqueExternalId: z.string(), function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })),
}).refine((values) => values.capabilityId !== null, { path: ['capabilityId'], error: t`Choose the control or layer the rule maps` })
  .refine((values) => !values.measures || values.reachPercent !== null, { path: ['reachPercent'], error: t`Give the share of the asset a pass speaks for` });

type FormValues = z.infer<ReturnType<typeof buildFormSchema>>;

/** The member of `values` a select answered, or null: a select hands back a plain string. */
const oneOf = <T extends string>(values: ReadonlyArray<T>, next: string | null): T | null =>
  values.find((value) => value === next) ?? null;

const RuleForm: FunctionComponent<{ rule: MeasurementRule | null, prefill?: MeasurementRulePrefill }> = ({ rule, prefill }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: options } = useQuery(trpc.measurementRules.getMeasurementRuleOptions.queryOptions());
  const locked = rule?.isDefault ?? false;

  const form = useForm<FormValues>({ resolver: zodResolver(buildFormSchema()), defaultValues: draftOf(rule, prefill) });
  const draft = useWatch({ control: form.control });

  const meta = rule === null
    ? { successMessage: msg`Rule created. It applies now and at every sync.` }
    : { successMessage: msg`Rule saved. It applies now and at every sync.` };
  const createMappingRule = useMutation(trpc.measurementRules.createMappingRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const updateMappingRule = useMutation(trpc.measurementRules.updateMappingRule.mutationOptions({ meta, onSuccess: closeDrawer }));
  const isPending = createMappingRule.isPending || updateMappingRule.isPending;

  const onSubmit = (values: FormValues) => {
    if (values.capabilityId === null) {
      return;
    }
    const measures = values.kind === 'expectation' && values.measures;
    const input = {
      name: values.name,
      capabilityId: values.capabilityId,
      enabled: values.enabled,
      condition: conditionOfDraft(values),
      measures,
      reach: measures && values.reachPercent !== null ? values.reachPercent / 100 : null,
      techniques: values.techniques,
    };
    if (rule === null) {
      createMappingRule.mutate(input);
    } else {
      updateMappingRule.mutate({ id: rule.id, ...input });
    }
  };

  const targetOptions = (options?.targets ?? []).map((target) => ({ value: target.id, label: targetLabel(target) }));
  const kindOptions = FINDING_DEFINITION_KIND_VALUES.map((value) => ({ value, label: definitionKindLabel(value) }));
  const namespaceOptions = FINDING_DEFINITION_NAMESPACE_VALUES.map((value) => ({ value, label: value }));
  const familyOptions = (options?.families ?? []).map((family) => ({ value: family.platformTypeKey, label: family.name }));
  const functionOptions = EXPECTATION_FUNCTION_VALUES.map((value) => ({ value, label: testsFunctionLabel(value) }));
  const isExpectation = draft.kind === 'expectation';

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
            {t`The rule maps every finding definition that meets all of them, whatever source reported its findings.`}
          </Text>
        </div>
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
          <Controller
            control={form.control}
            name="kind"
            render={({ field }) => (
              <SingleSelectField
                options={kindOptions}
                value={field.value}
                onChange={(next) => field.onChange(oneOf(FINDING_DEFINITION_KIND_VALUES, next) ?? 'expectation')}
                label={t`Kind`}
                required
                disabled={locked}
                clearable={false}
              />
            )}
          />
          <Controller
            control={form.control}
            name="namespace"
            render={({ field }) => (
              <SingleSelectField
                options={namespaceOptions}
                value={field.value}
                onChange={(next) => field.onChange(oneOf(FINDING_DEFINITION_NAMESPACE_VALUES, next) ?? 'tls-pqc')}
                label={t`Namespace`}
                required
                disabled={locked}
                clearable={false}
              />
            )}
          />
        </div>
        <Controller
          control={form.control}
          name="codePattern"
          render={({ field, fieldState }) => (
            <Input
              {...field}
              label={t`Code or name`}
              helperText={t`Exact, or with * for any run of characters and ? for one. Empty, every definition of the namespace.`}
              disabled={locked}
              maxLength={MAPPING_RULE_CODE_PATTERN_MAX_LENGTH}
              error={fieldState.error?.message}
            />
          )}
        />
        {isExpectation && (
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
        {isExpectation && (
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-end gap-4">
            <Controller
              control={form.control}
              name="measures"
              render={({ field }) => (
                <Switch checked={field.value} onCheckedChange={field.onChange} disabled={locked} label={t`Measures the control or layer`} />
              )}
            />
            {draft.measures === true && (
              <Controller
                control={form.control}
                name="reachPercent"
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
        condition={conditionOfDraft({
          kind: draft.kind ?? 'expectation',
          namespace: draft.namespace ?? '',
          codePattern: draft.codePattern ?? '',
          testsFamily: draft.testsFamily ?? null,
          testsFunction: draft.testsFunction ?? null,
        })}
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
  prefill?: MeasurementRulePrefill,
  onClose: () => void,
}

export const MeasurementRuleDrawer: FunctionComponent<MeasurementRuleDrawerProps> = ({ open, rule, prefill, onClose }) => (
  <FormDrawer open={open} onClose={onClose} size="lg" title={rule === null ? t`Create a mapping rule` : t`Edit the mapping rule`}>
    {open && <RuleForm key={rule?.id ?? 'new'} rule={rule} prefill={prefill} />}
  </FormDrawer>
);
