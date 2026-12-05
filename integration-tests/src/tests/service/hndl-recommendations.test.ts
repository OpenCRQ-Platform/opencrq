import type { CheckVerdictInput, EventOrigin, MisconfigurationKind } from '@app/module';
import {
  assetEvidence,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  controlCapabilities,
  crqRetentionWhatIfResults,
  crqTopRungWhatIfResults,
  primaryAssets,
  supplierEndpoints,
  supportToPrimaryLinks,
  threatAnalysisOutcomeProbabilities,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AttackRunScenario } from '../../helpers/attack-run-scenario';
import { recomputeAttackOutcomeMixtures } from '../../helpers/attack-outcome-mixtures';
import { runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/**
 * What a harvest now, decrypt later scenario recommends: the post-quantum control's own levers, a
 * shorter retention of its data, and the misconfigurations to fix first on the assets carrying it.
 * Its four crown jewels transmit the customer records, two of them failing the post-quantum check.
 */
// Each test runs the engine at least once, which CI runs about twice as slowly as a workstation.
describe('recommendations of a harvest now, decrypt later scenario', { timeout: 120_000 }, () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let tenantId: string;
  let scenario: AttackRunScenario;
  let pqcId: string;

  const scoped = () => services.withOrigin(adminOrigin);
  const crownJewel = (index: number) => scenario.assetIdByName.get(`Crown jewel ${index}`)!;

  const recordVerdicts = async (verdicts: Array<[string, CheckVerdictInput['verdict']]>) => {
    await services.withOrigin(connectorOrigin).openaevConnector.recordCheckVerdicts({
      connectorId,
      verdicts: verdicts.map(([supportingAssetId, verdict]) => ({
        supportingAssetId,
        openaevAssetId: `oaev-${supportingAssetId}`,
        checkName: 'tls-pqc',
        injectId: uuidv7(),
        simulationId: null,
        verdict,
        source: 'trace',
        checkedAt: new Date(),
      })),
    });
  };

  const misconfiguration = async (supportingAssetId: string, kind: MisconfigurationKind, port: number | null = 443) => {
    const id = uuidv7();
    await db.insert(assetEvidence).values({
      id, tenantId, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: port,
    });
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    scenario = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_HarvestNowDecryptLater });
    await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    await db.update(primaryAssets).set({ sensitivityLifetimeYears: 10 }).where(eq(primaryAssets.id, scenario.primaryAssetId));
    // The seeded actors meet neither the harvest rule nor carry its label, so they are admitted by a judged probability.
    await db.update(threatAnalysisOutcomeProbabilities).set({ probability: 0.95, judged: true }).where(and(
      eq(threatAnalysisOutcomeProbabilities.tenantId, tenantId),
      eq(threatAnalysisOutcomeProbabilities.attackOutcomeId, scenario.attackOutcomeId),
    ));
    await recomputeAttackOutcomeMixtures(services, tenantId);
    const [pqc] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'PQC'));
    pqcId = pqc.id;
    await scoped().controlCapabilities.upsertAssessment(pqcId, 'L1', 'L1', null);
    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped().integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    await recordVerdicts([[crownJewel(1), 'failed'], [crownJewel(2), 'failed'], [crownJewel(3), 'passed']]);
  });

  describe('control levers', () => {
    it('should read nothing computed before a run priced the control levers', async () => {
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;

      expect(levers).toMatchObject({ controlId: pqcId, lever: { state: 'not-computed' }, topRung: { state: 'not-computed' } });
    });

    it('should price fixing every failing asset and enforcing the hybrid exchange, each below the ALE', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
      const [stored] = await db.select().from(crqTopRungWhatIfResults).where(eq(crqTopRungWhatIfResults.controlId, pqcId));
      expect(stored).toMatchObject({ currentStrength: 'L1', upgradedStrength: 'L3' });

      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(levers.aleMean).toBeGreaterThan(0);
      expect(levers.lever).toMatchObject({ state: 'amount', failingAssets: 2 });
      expect(levers.topRung).toMatchObject({ state: 'amount', currentStrength: 'L1', upgradedStrength: 'L3', mean: stored.aleReductionMean });
      for (const lever of [levers.lever, levers.topRung]) {
        expect(lever.state === 'amount' && lever.mean).toBeLessThanOrEqual(levers.aleMean!);
      }
      expect(levers.rungLabels.map((row) => row.rung)).toEqual(['L0', 'L1', 'L2', 'L3']);
    });

    it('should offer no top rung once the exchange is enforced', async () => {
      await scoped().controlCapabilities.upsertAssessment(pqcId, 'L3', 'L1', null);
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(levers.topRung).toEqual({ state: 'not-offered' });
    });
  });

  describe('retention', () => {
    it('should give the risk each shorter lifetime leaves, falling as the lifetime shortens', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const retention = (await scoped().crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId))!;
      expect(retention.lifetimeYears).toBe(10);
      expect(retention.aleMean).toBeGreaterThan(0);
      expect(retention.levels.map((level) => level.lifetimeYears)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const means = retention.levels.map((level) => level.mean!);
      expect(means.every((mean, index) => index === 0 || mean <= means[index - 1])).toBe(true);
      expect(means.every((mean) => mean >= 0 && mean <= retention.aleMean!)).toBe(true);
    });

    it('should leave the primary asset as it is', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
      await scoped().crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId);

      const [primary] = await db.select({ lifetime: primaryAssets.sensitivityLifetimeYears }).from(primaryAssets).where(eq(primaryAssets.id, scenario.primaryAssetId));
      expect(primary.lifetime).toBe(10);
    });
  });

  describe('priority findings', () => {
    it('should say a scenario whose assets carry no misconfiguration has none', async () => {
      expect(await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId)).toEqual({ aleMean: null, findings: [] });
    });

    it('should list the misconfigurations on the assets carrying the data, a supplier endpoint naming its supplier', async () => {
      const supplierId = uuidv7();
      await scoped().suppliers.createSupplier({ id: supplierId, name: 'Payroll Cloud', description: null, openctiOrganizationStixId: null });
      // The service accepts OpenAEV assets only; the fixture's crown jewels come from no connector.
      await db.insert(supplierEndpoints).values({ tenantId, supplierId, supportingAssetId: crownJewel(2) });
      const onFirst = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      const onSupplier = await misconfiguration(crownJewel(2), 'no_hybrid_key_exchange');
      await misconfiguration(scenario.assetIdByName.get('Workstation 1')!, 'no_hybrid_key_exchange');
      const dismissed = await misconfiguration(crownJewel(1), 'legacy_protocol');
      await db.update(assetEvidence).set({ currentState: 'dismissed' }).where(eq(assetEvidence.id, dismissed));
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const priority = (await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId))!;
      expect(priority.findings.map((finding) => finding.id)).toEqual([onFirst, onSupplier]);
      const [first, supplied] = priority.findings;
      expect(first).toMatchObject({ suppliers: [], kind: 'no_hybrid_key_exchange', port: 443, gain: { state: 'amount', failingAssets: 2 } });
      expect(supplied.suppliers).toEqual([{ id: supplierId, name: 'Payroll Cloud' }]);
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(first.gain.state === 'amount' && first.gain.mean).toBeCloseTo(levers.lever.state === 'amount' ? levers.lever.mean / 2 : Number.NaN, 6);
    });
  });

  describe('other outcomes', () => {
    it('should give a scenario of another outcome none of these, and its run write no such row', async () => {
      const ransomware = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_Ransomware });
      await runAttackRun(services, adminOrigin, ransomware.riskScenarioId, tenantId);

      expect(await scoped().crqIndicators.getScenarioMeasuredLevers(ransomware.riskScenarioId)).toEqual([]);
      expect(await scoped().crqIndicators.getScenarioRetentionWhatIf(ransomware.riskScenarioId)).toBeNull();
      expect(await scoped().crqIndicators.getScenarioPriorityMisconfigurations(ransomware.riskScenarioId)).toBeNull();
      expect(await db.select().from(crqTopRungWhatIfResults)).toEqual([]);
      expect(await db.select().from(crqRetentionWhatIfResults)).toEqual([]);
    });
  });
});
