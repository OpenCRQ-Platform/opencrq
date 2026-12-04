import type { EventOrigin } from '@app/module';
import {
  controlCapabilities,
  crqControlWhatIfResults,
  crqIndicatorGroupScores,
  crqIndicatorRunReachGaps,
  crqIndicatorRuns,
  mitreTechniques,
  riskScenarios,
  users,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('The rows a run holds follow its tenant, never its scenario\'s markings', () => {
  let tenantId: string;
  let runId: string;
  let superAdmin: EventOrigin;
  let uncleared: EventOrigin;
  let outsider: EventOrigin;
  let outsiderInThisTenant: EventOrigin;
  let tenantJob: EventOrigin;
  let otherTenantJob: EventOrigin;

  const readRunChildren = async (origin: EventOrigin) => {
    const { db: context, views } = repositoryContextOf(db, origin);
    return {
      whatIfs: (await context.select().from(views.crqControlWhatIfResults).where(eq(views.crqControlWhatIfResults.runId, runId))).length,
      groupScores: (await context.select().from(views.crqIndicatorGroupScores).where(eq(views.crqIndicatorGroupScores.runId, runId))).length,
      reachGaps: (await context.select().from(views.crqIndicatorRunReachGaps).where(eq(views.crqIndicatorRunReachGaps.runId, runId))).length,
    };
  };

  const all = { whatIfs: 1, groupScores: 1, reachGaps: 1 };
  const none = { whatIfs: 0, groupScores: 0, reachGaps: 0 };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    tenantId = setup.tenantId;
    const scoped = services.withOrigin(setup.origin);
    const redStixId = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === 'TLP:RED')!.stixId;
    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Organization' }]);
    const primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Card data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    const scenarioId = uuidv7();
    await scoped.riskScenarios.createRiskScenario({
      id: scenarioId, organizationId, name: 'Red scenario', description: null, attackOutcomeId: (await scoped.attackOutcomes.getAttackOutcomes())[0].id, primaryAssetIds: [primaryAssetId],
    });
    await db.update(riskScenarios).set({ markingRefs: [redStixId] }).where(eq(riskScenarios.id, scenarioId));

    runId = uuidv7();
    await db.insert(crqIndicatorRuns).values({
      id: runId, riskScenarioId: scenarioId, iterations: 1, vulnerabilityP5: 0, vulnerabilityP50: 0, vulnerabilityP95: 0, techniqueCount: 0, coveredTechniqueCount: 0, aleMean: 1,
    });
    await db.insert(crqIndicatorGroupScores).values({
      id: uuidv7(), runId, share: 1, vulnerabilityP5: 0, vulnerabilityP50: 0, vulnerabilityP95: 0, vulnerabilityMean: 0, aleMean: 1,
    });
    const [capability] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).limit(1);
    const [technique] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).limit(1);
    await db.insert(crqControlWhatIfResults).values({
      id: uuidv7(), runId, controlId: capability.id, controlKind: 'capability', dimension: 'strength', currentStrength: 'L1', upgradedStrength: 'L2', currentCoverage: 'L1', upgradedCoverage: 'L1', aleReductionMean: 1,
    });
    await db.insert(crqIndicatorRunReachGaps).values({ id: uuidv7(), runId, mitreTechniqueId: technique.id, family: 'host', gap: 'estate' });

    const superAdminId = (await createUser(db)).userId;
    await db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, superAdminId));
    superAdmin = { type: 'client', userId: superAdminId, tenantId };
    uncleared = (await createTenantUser(services, db, setup.origin)).origin;
    const other = await createTenantWithAdmin(services);
    outsider = other.origin;
    outsiderInThisTenant = { type: 'client', userId: other.userId, tenantId };
    tenantJob = { type: 'job', tenantId, jobKind: 'crq-simulation', interactive: false };
    otherTenantJob = { type: 'job', tenantId: other.tenantId, jobKind: 'crq-simulation', interactive: false };
  });

  it('should return them to the super administrator, a member of no tenant', async () => {
    expect(await readRunChildren(superAdmin)).toEqual(all);
  });

  it('should return them to a member not cleared for the scenario\'s marking', async () => {
    expect(await readRunChildren(uncleared)).toEqual(all);
  });

  it('should return none of them to a member of another tenant, whichever tenant the call names', async () => {
    expect(await readRunChildren(outsider)).toEqual(none);
    expect(await readRunChildren(outsiderInThisTenant)).toEqual(none);
  });

  it('should leave a job of the tenant reading all of them, and a job of another tenant none', async () => {
    expect(await readRunChildren(tenantJob)).toEqual(all);
    expect(await readRunChildren(otherTenantJob)).toEqual(none);
  });
});
