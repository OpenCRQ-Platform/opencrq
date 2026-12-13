import { sql } from 'drizzle-orm';
import type { DrizzleDB, Transaction } from '../../db';
import type { MappingChangeCause } from './constants';

/** The cause `apply_mapping_rules` logs for the rest of the transaction, in place of the one each write implies. */
export const setMappingCause = async (db: DrizzleDB | Transaction, cause: MappingChangeCause): Promise<void> => {
  await db.execute(sql`select set_config('app.mapping_cause', ${cause}, true)`);
};
