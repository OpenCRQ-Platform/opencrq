import { sql } from 'drizzle-orm';
import type { DrizzleDB, Transaction } from '../../db';
import type { MappingChangeCause } from './constants';

/**
 * Makes the tenant's mappings what its enabled rules assert, on one definition or one rule when
 * named, logging every value added or fallen with `cause` (`apply_mapping_rules`). The function
 * scopes every row it reads or writes to `tenantId`.
 */
export const applyMappingRules = async (
  db: DrizzleDB | Transaction,
  target: { tenantId: string, definitionId?: string, ruleId?: string, cause: MappingChangeCause },
): Promise<void> => {
  await db.execute(sql`select public.apply_mapping_rules(${target.tenantId}::uuid, ${target.definitionId ?? null}::uuid, ${target.ruleId ?? null}::uuid, ${target.cause})`);
};
