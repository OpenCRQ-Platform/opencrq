import type { assetEvidence, DrizzleDB, TlsPqcCheckKind } from '@app/module';
import { findingDefinitionIdentifier, openaevPlatformTypeControls, TLS_PQC_CHECK_NAMES } from '@app/module';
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
/**
 * A technique test filed on its cell, as the sync files one: the first control its OpenAEV platform
 * type stands for, else none, and the type's place taken by that control.
 */
const withAttackCell = async <T extends FindingRow>(
  finding: T & { mitreTechniqueId: string, expectationType: 'prevention' | 'detection' },
  id: string,
  db: Pick<DrizzleDB, 'execute'>,
): Promise<T & { id: string, definitionId: string }> => {
  const [control = null] = finding.securityPlatformType ? openaevPlatformTypeControls(finding.securityPlatformType) : [];
  const fn = finding.expectationType === 'prevention' ? 'prevent' : 'detect';
  const rows = await db.execute<{ id: string, capability_id: string | null, technique: string }>(sql`
    insert into finding_definitions as f (id, tenant_id, kind, identifier, name, attack_capability_id, attack_function, attack_technique)
    select ${id}::uuid, ${finding.tenantId}::uuid, 'attack_simulation', coalesce(c.external_id, '') || ':' || ${fn}::text || ':' || t.external_id, t.name,
      c.id, ${fn}::text, t.external_id
    from mitre_techniques t left join control_capabilities c on c.external_id = ${control}::text
    where t.id = ${finding.mitreTechniqueId}::uuid
    on conflict (tenant_id, kind, identifier) do update set kind = f.kind
    returning f.id, f.attack_capability_id as capability_id, f.attack_technique as technique`);
  const [filed] = rows.rows;
  return {
    ...finding,
    id,
    definitionId: filed.id,
    securityPlatformType: filed.capability_id === null ? '' : control,
    attackCapabilityId: filed.capability_id,
    attackFunction: fn,
    attackTechnique: filed.technique,
  };
};

export const withDefinition = async <T extends FindingRow>(
  finding: T,
  db: Pick<DrizzleDB, 'execute'> = testDb,
): Promise<T & { id: string, definitionId: string }> => {
  const id = finding.id ?? uuidv7();
  if (finding.mitreTechniqueId && (finding.expectationType === 'prevention' || finding.expectationType === 'detection')) {
    return withAttackCell({ ...finding, mitreTechniqueId: finding.mitreTechniqueId, expectationType: finding.expectationType }, id, db);
  }
  const rows = await db.execute<{ id: string }>(sql`
    insert into finding_definitions as f (id, tenant_id, kind, identifier, code, name)
    select d.id, ${finding.tenantId}, d.kind, d.identifier, d.code, d.name
    from finding_definition_of(
      ${id}::uuid,
      ${finding.cveId ?? null}::uuid,
      (select c.cve_id from cve c where c.id = ${finding.cveId ?? null}::uuid and c.tenant_id = ${finding.tenantId}::uuid),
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

/**
 * A `tls-pqc` check to write straight into its table: filed as the database's rule files the check
 * and kind, then stored as a compliance check, identified by its folded name alone.
 */
export const withTlsPqcCheckDefinition = async <T extends Omit<FindingRow, 'misconfigurationCheck' | 'misconfigurationKind' | 'checkName'>>(
  finding: T,
  kind: TlsPqcCheckKind,
  db: Pick<DrizzleDB, 'execute'> = testDb,
) => {
  const filed = await withDefinition({ ...finding, misconfigurationCheck: 'tls-pqc' as const, misconfigurationKind: kind }, db);
  return { ...filed, misconfigurationCheck: null, misconfigurationKind: null, checkName: findingDefinitionIdentifier(null, TLS_PQC_CHECK_NAMES[kind]) };
};

/** The vulnerability definition of a `cve` row, which takes the row's id, filed as the database's own rule files it. */
export const withCveDefinition = async (
  tenantId: string,
  cveRowId: string,
  db: Pick<DrizzleDB, 'execute'> = testDb,
): Promise<string> => {
  const rows = await db.execute<{ id: string }>(sql`
    insert into finding_definitions as f (id, tenant_id, kind, identifier, code, name)
    select d.id, c.tenant_id, d.kind, d.identifier, d.code, d.name
    from cve c, finding_definition_of(null::uuid, c.id, c.cve_id, null::text, null::text, null::text) d
    where c.id = ${cveRowId}::uuid and c.tenant_id = ${tenantId}::uuid
    on conflict (tenant_id, kind, identifier) do update set kind = f.kind
    returning f.id`);
  return rows.rows[0].id;
};
