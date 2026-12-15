import type { EventOrigin, SupportToPrimaryLinkRole } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  BusinessValueCategory_PersonalData,
  controlCapabilities,
  deriveSeedId,
  riskScenarios,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckRunInput } from '../../helpers/check-runs';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { recordCheckRuns } from '../../helpers/check-runs';

const services = createTestServices(db);

const hoursAgo = (hours: number): Date => new Date(Date.now() - hours * 3_600_000);

/**
 * The post-quantum control's coverage, measured per harvest now, decrypt later scenario on the
 * supporting assets carrying its data, from the latest tls-pqc verdict of each.
 */
describe('the measured post-quantum coverage of a scenario', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let tenantId: string;
  let connectorId: string;
  let organizationId: string;
  let pqcId: string;
  let tlsId: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const createAsset = async (name: string, exposure: 'internet_facing' | 'internal' | 'unknown' = 'internet_facing'): Promise<string> => {
    const id = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure, categoryId: 'host' });
    return id;
  };

  const createPrimaryAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await scoped().primaryAssets.createPrimaryAsset({
      id, organizationId, name, description: null, ownerId: null,
      businessValueCategoryIds: [deriveSeedId(tenantId, BusinessValueCategory_PersonalData)],
    });
    return id;
  };

  const createScenario = async (primaryAssetId: string, outcome = AttackOutcome_HarvestNowDecryptLater): Promise<string> => {
    const id = uuidv7();
    await scoped().riskScenarios.createRiskScenario({
      id, organizationId, name: `Scenario ${id}`, description: null,
      attackOutcomeId: deriveSeedId(tenantId, outcome), primaryAssetIds: [primaryAssetId],
    });
    return id;
  };

  const link = (supportingAssetId: string, primaryAssetId: string, roles: Array<SupportToPrimaryLinkRole>) =>
    scoped().assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId, primaryAssetId, roles }]);

  const verdict = (supportingAssetId: string, value: CheckRunInput['verdict'], checkedAt: Date): CheckRunInput => ({
    supportingAssetId,
    openaevAssetId: `oaev-${supportingAssetId}`,
    checkName: 'tls-pqc',
    injectId: uuidv7(),
    simulationId: null,
    verdict: value,
    checkedAt,
  });

  const record = (verdicts: Array<CheckRunInput>) =>
    recordCheckRuns(services.withOrigin(connectorOrigin), { connectorId, verdicts });

  const measure = async (riskScenarioId: string) => scoped().crqIndicators.getScenarioMeasuredControls(riskScenarioId);

  const pqcOf = async (riskScenarioId: string) => {
    const measured = await measure(riskScenarioId);
    const pqc = measured?.find((control) => control.capabilityExternalId === 'DIT-PQC');
    if (pqc === undefined) {
      throw new Error('the post-quantum control is not measured on the scenario');
    }
    return pqc;
  };

  /** The count the control's Assets tab shows under To complete, in the scope the card links to. */
  const tabToComplete = async ({ assetsToComplete }: { assetsToComplete: { controlId: string, organizationId: string } }) => {
    const read = await scoped().crqIndicators.getControlAssets(assetsToComplete.controlId, assetsToComplete.organizationId);
    return (read?.assets ?? []).filter((asset) => asset.toComplete !== null).length;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped().integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    organizationId = uuidv7();
    await scoped().organizations.createOrganizations([{ id: organizationId, name: 'Acme Industries' }]);
    const [pqc] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
    pqcId = pqc.id;
    const [tls] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
    tlsId = tls.id;
  });

  describe('on a scenario whose data travels through tested and untested assets', () => {
    let customerRecords: string;
    let scenarioId: string;
    let storage: string;

    beforeEach(async () => {
      customerRecords = await createPrimaryAsset('Customer records');
      scenarioId = await createScenario(customerRecords);
      const portal = await createAsset('portal');
      storage = await createAsset('storage');
      const gateway = await createAsset('gateway');
      const archive = await createAsset('archive');
      const unqualified = await createAsset('unqualified');
      await link(portal, customerRecords, ['transmits']);
      await link(storage, customerRecords, ['stores']);
      await link(gateway, customerRecords, ['transmits', 'processes']);
      await link(archive, customerRecords, ['stores']);
      await link(unqualified, customerRecords, ['unknown']);
      await record([
        verdict(portal, 'failed', hoursAgo(48)),
        verdict(portal, 'passed', hoursAgo(1)),
        verdict(storage, 'failed', hoursAgo(1)),
        verdict(gateway, 'skipped', hoursAgo(1)),
        verdict(unqualified, 'passed', hoursAgo(1)),
      ]);
      await scoped().controlCapabilities.upsertAssessment(pqcId, 'L0', 'L2', null);
      await scoped().controlCapabilities.upsertAssessment(tlsId, 'L2', 'L3', null);
    });

    it('should count an untested asset at most at the coverage of DIT, and a passing one whatever DIT declares', async () => {
      await scoped().controlCapabilities.upsertAssessment(tlsId, 'L2', 'L1', null);
      const capped = await pqcOf(scenarioId);
      expect(capped.declaredCoverage).toBeCloseTo(0.4, 12);
      expect(capped.coverage).toBeCloseTo((0.8 + 0.2 * 0.4 + 0.4 * 2) / 4, 12);
      expect(capped.cappedByControl).toEqual({ capabilityExternalId: 'DIT', controlCoverage: 0.4, layerCoverage: 0.7 });

      await scoped().controlCapabilities.upsertAssessment(tlsId, 'L0', 'L0', null);
      const overAbsent = await pqcOf(scenarioId);
      expect(overAbsent.coverage).toBeCloseTo(0.8 / 4, 12);
      expect(overAbsent.strengthRung).toBe('L1');
    });

    it('should say nothing of DIT when it covers at least what the layer declares', async () => {
      expect((await pqcOf(scenarioId)).cappedByControl).toBeNull();
    });

    it('should count each asset transmitting or storing the data at its latest verdict, a pass at the reach of its check, the untested ones at the declared coverage', async () => {
      const pqc = await pqcOf(scenarioId);

      expect(pqc).toMatchObject({ assets: 4, passed: 1, failed: 1, untested: 2, declaredCoverageBucket: 'L2', reach: 0.8 });
      expect(pqc.coverage).toBeCloseTo((0.8 + 0.2 * 0.7 + 0.7 * 2) / 4, 12);
    });

    it('should give the range the worlds draw around the coverage, what no test proves drawn at the declared coverage', async () => {
      const pqc = await pqcOf(scenarioId);

      expect(pqc.coverageP10).toBeLessThan(pqc.coverage);
      expect(pqc.coverageP90).toBeGreaterThan(pqc.coverage);
    });

    it('should name the finding behind each verdict, the applicable one of a failing asset', async () => {
      const pqc = await pqcOf(scenarioId);

      expect(pqc.carriers.map((carrier) => [carrier.name, carrier.verdict, carrier.finding?.kind ?? null, carrier.finding?.port ?? null])).toEqual([
        ['storage', 'failed', 'no_hybrid_key_exchange', 443],
        ['portal', 'passed', 'no_hybrid_key_exchange', 443],
        ['archive', null, null, null],
        ['gateway', null, null, null],
      ]);
      const [failing] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(and(
        eq(assetEvidence.supportingAssetId, storage),
        eq(assetEvidence.misconfigurationKind, 'no_hybrid_key_exchange'),
      ));
      expect(pqc.carriers[0].finding?.evidenceId).toBe(failing.id);
    });

    it('should count a verdict older than the validity of a test result at the declared coverage', async () => {
      const archive = (await pqcOf(scenarioId)).carriers.find((carrier) => carrier.name === 'archive')!.supportingAssetId;
      await record([verdict(archive, 'passed', hoursAgo(72))]);
      expect(await pqcOf(scenarioId)).toMatchObject({ passed: 2, failed: 1, untested: 1 });

      await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 1 });
      const stale = await pqcOf(scenarioId);
      expect(stale).toMatchObject({ assets: 4, passed: 1, failed: 1, untested: 2 });
      expect(stale.coverage).toBeCloseTo((0.8 + 0.2 * 0.7 + 0.7 * 2) / 4, 12);
      expect(stale.carriers.find((carrier) => carrier.name === 'archive')).toMatchObject({ verdict: null, stale: true });
      expect(await scoped().crqIndicators.getMeasuredControlTests('DIT-PQC')).toMatchObject({ tested: 3, passed: 2, failed: 1 });
    });

    it('should list every asset carrying the data, failing then passing then untested, with the coverage an untested one counts at', async () => {
      const pqc = await pqcOf(scenarioId);

      expect(pqc.declaredCoverage).toBeCloseTo(0.7, 12);
      expect(pqc.carriers.map((carrier) => [carrier.name, carrier.verdict, carrier.checkedAt !== null, carrier.thirdParties])).toEqual([
        ['storage', 'failed', true, []],
        ['portal', 'passed', true, []],
        ['archive', null, false, []],
        ['gateway', null, false, []],
      ]);
    });

    it('should not count a finding a person set aside, for the layer, the asset or the tenant, as the layer\'s Findings tab lists it', async () => {
      const [failing] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(and(
        eq(assetEvidence.supportingAssetId, storage),
        eq(assetEvidence.misconfigurationKind, 'no_hybrid_key_exchange'),
      ));
      expect(await scoped().crqIndicators.getAssetControlVerdict({ supportingAssetId: storage, capabilityExternalId: 'DIT-PQC' })).toBe('failed');

      await db.insert(assetEvidenceHistory).values({
        id: uuidv7(), tenantId, assetEvidenceId: failing.id, state: 'dismissed', stateChangedAt: new Date(), origin: 'user',
        dismissalType: 'risk_accepted', dismissalReasonCode: 'wont_fix', reason: 'Accepted',
      });

      expect(await pqcOf(scenarioId)).toMatchObject({ assets: 4, passed: 1, failed: 0, untested: 3 });
      expect(await scoped().crqIndicators.getAssetControlVerdict({ supportingAssetId: storage, capabilityExternalId: 'DIT-PQC' })).toBe('untested');
      expect(await scoped().crqIndicators.getMeasuredControlTests('DIT-PQC')).toMatchObject({ tested: 2, passed: 2, failed: 0 });
    });

    it('should neither score nor count a carrier of a family the layer does not protect', async () => {
      const bucket = uuidv7();
      await scoped().supportingAssets.createSupportingAsset({ id: bucket, name: 'bucket', description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'cloud_resource' });
      await link(bucket, customerRecords, ['stores']);
      await record([verdict(bucket, 'failed', hoursAgo(1))]);

      const pqc = await pqcOf(scenarioId);
      expect(pqc).toMatchObject({ assets: 4, passed: 1, failed: 1, untested: 2 });
      expect(pqc.carriers.map((carrier) => carrier.name)).not.toContain('bucket');
    });

    it('should count the tenant\'s tested assets by their latest verdict, whatever scenario carries them', async () => {
      expect(await scoped().crqIndicators.getMeasuredControlTests('DIT-PQC')).toEqual({
        tested: 3,
        passed: 2,
        failed: 1,
        inScope: 3,
        provenStrengthRung: 'L1',
        reach: 0.8,
      });
      expect(await scoped().crqIndicators.getMeasuredControlTests('EDR')).toBeNull();
    });

    it('should count an untested asset as not protected when nothing is declared', async () => {
      await scoped().controlCapabilities.upsertAssessment(pqcId, 'L0', 'L0', null);

      expect((await pqcOf(scenarioId)).coverage).toBeCloseTo(0.8 / 4, 12);
    });

    it('should lift a control declared absent to hybrid offered once one asset passes', async () => {
      const pqc = await pqcOf(scenarioId);
      expect(pqc.strengthRung).toBe('L1');
      expect(pqc.strengthRungLabel).toMatch(/^Hybrid offered, classical fallback accepted:/);
    });

    it('should recompute the coverage when a new verdict reaches one of the assets', async () => {
      await record([verdict(storage, 'passed', new Date())]);

      expect(await pqcOf(scenarioId)).toMatchObject({ passed: 2, failed: 0, untested: 2 });
    });

    it('should give another scenario on other data another coverage from the same verdicts', async () => {
      const payroll = await createPrimaryAsset('Payroll');
      const payrollScenario = await createScenario(payroll);
      await link(storage, payroll, ['stores']);

      const pqc = await pqcOf(payrollScenario);
      expect(pqc).toMatchObject({ assets: 1, passed: 0, failed: 1, coverage: 0, strengthRung: 'L0' });
      expect((await pqcOf(scenarioId)).coverage).toBeGreaterThan(0);
    });
  });

  it('should read the control as absent on a scenario linking no asset carrying its data', async () => {
    const records = await createPrimaryAsset('Customer records');
    await scoped().controlCapabilities.upsertAssessment(pqcId, 'L2', 'L3', null);
    await record([verdict(await createAsset('unlinked'), 'passed', hoursAgo(1))]);

    expect(await pqcOf(await createScenario(records))).toMatchObject({ assets: 0, coverage: 0 });
  });

  it('should measure nothing on a scenario of another outcome', async () => {
    const records = await createPrimaryAsset('Customer records');

    expect(await measure(await createScenario(records, AttackOutcome_Ransomware))).toEqual([]);
  });

  it('should count the tested internet-facing assets that no primary asset is linked to as the control\'s Assets tab does', async () => {
    const records = await createPrimaryAsset('Customer records');
    const scenarioId = await createScenario(records);
    const linked = await createAsset('linked');
    const vpn = await createAsset('vpn');
    const cdn = await createAsset('cdn');
    const internal = await createAsset('internal', 'internal');
    const neverReached = await createAsset('never reached');
    await link(linked, records, ['transmits']);
    await record([
      verdict(linked, 'failed', hoursAgo(1)),
      verdict(vpn, 'failed', hoursAgo(1)),
      verdict(cdn, 'passed', hoursAgo(1)),
      verdict(internal, 'failed', hoursAgo(1)),
      verdict(neverReached, 'skipped', hoursAgo(1)),
    ]);

    const pqc = await pqcOf(scenarioId);
    expect(pqc.assetsToComplete).toEqual({ controlId: pqc.parentId, organizationId, count: 2 });
    expect(await tabToComplete(pqc)).toBe(2);
  });

  it('should count the carriers of unknown exposure to complete, and say a harvest outside the perimeter reaches none', async () => {
    const records = await createPrimaryAsset('Customer records');
    const scenarioId = await createScenario(records);
    const synced = await createAsset('synced front', 'unknown');
    const internal = await createAsset('internal store', 'internal');
    await link(synced, records, ['transmits']);
    await link(internal, records, ['stores']);
    await record([verdict(synced, 'passed', hoursAgo(1))]);

    expect((await pqcOf(scenarioId)).assetsToComplete.count).toBe(1);
    expect(await scoped().crqIndicators.getScenarioOutsideHarvestReach(scenarioId)).toEqual({ reachesNoCarrier: false, unknownExposureCarriers: 1 });

    await db.update(riskScenarios).set({ entryPath: 'outside_perimeter', framing: 'full_chain' }).where(eq(riskScenarios.id, scenarioId));

    const outside = await pqcOf(scenarioId);
    expect(outside.assetsToComplete.count).toBe(1);
    expect(await tabToComplete(outside)).toBe(1);
    expect(await scoped().crqIndicators.getScenarioOutsideHarvestReach(scenarioId)).toEqual({ reachesNoCarrier: true, unknownExposureCarriers: 1 });

    await scoped().supportingAssets.updateSupportingAsset(synced, { exposure: 'internet_facing' });

    expect((await pqcOf(scenarioId)).assetsToComplete.count).toBe(0);
    expect(await scoped().crqIndicators.getScenarioOutsideHarvestReach(scenarioId)).toEqual({ reachesNoCarrier: false, unknownExposureCarriers: 0 });
  });

  it('should say nothing of the harvest reach of a scenario of another outcome', async () => {
    const records = await createPrimaryAsset('Customer records');

    expect(await scoped().crqIndicators.getScenarioOutsideHarvestReach(await createScenario(records, AttackOutcome_Ransomware))).toBeNull();
  });
});
