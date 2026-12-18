import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { pool as workerPool } from '../../setup/db';

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const MIGRATION = '0090_attack_cell_identity';
const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8'))).entries;
const statementsOf = (tag: string): Array<string> => readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
  .split('--> statement-breakpoint')
  .filter((statement) => statement.trim() !== '');

const TENANT_ID = uuidv7();
const UNKNOWN_FAMILY = 'MAINFRAME_MONITOR';
const BEFORE = '2026-01-01T00:00:00Z';

type Seeded = { finding: string, observations: Array<string> };

/**
 * Replays the migration on a database at the schema before it, holding technique tests filed by defence
 * family: the findings of one technique and function on one asset split along the controls their
 * family stands for, each observation keeping its place or being copied, the old findings closed.
 */
describe('the migration to the attack cell identity', () => {
  const name = `${getWorkerDbName()}_m0090`;
  const admin = new pg.Pool({ ...pgConfig, database: 'postgres' });
  let pool: pg.Pool;
  let client: pg.PoolClient;
  const query = async <Row extends pg.QueryResultRow>(text: string, values: Array<unknown> = []) => (await client.query<Row>(text, values)).rows;

  const capability = new Map<string, string>();
  let techniqueRowId = '';
  let assetId = '';
  let connectorId = '';
  let userId = '';

  const oldFindings = new Map<string, Seeded>();
  const observationIds = new Map<string, string>();
  let historyBefore: Array<{ id: string, state: string, state_changed_at: string }> = [];

  /** One old finding of a technique test filed by `family`, with its observations, and one history row. */
  const finding = async (
    key: string,
    row: { family: string, fn: 'prevent' | 'detect', state: string, origin: string },
    observations: Array<{ key: string, sourceFindingId: string, campaign: string, result: 'pass' | 'fail', effects: Array<string> }>,
  ): Promise<void> => {
    const [definitionId, evidenceId] = [uuidv7(), uuidv7()];
    const identifier = `T1003:${row.fn === 'prevent' ? 'prevention' : 'detection'}:${row.family}`;
    await query(
      `INSERT INTO finding_definitions (id, tenant_id, kind, identifier, code, name, tests_techniques, tests_function, tests_family)
       VALUES ($1, $2, 'attack_simulation', $3, $3, 'OS Credential Dumping', ARRAY['T1003'], $4, $5)`,
      [definitionId, TENANT_ID, identifier, row.fn, row.family],
    );
    await query(
      `INSERT INTO asset_evidence (id, tenant_id, supporting_asset_id, definition_id, mitre_technique_id, expectation_type, security_platform_type, evaluated_at, source_scenario_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scenario-1')`,
      [evidenceId, TENANT_ID, assetId, definitionId, techniqueRowId, row.fn === 'prevent' ? 'prevention' : 'detection', row.family, BEFORE],
    );
    await query(
      `INSERT INTO asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, origin)
       VALUES ($1, $2, $3, $4, $4, $5, $6)`,
      [uuidv7(), TENANT_ID, evidenceId, BEFORE, row.state, row.origin],
    );
    const ids: Array<string> = [];
    for (const observation of observations) {
      const id = uuidv7();
      ids.push(id);
      observationIds.set(observation.key, id);
      await query(
        `INSERT INTO asset_evidence_sources (id, tenant_id, asset_evidence_id, connector_id, source_finding_id, source, status, result, observed_at, campaign_id, campaign_name, link)
         VALUES ($1, $2, $3, $4, $5, 'openaev', 'open', $6, $7, $8, $9, $10)`,
        [id, TENANT_ID, evidenceId, connectorId, observation.sourceFindingId, observation.result, BEFORE, observation.campaign, `Campaign ${observation.campaign}`, `https://openaev.test/${observation.sourceFindingId}`],
      );
      await query(
        'INSERT INTO asset_evidence_verdicts (id, tenant_id, asset_evidence_id, connector_id, source_finding_id, is_exposed, observed_at, recorded_at, campaign_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8)',
        [uuidv7(), TENANT_ID, evidenceId, connectorId, observation.sourceFindingId, observation.result === 'fail', BEFORE, observation.campaign],
      );
      await query('INSERT INTO asset_evidence_source_metadata (id, tenant_id, asset_evidence_source_id, position, label, value, type) VALUES ($1, $2, $3, 0, \'Host\', \'dc-01\', \'text\')', [uuidv7(), TENANT_ID, id]);
      await query('INSERT INTO asset_evidence_source_techniques (id, tenant_id, asset_evidence_source_id, technique_external_id, role) VALUES ($1, $2, $3, \'T1003\', \'exploitation\')', [uuidv7(), TENANT_ID, id]);
      await query('INSERT INTO asset_evidence_source_events (id, tenant_id, asset_evidence_source_id, field, new_value, user_id, observed_at) VALUES ($1, $2, $3, \'result\', $4, $5, $6)', [uuidv7(), TENANT_ID, id, observation.result, userId, BEFORE]);
      for (const control of observation.effects) {
        await query('INSERT INTO asset_evidence_source_effects (id, tenant_id, asset_evidence_source_id, capability_id) VALUES ($1, $2, $3, $4)', [uuidv7(), TENANT_ID, id, capability.get(control)]);
      }
    }
    oldFindings.set(key, { finding: evidenceId, observations: ids });
  };

  /** What each new finding is: its cell and its observations, as `identifier | platform type | control | function | technique`. */
  const cells = async () => query<{ id: string, line: string }>(`
    SELECT e.id, concat_ws(' | ', d.identifier, '[' || e.security_platform_type || ']', coalesce(c.external_id, '-'), e.attack_function, e.attack_technique, d.name) AS line
    FROM asset_evidence e
    JOIN finding_definitions d ON d.id = e.definition_id
    LEFT JOIN control_capabilities c ON c.id = e.attack_capability_id
    WHERE e.attack_function IS NOT NULL
    ORDER BY d.identifier`);

  const cellOf = async (identifier: string): Promise<string> => {
    const [row] = await query<{ id: string }>('SELECT e.id FROM asset_evidence e JOIN finding_definitions d ON d.id = e.definition_id WHERE d.identifier = $1 AND e.attack_function IS NOT NULL', [identifier]);
    return row.id;
  };

  const observationsOf = async (findingId: string) => query<{ id: string, source_finding_id: string, campaign_id: string, link: string }>(
    'SELECT id, source_finding_id, campaign_id, link FROM asset_evidence_sources WHERE asset_evidence_id = $1 ORDER BY source_finding_id',
    [findingId],
  );

  const effectsOf = async (observationId: string) => (await query<{ control: string }>(
    'SELECT c.external_id AS control FROM asset_evidence_source_effects x JOIN control_capabilities c ON c.id = x.capability_id WHERE x.asset_evidence_source_id = $1 ORDER BY 1',
    [observationId],
  )).map((row) => row.control);

  const historyOf = async (findingId: string) => query<{ id: string, state: string, origin: string, state_changed_at: string }>(
    'SELECT id, state, origin, state_changed_at::text FROM asset_evidence_history WHERE asset_evidence_id = $1 ORDER BY state_changed_at, id',
    [findingId],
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
    userId = uuidv7();
    await query('INSERT INTO users (id, email) VALUES ($1, \'analyst@acme.test\')', [userId]);
    connectorId = uuidv7();
    await query('INSERT INTO integration_settings (id, tenant_id, source) VALUES ($1, $2, \'openaev\')', [connectorId, TENANT_ID]);

    await finding('edr', { family: 'EDR', fn: 'prevent', state: 'applicable', origin: 'exposed' }, [
      { key: 'edrFail', sourceFindingId: 'obs-1', campaign: 'c1', result: 'fail', effects: ['EDR', 'OSH'] },
      { key: 'edrPass', sourceFindingId: 'obs-2', campaign: 'c2', result: 'pass', effects: ['EDR', 'OSH'] },
    ]);
    await finding('xdr', { family: 'XDR', fn: 'prevent', state: 'applicable', origin: 'exposed' }, [
      { key: 'xdr', sourceFindingId: 'obs-3', campaign: 'c1', result: 'fail', effects: ['EDR', 'NDR', 'SEG'] },
    ]);
    await finding('ndr', { family: 'NDR', fn: 'detect', state: 'applicable', origin: 'exposed' }, [
      { key: 'ndr', sourceFindingId: 'obs-4', campaign: 'c2', result: 'fail', effects: ['NDR', 'IPS'] },
    ]);
    await finding('unknown', { family: UNKNOWN_FAMILY, fn: 'prevent', state: 'applicable', origin: 'exposed' }, [
      { key: 'unknown', sourceFindingId: 'obs-5', campaign: 'c1', result: 'fail', effects: ['SOC'] },
    ]);
    await finding('siem', { family: 'SIEM', fn: 'detect', state: 'dismissed', origin: 'not_exposed' }, [
      { key: 'siem', sourceFindingId: 'obs-6', campaign: 'c1', result: 'pass', effects: ['SIEM'] },
    ]);

    await query(
      `INSERT INTO openaev_attack_observations (tenant_id, connector_id, openaev_tenant_id, observation_id, source_asset_id, scenario_id, attack_pattern_external_id, expectation_type, simulation_status, last_reported_at, evidence_platform_types)
       VALUES ($1, $2, 't', 'm-1', 'a', 's', 'T1003', 'prevention', 'FINISHED', now(), ARRAY['EDR', 'XDR']),
              ($1, $2, 't', 'm-2', 'a', 's', 'T1003', 'detection', 'FINISHED', now(), ARRAY['NDR', $3]),
              ($1, $2, 't', 'm-3', 'a', 's', 'T1003', 'detection', 'FINISHED', now(), ARRAY['SOAR'])`,
      [TENANT_ID, connectorId, UNKNOWN_FAMILY],
    );

    historyBefore = await query('SELECT id, state, state_changed_at::text FROM asset_evidence_history ORDER BY id');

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

  it('should hold one finding per asset, control, function and technique, named by the technique', async () => {
    expect((await cells()).map((row) => row.line).toSorted()).toEqual([
      ':prevent:T1003 | [] | - | prevent | T1003 | OS Credential Dumping',
      'EDR:prevent:T1003 | [EDR] | EDR | prevent | T1003 | OS Credential Dumping',
      'IPS:detect:T1003 | [IPS] | IPS | detect | T1003 | OS Credential Dumping',
      'NDR:detect:T1003 | [NDR] | NDR | detect | T1003 | OS Credential Dumping',
      'NDR:prevent:T1003 | [NDR] | NDR | prevent | T1003 | OS Credential Dumping',
      'SEG:prevent:T1003 | [SEG] | SEG | prevent | T1003 | OS Credential Dumping',
      'SIEM:detect:T1003 | [SIEM] | SIEM | detect | T1003 | OS Credential Dumping',
    ].toSorted());
  });

  it('should give a family naming no known control a finding with no control and an empty platform type', async () => {
    const id = await cellOf(':prevent:T1003');
    expect(await query('SELECT security_platform_type, attack_capability_id FROM asset_evidence WHERE id = $1', [id])).toEqual([{ security_platform_type: '', attack_capability_id: null }]);
    expect((await observationsOf(id)).map((row) => ({ id: row.id, source: row.source_finding_id }))).toEqual([{ id: observationIds.get('unknown'), source: 'obs-5' }]);
  });

  it('should move the observations of the first control\'s finding and suffix their OpenAEV ids by the control', async () => {
    const edr = await observationsOf(await cellOf('EDR:prevent:T1003'));
    expect(edr.map((row) => [row.id, row.source_finding_id, row.campaign_id])).toEqual([
      [observationIds.get('edrFail'), 'obs-1:EDR', 'c1'],
      [observationIds.get('edrPass'), 'obs-2:EDR', 'c2'],
      [observationIds.get('xdr'), 'obs-3:EDR', 'c1'],
    ]);
    const ndrDetect = await observationsOf(await cellOf('NDR:detect:T1003'));
    expect(ndrDetect.map((row) => [row.id, row.source_finding_id])).toEqual([[observationIds.get('ndr'), 'obs-4:NDR']]);
  });

  it('should copy an observation onto each other control of its family with its own id, its campaign and its link', async () => {
    for (const [identifier, source, original] of [
      ['NDR:prevent:T1003', 'obs-3:NDR', 'xdr'], ['SEG:prevent:T1003', 'obs-3:SEG', 'xdr'], ['IPS:detect:T1003', 'obs-4:IPS', 'ndr'],
    ] as const) {
      const rows = await observationsOf(await cellOf(identifier));
      expect(rows).toHaveLength(1);
      expect(rows[0].source_finding_id).toBe(source);
      expect(rows[0].id).not.toBe(observationIds.get(original));
      expect(rows[0].campaign_id).toBe(original === 'xdr' ? 'c1' : 'c2');
      expect(rows[0].link).toBe(`https://openaev.test/${source.replace(/:.*/, '')}`);
    }
  });

  it('should copy the metadata, techniques and journal of a moved observation to its copies', async () => {
    for (const identifier of ['EDR:prevent:T1003', 'NDR:prevent:T1003', 'SEG:prevent:T1003']) {
      const [row] = await observationsOf(await cellOf(identifier)).then((rows) => rows.filter((candidate) => candidate.source_finding_id.startsWith('obs-3')));
      expect(await query('SELECT (SELECT count(*)::int FROM asset_evidence_source_metadata WHERE asset_evidence_source_id = $1) AS metadata, (SELECT count(*)::int FROM asset_evidence_source_techniques WHERE asset_evidence_source_id = $1) AS techniques, (SELECT count(*)::int FROM asset_evidence_source_events WHERE asset_evidence_source_id = $1) AS events', [row.id]))
        .toEqual([{ metadata: 1, techniques: 1, events: 1 }]);
    }
  });

  it('should hold the cell control only in the effects of every observation, none for an unknown control', async () => {
    expect(await effectsOf(observationIds.get('edrFail')!)).toEqual(['EDR']);
    expect(await effectsOf(observationIds.get('edrPass')!)).toEqual(['EDR']);
    expect(await effectsOf(observationIds.get('xdr')!)).toEqual(['EDR']);
    expect(await effectsOf(observationIds.get('ndr')!)).toEqual(['NDR']);
    expect(await effectsOf(observationIds.get('siem')!)).toEqual(['SIEM']);
    expect(await effectsOf(observationIds.get('unknown')!)).toEqual([]);
    for (const [identifier, control] of [['NDR:prevent:T1003', 'NDR'], ['SEG:prevent:T1003', 'SEG'], ['IPS:detect:T1003', 'IPS']]) {
      const [row] = await observationsOf(await cellOf(identifier));
      expect(await effectsOf(row.id)).toEqual([control]);
    }
  });

  it('should copy the verdicts of an observation to its findings under its new OpenAEV id', async () => {
    const verdicts = async (identifier: string) => (await query<{ source_finding_id: string, is_exposed: boolean, campaign_id: string }>(
      'SELECT source_finding_id, is_exposed, campaign_id FROM asset_evidence_verdicts WHERE asset_evidence_id = $1 ORDER BY source_finding_id', [await cellOf(identifier)]));
    expect(await verdicts('EDR:prevent:T1003')).toEqual([
      { source_finding_id: 'obs-1:EDR', is_exposed: true, campaign_id: 'c1' },
      { source_finding_id: 'obs-2:EDR', is_exposed: false, campaign_id: 'c2' },
      { source_finding_id: 'obs-3:EDR', is_exposed: true, campaign_id: 'c1' },
    ]);
    expect(await verdicts('SEG:prevent:T1003')).toEqual([{ source_finding_id: 'obs-3:SEG', is_exposed: true, campaign_id: 'c1' }]);
    expect(await verdicts('IPS:detect:T1003')).toEqual([{ source_finding_id: 'obs-4:IPS', is_exposed: true, campaign_id: 'c2' }]);
  });

  it('should give each finding the state of the worst of its open observations, in one history row', async () => {
    const states = async (identifier: string) => (await historyOf(await cellOf(identifier))).map((row) => `${row.state}/${row.origin}`);
    expect(await states('EDR:prevent:T1003')).toEqual(['applicable/exposed']);
    expect(await states('NDR:prevent:T1003')).toEqual(['applicable/exposed']);
    expect(await states('IPS:detect:T1003')).toEqual(['applicable/exposed']);
    expect(await states(':prevent:T1003')).toEqual(['applicable/exposed']);
    expect(await states('SIEM:detect:T1003')).toEqual(['dismissed/not_exposed']);
    expect((await query<{ identifier: string, current_state: string }>('SELECT d.identifier, e.current_state FROM asset_evidence e JOIN finding_definitions d ON d.id = e.definition_id WHERE e.attack_function IS NOT NULL')).toSorted((x, y) => x.identifier < y.identifier ? -1 : 1))
      .toEqual([
        { identifier: ':prevent:T1003', current_state: 'applicable' },
        { identifier: 'EDR:prevent:T1003', current_state: 'applicable' },
        { identifier: 'IPS:detect:T1003', current_state: 'applicable' },
        { identifier: 'NDR:detect:T1003', current_state: 'applicable' },
        { identifier: 'NDR:prevent:T1003', current_state: 'applicable' },
        { identifier: 'SEG:prevent:T1003', current_state: 'applicable' },
        { identifier: 'SIEM:detect:T1003', current_state: 'dismissed' },
      ]);
  });

  it('should close each old finding with one added history row and leave its earlier rows as they were', async () => {
    for (const [key, { finding: id, observations }] of oldFindings) {
      const history = await historyOf(id);
      expect(history, key).toHaveLength(2);
      const before = historyBefore.find((row) => row.id === history[0].id)!;
      expect(history[0], key).toMatchObject({ id: before.id, state: before.state, state_changed_at: before.state_changed_at });
      expect(history[1], key).toMatchObject({ state: 'dismissed', origin: 'no_longer_reported' });
      expect(new Date(history[1].state_changed_at).getTime(), key).toBeGreaterThan(new Date(history[0].state_changed_at).getTime());
      expect((await query<{ current_state: string }>('SELECT current_state FROM asset_evidence WHERE id = $1', [id]))[0].current_state, key).toBe('dismissed');
      expect(await observationsOf(id), key).toEqual([]);
      expect(observations.length, key).toBeGreaterThan(0);
    }
  });

  it('should map the platform types the OpenAEV mirror reports to the controls they stand for', async () => {
    expect(await query('SELECT observation_id, evidence_platform_types FROM openaev_attack_observations ORDER BY observation_id')).toEqual([
      { observation_id: 'm-1', evidence_platform_types: ['EDR', 'NDR', 'SEG'] },
      { observation_id: 'm-2', evidence_platform_types: ['', 'IPS', 'NDR'] },
      { observation_id: 'm-3', evidence_platform_types: ['SOC'] },
    ]);
  });
});
