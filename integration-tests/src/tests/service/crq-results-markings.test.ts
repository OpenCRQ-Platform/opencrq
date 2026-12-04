import type { EventOrigin } from '@app/module';
import {
  budgetReviewClosedTolerances,
  budgetReviewsRepository,
  controlCapabilities,
  crqBudgetReviewAnnualLosses,
  crqBudgetReviewResults,
  crqControlWhatIfResults,
  crqCveWhatIfResults,
  crqIndicatorGroupScores,
  crqIndicatorRunAnnualLosses,
  crqIndicatorRunReachGaps,
  crqIndicatorRuns,
  crqIndicatorRunUnplayableObstacles,
  crqIndicatorsRepository,
  crqIndicatorTefInputs,
  crqPlanWhatIfResults,
  crqTechniqueWhatIfResults,
  cve,
  deriveSeedId,
  LossDriver_ForensicsIncidentManagement,
  mitreTechniques,
  riskScenarioRiskTolerances,
  riskScenarios,
  scenarioLossEstimates,
  tefEstimates,
  users,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

interface MarkedScenario {
  scenarioId: string,
  runId: string,
}

/**
 * What a person set on a scenario (its frequency and loss inputs, its tolerance) follows the
 * scenario's markings, with ranked clearance (TLP:AMBER reads TLP:GREEN, not TLP:RED). What a run
 * computed from it carries no marking: a marking hides a record, not a figure computed from it.
 */
describe('A scenario\'s inputs follow its markings, what its runs computed does not', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let adminUserId: string;
  let uncleared: EventOrigin;
  let amber: EventOrigin;
  let red: EventOrigin;
  let green: MarkedScenario;
  let marked: MarkedScenario;

  const clearedFor = async (definition: string): Promise<EventOrigin> => {
    const { userId, origin } = await createTenantUser(services, db, adminOrigin);
    const scoped = services.withOrigin(adminOrigin);
    const marking = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!;
    const groupId = uuidv7();
    await scoped.groups.createGroup({ id: groupId, name: `Cleared for ${definition}` });
    await scoped.markingDefinitions.addMarkingToGroup(groupId, marking.id);
    await scoped.groups.addUserToGroup(groupId, userId);
    return origin;
  };

  const seedScenario = async (name: string, definition: string): Promise<MarkedScenario> => {
    const scoped = services.withOrigin(adminOrigin);
    const stixId = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!.stixId;
    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: `${name} organization` }]);
    const primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: `${name} data`, description: null, ownerId: null, businessValueCategoryIds: [],
    });
    const attackOutcomeId = (await scoped.attackOutcomes.getAttackOutcomes())[0].id;
    const scenarioId = uuidv7();
    await scoped.riskScenarios.createRiskScenario({
      id: scenarioId, organizationId, name, description: null, attackOutcomeId, primaryAssetIds: [primaryAssetId],
    });
    await db.update(riskScenarios).set({ markingRefs: [stixId] }).where(eq(riskScenarios.id, scenarioId));

    const runId = uuidv7();
    await db.insert(crqIndicatorRuns).values({
      id: runId, riskScenarioId: scenarioId, iterations: 1, vulnerabilityP5: 0, vulnerabilityP50: 0, vulnerabilityP95: 0, techniqueCount: 0, coveredTechniqueCount: 0, aleMean: 500_000,
    });
    await db.insert(crqIndicatorGroupScores).values({
      id: uuidv7(), runId, share: 1, vulnerabilityP5: 0, vulnerabilityP50: 0, vulnerabilityP95: 0, vulnerabilityMean: 0, aleMean: 500_000,
    });
    await db.insert(crqIndicatorRunAnnualLosses).values({
      id: uuidv7(), runId, years: 1, mean: 500_000, lossYearShare: 1, lossEventYearShare: 1, probabilities: [0.5], losses: [500_000],
    });
    const [technique] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).where(eq(mitreTechniques.externalId, 'T1190'));
    const [control] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).limit(1);
    const cveId = uuidv7();
    await db.insert(cve).values({ id: cveId, tenantId, cveId: `CVE of ${name}` });
    await db.insert(crqIndicatorRunReachGaps).values({ id: uuidv7(), runId, mitreTechniqueId: technique.id, family: 'host', gap: 'estate' });
    await db.insert(crqIndicatorRunUnplayableObstacles).values({ id: uuidv7(), runId, obstacleKey: 'foothold' });
    await db.insert(crqControlWhatIfResults).values({
      id: uuidv7(), runId, controlId: control.id, controlKind: 'capability', dimension: 'strength', currentStrength: 'L1', upgradedStrength: 'L2', currentCoverage: 'L2', upgradedCoverage: 'L2', aleReductionMean: 1,
    });
    await db.insert(crqTechniqueWhatIfResults).values({ id: uuidv7(), runId, mitreTechniqueId: technique.id, preventValueMean: 1, detectValueMean: 1 });
    await db.insert(crqCveWhatIfResults).values({ id: uuidv7(), runId, cveId, aleReductionMean: 1 });
    await db.insert(tefEstimates).values({ id: uuidv7(), riskScenarioId: scenarioId, catalogVintage: 1, min: 1, likely: 2, max: 3, positioned: false });
    await db.insert(crqIndicatorTefInputs).values({ riskScenarioId: scenarioId, min: 1, likely: 2, max: 3 });
    await db.insert(scenarioLossEstimates).values({
      id: uuidv7(), riskScenarioId: scenarioId, lossDriverId: deriveSeedId(tenantId, LossDriver_ForensicsIncidentManagement), minValue: 1, likelyValue: 2, maxValue: 3,
    });
    return { scenarioId, runId };
  };

  const readInputs = async (origin: EventOrigin, { scenarioId }: MarkedScenario) => {
    const scoped = services.withOrigin(origin);
    const { db: context, views } = repositoryContextOf(db, origin);
    return {
      tefInput: (await scoped.crqIndicators.getTefInput(scenarioId)) !== undefined,
      lossEstimates: (await scoped.scenarioLossEstimates.getScenarioLossEstimates(scenarioId)).length,
      tolerances: (await context.select().from(views.riskScenarioRiskTolerances).where(eq(views.riskScenarioRiskTolerances.riskScenarioId, scenarioId))).length,
    };
  };

  const readComputed = async (origin: EventOrigin, { scenarioId, runId }: MarkedScenario) => {
    const scoped = services.withOrigin(origin);
    const context = repositoryContextOf(db, origin);
    return {
      history: (await scoped.crqIndicators.getRunHistory(scenarioId)).length,
      timeline: (await scoped.crqIndicators.getRunTimeline(scenarioId, 30)).latest.length,
      latest: (await scoped.crqIndicators.getLatestRun(scenarioId)) !== undefined,
      run: (await scoped.crqIndicators.getRunWithScores(runId)) !== undefined,
      groupScores: (await crqIndicatorsRepository.findGroupScoresByRunId(context, runId)).length,
      annualLoss: (await crqIndicatorsRepository.findAnnualLossByRunId(context, runId)) !== undefined,
      reviewResults: (await context.db.select().from(context.views.crqBudgetReviewResults).where(eq(context.views.crqBudgetReviewResults.runId, runId))).length,
      reviewAnnualLosses: (await context.db.select().from(context.views.crqBudgetReviewAnnualLosses).where(eq(context.views.crqBudgetReviewAnnualLosses.runId, runId))).length,
      planResults: (await context.db.select().from(context.views.crqPlanWhatIfResults).where(eq(context.views.crqPlanWhatIfResults.runId, runId))).length,
      reachGaps: (await context.db.select().from(context.views.crqIndicatorRunReachGaps).where(eq(context.views.crqIndicatorRunReachGaps.runId, runId))).length,
      unplayableObstacles: (await context.db.select().from(context.views.crqIndicatorRunUnplayableObstacles).where(eq(context.views.crqIndicatorRunUnplayableObstacles.runId, runId))).length,
      controlWhatIfs: (await context.db.select().from(context.views.crqControlWhatIfResults).where(eq(context.views.crqControlWhatIfResults.runId, runId))).length,
      techniqueWhatIfs: (await context.db.select().from(context.views.crqTechniqueWhatIfResults).where(eq(context.views.crqTechniqueWhatIfResults.runId, runId))).length,
      cveWhatIfs: (await context.db.select().from(context.views.crqCveWhatIfResults).where(eq(context.views.crqCveWhatIfResults.runId, runId))).length,
      tefEstimates: (await context.db.select().from(context.views.tefEstimates).where(eq(context.views.tefEstimates.riskScenarioId, scenarioId))).length,
    };
  };

  const allInputs = { tefInput: true, lossEstimates: 1, tolerances: 1 };
  const noInput = { tefInput: false, lossEstimates: 0, tolerances: 0 };
  const allComputed = {
    history: 1, timeline: 1, latest: true, run: true, groupScores: 1, annualLoss: true, reviewResults: 1, reviewAnnualLosses: 1, planResults: 1,
    reachGaps: 1, unplayableObstacles: 1, controlWhatIfs: 1, techniqueWhatIfs: 1, cveWhatIfs: 1, tefEstimates: 1,
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    adminUserId = setup.userId;
    uncleared = (await createTenantUser(services, db, adminOrigin)).origin;
    amber = await clearedFor('TLP:AMBER');
    red = await clearedFor('TLP:RED');
    green = await seedScenario('Green scenario', 'TLP:GREEN');
    marked = await seedScenario('Red scenario', 'TLP:RED');
    const scoped = services.withOrigin(adminOrigin);
    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Figures organization' }]);
    const reviewId = await scoped.budgetReviews.createBudgetReview({ organizationId, name: 'Review', periodStart: '2026-01-01', ownerId: adminUserId, context: null });
    const planId = await scoped.treatmentPlans.createTreatmentPlan({ organizationId, name: 'Plan' });
    for (const { scenarioId, runId } of [green, marked]) {
      await db.insert(crqBudgetReviewResults).values({ id: uuidv7(), runId, reviewId, reviewVersion: 1, basket: 'build', aleReductionMean: 1 });
      await db.insert(crqBudgetReviewAnnualLosses).values({
        id: uuidv7(), runId, reviewId, reviewVersion: 1, posture: 'reference', years: 1, mean: 1, lossYearShare: 1, lossEventYearShare: 1, probabilities: [0.5], losses: [1],
      });
      await db.insert(crqPlanWhatIfResults).values({ id: uuidv7(), runId, planId, planScopeVersion: 1, aleReductionMean: 1 });
      await db.insert(riskScenarioRiskTolerances).values({ id: uuidv7(), riskScenarioId: scenarioId, annualLoss: 1_000_000, maxExceedanceProbability: 0.1 });
    }
  });

  it('should return the inputs of a marked scenario to a reader cleared for its marking', async () => {
    expect(await readInputs(red, marked)).toEqual(allInputs);
  });

  it('should return no input of a marked scenario to a member with no clearance', async () => {
    expect(await readInputs(uncleared, marked)).toEqual(noInput);
    expect(await readInputs(uncleared, green)).toEqual(noInput);
  });

  it('should return no input of a TLP:RED scenario to a member cleared for TLP:AMBER, and those of a TLP:GREEN one, which it ranks above', async () => {
    expect(await readInputs(amber, marked)).toEqual(noInput);
    expect(await readInputs(amber, green)).toEqual(allInputs);
  });

  it('should leave a background job reading every input', async () => {
    const job: EventOrigin = { type: 'job', tenantId, jobKind: 'crq-simulation', interactive: false };
    expect(await readInputs(job, marked)).toEqual(allInputs);
  });

  it('should return what the runs of a marked scenario computed to a member with no clearance', async () => {
    expect(await readComputed(uncleared, marked)).toEqual(allComputed);
  });

  describe('the rows a run holds, read through their views', () => {
    let superAdmin: EventOrigin;
    let outsider: EventOrigin;
    let outsiderInThisTenant: EventOrigin;
    let otherTenantJob: EventOrigin;

    const readRunChildren = async (origin: EventOrigin, { runId }: MarkedScenario) => {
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
      const superAdminId = (await createUser(db)).userId;
      await db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, superAdminId));
      superAdmin = { type: 'client', userId: superAdminId, tenantId };

      const other = await createTenantWithAdmin(services);
      outsider = other.origin;
      outsiderInThisTenant = { type: 'client', userId: other.userId, tenantId };
      otherTenantJob = { type: 'job', tenantId: other.tenantId, jobKind: 'crq-simulation', interactive: false };
    });

    it('should return them to the super administrator, a member of no tenant', async () => {
      expect(await readRunChildren(superAdmin, marked)).toEqual(all);
    });

    it('should return them to a member cleared for the scenario\'s marking', async () => {
      expect(await readRunChildren(red, marked)).toEqual(all);
    });

    it('should return them for a marked scenario to a member not cleared for its marking', async () => {
      expect(await readRunChildren(amber, marked)).toEqual(all);
      expect(await readRunChildren(uncleared, marked)).toEqual(all);
    });

    it('should return none of them to a member of another tenant, whichever tenant the call names', async () => {
      expect(await readRunChildren(outsider, green)).toEqual(none);
      expect(await readRunChildren(outsiderInThisTenant, green)).toEqual(none);
    });

    it('should leave a job of the tenant reading all of them, and a job of another tenant none', async () => {
      const job: EventOrigin = { type: 'job', tenantId, jobKind: 'crq-simulation', interactive: false };
      expect(await readRunChildren(job, marked)).toEqual(all);
      expect(await readRunChildren(otherTenantJob, marked)).toEqual(none);
    });
  });

  describe('the frozen tolerances of a closed budget review', () => {
    let reviewId: string;

    const frozenNames = async (origin: EventOrigin) =>
      (await budgetReviewsRepository.findClosedTolerances(repositoryContextOf(db, origin), reviewId)).map((row) => row.scenarioName).sort();

    beforeEach(async () => {
      const scoped = services.withOrigin(adminOrigin);
      const organizationId = uuidv7();
      await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Review organization' }]);
      reviewId = await scoped.budgetReviews.createBudgetReview({ organizationId, name: 'Review', periodStart: '2026-01-01', ownerId: adminUserId, context: null });
      const redStixId = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === 'TLP:RED')!.stixId;
      await db.insert(budgetReviewClosedTolerances).values([
        { id: uuidv7(), reviewId, riskScenarioId: green.scenarioId, scenarioName: 'Green scenario' },
        { id: uuidv7(), reviewId, riskScenarioId: marked.scenarioId, scenarioName: 'Red scenario', scenarioMarkingRefs: [redStixId] },
        { id: uuidv7(), reviewId, riskScenarioId: null, scenarioName: 'Deleted scenario' },
        { id: uuidv7(), reviewId, riskScenarioId: null, scenarioName: 'Deleted red scenario', scenarioMarkingRefs: [redStixId] },
      ]);
    });

    it('should name every scenario to a reader cleared for all of them', async () => {
      expect(await frozenNames(red)).toEqual(['Deleted red scenario', 'Deleted scenario', 'Green scenario', 'Red scenario']);
    });

    it('should leave out a TLP:RED scenario, live or deleted, for a member cleared for TLP:AMBER, which ranks above TLP:GREEN', async () => {
      expect(await frozenNames(amber)).toEqual(['Deleted scenario', 'Green scenario']);
    });

    it('should keep hiding the row of a marked scenario once the scenario is deleted, on the markings frozen with it', async () => {
      await db.delete(riskScenarios).where(eq(riskScenarios.id, marked.scenarioId));

      expect(await frozenNames(amber)).toEqual(['Deleted scenario', 'Green scenario']);
      expect(await frozenNames(red)).toEqual(['Deleted red scenario', 'Deleted scenario', 'Green scenario', 'Red scenario']);
    });

    it('should name only the scenarios a member with no clearance may see, and an unmarked one that no longer exists', async () => {
      expect(await frozenNames(uncleared)).toEqual(['Deleted scenario']);
    });
  });
});
