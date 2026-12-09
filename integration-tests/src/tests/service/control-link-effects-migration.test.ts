import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../setup/db';

const MIGRATION = readFileSync(new URL('../../../../module/src/db/migrations/0034_control_link_effects.sql', import.meta.url), 'utf8');
const SCHEMA = 'control_link_effects_legacy';

const TENANT_A = uuidv7();
const TENANT_B = uuidv7();
const CONTROL = uuidv7();
const PREVENTED = uuidv7();
const DETECTED = uuidv7();
const ADDED_PREVENT = uuidv7();
const ADDED_DETECT = uuidv7();
const SNIFFING = uuidv7();

type LegacyOverride = { tenantId: string, techniqueId: string, kind: 'added' | 'removed', fn: 'prevent' | 'detect' };

const legacyOverrides: Array<LegacyOverride> = [TENANT_A, TENANT_B].flatMap((tenantId) => [
  { tenantId, techniqueId: PREVENTED, kind: 'removed', fn: 'prevent' },
  { tenantId, techniqueId: DETECTED, kind: 'removed', fn: 'detect' },
  { tenantId, techniqueId: ADDED_PREVENT, kind: 'added', fn: 'prevent' },
  { tenantId, techniqueId: ADDED_DETECT, kind: 'added', fn: 'detect' },
]);

/**
 * Runs the migration's own statements on the two tables as they stood before it, in a schema of their
 * own, which the unqualified names of the migration reach through the search path.
 */
describe('the migration to control link effects', () => {
  beforeAll(async () => {
    await db.execute(sql.raw(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`));
    await db.execute(sql.raw(`CREATE SCHEMA ${SCHEMA}`));
    await db.execute(sql.raw(`
      CREATE TABLE ${SCHEMA}.control_capability_edges (
        id uuid PRIMARY KEY,
        capability_id uuid NOT NULL,
        mitre_technique_id uuid NOT NULL,
        technique_external_id text NOT NULL,
        function text NOT NULL,
        unusable_duration text,
        CONSTRAINT control_capability_edges_capability_technique_function_uniq UNIQUE (capability_id, mitre_technique_id, function),
        CONSTRAINT control_capability_edges_unusable_duration_ck CHECK ((function = 'renders_unusable') = (unusable_duration IS NOT NULL))
      );
      CREATE TABLE ${SCHEMA}.control_capability_technique_overrides (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        capability_id uuid NOT NULL,
        mitre_technique_id uuid NOT NULL,
        kind text NOT NULL,
        function text NOT NULL,
        CONSTRAINT control_capability_technique_overrides_uniq UNIQUE (tenant_id, capability_id, mitre_technique_id, function)
      );
    `));
    await db.execute(sql`INSERT INTO ${sql.raw(SCHEMA)}.control_capability_edges VALUES
      (${uuidv7()}, ${CONTROL}, ${PREVENTED}, 'T1190', 'prevent', NULL),
      (${uuidv7()}, ${CONTROL}, ${DETECTED}, 'T1059', 'detect', NULL),
      (${uuidv7()}, ${CONTROL}, ${SNIFFING}, 'T1040', 'renders_unusable', 'classical')`);
    for (const override of legacyOverrides) {
      await db.execute(sql`INSERT INTO ${sql.raw(SCHEMA)}.control_capability_technique_overrides VALUES
        (${uuidv7()}, ${override.tenantId}, ${CONTROL}, ${override.techniqueId}, ${override.kind}, ${override.fn})`);
    }
    await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL search_path TO ${SCHEMA}, public`));
      for (const statement of MIGRATION.split('--> statement-breakpoint').map((part) => part.trim()).filter((part) => part !== '')) {
        await tx.execute(sql.raw(statement));
      }
    });
  });

  afterAll(async () => {
    await db.execute(sql.raw(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`));
  });

  const overridesOf = async (tenantId: string) => (await db.execute<{ technique: string, kind: string, effect: string }>(sql`
    SELECT mitre_technique_id AS technique, kind, effect FROM ${sql.raw(SCHEMA)}.control_capability_technique_overrides
    WHERE tenant_id = ${tenantId} ORDER BY mitre_technique_id, effect`)).rows;

  it('turns a removal into a removal of every effect reading its function, for each tenant', async () => {
    for (const tenantId of [TENANT_A, TENANT_B]) {
      const rows = await overridesOf(tenantId);
      expect(rows.filter((row) => row.technique === PREVENTED)).toEqual(
        ['blocks_access', 'contains', 'removes_flaw', 'renders_unusable', 'resists'].map((effect) => ({ technique: PREVENTED, kind: 'removed', effect })),
      );
      expect(rows.filter((row) => row.technique === DETECTED)).toEqual(
        ['collects', 'identifies_flaw', 'recognizes', 'watches'].map((effect) => ({ technique: DETECTED, kind: 'removed', effect })),
      );
    }
  });

  it('gives an addition the default effect of its function', async () => {
    for (const tenantId of [TENANT_A, TENANT_B]) {
      const rows = await overridesOf(tenantId);
      expect(rows.filter((row) => row.kind === 'added')).toEqual(expect.arrayContaining([
        { technique: ADDED_PREVENT, kind: 'added', effect: 'resists' },
        { technique: ADDED_DETECT, kind: 'added', effect: 'recognizes' },
      ]));
      expect(rows).toHaveLength(11);
    }
  });

  it('gives each catalogue edge an effect reading its former function until the seed rewrites it', async () => {
    const edges = (await db.execute<{ technique: string, effect: string }>(sql`
      SELECT technique_external_id AS technique, effect FROM ${sql.raw(SCHEMA)}.control_capability_edges ORDER BY technique_external_id`)).rows;
    expect(edges).toEqual([
      { technique: 'T1040', effect: 'renders_unusable' },
      { technique: 'T1059', effect: 'recognizes' },
      { technique: 'T1190', effect: 'resists' },
    ]);
  });
});
