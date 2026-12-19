import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { RepositoryContext } from '../../registry';
import type { FindingDefinitionKind } from './constants';
import { sql } from 'drizzle-orm';
import { TEST_FINDING_KIND_VALUES } from './constants';

export const findingDefinitionKind = (views: RepositoryContext['views']) => sql<FindingDefinitionKind>`(
  select ${views.findingDefinitions.kind} from ${views.findingDefinitions}
  where ${views.findingDefinitions.id} = ${views.assetEvidence.definitionId}
)`;

/** Whether a kind, read in SQL, is one of a test, the kinds that can pass. */
export const isTestKind = (kind: SQLWrapper): SQL<boolean> =>
  sql<boolean>`(${kind} in (${sql.raw(TEST_FINDING_KIND_VALUES.map((value) => `'${value}'`).join(', '))}))`;

/**
 * The kind a finding is filed under, read off its columns, for a row that carries no definition (a
 * unique finding groups findings by those columns): a technique a defence was tested on, or a cell of
 * a control, is an attack, and a check by its name a compliance check.
 */
export const findingKindOf = (finding: {
  cveId: string | null,
  mitreTechniqueId: string | null,
  attackCapabilityId?: string | null,
  checkName?: string | null,
}): FindingDefinitionKind => {
  if (finding.cveId !== null) {
    return 'vulnerability';
  }
  if (finding.mitreTechniqueId !== null || (finding.attackCapabilityId ?? null) !== null) {
    return 'attack_simulation';
  }
  return (finding.checkName ?? null) !== null ? 'compliance_check' : 'misconfiguration';
};

/** The kind of the definition a stored unique finding is, null for an attack group, which has none. */
export const storedDefinitionKind = (
  views: RepositoryContext['views'],
  stored: { definitionId: PgColumn },
) => sql<FindingDefinitionKind | null>`(
  select ${views.findingDefinitions.kind} from ${views.findingDefinitions}
  where ${views.findingDefinitions.id} = ${stored.definitionId}
)`;

/** A stored unique finding's kind: a group with no definition is an attack grouped by technique. */
export const findingKindOfStored = (
  views: RepositoryContext['views'],
  stored: { definitionId: PgColumn },
): SQL<FindingDefinitionKind> => sql<FindingDefinitionKind>`coalesce(${storedDefinitionKind(views, stored)}, 'attack_simulation')`;

/** The folded name of the compliance check a stored unique finding is, null on any other. */
export const storedCheckName = (
  views: RepositoryContext['views'],
  stored: { definitionId: PgColumn },
) => sql<string | null>`(
  select ${views.findingDefinitions.identifier} from ${views.findingDefinitions}
  where ${views.findingDefinitions.id} = ${stored.definitionId} and ${views.findingDefinitions.kind} = 'compliance_check'
)`;
