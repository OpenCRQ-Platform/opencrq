import type { CheckVerdictInput, EventOrigin, MisconfigurationKind } from '@app/module';
import {
  assetEvidence,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  controlCapabilities,
  crqFailingFixWhatIfResults,
  crqRetentionWhatIfResults,
  crqTopRungWhatIfResults,
  primaryAssets,
  supportToPrimaryLinks,
  thirdPartyAssets,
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
// CI runs the engine about twice as slowly as a workstation.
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
        openaevScenarioId: null,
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
    const [pqc] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'TLS-PQC'));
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

      expect(levers).toMatchObject({ controlId: pqcId, lever: { state: 'not-computed' }, thirdPartyLevers: [], topRung: { state: 'not-computed' } });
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
      expect(levers).toMatchObject({ capabilityExternalId: 'TLS-PQC', strengthRung: 'L1', coverageBucket: 'L1' });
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

    it('should give the share of the worlds decrypting the data while it is still sensitive', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const retention = (await scoped().crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId))!;
      expect(retention.decryptedWhileSensitiveShare).toBeGreaterThan(0);
      expect(retention.decryptedWhileSensitiveShare).toBeLessThan(1);
    });

    it('should read the share on the survey\'s arrival curve at the end of the data\'s sensitivity, with the survey cited', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const { arrival, decryptedWhileSensitiveShare } = (await scoped().crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId))!;
      const harvestYear = new Date().getUTCFullYear();
      expect(arrival.harvestYear).toBe(harvestYear);
      expect(arrival.sensitivityEndYear).toBe(harvestYear + 10);
      expect(arrival.curve.map((horizon) => horizon.years)).toEqual([0, 5, 10, 15, 20, 30]);
      expect(arrival.source).toEqual({ label: 'Global Risk Institute, Quantum Threat Timeline Report 2025', publishedOn: '2026-03', respondents: 26 });
      const { middle, pessimistic, optimistic } = arrival.atSensitivityEnd!;
      expect(pessimistic).toBeLessThan(middle);
      expect(middle).toBeLessThan(optimistic);
      expect(Math.abs(middle - decryptedWhileSensitiveShare!)).toBeLessThan(0.01);
      expect(arrival.sensitivityLifetimeYears).toBe(10);
      expect(arrival.lifetimeChangedSinceRun).toBe(false);
    });

    it('should keep reading the lifetime the run priced once the primary asset\'s changes, and say so', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
      const before = (await scoped().crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId))!;
      await db.update(primaryAssets).set({ sensitivityLifetimeYears: 5 }).where(eq(primaryAssets.id, scenario.primaryAssetId));

      const after = (await scoped().crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId))!;
      expect(after.lifetimeYears).toBe(5);
      expect(after.arrival.sensitivityLifetimeYears).toBe(10);
      expect(after.arrival.atSensitivityEnd).toEqual(before.arrival.atSensitivityEnd);
      expect(after.arrival.lifetimeChangedSinceRun).toBe(true);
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
      expect(await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId)).toEqual({ aleMean: null, findings: [], thirdParties: [] });
    });

    it('should list the tenant\'s own misconfigurations with their share of its lever, each failing asset an equal share', async () => {
      const onFirst = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      const onSecond = await misconfiguration(crownJewel(2), 'no_hybrid_key_exchange');
      await misconfiguration(scenario.assetIdByName.get('Workstation 1')!, 'no_hybrid_key_exchange');
      const dismissed = await misconfiguration(crownJewel(1), 'legacy_protocol');
      await db.update(assetEvidence).set({ currentState: 'dismissed' }).where(eq(assetEvidence.id, dismissed));
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const priority = (await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId))!;
      expect(priority.findings.map((finding) => finding.id).toSorted()).toEqual([onFirst, onSecond].toSorted());
      const [first, second] = priority.findings;
      expect(first).toMatchObject({ kind: 'no_hybrid_key_exchange', port: 443, gain: { state: 'amount', failingAssets: 2 } });
      expect(second.gain).toEqual(first.gain);
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(first.gain.state === 'amount' && first.gain.mean).toBeCloseTo(levers.lever.state === 'amount' ? levers.lever.mean / 2 : Number.NaN, 6);
    });

    it('should list a misconfiguration counting against a control no check measures after the priced ones, naming that control, with no share', async () => {
      const onPassing = await misconfiguration(crownJewel(3), 'legacy_protocol');
      const onFailing = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      const uncounted = await misconfiguration(crownJewel(2), 'weak_certificate');
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const priority = (await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId))!;
      expect(priority.findings.map((finding) => finding.id)).toEqual([onFailing, onPassing, uncounted]);
      expect(priority.findings[0].gain).toMatchObject({ state: 'amount', failingAssets: 2 });
      expect(priority.findings[1]).toMatchObject({ gain: { state: 'not-measured' }, controlName: 'Internal Traffic Encryption' });
      expect(priority.findings[2]).toMatchObject({ gain: { state: 'no-rule' }, controlName: null });
    });

    it('should order two equal shares by the confidentiality of the data each asset carries, and say why', async () => {
      const secretsId = uuidv7();
      await scoped().primaryAssets.createPrimaryAsset({
        id: secretsId, organizationId: scenario.organizationId, name: 'Trade secrets', description: null, ownerId: null, businessValueCategoryIds: [],
      });
      await db.update(primaryAssets).set({ confidentiality: 'very_high', sensitivityLifetimeYears: 30 }).where(eq(primaryAssets.id, secretsId));
      await db.update(primaryAssets).set({ confidentiality: 'medium' }).where(eq(primaryAssets.id, scenario.primaryAssetId));
      await scoped().assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId: crownJewel(2), primaryAssetId: secretsId, roles: ['stores'] }]);
      const onFirst = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      const onSecond = await misconfiguration(crownJewel(2), 'no_hybrid_key_exchange');
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const priority = (await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId))!;
      expect(priority.findings.map((finding) => finding.id)).toEqual([onSecond, onFirst]);
      expect(priority.findings.map((finding) => finding.dataValue)).toEqual([
        { confidentiality: 'very_high', sensitivityLifetimeYears: 30, scenarioCount: 1 },
        { confidentiality: 'medium', sensitivityLifetimeYears: 10, scenarioCount: 1 },
      ]);
    });

    it('should take a third party\'s failing endpoint out of the tenant\'s lever and list it under its own "ask the third party" lever', async () => {
      const thirdPartyId = uuidv7();
      await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
      // The service accepts OpenAEV assets only; the fixture's crown jewels come from no connector.
      await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: crownJewel(2) });
      const onFirst = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      await misconfiguration(crownJewel(2), 'no_hybrid_key_exchange');
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const [stored] = await db.select().from(crqFailingFixWhatIfResults).where(and(eq(crqFailingFixWhatIfResults.controlId, pqcId), eq(crqFailingFixWhatIfResults.thirdPartyId, thirdPartyId)));
      expect(stored.failingAssets).toBe(1);
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(levers.lever).toMatchObject({ state: 'amount', failingAssets: 1 });
      expect(levers.thirdPartyLevers).toEqual([{ thirdPartyId, thirdPartyName: 'Payroll Cloud', lever: expect.objectContaining({ state: 'amount', failingAssets: 1 }) }]);

      const priority = (await scoped().crqIndicators.getScenarioPriorityMisconfigurations(scenario.riskScenarioId))!;
      expect(priority.findings.map((finding) => finding.id)).toEqual([onFirst]);
      expect(priority.findings[0].gain).toEqual(levers.lever);
      expect(priority.thirdParties).toEqual([expect.objectContaining({
        thirdPartyId,
        thirdPartyName: 'Payroll Cloud',
        endpoints: [expect.objectContaining({ supportingAssetId: crownJewel(2) })],
        lever: levers.thirdPartyLevers[0].lever,
      })]);
    });
  });

  describe('carriers', () => {
    it('should tell a carrier the check skipped from one it never reached, both counted untested', async () => {
      await recordVerdicts([[crownJewel(4), 'skipped']]);

      const [control] = (await scoped().crqIndicators.getScenarioMeasuredControls(scenario.riskScenarioId))!;
      const carrier = (id: string) => control.carriers.find((row) => row.supportingAssetId === id);
      expect(carrier(crownJewel(4))).toMatchObject({ verdict: null, skipped: true });
      expect(carrier(crownJewel(1))).toMatchObject({ verdict: 'failed', skipped: false });
    });
  });

  describe('links to qualify', () => {
    it('should propose an asset linked to the scenario\'s data with no role, and drop it once its role is set', async () => {
      const [link] = await db.update(supportToPrimaryLinks).set({ roles: ['unknown'] })
        .where(and(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId), eq(supportToPrimaryLinks.supportingAssetId, crownJewel(1))))
        .returning({ id: supportToPrimaryLinks.id });

      const [before] = (await scoped().crqIndicators.getScenarioMeasuredControls(scenario.riskScenarioId))!;
      expect(before.unqualifiedLinkCount).toBe(1);
      expect(before.unqualifiedLinks).toEqual([expect.objectContaining({
        linkId: link.id, supportingAssetId: crownJewel(1), primaryAssetId: scenario.primaryAssetId, primaryAssetName: 'Customer records', verdict: 'failed',
      })]);
      expect(before.failed).toBe(1);

      await scoped().assetDependencies.updateSupportToPrimaryLinks([{ id: link.id, roles: ['transmits'] }]);
      const [after] = (await scoped().crqIndicators.getScenarioMeasuredControls(scenario.riskScenarioId))!;
      expect(after.unqualifiedLinks).toEqual([]);
      expect(after.failed).toBe(2);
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
