import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { RepositoryContext } from '../../registry';
import type { FindingDefinitionKind } from './constants';
import { sql } from 'drizzle-orm';
import { TESTED_MISCONFIGURATION_CHECK, UNRECOGNISED_LINE_KIND } from './constants';
import { findingIsExpectation } from './observation-status';

/**
 * The kind of a finding's definition, one probe of its key per row read. Its checks are literals, so
 * a query grouping by an expression holding it repeats the same text.
 */
export const findingDefinitionKind = (views: RepositoryContext['views']) => sql<FindingDefinitionKind>`(
  select ${views.findingDefinitions.kind} from ${views.findingDefinitions}
  where ${views.findingDefinitions.id} = ${views.assetEvidence.definitionId}
)`;

/**
 * The kind `finding_definition_of` files a finding under, read off its columns, for a row that
 * carries no definition (a unique finding groups findings by those columns).
 */
export const findingKindOf = (finding: {
  cveId: string | null,
  mitreTechniqueId: string | null,
  misconfigurationCheck: string | null,
  misconfigurationKind: string | null,
}): FindingDefinitionKind => {
  if (finding.cveId !== null) {
    return 'vulnerability';
  }
  return findingIsExpectation(finding) ? 'expectation' : 'misconfiguration';
};

/** `findingKindOf` in SQL. */
export const findingKindOfColumns = (columns: { cveId: PgColumn, mitreTechniqueId: PgColumn, misconfigurationCheck: PgColumn, misconfigurationKind: PgColumn }): SQL<FindingDefinitionKind> => sql<FindingDefinitionKind>`(case
  when ${columns.cveId} is not null then 'vulnerability'
  when ${columns.mitreTechniqueId} is not null
    or (${columns.misconfigurationCheck} = ${sql.raw(`'${TESTED_MISCONFIGURATION_CHECK}'`)} and ${columns.misconfigurationKind} <> ${sql.raw(`'${UNRECOGNISED_LINE_KIND}'`)}) then 'expectation'
  else 'misconfiguration'
end)`;
