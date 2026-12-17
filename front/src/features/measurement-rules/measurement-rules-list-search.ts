import { FINDING_DEFINITION_KIND_VALUES, MAPPING_RULE_MODES, MAPPING_RULE_TEXT_MAX_LENGTH, MEASUREMENT_RULE_NAME_MAX_LENGTH } from '@app/module/client';
import { z } from 'zod';

export const measurementRulesListSearchSchema = z.object({
  search: z.string().max(MEASUREMENT_RULE_NAME_MAX_LENGTH).optional().catch(undefined),
  /** A source type, or `any` for the rules naming none. */
  source: z.string().max(64).optional().catch(undefined),
  type: z.enum(FINDING_DEFINITION_KIND_VALUES).optional().catch(undefined),
  mode: z.enum(MAPPING_RULE_MODES).optional().catch(undefined),
  status: z.enum(['enabled', 'disabled']).optional().catch(undefined),
  /** A control: the rules counting against it or one of its layers. */
  countsAgainst: z.uuid().optional().catch(undefined),
  /** A rule whose drawer opens, by its id or one of its controls', as a finding's mapping names it. */
  rule: z.uuid().optional().catch(undefined),
  /** A new rule asked for from a unique finding: its type, its code when it has one, and its name. */
  newKind: z.enum(FINDING_DEFINITION_KIND_VALUES).optional().catch(undefined),
  newCode: z.string().max(MAPPING_RULE_TEXT_MAX_LENGTH).optional().catch(undefined),
  newName: z.string().max(MEASUREMENT_RULE_NAME_MAX_LENGTH).optional().catch(undefined),
  /** A new rule asked for from a control: the control or layer it maps. */
  newControl: z.uuid().optional().catch(undefined),
});
