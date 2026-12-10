import type { EventOrigin } from '@app/module';
import {
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  controlCapabilities,
  crqFailingFixWhatIfResults,
  deriveSeedId,
  PRICE_RUN_PROFILE,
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
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { recordCheckRuns } from '../../helpers/check-runs';

const services = createTestServices(db);

/**
 * The "fix every failing asset" lever of the post-quantum control on a harvest now, decrypt later
 * scenario whose four crown jewels transmit the customer records, and each failing asset's share of it.
 */
// CI runs the engine about twice as slowly as a workstation.
describe('what fixing an asset failing the post-quantum check is worth', { timeout: 120_000 }, () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let scenario: AttackRunScenario;
  let pqcId: string;

  const scoped = () => services.withOrigin(adminOrigin);
  const crownJewel = (index: number) => scenario.assetIdByName.get(`Crown jewel ${index}`)!;
  const gainsOf = (supportingAssetId: string) => scoped().crqIndicators.getFixAssetGains({ supportingAssetId, checkName: 'tls-pqc', kind: 'no_hybrid_key_exchange' });

  let connectorOrigin: EventOrigin;
  let connectorId: string;

  const recordVerdicts = async (verdicts: Array<[string, CheckRunInput['verdict']]>) => {
    await recordCheckRuns(services.withOrigin(connectorOrigin), {
      connectorId,
      verdicts: verdicts.map(([supportingAssetId, verdict]) => ({
        supportingAssetId,
        openaevAssetId: `oaev-${supportingAssetId}`,
        checkName: 'tls-pqc',
        injectId: uuidv7(),
        simulationId: null,
        openaevScenarioId: null,
        verdict,
        checkedAt: new Date(),
      })),
    });
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    scenario = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_HarvestNowDecryptLater });
    await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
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

  it('should read nothing computed before a run priced the control levers', async () => {
    const [gain] = await gainsOf(crownJewel(1));

    expect(gain).toMatchObject({ id: scenario.riskScenarioId, lever: { state: 'not-computed' }, gain: { state: 'not-computed' } });
  });

  it('should give each failing asset the lever of fixing every failing asset divided by their number', async () => {
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
    const [stored] = await db.select().from(crqFailingFixWhatIfResults).where(eq(crqFailingFixWhatIfResults.controlId, pqcId));
    expect(stored).toMatchObject({ failingAssets: 2 });
    expect(stored.aleReductionMean).toBeGreaterThan(0);

    const gains = await gainsOf(crownJewel(1));
    expect(gains).toHaveLength(1);
    const [gain] = gains;
    expect(gain).toMatchObject({ id: scenario.riskScenarioId, controlName: expect.any(String), olderThanHeadline: false });
    expect(gain.lever).toMatchObject({ state: 'amount', failingAssets: 2, mean: stored.aleReductionMean });
    expect(gain.gain).toMatchObject({ state: 'amount', failingAssets: 2 });
    expect(gain.gain.state === 'amount' && gain.gain.mean).toBeCloseTo(stored.aleReductionMean! / 2, 6);
    expect(gain.aleMean).toBeGreaterThan(0);
    expect(gain.thirdParty).toBeNull();
  });

  it('should give no share to an asset whose latest verdict passed, whatever the lever', async () => {
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

    const [gain] = await gainsOf(crownJewel(3));
    expect(gain).toMatchObject({ lever: { state: 'amount', failingAssets: 2 }, gain: { state: 'asset-passes' } });
  });

  it('should give a third party\'s endpoint its share of asking the third party, never of the tenant\'s own lever', async () => {
    const thirdPartyId = uuidv7();
    await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
    // The service accepts OpenAEV assets only; the fixture's crown jewels come from no connector.
    await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: crownJewel(2) });
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

    const [own] = await gainsOf(crownJewel(1));
    expect(own).toMatchObject({ thirdParty: null, lever: { state: 'amount', failingAssets: 1 }, gain: { state: 'amount', failingAssets: 1 } });
    const [supplied] = await gainsOf(crownJewel(2));
    expect(supplied).toMatchObject({ thirdParty: { id: thirdPartyId, name: 'Payroll Cloud' }, lever: { state: 'amount', failingAssets: 1 } });
    const [stored] = await db.select().from(crqFailingFixWhatIfResults).where(eq(crqFailingFixWhatIfResults.thirdPartyId, thirdPartyId));
    expect(supplied.gain).toMatchObject({ state: 'amount', mean: stored.aleReductionMean });
  });

  it('should keep reading the lever from the run that computed it, dated older than a price run after it', async () => {
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
    await scoped().controlCapabilities.upsertAssessment(pqcId, 'L1', 'L2', null);
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId, PRICE_RUN_PROFILE);

    const [gain] = await gainsOf(crownJewel(2));
    expect(gain).toMatchObject({ olderThanHeadline: true, lever: { state: 'amount', failingAssets: 2 } });
    expect(gain.computedAt).toBeInstanceOf(Date);
  });

  it('should say a run counted no failing asset when every asset passed at the time', async () => {
    await recordVerdicts([[crownJewel(1), 'passed'], [crownJewel(2), 'passed']]);
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

    expect((await gainsOf(crownJewel(1)))[0]).toMatchObject({ lever: { state: 'none-failing' } });
  });

  it('should read a page of assets as each asset reads alone', async () => {
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
    const assets = [crownJewel(1), crownJewel(3), scenario.assetIdByName.get('Workstation 1')!];

    const page = await scoped().crqIndicators.getFixAssetsGains({ supportingAssetIds: assets, checkName: 'tls-pqc', kind: 'no_hybrid_key_exchange' });

    expect(page.map((entry) => entry.supportingAssetId)).toEqual(assets);
    for (const entry of page) {
      expect(entry.scenarios).toEqual(await gainsOf(entry.supportingAssetId));
    }
  });

  describe('the whole fix of a misconfiguration kind', () => {
    const leversOf = (supportingAssetIds: Array<string>, kind: 'no_hybrid_key_exchange' | 'legacy_protocol' | 'weak_certificate' | 'handshake_failed' = 'no_hybrid_key_exchange') =>
      scoped().crqIndicators.getMisconfigurationFixLevers({ supportingAssetIds, checkName: 'tls-pqc', kind });

    it('should give each scenario the tenant\'s lever of fixing every failing asset, and each third party its own, apart', async () => {
      const thirdPartyId = uuidv7();
      await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
      await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: crownJewel(2) });
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
      const stored = await db.select().from(crqFailingFixWhatIfResults).where(eq(crqFailingFixWhatIfResults.controlId, pqcId));
      const own = stored.find((row) => row.thirdPartyId === null)!;
      const supplied = stored.find((row) => row.thirdPartyId === thirdPartyId)!;

      const levers = await leversOf([crownJewel(1), crownJewel(2)]);

      expect(levers).toHaveLength(2);
      expect(levers.find((row) => row.thirdParty === null)).toMatchObject({
        id: scenario.riskScenarioId, affectedAssets: 1, lever: { state: 'amount', failingAssets: 1, mean: own.aleReductionMean },
      });
      expect(levers.find((row) => row.thirdParty !== null)).toMatchObject({
        id: scenario.riskScenarioId, thirdParty: { id: thirdPartyId, name: 'Payroll Cloud' }, affectedAssets: 1, lever: { state: 'amount', failingAssets: 1, mean: supplied.aleReductionMean },
      });
    });

    it('should count against the control a kind counts against with no lever per asset, and say when no rule attaches it', async () => {
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      expect(await leversOf([crownJewel(1), crownJewel(2)], 'legacy_protocol')).toEqual([
        expect.objectContaining({ id: scenario.riskScenarioId, thirdParty: null, affectedAssets: 2, lever: { state: 'not-measured' }, controlName: expect.any(String) }),
      ]);
      expect(await leversOf([crownJewel(1)], 'weak_certificate')).toEqual([
        expect.objectContaining({ id: scenario.riskScenarioId, lever: { state: 'not-measured' }, controlName: expect.any(String) }),
      ]);
      expect(await leversOf([crownJewel(1)], 'handshake_failed')).toEqual([
        expect.objectContaining({ id: scenario.riskScenarioId, lever: { state: 'no-rule' }, controlName: null }),
      ]);
    });

    it('should list no scenario for assets carrying no harvest scenario\'s data', async () => {
      expect(await leversOf([scenario.assetIdByName.get('Workstation 1')!])).toEqual([]);
    });
  });

  it('should list only the harvest scenarios whose data the asset carries', async () => {
    await scoped().riskScenarios.createRiskScenario({
      id: uuidv7(),
      organizationId: scenario.organizationId,
      name: 'Ransomware on the customer records',
      description: null,
      attackOutcomeId: deriveSeedId(tenantId, AttackOutcome_Ransomware),
      primaryAssetIds: [scenario.primaryAssetId],
    });

    expect(await gainsOf(scenario.assetIdByName.get('Workstation 1')!)).toEqual([]);
    expect((await gainsOf(crownJewel(1))).map((gain) => gain.id)).toEqual([scenario.riskScenarioId]);
  });
});
