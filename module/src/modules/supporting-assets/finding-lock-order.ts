import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ASSET_EVIDENCE_KEY } from './schema';

type FindingKeyColumn = typeof ASSET_EVIDENCE_KEY[number]['column'];

const byBytes = (left: string, right: string): number => Buffer.compare(Buffer.from(left), Buffer.from(right));

/**
 * The one order findings are locked in, by a sync's upsert (its batch sorted with
 * `compareFindingKeys`) and by the retirement pass (`findingLockOrder`): two writers locking
 * overlapping findings in different orders can each hold a row the other waits for, and Postgres
 * then aborts one of them. Ordered on the columns of `asset_evidence_uq`, which a new finding is
 * also queued on, each a uuid, which sorts as its lowercase hex does.
 */
export const compareFindingKeys = (
  a: { [column in FindingKeyColumn]: string },
  b: { [column in FindingKeyColumn]: string },
): number => {
  for (const { column } of ASSET_EVIDENCE_KEY) {
    if (a[column] !== b[column]) {
      return a[column] < b[column] ? -1 : 1;
    }
  }
  return 0;
};

/** The one order a batch files its new definitions in (`fileFindingDefinitions`), for the reason findings are locked in one: their key, by its UTF-8 bytes. */
export const compareFindingDefinitionKeys = (
  a: { kind: string, identifier: string },
  b: { kind: string, identifier: string },
): number => byBytes(a.kind, b.kind) || byBytes(a.identifier, b.identifier);

/** The `ORDER BY` of `compareFindingKeys`, for a statement locking findings. */
export const findingLockOrder = (table: { [column in FindingKeyColumn]: PgColumn }): Array<SQL> =>
  ASSET_EVIDENCE_KEY.map(({ column }) => sql`${table[column]}`);
