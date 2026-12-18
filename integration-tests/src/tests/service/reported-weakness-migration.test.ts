import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { pool as workerPool } from '../../setup/db';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0092_one_label_for_a_reported_defect';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

const TENANT_ID = uuidv7();
const SENDER_LABELS = [
  { check: 'openaev-weakness', kind: 'openaev_weakness' },
  { check: 'xtm-one-weakness', kind: 'xtm_one_weakness' },
  { check: 'outside-weakness', kind: 'outside_weakness' },
] as const;

/**
 * Replays the migration on a database at the schema before it, holding a weakness reported by each of
 * the three senders, two of them on one wording, their unique findings and a weakness rule per sender
 * on one control: every one of them reads one label, and what two senders reported alike is one.
 */
describe('the migration to one label for a reported defect', () => {
  const name = `${getWorkerDbName()}_m0092`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const evidenceIds: Array<string> = [];
  let tlsPqcEvidenceId = '';
  let firstRuleId = '';
  let firstUniqueId = '';
  let historyBefore: Array<Record<string, unknown>>;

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

    const [capability] = (await workerPool.query<Record<string, unknown>>('SELECT * FROM control_capabilities ORDER BY external_id LIMIT 1')).rows;
    await query('INSERT INTO control_capabilities SELECT * FROM json_populate_recordset(null::control_capabilities, $1)', [JSON.stringify([capability])]);
    await query('INSERT INTO tenants (id, name) VALUES ($1, \'Acme\')', [TENANT_ID]);
    const assetId = uuidv7();
    await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', \'portal\')', [assetId, TENANT_ID]);

    const finding = async (definitionId: string, check: string, kind: string, detail: string): Promise<string> => {
      const evidenceId = uuidv7();
      await query(
        `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, misconfiguration_check, misconfiguration_kind, misconfiguration_detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [evidenceId, TENANT_ID, assetId, definitionId, check, kind, detail],
      );
      await query(
        `INSERT INTO asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, state, origin, reason)
         VALUES ($1, $2, $3, '2026-12-10T10:00:00Z', 'applicable', 'exposed', 'Reported')`,
        [uuidv7(), TENANT_ID, evidenceId],
      );
      return evidenceId;
    };
    const definition = async (kind: string, identifier: string): Promise<string> => {
      const id = uuidv7();
      await query('INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name) VALUES ($1, $2, $3, $4, $4, $4)', [id, TENANT_ID, kind, identifier]);
      return id;
    };

    const shared = await definition('misconfiguration', 'mfa_off');
    const [openaev, xtmOne, outside] = SENDER_LABELS;
    evidenceIds.push(await finding(shared, openaev.check, openaev.kind, 'mfa_off'));
    evidenceIds.push(await finding(await definition('misconfiguration', 'public bucket'), xtmOne.check, xtmOne.kind, 'public bucket'));
    evidenceIds.push(await finding(await definition('misconfiguration', 'smb signing off'), outside.check, outside.kind, 'smb signing off'));
    tlsPqcEvidenceId = await finding(await definition('misconfiguration', 'unrecognised_line'), 'tls-pqc', 'unrecognised_line', 'unrecognised_line');

    for (const [index, label] of [openaev, xtmOne].entries()) {
      const id = uuidv7();
      if (index === 0) {
        firstUniqueId = id;
      }
      await query(
        `INSERT INTO unique_finding_scores (id, tenant_id, misconfiguration_check, misconfiguration_kind, misconfiguration_detail, affected_asset_count, first_seen_at)
         VALUES ($1, $2, $3, $4, 'mfa_off', 1, '2026-12-10T10:00:00Z')`,
        [id, TENANT_ID, label.check, label.kind],
      );
    }
    for (const [index, label] of SENDER_LABELS.entries()) {
      const id = uuidv7();
      if (index === 0) {
        firstRuleId = id;
      }
      await query(
        `INSERT INTO measurement_rules (id, rule_group_id, tenant_id, name, type, capability_id, kind, misconfiguration_check, misconfiguration_kind, created_at)
         VALUES ($1, $1, $2, $3, 'misconfiguration', $4, 'misconfiguration', $5, $6, $7)`,
        [id, TENANT_ID, `Weakness ${label.check}`, capability['id'], label.check, label.kind, `2026-12-1${index}T10:00:00Z`],
      );
    }
    historyBefore = await query('SELECT id, asset_evidence_id, state, origin, reason, state_changed_at FROM asset_evidence_history ORDER BY id');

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

  it('should file every sender\'s weakness under one label, keeping its detail, and leave the tls-pqc line as it was', async () => {
    const rows = await query<{ id: string, misconfiguration_check: string, misconfiguration_kind: string, misconfiguration_detail: string }>(
      'SELECT id, misconfiguration_check, misconfiguration_kind, misconfiguration_detail FROM asset_evidence',
    );
    const byId = new Map(rows.map((row) => [row.id, row]));

    expect(evidenceIds.map((id) => [byId.get(id)?.misconfiguration_check, byId.get(id)?.misconfiguration_kind])).toEqual(
      evidenceIds.map(() => ['reported-weakness', 'reported_weakness']),
    );
    expect(evidenceIds.map((id) => byId.get(id)?.misconfiguration_detail)).toEqual(['mfa_off', 'public bucket', 'smb signing off']);
    expect(byId.get(tlsPqcEvidenceId)).toMatchObject({ misconfiguration_check: 'tls-pqc', misconfiguration_kind: 'unrecognised_line' });
  });

  it('should keep one unique finding for a wording two senders reported, the earliest', async () => {
    expect(await query('SELECT id, misconfiguration_check, misconfiguration_kind, misconfiguration_detail FROM unique_finding_scores')).toEqual([
      { id: firstUniqueId, misconfiguration_check: 'reported-weakness', misconfiguration_kind: 'reported_weakness', misconfiguration_detail: 'mfa_off' },
    ]);
  });

  it('should keep one weakness rule per control, the earliest', async () => {
    expect(await query('SELECT id, misconfiguration_check, misconfiguration_kind FROM measurement_rules')).toEqual([
      { id: firstRuleId, misconfiguration_check: 'reported-weakness', misconfiguration_kind: 'reported_weakness' },
    ]);
  });

  it('should refuse a rule under a sender\'s label', async () => {
    await expect(query(
      `INSERT INTO measurement_rules (id, rule_group_id, tenant_id, name, type, capability_id, kind, misconfiguration_check, misconfiguration_kind)
       SELECT $1, $1, tenant_id, 'Old label', 'misconfiguration', capability_id, 'misconfiguration', 'openaev-weakness', 'openaev_weakness' FROM measurement_rules LIMIT 1`,
      [uuidv7()],
    )).rejects.toThrow(/measurement_rules_misconfiguration_check_ck/);
  });

  it('should rewrite no history line', async () => {
    expect(await query('SELECT id, asset_evidence_id, state, origin, reason, state_changed_at FROM asset_evidence_history ORDER BY id')).toEqual(historyBefore);
  });

  it('should file a reported weakness under its detail folded, as a name', async () => {
    const [filed] = await query<{ kind: string, identifier: string, code: string | null, name: string }>(
      'SELECT kind, identifier, code, name FROM public.finding_definition_of(null::uuid, null::uuid, null, null, null, null, null, \'reported-weakness\', \'reported_weakness\', \'MFA_off\')',
    );

    expect(filed).toEqual({ kind: 'misconfiguration', identifier: 'mfa_off', code: null, name: 'MFA_off' });
  });
});
