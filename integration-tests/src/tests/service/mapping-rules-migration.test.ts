import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deriveSeedId, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS, TLS_PQC_CHECK_NAMES } from '@app/module';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { pool as workerPool } from '../../setup/db';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0068_mapping_rules_on_the_message';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

const TENANTS = { main: uuidv7(), oneDisabled: uuidv7(), oneTechnique: uuidv7(), untouched: uuidv7() };
const MEASURES = 'measures the post-quantum key exchange';
const LONG_PATTERN = `*${'.'.repeat(150)}`;

/** The rules every tenant was given at the time, as their ids were derived. */
const CATALOG_ID = '41b8ca13-93d2-40ef-8bbd-b73e4939144c';
const DEFAULT_MEASURES_RULE = { name: 'tls-pqc: every check measures the post-quantum key exchange', capabilityExternalId: 'DIT-PQC', reach: 0.8 } as const;
const EDR_FAMILY_RULES = [{ family: 'EDR', capabilityExternalId: 'EDR' }, { family: 'EDR', capabilityExternalId: 'OSH' }] as const;
const defaultFamilyRuleId = (tenantId: string, rule: { family: string, capabilityExternalId: string }): string =>
  deriveSeedId(`${tenantId}:family:${rule.family}:${rule.capabilityExternalId}`, CATALOG_ID);
const defaultFamilyRuleGroupId = (tenantId: string): string => defaultFamilyRuleId(tenantId, EDR_FAMILY_RULES[0]);
const defaultMeasuresRuleId = (tenantId: string): string =>
  deriveSeedId(`${tenantId}:measures:hybrid_key_exchange:${DEFAULT_MEASURES_RULE.capabilityExternalId}`, CATALOG_ID);

/** The id the per-check measures rules had, the hybrid key exchange check's being the one kept. */
const perCheckRuleId = (tenantId: string, code: string): string =>
  deriveSeedId(`${tenantId}:measures:${code}:${DEFAULT_MEASURES_RULE.capabilityExternalId}`, CATALOG_ID);

/**
 * Replays the migration on a database at the schema before it, seeded with the rules it converts: what
 * a tenant's rules map before must be what the converted rules map once recomputed.
 */
