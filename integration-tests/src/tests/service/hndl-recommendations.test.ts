import type { EventOrigin, MisconfigurationKind } from '@app/module';
import {
  assetEvidence,
  assetEvidenceSources,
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
import type { CheckRunInput } from '../../helpers/check-runs';
import { recomputeAttackOutcomeMixtures } from '../../helpers/attack-outcome-mixtures';
import { runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { recomputePrimaryAssetReach } from '../../helpers/primary-asset-reach';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { recordCheckRuns } from '../../helpers/check-runs';
import { withDefinition } from '../../helpers/finding-definitions';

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

  const recordVerdicts = async (verdicts: Array<[string, CheckRunInput['verdict']]>) => {
    await recordCheckRuns(services.withOrigin(connectorOrigin), {
      connectorId,
      verdicts: verdicts.map(([supportingAssetId, verdict]) => ({
        supportingAssetId,
        openaevAssetId: `oaev-${supportingAssetId}`,
        checkName: 'tls-pqc',
        injectId: uuidv7(),
        simulationId: null,
        verdict,
        checkedAt: new Date(),
      })),
    });
  };

  // A run already holds the checks it failed: the finding is the same one.
  const misconfiguration = async (supportingAssetId: string, kind: MisconfigurationKind, port: number | null = 443) => {
    await db.insert(assetEvidence).values(await withDefinition({
      id: uuidv7(), tenantId, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: port,
    })).onConflictDoNothing();
    const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(and(
      eq(assetEvidence.supportingAssetId, supportingAssetId),
      eq(assetEvidence.misconfigurationKind, kind),
    ));
    await db.insert(assetEvidenceSources).values({
      id: uuidv7(), tenantId, assetEvidenceId: id, source: 'openaev', sourceFindingId: `tls-pqc:${id}:${port}`, status: 'open', locationPort: port, observedAt: new Date(),
    }).onConflictDoNothing();
    return id;
  };

  /** Payroll Cloud, operating crown jewel 2. */
  const payrollCloud = async () => {
    const thirdPartyId = uuidv7();
    await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
    // The service accepts OpenAEV assets only; the fixture's crown jewels come from no connector.
    await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: crownJewel(2) });
    return thirdPartyId;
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
    const [pqc] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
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
      expect(levers).toMatchObject({ capabilityExternalId: 'DIT-PQC', strengthRung: 'L1', coverageBucket: 'L1' });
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

  describe('third party levers', () => {
    it('should take a third party\'s failing endpoint out of the tenant\'s lever and price it under its own "ask the third party" lever', async () => {
      const thirdPartyId = uuidv7();
      await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
      // The service accepts OpenAEV assets only; the fixture's crown jewels come from no connector.
      await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: crownJewel(2) });
      await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      await misconfiguration(crownJewel(2), 'no_hybrid_key_exchange');
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const [stored] = await db.select().from(crqFailingFixWhatIfResults).where(and(eq(crqFailingFixWhatIfResults.controlId, pqcId), eq(crqFailingFixWhatIfResults.thirdPartyId, thirdPartyId)));
      expect(stored.failingAssets).toBe(1);
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(levers.lever).toMatchObject({ state: 'amount', failingAssets: 1 });
      expect(levers.thirdPartyLevers).toEqual([{ thirdPartyId, thirdPartyName: 'Payroll Cloud', lever: expect.objectContaining({ state: 'amount', failingAssets: 1 }) }]);
    });
  });

  describe('fixes besides the CVEs', () => {
    const pageControlId = async () => {
      const [row] = await db.select({ parentId: controlCapabilities.parentId }).from(controlCapabilities).where(eq(controlCapabilities.id, pqcId));
      return row.parentId ?? pqcId;
    };

    it('should offer the tenant\'s failing assets as one fix before any run priced it, opening the page listing the control', async () => {
      expect(await scoped().crqIndicators.getScenarioFixLevers(scenario.riskScenarioId)).toEqual([{
        controlId: await pageControlId(),
        controlName: 'DIT · Post-Quantum Key Exchange',
        thirdParty: null,
        lever: { state: 'not-computed' },
        affectedAssets: 2,
        olderThanHeadline: false,
      }]);
    });

    it('should offer a third party\'s failing endpoints as a fix of its own, with its "ask the third party" lever', async () => {
      const thirdPartyId = await payrollCloud();
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      const fixes = (await scoped().crqIndicators.getScenarioFixLevers(scenario.riskScenarioId))!;
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(scenario.riskScenarioId))!;
      expect(fixes).toHaveLength(2);
      expect(fixes).toEqual(expect.arrayContaining([
        expect.objectContaining({ thirdParty: null, lever: levers.lever, affectedAssets: 1 }),
        expect.objectContaining({ thirdParty: { id: thirdPartyId, name: 'Payroll Cloud' }, lever: levers.thirdPartyLevers[0].lever, affectedAssets: 1 }),
      ]));
      const amounts = fixes.map((fix) => (fix.lever.state === 'amount' ? fix.lever.mean : 0));
      expect(amounts).toEqual(amounts.toSorted((one, other) => other - one));
    });

    it('should offer no fix of a control none of whose carriers fails', async () => {
      await recordVerdicts([[crownJewel(1), 'passed'], [crownJewel(2), 'passed']]);

      expect(await scoped().crqIndicators.getScenarioFixLevers(scenario.riskScenarioId)).toEqual([]);
    });

    it('should give a scenario of another outcome no such fix', async () => {
      const ransomware = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_Ransomware });

      expect(await scoped().crqIndicators.getScenarioFixLevers(ransomware.riskScenarioId)).toBeNull();
    });
  });

  describe('findings list', () => {
    const list = (query: { type?: 'all' | 'vulnerability' | 'misconfiguration' | 'attack_simulation' | 'compliance_check', operatedBy?: 'all' | 'own' | 'third-party' } = {}) =>
      scoped().riskScenarios.listFindingsForRiskScenario(scenario.riskScenarioId, { page: 1, limit: 50, sortDesc: true, state: 'all', severity: 'all', ...query });

    it('should list the tls-pqc expectations beside the vulnerabilities, unscored, with the third party operating the asset', async () => {
      const thirdPartyId = await payrollCloud();
      const own = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
      const theirs = await misconfiguration(crownJewel(2), 'legacy_protocol', 8443);
      await recomputePrimaryAssetReach(services, tenantId);

      const all = await list();
      expect(all.reachesThirdPartyAsset).toBe(true);
      const rows = new Map(all.items.map((row) => [row.id, row]));
      expect(rows.get(own)).toMatchObject({ findingType: 'compliance_check', cveId: null, misconfigurationKind: 'no_hybrid_key_exchange', misconfigurationPort: 443, thirdParties: [] });
      expect(rows.get(theirs)).toMatchObject({ misconfigurationKind: 'legacy_protocol', misconfigurationPort: 8443, thirdParties: [{ id: thirdPartyId, name: 'Payroll Cloud' }] });
      const vulnerabilities = all.items.filter((row) => row.findingType === 'vulnerability');
      expect(all.summary.unscored).toBeGreaterThanOrEqual(2);

      const expectations = await list({ type: 'compliance_check' });
      expect(expectations.items.map((row) => row.id)).toEqual(expect.arrayContaining([own, theirs]));
      expect(expectations.items.every((row) => row.findingType === 'compliance_check' && row.cveId === null)).toBe(true);
      expect(expectations.summary).toMatchObject({ unscored: expectations.summary.total, unfiltered: all.summary.unfiltered });
      expect((await list({ type: 'misconfiguration' })).items.map((row) => row.id)).not.toContain(own);
      expect((await list({ type: 'vulnerability' })).items.map((row) => row.id).toSorted()).toEqual(vulnerabilities.map((row) => row.id).toSorted());
      expect((await list({ type: 'compliance_check', operatedBy: 'third-party' })).items.map((row) => row.id)).toContain(theirs);
      expect((await list({ type: 'compliance_check', operatedBy: 'third-party' })).items.map((row) => row.id)).not.toContain(own);
      expect((await list({ type: 'compliance_check', operatedBy: 'own' })).items.map((row) => row.id)).toContain(own);
    });

    it('should say no third party operates an asset of a scenario reaching none', async () => {
      await recomputePrimaryAssetReach(services, tenantId);

      expect((await list()).reachesThirdPartyAsset).toBe(false);
    });
  });

  describe('carriers', () => {
    it('should count a carrier a run reached without testing it as untested, the run leaving its checks as they were', async () => {
      await recordVerdicts([[crownJewel(4), 'skipped']]);

      const [control] = (await scoped().crqIndicators.getScenarioMeasuredControls(scenario.riskScenarioId))!;
      const carrier = (id: string) => control.carriers.find((row) => row.supportingAssetId === id);
      expect(carrier(crownJewel(4))).toMatchObject({ verdict: null, checkedAt: null });
      expect(carrier(crownJewel(1))).toMatchObject({ verdict: 'failed' });
    });
  });

  describe('links to qualify', () => {
    it('should propose an asset linked to the scenario\'s data with no role, and drop it once its role is set', async () => {
      const [link] = await db.update(supportToPrimaryLinks).set({ roles: ['unknown'] })
        .where(and(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId), eq(supportToPrimaryLinks.supportingAssetId, crownJewel(1))))
        .returning({ id: supportToPrimaryLinks.id });

      const [before] = (await scoped().crqIndicators.getScenarioMeasuredControls(scenario.riskScenarioId))!;
      const tab = await scoped().crqIndicators.getControlAssets(before.assetsToComplete.controlId, before.assetsToComplete.organizationId);
      expect(tab?.assets.find((asset) => asset.supportingAssetId === crownJewel(1))?.toComplete)
        .toEqual({ action: 'role', links: [{ id: link.id, primaryAssetName: 'Customer records' }] });
      expect(before.assetsToComplete.count).toBe(tab?.assets.filter((asset) => asset.toComplete !== null).length);
      expect(before.failed).toBe(1);

      await scoped().assetDependencies.updateSupportToPrimaryLinks([{ id: link.id, roles: ['transmits'] }]);
      const [after] = (await scoped().crqIndicators.getScenarioMeasuredControls(scenario.riskScenarioId))!;
      expect(after.assetsToComplete.count).toBe(before.assetsToComplete.count - 1);
      expect(after.failed).toBe(2);
    });
  });

  describe('other outcomes', () => {
    it('should give a scenario of another outcome none of these, and its run write no such row', async () => {
      const ransomware = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_Ransomware });
      await runAttackRun(services, adminOrigin, ransomware.riskScenarioId, tenantId);

      expect(await scoped().crqIndicators.getScenarioMeasuredLevers(ransomware.riskScenarioId)).toEqual([]);
      expect(await scoped().crqIndicators.getScenarioRetentionWhatIf(ransomware.riskScenarioId)).toBeNull();
      expect(await scoped().crqIndicators.getScenarioFixLevers(ransomware.riskScenarioId)).toBeNull();
      expect(await db.select().from(crqTopRungWhatIfResults)).toEqual([]);
      expect(await db.select().from(crqRetentionWhatIfResults)).toEqual([]);
    });
  });
});
