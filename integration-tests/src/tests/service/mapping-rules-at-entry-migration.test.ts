import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAPPING_RULES_LOCK_CLASS } from '@app/module';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { pool as workerPool } from '../../setup/db';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0074_mapping_rules_applied_at_the_entry';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

/** Replays the migration on a database at the schema before it, holding values the rules wrote on rule writes. */
describe('the migration to mapping rules applied at the entry', () => {
  const name = `${getWorkerDbName()}_m0074`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  const tenantId = uuidv7();
  const ruleId = uuidv7();
  const definitionId = uuidv7();
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const notices: Array<string> = [];
  let held: Array<string>;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const mapping = async () => (await query<{ line: string }>(`
    SELECT concat_ws(' ', c.external_id, m.technique_external_id, m.origin) AS line
    FROM finding_definition_mappings m JOIN control_capabilities c ON c.id = m.capability_id
    WHERE m.definition_id = $1`, [definitionId])).map((row) => row.line).sort();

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
    const osh = String(catalogue.find((row) => row['external_id'] === 'OSH')?.['id']);
    await query('INSERT INTO tenants (id, name) VALUES ($1, $2)', [tenantId, 'main']);
    await query('INSERT INTO finding_definitions (id, tenant_id, kind, identifier, name) VALUES ($1, $2, \'misconfiguration\', \'smb-001\', \'SMB signing\')', [definitionId, tenantId]);
    await query('BEGIN');
    await query(
      `INSERT INTO measurement_rules (id, tenant_id, name, type, capability_id, kind, code_match, code_value, rule_group_id)
       VALUES ($1, $2, 'SMB is a host matter', 'mapping', $3, 'misconfiguration', 'exact', 'smb-001', $1)`,
      [ruleId, tenantId, osh],
    );
    await query('INSERT INTO measurement_rule_techniques (tenant_id, rule_id, technique_external_id, function) VALUES ($1, $2, \'T1021\', \'prevent\')', [tenantId, ruleId]);
    await query('COMMIT');
    held = await mapping();
    await query('DELETE FROM finding_definition_mapping_changes');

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

  it('should remove what the rules wrote, and log each value as fallen at the upgrade under its rule\'s name', async () => {
    expect(held).toEqual(['OSH T1021 rule', 'OSH rule']);
    expect(await mapping()).toEqual([]);
    expect((await query<{ line: string }>(`
      SELECT concat_ws(' ', x.change, x.cause, x.origin, x.rule_id = $2, x.rule_name, x.technique_external_id) AS line
      FROM finding_definition_mapping_changes x WHERE x.definition_id = $1`, [definitionId, ruleId])).map((row) => row.line).sort()).toEqual([
      'fell carried_over rule t SMB is a host matter',
      'fell carried_over rule t SMB is a host matter T1021',
    ]);
    expect(notices).toContain('Removed 2 mapping values of origin rule');
  });

  it('should take the lock rule writers take, in the function that writes the mapping', async () => {
    const [{ definition }] = (await workerPool.query<{ definition: string }>('SELECT pg_get_functiondef(\'public.apply_mapping_rules\'::regproc) AS definition')).rows;
    expect([...definition.matchAll(/pg_advisory_xact_lock\w*\((\d+),/g)].map((match) => Number(match[1]))).toEqual([MAPPING_RULES_LOCK_CLASS]);
  });
});
