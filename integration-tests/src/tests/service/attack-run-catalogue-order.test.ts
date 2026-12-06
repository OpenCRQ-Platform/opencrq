import { controlCapabilities, controlCapabilityAssessments, controlCapabilityEdges, seed } from '@app/module';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const figuresOf = (result: Awaited<ReturnType<typeof runAttackRun>>['result']) => ({
  vulnerability: result.vulnerability,
  lef: result.lef,
  ale: result.ale,
  outcomes: result.outcomes,
  paths: result.paths,
});

/** The reference tables a catalogue row's deletion cascades into. */
const CATALOGUE_TABLES = [
  'control_capabilities',
  'control_capability_crosswalk',
  'control_capability_edges',
  'control_capability_protected_families',
  'control_capability_strength_rung_labels',
  'compliance_requirement_controls',
  'security_platform_family_controls',
];

const catalogue = () => db
  .select({ id: controlCapabilities.id, parentId: controlCapabilities.parentId })
  .from(controlCapabilities)
  .orderBy(asc(controlCapabilities.position), asc(controlCapabilities.id));

/** Writes a third of the catalogue back to its own values, which stores those rows again at the end of their tables. */
const moveInStorage = async () => {
  const moved = (await catalogue()).filter((_, index) => index % 3 === 0).map((row) => row.id);
  await db.update(controlCapabilities).set({ name: sql`${controlCapabilities.name}` }).where(inArray(controlCapabilities.id, moved));
  await db.update(controlCapabilityEdges).set({ function: sql`${controlCapabilityEdges.function}` }).where(inArray(controlCapabilityEdges.capabilityId, moved));
};

/** An unordered read returns rows in storage order, which these tests change; nothing they read may follow it. */
describe('the attack run over a catalogue stored in another order', () => {
  beforeEach(async () => {
    await truncateAllTables(db);
  });

  // Every later file of the worker reads the catalogue. Its rows go back to the seed's storage order
  // only when seeded again into tables emptied of them, the vacuum releasing the deleted rows' space.
  afterAll(async () => {
    await truncateAllTables(db);
    await db.delete(controlCapabilities);
    await db.execute(sql.raw(`VACUUM ${CATALOGUE_TABLES.join(', ')}`));
    await seed(db);
  });

  it('should price the same figures once catalogue rows moved in storage', async () => {
    const { origin, tenantId } = await createTenantWithAdmin(services);
    const scenario = await seedAttackRunScenario(services, origin, tenantId);
    const before = figuresOf((await runAttackRun(services, origin, scenario.riskScenarioId, tenantId)).result);

    await moveInStorage();

    expect(figuresOf((await runAttackRun(services, origin, scenario.riskScenarioId, tenantId)).result)).toEqual(before);
  }, 300_000);

  it('should seed a scenario declaring every other control in catalogue order, wherever the rows are stored', async () => {
    await moveInStorage();
    const { origin, tenantId } = await createTenantWithAdmin(services);

    await seedAttackRunScenario(services, origin, tenantId);

    const declared = await db.select({ capabilityId: controlCapabilityAssessments.capabilityId })
      .from(controlCapabilityAssessments)
      .where(eq(controlCapabilityAssessments.tenantId, tenantId));
    const expected = (await catalogue()).filter((_, index) => index % 2 === 0).filter((row) => row.parentId === null).map((row) => row.id);
    expect(declared.map((row) => row.capabilityId).sort()).toEqual(expected.sort());
  }, 300_000);
});
