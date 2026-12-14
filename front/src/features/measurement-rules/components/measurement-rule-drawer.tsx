import { MEASUREMENT_RULE_NAME_MAX_LENGTH, MEASUREMENT_RULE_PREVIEW_LIMIT } from '@app/module/client';
import { Alert, Input, Switch } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useDebounce } from 'use-debounce';
import type { MeasurementRule, MeasurementRulePrefill, RuleCondition } from '../measurement-rules-utils';
import type { RuleFormValues } from './measurement-rule-form-schema';
import { DrawerForm, DrawerFormActions, FormDrawer, useFormDrawerContext } from '../../../components/shared';
import { useToast, useTRPC } from '../../../lib';
import { conditionOfDraft, conditionPatternRefusal, draftOf, targetLabel, targetsExpectations } from '../measurement-rules-utils';
import { ruleTimeoutMessage } from '../measurement-rule-refusals';
import { MeasurementRuleConditions } from './measurement-rule-conditions';
import { MeasurementRuleControls } from './measurement-rule-controls';
import { buildRuleFormSchema } from './measurement-rule-form-schema';
import { MeasurementRuleMode } from './measurement-rule-mode';
import { MeasurementRulePreview, PREVIEW_FIRST_ROWS, useMappingRulePreview } from './measurement-rule-preview';

const PREVIEW_DEBOUNCE_MS = 400;

const sameCondition = (one: RuleCondition, other: RuleCondition): boolean => JSON.stringify(one) === JSON.stringify(other);

const RuleForm: FunctionComponent<{ rule: MeasurementRule | null, prefill?: MeasurementRulePrefill }> = ({ rule, prefill }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const { data: options } = useQuery(trpc.measurementRules.getMeasurementRuleOptions.queryOptions());
  const { data: sources } = useQuery(trpc.measurementRules.getMappingRuleSources.queryOptions());
  const locked = rule?.isDefault ?? false;

  const form = useForm<RuleFormValues>({ resolver: zodResolver(buildRuleFormSchema()), defaultValues: draftOf(rule, prefill) });
  const [conditions, source, subSource, kind, codeMatch, code, nameMatch, nameValue, testsFamily, testsFunction, mode] = useWatch({
    control: form.control,
    name: ['conditions', 'source', 'subSource', 'kind', 'codeMatch', 'code', 'nameMatch', 'nameValue', 'testsFamily', 'testsFunction', 'mode'],
  });
  const condition = conditionOfDraft({ conditions, source, subSource, kind, codeMatch, code, nameMatch, nameValue, testsFamily, testsFunction });
  const [previewedCondition] = useDebounce(condition, PREVIEW_DEBOUNCE_MS, { equalityFn: sameCondition });
  const refusal = conditionPatternRefusal(condition);
  const [limit, setLimit] = useState(PREVIEW_FIRST_ROWS);
  const preview = useMappingRulePreview({ condition: previewedCondition, mode, limit, enabled: refusal === null });

  const meta = rule === null
    ? { successMessage: msg`Rule created. It applies now and at every sync.` }
    : { successMessage: msg`Rule saved. It applies now and at every sync.` };
  const { toast } = useToast();
  const onError = (error: { message: string, data?: { reason?: string | null } | null }) =>
    toast({ title: t`Error`, description: ruleTimeoutMessage(error.data?.reason) ?? error.message, variant: 'destructive' });
  const createMappingRule = useMutation(trpc.measurementRules.createMappingRule.mutationOptions({ meta: { ...meta, skipErrorToast: true }, onSuccess: closeDrawer, onError }));
  const updateMappingRule = useMutation(trpc.measurementRules.updateMappingRule.mutationOptions({ meta: { ...meta, skipErrorToast: true }, onSuccess: closeDrawer, onError }));
  const isPending = createMappingRule.isPending || updateMappingRule.isPending;

  const onSubmit = (values: RuleFormValues) => {
    const submitted = conditionOfDraft(values);
    const testable = targetsExpectations(submitted);
    const input = {
      name: values.name,
      enabled: values.enabled,
      condition: submitted,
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
  const { errors } = form.formState;

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={(
        <DrawerFormActions
          isPending={isPending}
          submitLabel={rule === null ? t`Create` : t`Save`}
          summary={(
            <Controller
              control={form.control}
              name="enabled"
              render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} label={t`Enabled`} />}
            />
          )}
        />
      )}
    >
      {locked && <Alert severity="info" title={t`A built-in rule: only whether it is enabled and the techniques it opens can change.`} />}
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Input {...field} label={t`Name`} required disabled={locked} maxLength={MEASUREMENT_RULE_NAME_MAX_LENGTH} error={fieldState.error?.message} />
        )}
      />
      <MeasurementRuleConditions
        control={form.control}
        setValue={form.setValue}
        locked={locked}
        families={options?.families ?? []}
        sources={sources}
        error={errors.conditions?.message}
      />
      <MeasurementRulePreview condition={previewedCondition} refusal={refusal} preview={preview} limit={limit} onShowAll={() => setLimit(MEASUREMENT_RULE_PREVIEW_LIMIT)} />
      <Controller
        control={form.control}
        name="mode"
        render={({ field }) => <MeasurementRuleMode value={field.value} onChange={field.onChange} locked={locked} replaced={preview.data?.replaced} />}
      />
      <MeasurementRuleControls
        control={form.control}
        setValue={form.setValue}
        targetOptions={targetOptions}
        locked={locked}
        testable={targetsExpectations(condition)}
        error={errors.controls?.message ?? errors.controls?.root?.message}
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
