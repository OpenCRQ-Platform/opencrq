import { sql } from 'drizzle-orm';
import type { DrizzleDB, Transaction } from '../../db';
import type { MappingChangeCause } from './constants';

/**
 * The cause `apply_mapping_rules` logs for what `write` changes, in place of the one each statement
 * implies. Cleared after it, so a later write of the same transaction logs its own.
 */
export const withMappingCause = async <T>(db: DrizzleDB | Transaction, cause: MappingChangeCause, write: () => Promise<T>): Promise<T> => {
  await db.execute(sql`select set_config('app.mapping_cause', ${cause}, true)`);
  try {
    return await write();
  } finally {
    await db.execute(sql`select set_config('app.mapping_cause', '', true)`);
  }
};
