import { createHash } from 'node:crypto';
import {
  assetTechniqueScores,
  crqControlWhatIfResults,
  crqIndicatorGroupScores,
  crqIndicatorRunAnnualLosses,
  crqIndicatorRuns,
  crqTechniqueWhatIfResults,
  findingScores,
  seedPlatformAt,
  tenants,
  users,
} from '@app/module';
import { eq } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const SEED_DAY = new Date('2026-12-01T10:00:00Z');

/**
 * Golden hashes of the platform seed's figures, table by table. A hash leaves out a row's own id, its
 * run's, a threat group's key, the dates and the inputs' fingerprint, which change on every seed or
 * hash the catalogue's rows, and sorts the rows so the order they were written in does not count.
 */
const RISK_ENGINE_FIGURES: Record<string, { rows: number, hash: string }> = {
  runs: { rows: 1044, hash: '440f878ceacaa12f' },
  annualLosses: { rows: 1044, hash: '1324f5257644f098' },
  groupScores: { rows: 10, hash: '9fe1e707ee025c4d' },
  controlWhatIfs: { rows: 150, hash: 'c1826de4a34982a6' },
  techniqueWhatIfs: { rows: 27, hash: '693d559aff372b20' },
  assetTechniqueScores: { rows: 10, hash: '270ec8abfb376834' },
};

/** The finding score credits each link by its effect, so its figures move apart from the risk engines'. */
const FINDING_SCORE_FIGURES = { rows: 45, hash: 'b43c323fbdd30887' };

const IDENTITY_COLUMNS = new Set(['id', 'runId', 'groupKey', 'inputsFingerprint']);

const digest = async (table: PgTable): Promise<{ rows: number, hash: string }> => {
  const rows = (await db.select().from(table)).map((row) => JSON.stringify(Object.entries(row)
    .filter(([key, value]) => !IDENTITY_COLUMNS.has(key) && !key.endsWith('At') && !(value instanceof Date))
    .sort(([a], [b]) => a.localeCompare(b))));
  return { rows: rows.length, hash: createHash('sha256').update(rows.sort().join('\n')).digest('hex').slice(0, 16) };
};

describe('the figures of the platform seed', () => {
  beforeAll(async () => {
    await truncateAllTables(db);
    await db.transaction((tx) => seedPlatformAt(tx, { adminEmail: 'admin@test.com', adminPassword: 'TestPass123!' }, SEED_DAY));
    const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'admin@test.com'));
    for (const tenant of await db.select({ id: tenants.id }).from(tenants)) {
      await createTestServices(db).withOrigin({ type: 'client', userId: admin.id, tenantId: tenant.id }).findingScore.recomputeFindingScores();
    }
  }, 240_000);

  it('match the golden annual losses, attack runs, what-ifs and technique scores', async () => {
    const figures = {
      runs: await digest(crqIndicatorRuns),
      annualLosses: await digest(crqIndicatorRunAnnualLosses),
      groupScores: await digest(crqIndicatorGroupScores),
      controlWhatIfs: await digest(crqControlWhatIfResults),
      techniqueWhatIfs: await digest(crqTechniqueWhatIfResults),
      assetTechniqueScores: await digest(assetTechniqueScores),
    };
    expect(figures.runs.rows).toBeGreaterThan(0);
    expect(figures).toEqual(RISK_ENGINE_FIGURES);
  });

  it('match the golden finding scores', async () => {
    expect(await digest(findingScores)).toEqual(FINDING_SCORE_FIGURES);
  });
});
