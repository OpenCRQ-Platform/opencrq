import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS, TLS_PQC_CHECK_NAMES } from '@app/module';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0091_checks_by_name';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

const TENANT_ID = uuidv7();
const folded = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Replays the migration on a database at the schema before it, holding the six `tls-pqc` checks filed
 * under their code and their sender's check and kind, a misconfiguration of the same test, and their
 * unique findings: each check moves to its name, keeping its definition, its findings and their
 * history lines.
 */
describe('the migration of compliance checks to their name', () => {
  const name = `${getWorkerDbName()}_m0091`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const definitionIds = new Map<string, string>();
  const evidenceIds = new Map<string, string>();
  let unrecognisedEvidenceId = '';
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

    await query('INSERT INTO tenants (id, name) VALUES ($1, \'Acme\')', [TENANT_ID]);
    const assetId = uuidv7();
    await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', \'portal\')', [assetId, TENANT_ID]);
    const finding = async (definitionId: string, check: string, kind: string): Promise<string> => {
      const evidenceId = uuidv7();
      await query(
        `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, misconfiguration_check, misconfiguration_kind)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [evidenceId, TENANT_ID, assetId, definitionId, check, kind],
      );
      await query(
        `INSERT INTO asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, state, origin, reason)
         VALUES ($1, $2, $3, '2026-12-10T10:00:00Z', 'applicable', 'exposed', 'Port 443 failed')`,
        [uuidv7(), TENANT_ID, evidenceId],
      );
      return evidenceId;
    };
    for (const kind of TLS_PQC_CHECK_KINDS) {
      const id = uuidv7();
      definitionIds.set(kind, id);
      await query(
        'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name) VALUES ($1, $2, \'compliance_check\', $3, $3, $4)',
        [id, TENANT_ID, TLS_PQC_CHECK_CODES[kind], TLS_PQC_CHECK_NAMES[kind]],
      );
      evidenceIds.set(kind, await finding(id, 'tls-pqc', kind));
      await query(
        `INSERT INTO unique_finding_scores (id, tenant_id, misconfiguration_check, misconfiguration_kind, affected_asset_count, first_seen_at)
         VALUES ($1, $2, 'tls-pqc', $3, 1, '2026-12-10T10:00:00Z')`,
        [uuidv7(), TENANT_ID, kind],
      );
    }
    const unrecognised = uuidv7();
    await query(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name) VALUES ($1, $2, \'misconfiguration\', \'unrecognised_line\', \'unrecognised_line\', \'Unrecognised line\')',
      [unrecognised, TENANT_ID],
    );
    unrecognisedEvidenceId = await finding(unrecognised, 'tls-pqc', 'unrecognised_line');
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

  it('should file each check under its folded name, keeping its definition, its code as a label and its name', async () => {
    const rows = await query<{ id: string, identifier: string, code: string, name: string }>('SELECT id, identifier, code, name FROM finding_definitions WHERE kind = \'compliance_check\'');

    expect(rows.toSorted((a, b) => a.identifier.localeCompare(b.identifier))).toEqual(TLS_PQC_CHECK_KINDS
      .map((kind) => ({ id: definitionIds.get(kind), identifier: folded(TLS_PQC_CHECK_NAMES[kind]), code: TLS_PQC_CHECK_CODES[kind], name: TLS_PQC_CHECK_NAMES[kind] }))
      .toSorted((a, b) => a.identifier.localeCompare(b.identifier)));
  });

  it('should carry each check\'s name on its findings in place of its sender\'s check and kind, and leave the line no check names as it was', async () => {
    const findings = await query<{ id: string, check_name: string | null, misconfiguration_check: string | null, misconfiguration_kind: string | null }>(
      'SELECT id, check_name, misconfiguration_check, misconfiguration_kind FROM asset_evidence',
    );
    const byId = new Map(findings.map((row) => [row.id, row]));

    for (const kind of TLS_PQC_CHECK_KINDS) {
      expect(byId.get(evidenceIds.get(kind)!)).toMatchObject({ check_name: folded(TLS_PQC_CHECK_NAMES[kind]), misconfiguration_check: null, misconfiguration_kind: null });
    }
    expect(byId.get(unrecognisedEvidenceId)).toMatchObject({ check_name: null, misconfiguration_check: 'tls-pqc', misconfiguration_kind: 'unrecognised_line' });
  });

  it('should key each check\'s unique finding by its name', async () => {
    const rows = await query<{ check_name: string | null, misconfiguration_check: string | null }>('SELECT check_name, misconfiguration_check FROM unique_finding_scores');

    expect(rows.map((row) => [row.check_name, row.misconfiguration_check]).toSorted()).toEqual(TLS_PQC_CHECK_KINDS.map((kind) => [folded(TLS_PQC_CHECK_NAMES[kind]), null]).toSorted());
  });

  it('should rewrite no history line', async () => {
    expect(await query('SELECT id, asset_evidence_id, state, origin, reason, state_changed_at FROM asset_evidence_history ORDER BY id')).toEqual(historyBefore);
  });

  it('should file a definition named by the filing function as a check is filed: by its name', async () => {
    const [filed] = await query<{ kind: string, identifier: string, code: string }>(
      'SELECT kind, identifier, code FROM public.finding_definition_of(null::uuid, null::uuid, null, null, null, null, null, \'tls-pqc\', \'no_tls13\', null)',
    );

    expect(filed).toEqual({ kind: 'compliance_check', identifier: 'tls 1.3 supported', code: 'tls13_supported' });
  });
});