describe('the migration to mapping rules on the message', () => {
  const name = `${getWorkerDbName()}_m0068`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const notices: Array<string> = [];
  let before: Record<string, Array<string>>;
  let after: Record<string, Array<string>>;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const capability = new Map<string, string>();
  const capabilityId = (externalId: string): string => {
    const id = capability.get(externalId);
    if (id === undefined) {
      throw new Error(`No control ${externalId} in the catalogue`);
    }
    return id;
  };

  const rule = async (tenantId: string, row: {
    id?: string, name: string, control: string, kind: string, codePattern?: string, enabled?: boolean, isDefault?: boolean,
    testsFamily?: string, measures?: boolean, techniques?: Array<string>,
  }): Promise<string> => {
    const id = row.id ?? uuidv7();
    await query(
      `INSERT INTO measurement_rules (id, tenant_id, name, type, capability_id, enabled, is_default, kind, code_pattern, tests_family, measures, reach)
       VALUES ($1, $2, $3, 'mapping', $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, tenantId, row.name, capabilityId(row.control), row.enabled ?? true, row.isDefault ?? false, row.kind, row.codePattern ?? null,
        row.testsFamily ?? null, row.measures ?? false, row.measures === true ? DEFAULT_MEASURES_RULE.reach : null],
    );
    for (const technique of row.techniques ?? []) {
      await query('INSERT INTO measurement_rule_techniques (tenant_id, rule_id, technique_external_id, function) VALUES ($1, $2, $3, \'prevent\')', [tenantId, id, technique]);
    }
    return id;
  };

  const definition = async (tenantId: string, kind: string, identifier: string, extra: { testsFamily?: string, tlsPqcCheck?: string } = {}): Promise<void> => {
    const id = uuidv7();
    await query(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name, tests_family) VALUES ($1, $2, $3, $4, $4, $5)',
      [id, tenantId, kind, identifier, extra.testsFamily ?? null],
    );
    if (extra.tlsPqcCheck !== undefined) {
      const [assetId, evidenceId] = [uuidv7(), uuidv7()];
      await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', $3)', [assetId, tenantId, `Host ${assetId}`]);
      await query(
        'INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, misconfiguration_check, misconfiguration_kind) VALUES ($1, $2, $3, $4, \'tls-pqc\', $5)',
        [evidenceId, tenantId, assetId, id, extra.tlsPqcCheck],
      );
      await query(
        'INSERT INTO asset_evidence_sources (id, tenant_id, asset_evidence_id, source, sub_source) VALUES ($1, $2, $3, \'openaev\', \'tls-pqc\')',
        [uuidv7(), tenantId, evidenceId],
      );
    }
  };

  const perCheckRules = async (tenantId: string, change: { disable?: string, technique?: string } = {}) => {
    for (const kind of TLS_PQC_CHECK_KINDS) {
      const code = TLS_PQC_CHECK_CODES[kind];
      await rule(tenantId, {
        id: perCheckRuleId(tenantId, code), name: `tls-pqc: ${TLS_PQC_CHECK_NAMES[kind]} ${MEASURES}`, control: DEFAULT_MEASURES_RULE.capabilityExternalId,
        kind: 'expectation', codePattern: code, isDefault: true, measures: true, enabled: change.disable !== code,
        techniques: change.technique === code ? ['T1557'] : [],
      });
      await definition(tenantId, 'expectation', code, { tlsPqcCheck: kind });
    }
  };

  const edrFamily = async (tenantId: string) => {
    for (const family of EDR_FAMILY_RULES) {
      await rule(tenantId, {
        id: defaultFamilyRuleId(tenantId, family), name: `EDR family: ${family.capabilityExternalId}`, control: family.capabilityExternalId,
        kind: 'expectation', testsFamily: 'EDR', isDefault: true,
      });
    }
    await definition(tenantId, 'expectation', 'edr test', { testsFamily: 'EDR' });
  };

  /** Each tenant's mapping, as `identifier -> control technique function measures reach origin`, whatever rule holds it. */
  const mapping = async (): Promise<Record<string, Array<string>>> => {
    const rows = await query<{ tenant_id: string, line: string }>(`
      SELECT m.tenant_id, concat_ws(' ', d.identifier, '->', c.external_id, m.technique_external_id, m.function, m.measures, m.reach, m.origin) AS line
      FROM finding_definition_mappings m
      JOIN finding_definitions d ON d.id = m.definition_id
      JOIN control_capabilities c ON c.id = m.capability_id`);
    return Object.fromEntries(Object.entries(TENANTS).map(([key, tenantId]) => [key, rows.filter((row) => row.tenant_id === tenantId).map((row) => row.line).sort()]));
  };

  const rulesOf = async (tenantId: string) => query<{
    id: string, rule_group_id: string, name: string, enabled: boolean, kind: string, code_match: string | null, code_value: string | null,
    sub_source: string | null, techniques: Array<string>,
  }>(`
    SELECT r.id, r.rule_group_id, r.name, r.enabled, r.kind, r.code_match, r.code_value, r.sub_source,
      array(SELECT t.technique_external_id FROM measurement_rule_techniques t WHERE t.rule_id = r.id ORDER BY 1) AS techniques
    FROM measurement_rules r WHERE r.tenant_id = $1 ORDER BY r.name, r.id`, [tenantId]);

  beforeAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.query(`CREATE DATABASE "${name}"`);
    pool = new pg.Pool({ ...pgConfig, database: name });
    client = await pool.connect();
    client.on('notice', (notice) => notices.push(notice.message ?? ''));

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
    for (const [key, tenantId] of Object.entries(TENANTS)) {
      await query('INSERT INTO tenants (id, name) VALUES ($1, $2)', [tenantId, key]);
    }

    const { main } = TENANTS;
    await rule(main, { name: 'Exact code', control: 'OSH', kind: 'misconfiguration', codePattern: 'SMB-001' });
    await rule(main, { name: 'A glob', control: 'NDR', kind: 'misconfiguration', codePattern: 'tls-*-weak?' });
    await rule(main, { name: 'A literal dot', control: 'SEG', kind: 'misconfiguration', codePattern: 'ssl.v3*' });
    await rule(main, { name: 'Disabled', control: 'EDR', kind: 'misconfiguration', codePattern: 'smb-*', enabled: false });
    await rule(main, { name: 'With techniques', control: 'NDR', kind: 'misconfiguration', codePattern: 'smb-001', techniques: ['T1021', 'T1210'] });
    await rule(main, { name: 'Too long once converted', control: 'OSH', kind: 'misconfiguration', codePattern: LONG_PATTERN });
    await rule(main, { name: 'EDR family', control: 'EDR', kind: 'expectation', testsFamily: 'EDR' });
    for (const identifier of ['smb-001', 'smb-0011', 'tls-1.0-weak1', 'tls-1.0-weak12', 'ssl.v3-enabled', 'sslxv3-enabled']) {
      await definition(main, 'misconfiguration', identifier);
    }
    await edrFamily(main);
    await perCheckRules(TENANTS.oneDisabled, { disable: TLS_PQC_CHECK_CODES.legacy_protocol });
    await perCheckRules(TENANTS.oneTechnique, { technique: TLS_PQC_CHECK_CODES.no_tls13 });
    await perCheckRules(TENANTS.untouched);
    await edrFamily(TENANTS.untouched);
    before = await mapping();

    await query('BEGIN');
    for (const statement of statementsOf(MIGRATION)) {
      await query(statement);
    }
    await query('COMMIT');
    // Every rule recomputed by the engine the migration installs, as a rule edit would.
    await query('BEGIN');
    await query('SELECT set_config(\'app.mapping_cause\', \'carried_over\', true)');
    await query('UPDATE measurement_rules SET enabled = enabled');
    await query('COMMIT');
    after = await mapping();
  }, 120_000);

  afterAll(async () => {
    client.release();
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.end();
  });

  it('should map what the former rules mapped, for every tenant', () => {
    expect(before.main).toEqual([
      'edr test -> EDR f rule', 'edr test -> EDR f rule', 'edr test -> OSH f rule',
      'smb-001 -> NDR T1021 prevent f rule', 'smb-001 -> NDR T1210 prevent f rule', 'smb-001 -> NDR f rule', 'smb-001 -> OSH f rule',
      'ssl.v3-enabled -> SEG f rule', 'tls-1.0-weak1 -> NDR f rule',
    ]);
    expect(before.oneDisabled).toHaveLength(TLS_PQC_CHECK_KINDS.length - 1);
    expect(before.untouched).toHaveLength(TLS_PQC_CHECK_KINDS.length + EDR_FAMILY_RULES.length);
    expect(after).toEqual(before);
  });

  it('should turn a glob into the expression it stood for, keep ids, switches and techniques, and drop what the bound cannot hold with a notice', async () => {
    const rules = new Map((await rulesOf(TENANTS.main)).map((row) => [row.name, row]));
    expect(rules.get('Exact code')).toMatchObject({ code_match: 'exact', code_value: 'SMB-001', enabled: true });
    expect(rules.get('A glob')).toMatchObject({ code_match: 'regex', code_value: '^tls-.*-weak.$' });
    expect(rules.get('A literal dot')).toMatchObject({ code_match: 'regex', code_value: '^ssl\\.v3.*$' });
    expect(rules.get('Disabled')).toMatchObject({ enabled: false, code_value: '^smb-.*$' });
    expect(rules.get('With techniques')).toMatchObject({ code_match: 'exact', techniques: ['T1021', 'T1210'] });
    expect(rules.has('Too long once converted')).toBe(false);
    expect(notices.filter((notice) => notice.includes('exceeds 200 characters'))).toEqual([
      `Deleting 1 measurement rules whose converted code expression exceeds 200 characters: Too long once converted (${TENANTS.main})`,
    ]);
  });

  it('should merge a family\'s default rules under its first control\'s id, leaving its name to a rule of the tenant that already bore it', async () => {
    const family = (rows: Awaited<ReturnType<typeof rulesOf>>) => rows.filter((row) => row.name.startsWith('EDR family'));
    const main = family(await rulesOf(TENANTS.main));
    expect(main.filter((row) => row.name === 'EDR family')).toHaveLength(1);
    expect(main.filter((row) => row.name === 'EDR family (built-in)').map((row) => row.rule_group_id))
      .toEqual(EDR_FAMILY_RULES.map(() => defaultFamilyRuleGroupId(TENANTS.main)));
    const untouched = family(await rulesOf(TENANTS.untouched));
    expect(new Set(untouched.map((row) => `${row.name} ${row.rule_group_id}`))).toEqual(new Set([`EDR family ${defaultFamilyRuleGroupId(TENANTS.untouched)}`]));
  });

  it('should merge the six tls-pqc rules only where the tenant left them as seeded, and keep the others as converted', async () => {
    const measures = async (tenantId: string) => (await rulesOf(tenantId)).filter((row) => row.name.endsWith(MEASURES));
    expect(await measures(TENANTS.untouched)).toEqual([expect.objectContaining({
      id: defaultMeasuresRuleId(TENANTS.untouched), name: DEFAULT_MEASURES_RULE.name, sub_source: 'tls-pqc', code_value: null, enabled: true, techniques: [],
    })]);

    for (const [tenantId, change] of [[TENANTS.oneDisabled, 'legacy_protocol_refused'], [TENANTS.oneTechnique, 'tls13_supported']] as const) {
      const kept = await measures(tenantId);
      expect(kept.map((row) => row.id).sort()).toEqual(TLS_PQC_CHECK_KINDS.map((kind) => perCheckRuleId(tenantId, TLS_PQC_CHECK_CODES[kind])).sort());
      expect(kept.every((row) => row.kind === 'expectation' && row.code_match === 'exact' && row.sub_source === null)).toBe(true);
      expect(kept.filter((row) => !row.enabled).map((row) => row.code_value)).toEqual(tenantId === TENANTS.oneDisabled ? [change] : []);
      expect(kept.filter((row) => row.techniques.length > 0).map((row) => row.code_value)).toEqual(tenantId === TENANTS.oneTechnique ? [change] : []);
    }
  });
});
