import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS, TLS_PQC_CHECK_NAMES } from '@app/module';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { pool as workerPool } from '../../setup/db';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0086_test_kinds_and_their_identity';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

const TENANT_ID = uuidv7();
const TECHNIQUE_TESTS = [
  { code: 'T1003:prevention:EDR', function: 'prevent', family: 'EDR', control: 'EDR', result: 'fail' },
  { code: 'T1003:detection:SIEM', function: 'detect', family: 'SIEM', control: 'SIEM', result: 'pass' },
] as const;

/**
 * Replays the migration on a database at the schema before it, holding technique tests and `tls-pqc`
 * checks filed under the former kind, with what their observations carry and rules of each sort: every test
 * takes its kind with the identity it had, and what it counts against does not move.
 */
describe('the migration to the two test kinds', () => {
  const name = `${getWorkerDbName()}_m0086`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;
  const refusal = async (text: string, values: Array<unknown> = []): Promise<string | null> => {
    await query('SAVEPOINT attempt');
    try {
      await query(text, values);
      await query('RELEASE SAVEPOINT attempt');
      return null;
    } catch (error) {
      await query('ROLLBACK TO SAVEPOINT attempt');
      return error instanceof pg.DatabaseError ? error.constraint ?? error.message : String(error);
    }
  };

  const capability = new Map<string, string>();
  const capabilityId = (externalId: string): string => {
    const id = capability.get(externalId);
    if (id === undefined) {
      throw new Error(`No control ${externalId} in the catalogue`);
    }
    return id;
  };

  let techniqueRowId = '';
  let assetId = '';
  const definitionIds = new Map<string, string>();
  let mappingBefore: Array<string>;
  let changesBefore: number;

  const definitionsNow = async () => (await query<{ line: string }>(`
    SELECT concat_ws(' ', d.kind, d.identifier, d.code, d.name, coalesce(array_to_string(d.tests_techniques, ','), '-'), coalesce(d.tests_function, '-'), coalesce(d.tests_family, '-')) AS line
    FROM finding_definitions d ORDER BY d.identifier`)).map((row) => row.line);

  /** The mapping, as `identifier -> control technique function measures reach origin`, which no kind names. */
  const mapping = async (): Promise<Array<string>> => (await query<{ line: string }>(`
    SELECT concat_ws(' ', d.identifier, '->', c.external_id, m.technique_external_id, m.function, m.measures::text, m.reach, m.origin, m.rule_name) AS line
    FROM finding_definition_mappings m
    JOIN finding_definitions d ON d.id = m.definition_id
    JOIN control_capabilities c ON c.id = m.capability_id`)).map((row) => row.line).sort();

  /** One finding of the definition on the asset, with one open observation carrying `effects`. */
  const finding = async (definitionId: string, columns: Record<string, unknown>, effects: Array<{ control: string, technique?: string, fn?: string, measures?: boolean }>): Promise<void> => {
    const [evidenceId, sourceId] = [uuidv7(), uuidv7()];
    const names = Object.keys(columns);
    await query(
      `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, ${names.join(', ')})
       VALUES ($1, $2, $3, $4, ${names.map((_, index) => `$${index + 5}`).join(', ')})`,
      [evidenceId, TENANT_ID, assetId, definitionId, ...Object.values(columns)],
    );
    await query(
      'INSERT INTO asset_evidence_sources (id, tenant_id, asset_evidence_id, source, sub_source, status) VALUES ($1, $2, $3, \'openaev\', $4, \'open\')',
      [sourceId, TENANT_ID, evidenceId, columns['misconfiguration_check'] === 'tls-pqc' ? 'tls-pqc' : null],
    );
    for (const effect of effects) {
      await query(
        `INSERT INTO asset_evidence_source_effects (id, tenant_id, asset_evidence_source_id, capability_id, technique_external_id, function, measures, reach)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [uuidv7(), TENANT_ID, sourceId, capabilityId(effect.control), effect.technique ?? null, effect.fn ?? null, effect.measures ?? false, effect.measures === true ? 0.8 : null],
      );
    }
  };

  const rule = async (row: { name: string, control: string, subSource?: string, codeValue?: string, nameValue?: string, testsFamily?: string }): Promise<void> => {
    const id = uuidv7();
    await query(
      `INSERT INTO measurement_rules (id, rule_group_id, tenant_id, name, type, capability_id, kind, sub_source, code_match, code_value, name_match, name_value, tests_family)
       VALUES ($1, $1, $2, $3, 'mapping', $4, 'expectation', $5, $6, $7, $8, $9, $10)`,
      [id, TENANT_ID, row.name, capabilityId(row.control), row.subSource ?? null, row.codeValue === undefined ? null : 'exact', row.codeValue ?? null,
        row.nameValue === undefined ? null : 'exact', row.nameValue ?? null, row.testsFamily ?? null],
    );
  };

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
    await query('INSERT INTO tenants (id, name) VALUES ($1, \'Acme\')', [TENANT_ID]);
    assetId = uuidv7();
    await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', \'dc-01\')', [assetId, TENANT_ID]);

    for (const test of TECHNIQUE_TESTS) {
      const id = uuidv7();
      definitionIds.set(test.code, id);
      await query(
        `INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name, tests_techniques, tests_function, tests_family)
         VALUES ($1, $2, 'expectation', $3, $3, 'OS Credential Dumping', ARRAY['T1003'], $4, $5)`,
        [id, TENANT_ID, test.code, test.function, test.family],
      );
      await finding(id, { mitre_technique_id: techniqueRowId, expectation_type: test.function === 'prevent' ? 'prevention' : 'detection', security_platform_type: test.family },
        [{ control: test.control }, { control: test.control, technique: 'T1003', fn: test.function }]);
    }
    for (const kind of TLS_PQC_CHECK_KINDS) {
      const id = uuidv7();
      definitionIds.set(TLS_PQC_CHECK_CODES[kind], id);
      await query(
        'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name) VALUES ($1, $2, \'expectation\', $3, $3, $4)',
        [id, TENANT_ID, TLS_PQC_CHECK_CODES[kind], TLS_PQC_CHECK_NAMES[kind]],
      );
      await finding(id, { misconfiguration_check: 'tls-pqc', misconfiguration_kind: kind, misconfiguration_port: 443 }, [{ control: 'DIT-PQC', measures: true }]);
    }

    const familyOnly = uuidv7();
    definitionIds.set('waf-block', familyOnly);
    await query(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name, tests_family) VALUES ($1, $2, \'expectation\', \'waf-block\', \'waf-block\', \'WAF blocks\', \'WAF\')',
      [familyOnly, TENANT_ID],
    );
    const outsideCheck = uuidv7();
    definitionIds.set('disk-encrypted', outsideCheck);
    await query(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name) VALUES ($1, $2, \'expectation\', \'disk-encrypted\', \'disk-encrypted\', \'Disk encrypted\')',
      [outsideCheck, TENANT_ID],
    );

    await rule({ name: 'EDR family', control: 'EDR', testsFamily: 'EDR' });
    await rule({ name: 'Disk encryption by name', control: 'DIT', nameValue: 'Disk encrypted' });
    await rule({ name: 'Every tls-pqc check', control: 'DIT-PQC', subSource: 'tls-pqc' });
    await rule({ name: 'TLS 1.3', control: 'DIT', codeValue: ' TLS13_supported ' });
    await rule({ name: 'Credential dumping by name', control: 'OSH', nameValue: 'OS Credential Dumping' });

    mappingBefore = await mapping();
    changesBefore = (await query<{ count: number }>('SELECT count(*)::int AS count FROM finding_definition_mapping_changes'))[0].count;

    await query('BEGIN');
    for (const statement of statementsOf(MIGRATION)) {
      await query(statement);
    }
    await query('COMMIT');
  }, 120_000);

  afterAll(async () => {
    client.release();
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.end();
  });

  it('should make each technique test an attack simulation and each check a compliance check, with the identity it had', async () => {
    expect((await definitionsNow()).toSorted()).toEqual([
      'attack_simulation T1003:detection:SIEM T1003:detection:SIEM OS Credential Dumping T1003 detect SIEM',
      'attack_simulation T1003:prevention:EDR T1003:prevention:EDR OS Credential Dumping T1003 prevent EDR',
      'attack_simulation waf-block waf-block WAF blocks - - WAF',
      'compliance_check disk-encrypted disk-encrypted Disk encrypted - - -',
      ...TLS_PQC_CHECK_KINDS.map((kind) => `compliance_check ${TLS_PQC_CHECK_CODES[kind]} ${TLS_PQC_CHECK_CODES[kind]} ${TLS_PQC_CHECK_NAMES[kind]} - - -`),
    ].toSorted());
    const ids = await query<{ identifier: string, id: string }>('SELECT identifier, id FROM finding_definitions');
    expect(new Map(ids.map((row) => [row.identifier, row.id]))).toEqual(definitionIds);
  });

  it('should leave what every definition counts against as it was, and log no change of mapping', async () => {
    expect(await mapping()).toEqual(mappingBefore);
    expect(mappingBefore.length).toBeGreaterThan(0);
    expect((await query<{ count: number }>('SELECT count(*)::int AS count FROM finding_definition_mapping_changes'))[0].count).toBe(changesBefore);
  });

  it('should point each rule at the tests it targeted: a tested family or an attack\'s name at the attacks, the tool, a code or a name of the checks at the checks', async () => {
    expect(await query('SELECT name, kind FROM measurement_rules ORDER BY name')).toEqual([
      { name: 'Credential dumping by name', kind: 'attack_simulation' },
      { name: 'Disk encryption by name', kind: 'compliance_check' },
      { name: 'EDR family', kind: 'attack_simulation' },
      { name: 'Every tls-pqc check', kind: 'compliance_check' },
      { name: 'TLS 1.3', kind: 'compliance_check' },
    ]);
  });

  it('should refuse the old kind, and what an attack tests on any other kind', async () => {
    await query('BEGIN');
    expect(await refusal('INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name) VALUES ($1, $2, \'expectation\', \'old\', \'old\')', [uuidv7(), TENANT_ID]))
      .toBe('finding_definitions_kind_ck');
    expect(await refusal(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name, attack_capability_id) VALUES ($1, $2, \'compliance_check\', \'cell\', \'cell\', $3)',
      [uuidv7(), TENANT_ID, capabilityId('EDR')],
    )).toBe('finding_definitions_attack_ck');
    expect(await refusal(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name, attack_capability_id, attack_technique) VALUES ($1, $2, \'attack_simulation\', \'skips\', \'skips\', $3, \'T1003\')',
      [uuidv7(), TENANT_ID, capabilityId('EDR')],
    )).toBe('finding_definitions_attack_ck');
    expect(await refusal(
      `INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name, attack_capability_id, attack_function, attack_technique, attack_procedure_id, attack_procedure_name)
       VALUES ($1, $2, 'attack_simulation', 'full cell', 'full cell', $3, 'prevent', 'T1003.001', 'openaev:7ae7102c', 'Mimikatz')`,
      [uuidv7(), TENANT_ID, capabilityId('EDR')],
    )).toBeNull();
    await query('ROLLBACK');
  });

  it('should store a finding by the cell of an attack or the name of a check, and refuse a cell missing a level or mixed with another identity', async () => {
    const attackDefinition = definitionIds.get('T1003:prevention:EDR')!;
    const checkDefinition = definitionIds.get(TLS_PQC_CHECK_CODES.no_tls13)!;
    const insert = (definitionId: string, columns: Record<string, unknown>) => {
      const names = Object.keys(columns);
      return refusal(
        `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, ${names.join(', ')})
         VALUES ($1, $2, $3, $4, ${names.map((_, index) => `$${index + 5}`).join(', ')})`,
        [uuidv7(), TENANT_ID, assetId, definitionId, ...Object.values(columns)],
      );
    };
    const otherAsset = async () => {
      assetId = uuidv7();
      await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', $3)', [assetId, TENANT_ID, `host ${assetId}`]);
    };

    await query('BEGIN');
    await otherAsset();
    expect(await insert(attackDefinition, { attack_capability_id: capabilityId('EDR') })).toBeNull();
    await otherAsset();
    expect(await insert(attackDefinition, { attack_capability_id: capabilityId('EDR'), attack_function: 'prevent', attack_technique: 'T1003.001', attack_procedure_id: 'openaev:7ae7102c' })).toBeNull();
    await otherAsset();
    expect(await insert(checkDefinition, { check_name: 'tls 1.3 supported' })).toBeNull();
    await otherAsset();
    expect(await insert(attackDefinition, { attack_capability_id: capabilityId('EDR'), attack_technique: 'T1003' })).toBe('asset_evidence_fk_exclusive_chk');
    expect(await insert(attackDefinition, { attack_capability_id: capabilityId('EDR'), attack_function: 'prevent', attack_procedure_id: 'openaev:1' })).toBe('asset_evidence_fk_exclusive_chk');
    expect(await insert(attackDefinition, { attack_function: 'prevent' })).toBe('asset_evidence_fk_exclusive_chk');
    expect(await insert(attackDefinition, { attack_capability_id: capabilityId('EDR'), check_name: 'edr' })).toBe('asset_evidence_fk_exclusive_chk');
    expect(await insert(checkDefinition, { check_name: 'tls 1.3 supported', misconfiguration_check: 'tls-pqc', misconfiguration_kind: 'no_tls13' })).toBe('asset_evidence_fk_exclusive_chk');
    expect(await insert(attackDefinition, { mitre_technique_id: techniqueRowId, expectation_type: 'prevention', attack_capability_id: capabilityId('EDR') })).toBe('asset_evidence_fk_exclusive_chk');
    await query('ROLLBACK');
  });

  it('should carry the procedure and the role of a technique an observation declares into its definition\'s mapping', async () => {
    const definitionId = definitionIds.get('T1003:prevention:EDR')!;
    const [{ id: sourceId }] = await query<{ id: string }>(
      'SELECT s.id FROM asset_evidence_sources s JOIN asset_evidence e ON e.id = s.asset_evidence_id WHERE e.definition_id = $1',
      [definitionId],
    );

    await query(
      `INSERT INTO asset_evidence_source_effects (id, tenant_id, asset_evidence_source_id, capability_id, technique_external_id, function, procedure_id, technique_role)
       VALUES ($1, $2, $3, $4, 'T1003.001', 'prevent', 'openaev:7ae7102c', NULL), ($5, $2, $3, $6, 'T1078.002', 'prevent', NULL, 'secondary_impact')`,
      [uuidv7(), TENANT_ID, sourceId, capabilityId('EDR'), uuidv7(), capabilityId('PAM')],
    );

    expect(await query(`
      SELECT c.external_id AS control, m.technique_external_id AS technique, m.procedure_id AS procedure, m.technique_role AS role
      FROM finding_definition_mappings m JOIN control_capabilities c ON c.id = m.capability_id
      WHERE m.definition_id = $1 AND (m.procedure_id IS NOT NULL OR m.technique_role IS NOT NULL)
      ORDER BY technique`, [definitionId])).toEqual([
      { control: 'EDR', technique: 'T1003.001', procedure: 'openaev:7ae7102c', role: null },
      { control: 'PAM', technique: 'T1078.002', procedure: null, role: 'secondary_impact' },
    ]);
    expect(await query(`
      SELECT m.technique_external_id AS technique, m.procedure_id AS procedure, m.technique_role AS role
      FROM finding_definition_mapping_changes m
      WHERE m.definition_id = $1 AND m.change = 'added' AND (m.procedure_id IS NOT NULL OR m.technique_role IS NOT NULL)
      ORDER BY technique`, [definitionId])).toEqual([
      { technique: 'T1003.001', procedure: 'openaev:7ae7102c', role: null },
      { technique: 'T1078.002', procedure: null, role: 'secondary_impact' },
    ]);
  });
});
