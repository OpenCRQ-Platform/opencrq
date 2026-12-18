import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0087_observation_metadata';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

const TENANT_ID = uuidv7();
const SENDER_ID = uuidv7();
const SAID_AT = '2026-12-01 10:00:00+00';

/**
 * Replays the migrations on a database at the schema before `0087`, holding observations that named a
 * location, a finding that held a port, and the journal lines of the location fields: the location
 * becomes the observation's metadata, and the journal reads the metadata set.
 */
describe('the migration to the metadata of an observation', () => {
  const name = `${getWorkerDbName()}_m0087`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const ids = { located: uuidv7(), urlOnly: uuidv7(), unnamed: uuidv7(), named: uuidv7() };

  const asset = async (assetName: string): Promise<string> => {
    const id = uuidv7();
    await query('INSERT INTO supporting_assets (id, tenant_id, category_id, name) VALUES ($1, $2, \'host\', $3)', [id, TENANT_ID, assetName]);
    return id;
  };

  const definition = async (identifier: string): Promise<string> => {
    const id = uuidv7();
    await query(
      'INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name) VALUES ($1, $2, \'compliance_check\', $3, $3, $3)',
      [id, TENANT_ID, identifier],
    );
    return id;
  };

  const finding = async (assetName: string, port: number | null): Promise<string> => {
    const id = uuidv7();
    await query(
      `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, misconfiguration_check, misconfiguration_kind, misconfiguration_port)
       VALUES ($1, $2, $3, $4, 'tls-pqc', 'no_tls13', $5)`,
      [id, TENANT_ID, await asset(assetName), await definition(`check-${assetName}`), port],
    );
    return id;
  };

  const observation = (id: string, findingId: string, location: { port?: number, protocol?: string, path?: string, url?: string } = {}) => query(
    `INSERT INTO asset_evidence_sources (id, tenant_id, asset_evidence_id, source, source_finding_id, status, location_port, location_protocol, location_path, location_url)
     VALUES ($1, $2, $3, 'openaev', $4, 'open', $5, $6, $7, $8)`,
    [id, TENANT_ID, findingId, `source-${id}`, location.port ?? null, location.protocol ?? null, location.path ?? null, location.url ?? null],
  );

  const line = (observationId: string, field: string, oldValue: string | null, newValue: string | null) => query(
    `INSERT INTO asset_evidence_source_events (id, tenant_id, asset_evidence_source_id, field, old_value, new_value, service_account_id, observed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
    [uuidv7(), TENANT_ID, observationId, field, oldValue, newValue, SENDER_ID, SAID_AT],
  );

  const metadataOf = (observationId: string) => query<{ position: number, label: string, value: string, type: string }>(
    'SELECT position, label, value, type FROM asset_evidence_source_metadata WHERE asset_evidence_source_id = $1 ORDER BY position',
    [observationId],
  );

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
    const portless = await finding('portless', null);
    await observation(ids.located, portless, { port: 8443, protocol: ' tcp ', path: '/login', url: ' https://pay.example/login ' });
    await observation(ids.urlOnly, await finding('url-only', null), { protocol: '   ', url: 'ftp://pay.example/files' });
    const held = await finding('held', 443);
    await observation(ids.unnamed, held);
    await observation(ids.named, held, { port: 22 });

    await line(ids.located, 'location_port', '443', '8443');
    await line(ids.located, 'location_protocol', null, '"tcp"');
    await line(ids.located, 'severity_level', '"low"', '"high"');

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

  it('should turn a location into entries in the order port, protocol, path, url, typing a web address as a url and trimming each value', async () => {
    expect(await metadataOf(ids.located)).toEqual([
      { position: 0, label: 'Port', value: '8443', type: 'number' },
      { position: 1, label: 'Protocol', value: 'tcp', type: 'text' },
      { position: 2, label: 'Path', value: '/login', type: 'text' },
      { position: 3, label: 'URL', value: 'https://pay.example/login', type: 'url' },
    ]);
  });

  it('should keep an address that is not a web one as text and leave out a blank value', async () => {
    expect(await metadataOf(ids.urlOnly)).toEqual([{ position: 0, label: 'URL', value: 'ftp://pay.example/files', type: 'text' }]);
  });

  it('should give a finding\'s port to the observations naming none, and keep the port an observation names', async () => {
    expect(await metadataOf(ids.unnamed)).toEqual([{ position: 0, label: 'Port', value: '443', type: 'number' }]);
    expect(await metadataOf(ids.named)).toEqual([{ position: 0, label: 'Port', value: '22', type: 'number' }]);
  });

  it('should read the journal lines of a location field as lines of the metadata set, a replaced value as removed then added a microsecond later', async () => {
    const lines = await query<{ field: string, oldValue: string | null, newValue: string | null, at: string }>(
      `SELECT field, old_value AS "oldValue", new_value AS "newValue", to_char(created_at AT TIME ZONE 'UTC', 'HH24:MI:SS.US') AS at
       FROM asset_evidence_source_events WHERE asset_evidence_source_id = $1 AND field <> 'severity_level' ORDER BY created_at, new_value NULLS FIRST`,
      [ids.located],
    );

    expect(lines.map(({ field, oldValue, newValue, at }) => ({
      field, oldValue: oldValue === null ? null : JSON.parse(oldValue), newValue: newValue === null ? null : JSON.parse(newValue), at,
    }))).toEqual([
      { field: 'metadata', oldValue: { label: 'Port', value: '443', type: 'number' }, newValue: null, at: '10:00:00.000000' },
      { field: 'metadata', oldValue: null, newValue: { label: 'Protocol', value: 'tcp', type: 'text' }, at: '10:00:00.000000' },
      { field: 'metadata', oldValue: null, newValue: { label: 'Port', value: '8443', type: 'number' }, at: '10:00:00.000001' },
    ]);
    expect(await query('SELECT field FROM asset_evidence_source_events WHERE field LIKE \'location\\_%\'')).toEqual([]);
    expect(await query('SELECT old_value AS "oldValue", new_value AS "newValue" FROM asset_evidence_source_events WHERE field = \'severity_level\'')).toEqual([{ oldValue: '"low"', newValue: '"high"' }]);
  });

  it('should drop the port of a finding and the location columns of an observation', async () => {
    expect(await query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE (table_name = 'asset_evidence' AND column_name = 'misconfiguration_port')
          OR (table_name = 'asset_evidence_sources' AND column_name LIKE 'location\\_%')`,
    )).toEqual([]);
  });
});
