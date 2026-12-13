import { FINDING_DEFINITION_KIND_VALUES, MAPPING_RULE_CODE_PATTERN_MAX_LENGTH } from '@app/module/client';
import { z } from 'zod';

export const measurementRulesListSearchSchema = z.object({
  /** A control: the rules counting against it or one of its layers. */
  countsAgainst: z.uuid().optional().catch(undefined),
  /** A rule whose drawer opens, as a finding's mapping names it. */
  rule: z.uuid().optional().catch(undefined),
  /** A new rule's condition, filled from the definition a finding's mapping asked one for. */
  newKind: z.enum(FINDING_DEFINITION_KIND_VALUES).optional().catch(undefined),
  newNamespace: z.string().max(64).optional().catch(undefined),
  newCode: z.string().max(MAPPING_RULE_CODE_PATTERN_MAX_LENGTH).optional().catch(undefined),
});
