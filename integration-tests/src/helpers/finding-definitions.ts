import type { assetEvidence, DrizzleDB } from '@app/module';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { db as testDb } from '../setup/db';

type FindingRow = Omit<typeof assetEvidence.$inferInsert, 'definitionId' | 'id'> & { id?: string };

/**
 * A finding to write straight into its table, with the definition it is filed under, filed first
 * under the database's own rule (`finding_definition_of`), which raises on a finding no definition
 * files. The finding keeps its id or takes one: a definition other than a vulnerability's takes the
 * id of the finding that files it.
 */
export const withDefinition = async <T extends FindingRow>(
  finding: T,
  db: Pick<DrizzleDB, 'execute'> = testDb,
): Promise<T & { id: string, definitionId: string }> => {
  const id = finding.id ?? uuidv7();
  const rows = await db.execute<{ id: string }>(sql`
    insert into finding_definitions as f (id, tenant_id, kind, identifier, code, name, tests_techniques, tests_function, tests_family)
    select d.id, ${finding.tenantId}, d.kind, d.identifier, d.code, d.name, d.tests_techniques, d.tests_function, d.tests_family
    from finding_definition_of(
      ${id}::uuid,
      ${finding.cveId ?? null}::uuid,
      (select c.cve_id from cve c where c.id = ${finding.cveId ?? null}::uuid and c.tenant_id = ${finding.tenantId}::uuid),
      (select t.external_id from mitre_techniques t where t.id = ${finding.mitreTechniqueId ?? null}::uuid),
      (select t.name from mitre_techniques t where t.id = ${finding.mitreTechniqueId ?? null}::uuid),
      ${finding.expectationType ?? null}::text,
      ${finding.securityPlatformType ?? null}::text,
      ${finding.misconfigurationCheck ?? null}::text,
      ${finding.misconfigurationKind ?? null}::text,
      ${finding.misconfigurationDetail ?? null}::text
    ) d
    on conflict (tenant_id, kind, identifier) do update set kind = f.kind
    returning f.id`);
  return { ...finding, id, definitionId: rows.rows[0].id };
};

export const withDefinitions = async <T extends FindingRow>(
  findings: ReadonlyArray<T>,
  db: Pick<DrizzleDB, 'execute'> = testDb,
): Promise<Array<T & { id: string, definitionId: string }>> => {
  const filed: Array<T & { id: string, definitionId: string }> = [];
  for (const finding of findings) {
    filed.push(await withDefinition(finding, db));
  }
  return filed;
};
