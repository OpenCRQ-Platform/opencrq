import {
  CATALOGUE_EDGE_FUNCTIONS,
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_KIND_VALUES,
  MAPPING_RULE_MODES,
  MAPPING_RULE_SOURCE_MAX_LENGTH,
  MAPPING_RULE_TEXT_MATCHES,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
} from '@app/module/client';
import { t } from '@lingui/core/macro';
import { z } from 'zod';
import { conditionOfDraft, hasCondition, patternRefusalOf, RULE_CONDITION_KEYS } from '../measurement-rules-utils';
import { patternRefusalMessage } from './measurement-rule-preview';

const CONTROL_SCHEMA = z.object({
  capabilityId: z.uuid().nullable(),
  measures: z.boolean(),
  reachPercent: z.number().min(0).max(100).nullable(),
  techniques: z.array(z.object({ techniqueExternalId: z.string(), function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })),
});

export const buildRuleFormSchema = () => z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  enabled: z.boolean(),
  conditions: z.array(z.enum(RULE_CONDITION_KEYS)),
  source: z.string().max(MAPPING_RULE_SOURCE_MAX_LENGTH).nullable(),
  subSource: z.string().max(MAPPING_RULE_SOURCE_MAX_LENGTH).nullable(),
  kind: z.enum(FINDING_DEFINITION_KIND_VALUES).nullable(),
  codeMatch: z.enum(MAPPING_RULE_TEXT_MATCHES),
  code: z.string(),
  nameMatch: z.enum(MAPPING_RULE_TEXT_MATCHES),
  nameValue: z.string(),
  testsFamily: z.string().nullable(),
  testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
  mode: z.enum(MAPPING_RULE_MODES),
  controls: z.array(CONTROL_SCHEMA.refine((control) => control.capabilityId !== null, { path: ['capabilityId'], error: t`Choose the control or layer the rule maps` })
    .refine((control) => !control.measures || control.reachPercent !== null, { path: ['reachPercent'], error: t`Give the share of the asset a pass speaks for` }))
    .min(1, { error: t`Add one control or layer at least.` }),
}).refine((values) => hasCondition(conditionOfDraft(values)), { path: ['conditions'], error: t`Set at least one condition` })
  .superRefine((values, context) => {
    const condition = conditionOfDraft(values);
    for (const [path, text] of [['code', condition.code], ['nameValue', condition.name]] as const) {
      const refusal = patternRefusalOf(text);
      if (refusal !== null && text !== null) {
        context.addIssue({ code: 'custom', path: [path], message: patternRefusalMessage(refusal, text.match === 'regex') });
      }
    }
  });

export type RuleFormValues = z.infer<ReturnType<typeof buildRuleFormSchema>>;
