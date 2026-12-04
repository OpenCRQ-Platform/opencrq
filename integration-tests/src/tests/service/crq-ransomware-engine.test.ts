import type { EventOrigin } from '@app/module';
import { AttackOutcome_ServiceDisruption, controlCapabilities, crqControlWhatIfResults, crqIndicatorRunEntryTechniques, crqIndicatorRuns, crqPlanWhatIfResults } from '@app/module';
import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('the ransomware engine behind its flag', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let organizationId: string;
  let riskScenarioId: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const run = async (engine: 'attack-run' | 'ransomware-v4' | undefined, scenarioId = riskScenarioId) => {
    const outcome = await scoped().crqIndicators.runScenarioEngine(scenarioId, tenantId, undefined, undefined, undefined, engine === undefined ? {} : { engine });
    if (outcome === null || 'skipped' in outcome) {
      throw new Error(`the run stored nothing: ${outcome === null ? 'abandoned' : outcome.skipped}`);
    }
    return outcome;
  };

  const declareEstate = () => scoped().declaredEstate.saveDeclaredEstate(organizationId, [
    { kind: 'people', bounds: { low: 251, high: 1000 }, internetFacing: null },
    { kind: 'servers', bounds: { low: 11, high: 50 }, internetFacing: true },
  ]);

  const runRow = async (runId: string) => (await db.select().from(crqIndicatorRuns).where(eq(crqIndicatorRuns.id, runId)))[0];

  const capabilityIdOf = async (externalId: string) => {
    const rows = await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities);
    return rows.find((row) => row.externalId === externalId)!.id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ iterations: 100 });
    ({ organizationId, riskScenarioId } = await seedAttackRunScenario(services, adminOrigin, tenantId));
    for (const externalId of ['EDR', 'IDP', 'NGFW', 'SEG', 'PAM']) {
      await scoped().controlCapabilities.upsertAssessment(await capabilityIdOf(externalId), 'L2', 'L2', 'Ransomware posture');
    }
    await declareEstate();
  });

  it('stores a run of the new engine with its initial access techniques and its levers', async () => {
    const { runId } = await run('ransomware-v4');

    const stored = await runRow(runId);
    expect(stored).toMatchObject({ engine: 'ransomware-v4', profile: ['levers', 'plans'], calibrationVintage: 'poc' });
    expect(stored.aleMean).toBeGreaterThan(0);
    expect(stored.iterations).toBe(100);
    expect(await db.select().from(crqIndicatorRunEntryTechniques).where(eq(crqIndicatorRunEntryTechniques.runId, runId))).not.toHaveLength(0);
    expect(await db.select().from(crqControlWhatIfResults).where(eq(crqControlWhatIfResults.runId, runId))).not.toHaveLength(0);
  });

  it('prices at most the product\'s cap of draws', async () => {
    await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ iterations: 100_000 });

    const { runId } = await run('ransomware-v4');

    expect((await runRow(runId)).iterations).toBe(2000);
  });

  it('keeps the attack run engine when no engine is asked for, to the same result as when it is asked for', async () => {
    const plain = await run(undefined);
    const asked = await run('attack-run');

    expect((await runRow(plain.runId)).engine).toBe('attack-run');
    expect((await runRow(asked.runId)).engine).toBe('attack-run');
    expect((await runRow(asked.runId)).resultFingerprint).toBe((await runRow(plain.runId)).resultFingerprint);
    expect(await scoped().crqIndicators.getEntryTechniqueBreakdown(plain.runId)).toEqual([]);
  });

  it('keeps a scenario that is not ransomware on the attack run engine', async () => {
    const other = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_ServiceDisruption });

    const { runId } = await run('ransomware-v4', other.riskScenarioId);

    expect((await runRow(runId)).engine).toBe('attack-run');
  });

  it('answers a ransomware scenario with no declared estate with its own reason, and reports it to the scenario', async () => {
    await scoped().declaredEstate.saveDeclaredEstate(organizationId, [
      { kind: 'people', bounds: null, internetFacing: null },
      { kind: 'servers', bounds: null, internetFacing: null },
    ]);

    expect(await scoped().crqIndicators.runScenarioEngine(riskScenarioId, tenantId, undefined, undefined, undefined, { engine: 'ransomware-v4' }))
      .toEqual({ skipped: 'no-declared-estate' });
    expect(await scoped().crqIndicators.getRunSkipReason(riskScenarioId, tenantId, 'ransomware-v4')).toBe('no-declared-estate');
    expect(await scoped().crqIndicators.getRunSkipReason(riskScenarioId, tenantId, 'attack-run')).toBeNull();
  });

  it('reports no skip reason once the estate is declared', async () => {
    expect(await scoped().crqIndicators.getRunSkipReason(riskScenarioId, tenantId, 'ransomware-v4')).toBeNull();
  });

  it('states the declared estate and the technique coverage on the run, as the attack run engine does', async () => {
    const { runId } = await run('ransomware-v4');

    const row = await runRow(runId);
    expect(row.estateAssetCount).toBeGreaterThan(0);
    expect(row.techniqueCount).toBeGreaterThan(0);
    expect(row.coveredTechniqueCount).toBeLessThanOrEqual(row.techniqueCount);
  });

  it('stands on its own inputs: a second pass over the same ones answers unchanged', async () => {
    await run('ransomware-v4');

    expect(await scoped().crqIndicators.runScenarioEngine(riskScenarioId, tenantId, undefined, undefined, undefined, { engine: 'ransomware-v4', skipUnchanged: true }))
      .toEqual({ skipped: 'unchanged' });
    // The attack run engine's own fingerprint differs, so switching the engine reprices the scenario.
    const switched = await scoped().crqIndicators.runScenarioEngine(riskScenarioId, tenantId, undefined, undefined, undefined, { engine: 'attack-run', skipUnchanged: true });
    expect(switched).not.toEqual({ skipped: 'unchanged' });
  });

  it('reads no lever of an attack run engine run once a run of the new engine is the latest', async () => {
    const legacy = await run('attack-run');
    const v4 = await run('ransomware-v4');

    const legacyControls = new Set((await db.select().from(crqControlWhatIfResults).where(eq(crqControlWhatIfResults.runId, legacy.runId))).map((row) => row.controlId));
    const v4Rows = await db.select().from(crqControlWhatIfResults).where(eq(crqControlWhatIfResults.runId, v4.runId));
    expect(legacyControls.size).toBeGreaterThan(0);

    const read = await scoped().crqIndicators.getWhatIfResults(riskScenarioId);

    expect(read).toHaveLength(v4Rows.length);
    expect(new Set(read.map((row) => `${row.controlId}|${row.dimension}`))).toEqual(new Set(v4Rows.map((row) => `${row.controlId}|${row.dimension}`)));
    const dates = await scoped().crqIndicators.getFigureFamilyDates(riskScenarioId);
    expect(dates!.levers).toMatchObject({ olderThanHeadline: false });
    expect(dates!.techniques).toBeNull();
  });

  describe('a treatment plan touching the scenario', () => {
    it('is priced by the new engine, and its projection reads nothing of an older attack run engine run', async () => {
      const edr = await capabilityIdOf('EDR');
      const planId = await scoped().treatmentPlans.createTreatmentPlan({ organizationId, name: 'Raise the EDR' });
      await scoped().treatmentPlans.setTreatmentPlanScope(planId, [{ capabilityId: edr, targetStrengthRung: 'L3', targetCoverageBucket: 'L3' }]);
      const legacy = await run('attack-run');
      const v4 = await run('ransomware-v4');

      const planRows = await db.select().from(crqPlanWhatIfResults).where(inArray(crqPlanWhatIfResults.runId, [legacy.runId, v4.runId]));
      const v4Row = planRows.find((row) => row.runId === v4.runId)!;
      const legacyRow = planRows.find((row) => row.runId === legacy.runId)!;
      expect(v4Row.aleReductionMean).toBeGreaterThanOrEqual(0);

      const projection = await scoped().treatmentPlans.getTreatmentPlanProjection(planId);

      expect(projection!.scenarios[0]).toMatchObject({ state: 'priced', olderThanHeadline: false });
      expect(JSON.stringify(projection)).toContain(String(v4Row.aleReductionMean));
      if (legacyRow.aleReductionMean !== v4Row.aleReductionMean) {
        expect(JSON.stringify(projection)).not.toContain(String(legacyRow.aleReductionMean));
      }
    });
  });

  describe('reading the breakdown by initial access technique', () => {
    it('lists the techniques of a run, the costliest first, whose losses add up to the run\'s', async () => {
      const { runId } = await run('ransomware-v4');

      const rows = await scoped().crqIndicators.getEntryTechniqueBreakdown(runId);

      expect(rows.length).toBeGreaterThan(0);
      const losses = rows.map((row) => row.aleMean ?? 0);
      expect(losses).toEqual(losses.toSorted((one, other) => other - one));
      expect(losses.reduce((sum, loss) => sum + loss, 0)).toBeCloseTo((await runRow(runId)).aleMean!, 3);
    });

    it('is readable by the tenant that holds the run and by nobody else', async () => {
      const { runId } = await run('ransomware-v4');
      const outsider = await createTenantWithAdmin(services);

      expect(await services.withOrigin(outsider.origin).crqIndicators.getEntryTechniqueBreakdown(runId)).toEqual([]);
    });
  });
});
