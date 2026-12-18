import type { EventOrigin } from '@app/module';
import {
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  controlCapabilities,
  crqFailingFixWhatIfResults,
  deriveSeedId,
  findingDefinitions,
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
import { tlsPqcCheckRef } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { recordCheckRuns } from '../../helpers/check-runs';

const services = createTestServices(db);

/**
 * The "fix every failing asset" lever of the post-quantum control on a harvest now, decrypt later
 * scenario whose four crown jewels transmit the customer records.
 */
// CI runs the engine about twice as slowly as a workstation.
describe('what fixing an asset failing the post-quantum check is worth', { timeout: 120_000 }, () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let scenario: AttackRunScenario;
  let pqcId: string;

  const scoped = () => services.withOrigin(adminOrigin);
  const crownJewel = (index: number) => scenario.assetIdByName.get(`Crown jewel ${index}`)!;
  const leversOf = (supportingAssetIds: Array<string>, kind: 'no_hybrid_key_exchange' | 'legacy_protocol' | 'weak_certificate' | 'handshake_failed' = 'no_hybrid_key_exchange') =>
    scoped().crqIndicators.getMisconfigurationFixLevers({ supportingAssetIds, ref: tlsPqcCheckRef(kind) });

  let connectorOrigin: EventOrigin;
  let connectorId: string;

  const recordVerdicts = async (verdicts: Array<[string, CheckRunInput['verdict'], CheckRunInput['misconfigurationKinds']?]>) => {
    await recordCheckRuns(services.withOrigin(connectorOrigin), {
      connectorId,
      verdicts: verdicts.map(([supportingAssetId, verdict, misconfigurationKinds]) => ({
        supportingAssetId,
        openaevAssetId: `oaev-${supportingAssetId}`,
        checkName: 'tls-pqc',
        injectId: uuidv7(),
        simulationId: null,
        verdict,
        checkedAt: new Date(),
        misconfigurationKinds,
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
    const [lever] = await leversOf([crownJewel(1)]);

    expect(lever).toMatchObject({ id: scenario.riskScenarioId, lever: { state: 'not-computed' } });
  });

  it('should price the lever of fixing every failing asset with the count of failing assets it fixed', async () => {
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
    const [stored] = await db.select().from(crqFailingFixWhatIfResults).where(eq(crqFailingFixWhatIfResults.controlId, pqcId));
    expect(stored).toMatchObject({ failingAssets: 2 });
    expect(stored.aleReductionMean).toBeGreaterThan(0);

    const [lever] = await leversOf([crownJewel(1)]);
    expect(lever).toMatchObject({ id: scenario.riskScenarioId, controlName: expect.any(String), olderThanHeadline: false, thirdParty: null });
    expect(lever.lever).toMatchObject({ state: 'amount', failingAssets: 2, mean: stored.aleReductionMean });
    expect(lever.aleMean).toBeGreaterThan(0);
  });

  it('should keep reading the lever from the run that computed it, dated older than a price run after it', async () => {
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
    await scoped().controlCapabilities.upsertAssessment(pqcId, 'L1', 'L2', null);
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId, PRICE_RUN_PROFILE);

    const [lever] = await leversOf([crownJewel(2)]);
    expect(lever).toMatchObject({ olderThanHeadline: true, lever: { state: 'amount', failingAssets: 2 } });
    expect(lever.computedAt).toBeInstanceOf(Date);
  });

  it('should say a run counted no failing asset when every asset passed at the time', async () => {
    await recordVerdicts([[crownJewel(1), 'passed'], [crownJewel(2), 'passed']]);
    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

    expect((await leversOf([crownJewel(1)]))[0]).toMatchObject({ lever: { state: 'none-failing' } });
  });

  describe('the whole fix of a misconfiguration kind', () => {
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

    it('should price a kind on the layer its mapping measures, from the failing assets that layer counts', async () => {
      await recordVerdicts([[crownJewel(1), 'failed', ['legacy_protocol']], [crownJewel(2), 'failed', ['legacy_protocol']]]);
      await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);

      expect(await leversOf([crownJewel(1), crownJewel(2)], 'legacy_protocol')).toEqual([
        expect.objectContaining({ id: scenario.riskScenarioId, affectedAssets: 2, lever: expect.objectContaining({ state: 'amount', failingAssets: 2 }) }),
      ]);
    });

    it('should count against the control a kind counts against with no lever per asset, and say when nothing attaches it', async () => {
      await recordVerdicts([[crownJewel(1), 'failed', ['legacy_protocol', 'weak_certificate']], [crownJewel(2), 'failed', ['legacy_protocol']]]);
      for (const code of ['legacy protocols refused', 'certificate not weak']) {
        const [{ id: definitionId }] = await db.select({ id: findingDefinitions.id }).from(findingDefinitions)
          .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.identifier, code)));
        await scoped().controlPoints.removeMappingValue({ definitionId, capabilityId: pqcId, techniqueExternalId: null });
      }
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

    expect(await leversOf([scenario.assetIdByName.get('Workstation 1')!])).toEqual([]);
    expect((await leversOf([crownJewel(1)])).map((lever) => lever.id)).toEqual([scenario.riskScenarioId]);
  });
});
