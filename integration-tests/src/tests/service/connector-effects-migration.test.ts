import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ObservationMessage, TlsPqcCheckKind } from '@app/module';
import { TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS, tlsPqcCheckDeclaration } from '@app/module';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { declaredControls } from '../../helpers/finding-messages';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { pool as workerPool } from '../../setup/db';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0071_connectors_declare_what_their_observations_touch';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

/** The controls the migration maps each defence family to, as its SQL holds them: the catalogue's own mapping has moved since. */
const FAMILY_CONTROLS_AT_MIGRATION: Record<string, Array<string>> = {
  EDR: ['EDR', 'OSH'], XDR: ['EDR', 'NDR', 'SEG'], SIEM: ['SIEM'], NDR: ['NDR', 'IPS'], ISPM: ['IDP', 'IGA'], LLM_FIREWALL: ['AIGW'], AI_GATEWAY: ['AIGW'],
};
const DEFENCE_FAMILIES = ['EDR', 'XDR', 'SIEM', 'SOAR', 'NDR', 'ISPM', 'LLM_FIREWALL', 'AI_GATEWAY', 'VULNERABILITY_SCANNER'];
const defenceFamilyEffects = (family: string): Pick<ObservationMessage, 'effects'> => ({
  effects: { degrades: (Object.hasOwn(FAMILY_CONTROLS_AT_MIGRATION, family) ? FAMILY_CONTROLS_AT_MIGRATION[family] : []).map((control) => ({ control })) },
});

const TENANTS = { withRules: uuidv7(), noRules: uuidv7() };
const TENANT_KEYS = ['withRules', 'noRules'] as const;

/** The rows an expectation declaring `effects` writes on its observation, as `control technique function measures reach`. */
const declared = (declaration: Pick<ObservationMessage, 'effects' | 'compliance'>): Array<string> => declaredControls(declaration).flatMap((control) => [
  [control.id, '', '', control.measures !== undefined, control.measures?.reach ?? ''].join(' '),
  ...control.techniques.map((technique) => [control.id, technique.id, technique.function, false, ''].join(' ')),
]).sort();

/**
 * Replays the migration on a database at the schema before it: one tenant holding the rules every tenant
 * was given, one disabled and one of its own, the other no rule at all. Each open observation of the
 * connector must end up with what the connector declares for it today.
 */
