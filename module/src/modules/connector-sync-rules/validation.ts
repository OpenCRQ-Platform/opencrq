import { z } from 'zod';
import { SYNC_FINDING_TYPES, SYNC_RULE_MAX_SCANNERS, SYNC_RULE_SCANNER_MAX_LENGTH } from './constants';

/** One type's rule. Zod only, so the browser validates the form through it too. */
export const syncRuleInputSchema = z.object({
  findingType: z.enum(SYNC_FINDING_TYPES).describe('The type of finding the rule applies to.'),
  enabled: z.boolean().describe('Whether findings of the type are synchronized.'),
  scanners: z.array(z.string().trim().min(1).max(SYNC_RULE_SCANNER_MAX_LENGTH))
    .min(1)
    .max(SYNC_RULE_MAX_SCANNERS)
    .nullable()
    .describe('The only scanners whose findings are synchronized; null for every scanner.'),
});
export type SyncRuleInput = z.infer<typeof syncRuleInputSchema>;

/** A partial save: the types it leaves out keep their rule. */
export const syncRulesInputSchema = z.array(syncRuleInputSchema)
  .min(1)
  .max(SYNC_FINDING_TYPES.length)
  .refine((rules) => new Set(rules.map((rule) => rule.findingType)).size === rules.length, { error: 'A type has two rules' });