describe('the migration to the effects the connectors declare', () => {
  const name = `${getWorkerDbName()}_m0071`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const capability = new Map<string, string>();
  const capabilityId = (externalId: string): string => {
    const id = capability.get(externalId);
    if (id === undefined) {
      throw new Error(`No control ${externalId} in the catalogue`);
    }
    return id;
  };

  const definitions = new Map<string, string>();
  const definitionOf = async (tenantId: string, identifier: string, testsFamily: string | null): Promise<string> => {
    const key = `${tenantId}:${identifier}`;
    const held = definitions.get(key);
    if (held !== undefined) {
      return held;
    }
    const id = uuidv7();
    await query(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name, tests_family) VALUES ($1, $2, \'expectation\', $3, $3, $4)',
      [id, tenantId, identifier, testsFamily],
    );
    definitions.set(key, id);
    return id;
  };

  let techniqueRowId = '';

  /** One observation on its own asset, returning its id: a `tls-pqc` check when it names its kind, a technique test otherwise. */
  const observation = async (tenantId: string, row: { identifier: string, kind?: TlsPqcCheckKind, testsFamily?: string, source?: string, subSource?: string, status?: string }): Promise<string> => {
    const definitionId = await definitionOf(tenantId, row.identifier, row.testsFamily ?? null);
    const [assetId, evidenceId, sourceId] = [uuidv7(), uuidv7(), uuidv7()];
    await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', $3)', [assetId, tenantId, `Host ${assetId}`]);
    await query(
      `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, misconfiguration_check, misconfiguration_kind, mitre_technique_id, expectation_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      row.kind === undefined
        ? [evidenceId, tenantId, assetId, definitionId, null, null, techniqueRowId, 'prevention']
        : [evidenceId, tenantId, assetId, definitionId, 'tls-pqc', row.kind, null, null],
    );
    await query(
      'INSERT INTO asset_evidence_sources (id, tenant_id, asset_evidence_id, source, sub_source, status) VALUES ($1, $2, $3, $4, $5, $6)',
      [sourceId, tenantId, evidenceId, row.source ?? 'openaev', row.subSource ?? null, row.status ?? 'open'],
    );
    return sourceId;
  };

  const rule = async (tenantId: string, row: {
    name: string, control: string, isDefault: boolean, enabled?: boolean, codeValue?: string, subSource?: string, testsFamily?: string,
    kind?: string, measures?: boolean, techniques?: Array<[string, string]>,
  }): Promise<void> => {
    const id = uuidv7();
    await query(
      `INSERT INTO measurement_rules (id, rule_group_id, tenant_id, name, type, capability_id, enabled, is_default, kind, code_match, code_value, sub_source, tests_family, measures, reach)
       VALUES ($1, $1, $2, $3, 'mapping', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [id, tenantId, row.name, capabilityId(row.control), row.enabled ?? true, row.isDefault, row.kind ?? 'expectation', row.codeValue === undefined ? null : 'exact',
        row.codeValue ?? null, row.subSource ?? null, row.testsFamily ?? null, row.measures ?? false, row.measures === true ? 0.8 : null],
    );
    for (const [technique, fn] of row.techniques ?? []) {
      await query('INSERT INTO measurement_rule_techniques (tenant_id, rule_id, technique_external_id, function) VALUES ($1, $2, $3, $4)', [tenantId, id, technique, fn]);
    }
  };

  const observed: Record<keyof typeof TENANTS, { checks: Map<string, string>, families: Map<string, string>, closed: string, outside: string, unknownFamily: string }> = {
    withRules: { checks: new Map(), families: new Map(), closed: '', outside: '', unknownFamily: '' },
    noRules: { checks: new Map(), families: new Map(), closed: '', outside: '', unknownFamily: '' },
  };
  const UNKNOWN_FAMILY = 'MAINFRAME_MONITOR';
  const FAMILIES_MAPPING_NOTHING = [...DEFENCE_FAMILIES.filter((family) => declaredControls(defenceFamilyEffects(family)).length === 0), UNKNOWN_FAMILY];
  let effects: Map<string, Array<string>>;
  let mappingBefore: Array<string>;
  let changesBefore: Array<string>;

  const effectsOf = async () => Map.groupBy(await query<{ source_id: string, line: string }>(`
    SELECT e.asset_evidence_source_id AS source_id,
      concat_ws(' ', c.external_id, coalesce(e.technique_external_id, ''), coalesce(e.function, ''), e.measures::text, coalesce(e.reach::text, '')) AS line
    FROM asset_evidence_source_effects e JOIN control_capabilities c ON c.id = e.capability_id`), (row) => row.source_id);

  /** Each tenant's mapping, as `tenant identifier -> control technique function measures reach origin`. */
  const mapping = async (): Promise<Array<string>> => (await query<{ line: string }>(`
    SELECT concat_ws(' ', t.name, d.identifier, '->', c.external_id, m.technique_external_id, m.function, m.measures::text, m.reach, m.origin) AS line
    FROM finding_definition_mappings m
    JOIN tenants t ON t.id = m.tenant_id
    JOIN finding_definitions d ON d.id = m.definition_id
    JOIN control_capabilities c ON c.id = m.capability_id`)).map((row) => row.line).sort();

  beforeAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.query(`CREATE DATABASE "${name}"`);
    pool = new pg.Pool({ ...pgConfig, database: name });
    client = await pool.connect();

    await query('BEGIN');
    for (const { tag } of journal.slice(0, journal.findIndex((entry) => entry.tag === MIGRATION))) {
      for (const statement of statementsOf(tag)) {
        await query(statement);
      }
    }
    await query('COMMIT');

    const catalogue = (await workerPool.query<Record<string, unknown>>('SELECT * FROM control_capabilities')).rows;
    await query('INSERT INTO control_capabilities SELECT * FROM json_populate_recordset(null::control_capabilities, $1)', [JSON.stringify(catalogue)]);
    for (const row of catalogue) {
      capability.set(String(row['external_id']), String(row['id']));
    }
    techniqueRowId = uuidv7();
    await query('INSERT INTO mitre_techniques (id, external_id, name) VALUES ($1, \'T1003\', \'OS Credential Dumping\')', [techniqueRowId]);
    for (const [key, tenantId] of Object.entries(TENANTS)) {
      await query('INSERT INTO tenants (id, name) VALUES ($1, $2)', [tenantId, key]);
    }

    const { withRules } = TENANTS;
    await rule(withRules, { name: 'tls-pqc: every check measures the post-quantum key exchange', control: 'DIT-PQC', isDefault: true, subSource: 'tls-pqc', measures: true });
    await rule(withRules, {
      name: 'tls-pqc: no hybrid key exchange', control: 'DIT-PQC', isDefault: true, codeValue: TLS_PQC_CHECK_CODES.no_hybrid_key_exchange,
      techniques: [['T1040', 'renders_unusable'], ['T1557', 'renders_unusable'], ['T1020.001', 'renders_unusable']],
    });
    await rule(withRules, { name: 'tls-pqc: weak certificate', control: 'DIT', isDefault: true, enabled: false, codeValue: TLS_PQC_CHECK_CODES.weak_certificate, techniques: [['T1557', 'prevent']] });
    await rule(withRules, { name: 'EDR family', control: 'EDR', isDefault: true, testsFamily: 'EDR' });
    await rule(withRules, { name: 'EDR family', control: 'OSH', isDefault: true, testsFamily: 'EDR' });
    await rule(withRules, { name: 'SMB', control: 'OSH', isDefault: false, kind: 'misconfiguration', codeValue: 'smb-001' });

    for (const key of TENANT_KEYS) {
      const tenantId = TENANTS[key];
      for (const kind of TLS_PQC_CHECK_KINDS) {
        observed[key].checks.set(kind, await observation(tenantId, { identifier: TLS_PQC_CHECK_CODES[kind], kind, subSource: 'tls-pqc' }));
      }
      for (const family of DEFENCE_FAMILIES) {
        observed[key].families.set(family, await observation(tenantId, { identifier: `T1003:prevention:${family}`, testsFamily: family }));
      }
      observed[key].closed = await observation(tenantId, { identifier: 'certificate_not_weak_closed', kind: 'weak_certificate', subSource: 'tls-pqc', status: 'fixed' });
      observed[key].outside = await observation(tenantId, { identifier: 'T1003:prevention:EDR', testsFamily: 'EDR', source: 'acme' });
      observed[key].unknownFamily = await observation(tenantId, { identifier: `T1003:prevention:${UNKNOWN_FAMILY}`, testsFamily: UNKNOWN_FAMILY });
      await query(
        'INSERT INTO finding_definition_mapping_removals (id, tenant_id, definition_id, capability_id) VALUES ($1, $2, $3, $4)',
        [uuidv7(), tenantId, await definitionOf(tenantId, TLS_PQC_CHECK_CODES.legacy_protocol, null), capabilityId('DIT-PQC')],
      );
    }
    changesBefore = (await query<{ id: string }>('SELECT id FROM finding_definition_mapping_changes')).map((row) => row.id);

    await query('BEGIN');
    for (const statement of statementsOf(MIGRATION)) {
      await query(statement);
    }
    await query('COMMIT');
    effects = new Map([...(await effectsOf()).entries()].map(([sourceId, rows]) => [sourceId, rows.map((row) => row.line).sort()]));
    mappingBefore = await mapping();
  }, 120_000);

  afterAll(async () => {
    client.release();
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.end();
  });

  it('should give each open tls-pqc check of the connector exactly what the connector declares for it, rules or not', () => {
    for (const key of TENANT_KEYS) {
      for (const kind of TLS_PQC_CHECK_KINDS) {
        expect({ key, kind, effects: effects.get(observed[key].checks.get(kind)!) ?? [] }).toEqual({ key, kind, effects: declared(tlsPqcCheckDeclaration(kind)) });
      }
    }
  });

  it('should give each open technique test of the connector the controls it declares for its family, rules or not', () => {
    for (const key of TENANT_KEYS) {
      for (const family of DEFENCE_FAMILIES) {
        expect({ key, family, effects: effects.get(observed[key].families.get(family)!) ?? [] }).toEqual({ key, family, effects: declared(defenceFamilyEffects(family)) });
      }
    }
  });

  it('should write nothing on a closed observation nor on one from another source', () => {
    for (const key of TENANT_KEYS) {
      expect(effects.get(observed[key].closed)).toBeUndefined();
      expect(effects.get(observed[key].outside)).toBeUndefined();
    }
  });

  it('should write and map nothing for a technique test whose family maps no control, known or not', () => {
    expect(FAMILIES_MAPPING_NOTHING).toEqual(expect.arrayContaining(['SOAR', UNKNOWN_FAMILY]));
    expect(defenceFamilyEffects(UNKNOWN_FAMILY)).toEqual(defenceFamilyEffects('SOAR'));
    for (const key of TENANT_KEYS) {
      for (const family of FAMILIES_MAPPING_NOTHING) {
        const sourceId = family === UNKNOWN_FAMILY ? observed[key].unknownFamily : observed[key].families.get(family)!;
        expect({ key, family, effects: effects.get(sourceId) }).toEqual({ key, family, effects: undefined });
      }
    }
    for (const family of FAMILIES_MAPPING_NOTHING) {
      expect(mappingBefore.filter((line) => line.includes(` T1003:prevention:${family} `))).toEqual([]);
    }
  });

  it('should keep the rules a tenant wrote, drop the preloaded ones and their column', async () => {
    expect(await query('SELECT name FROM measurement_rules ORDER BY name')).toEqual([{ name: 'SMB' }]);
    expect(await query('SELECT column_name FROM information_schema.columns WHERE table_name = \'measurement_rules\' AND column_name = \'is_default\'')).toEqual([]);
  });

  it('should map the same values for a tenant that had the rules and one that had none, read as carried over', async () => {
    const lines = (tenant: string) => mappingBefore.filter((line) => line.startsWith(`${tenant} `)).map((line) => line.slice(tenant.length + 1));
    expect(lines('withRules')).toEqual(lines('noRules'));
    expect(lines('noRules').every((line) => line.endsWith(' source'))).toBe(true);
    expect(lines('noRules').filter((line) => line.startsWith('T1003:prevention:EDR '))).toEqual(['T1003:prevention:EDR -> EDR false source', 'T1003:prevention:EDR -> OSH false source']);
    const written = await query<{ cause: string }>('SELECT DISTINCT cause FROM finding_definition_mapping_changes WHERE NOT (id = ANY($1::uuid[]))', [changesBefore]);
    expect(written).toEqual([{ cause: 'carried_over' }]);
  });

  it('should keep a value a person removed removed', async () => {
    expect(await query('SELECT count(*)::int AS count FROM finding_definition_mapping_removals')).toEqual([{ count: 2 }]);
  });

  it('should keep the declared values when a new finding of a mapped definition is filed after it', async () => {
    for (const tenantId of Object.values(TENANTS)) {
      await observation(tenantId, { identifier: TLS_PQC_CHECK_CODES.no_tls13, subSource: 'tls-pqc', status: 'fixed' });
      await observation(tenantId, { identifier: 'T1003:prevention:XDR', testsFamily: 'XDR', status: 'fixed' });
    }

    expect(await mapping()).toEqual(mappingBefore);
  });
});
