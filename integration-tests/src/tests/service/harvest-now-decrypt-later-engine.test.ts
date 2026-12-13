import type { CoverageBucket, EventOrigin, StrengthRung } from '@app/module';
import {
  ATTACK_OUTCOMES,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  controlCapabilities,
  crqIndicatorsRepository,
  mitreTechniquesData,
  PRICE_RUN_PROFILE,
  primaryAssets,
  riskScenarios,
  supportingAssets,
  supportToPrimaryLinks,
  threatAnalysisOutcomeProbabilities,
} from '@app/module';
import { and, eq, like } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AttackRunScenario } from '../../helpers/attack-run-scenario';
import { recomputeAttackOutcomeMixtures } from '../../helpers/attack-outcome-mixtures';
import { runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/**
 * Encrypted data exfiltration, priced on the harvest now, decrypt later method, on a real tenant: the four crown jewels transmit the customer records,
 * and both admitted actors carry the outcome's harvest techniques.
 */
describe('the encrypted data exfiltration outcome on a real tenant', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let scenario: AttackRunScenario;

  const run = async () => (await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId, PRICE_RUN_PROFILE)).result;

  const setScenario = (values: Partial<typeof riskScenarios.$inferInsert>) =>
    db.update(riskScenarios).set(values).where(eq(riskScenarios.id, scenario.riskScenarioId));

  const setLifetime = (sensitivityLifetimeYears: number | null) =>
    db.update(primaryAssets).set({ sensitivityLifetimeYears }).where(eq(primaryAssets.id, scenario.primaryAssetId));

  const exposeCrownJewels = () =>
    db.update(supportingAssets).set({ exposure: 'internet_facing' }).where(like(supportingAssets.name, 'Crown jewel %'));

  const declare = (capabilityExternalId: string, strengthRung: StrengthRung, coverageBucket: CoverageBucket) =>
    declarePosture(adminOrigin, capabilityExternalId, strengthRung, coverageBucket);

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
  });

  it('should reach the harvest from a foothold, with no lateral movement, by default', async () => {
    const result = await run();

    expect(result.actors.length).toBeGreaterThan(0);
    expect(result.actors.flatMap((actor) => actor.unplayableObstacleKeys)).toEqual([]);
    expect(result.vulnerability.mean).toBeGreaterThan(0);
    expect(result.paths.withoutInitialAccess).toBe(0);
    expect(result.ale.mean).toBeGreaterThan(0);
  });

  it('should harvest only the assets that transmit the scenario data from a foothold', async () => {
    await db.update(supportToPrimaryLinks).set({ roles: ['unknown'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    expect((await run()).vulnerability.mean).toBe(0);

    await db.update(supportToPrimaryLinks).set({ roles: ['processes'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    const processing = await run();
    expect(processing.vulnerability.mean).toBe(0);
    expect(processing.actors.every((actor) => actor.unplayableObstacleKeys.includes('harvest'))).toBe(true);

    await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    expect((await run()).vulnerability.mean).toBeGreaterThan(0);
  });

  it('should capture only traffic from a foothold, and record a store from outside the perimeter alone', async () => {
    await db.update(supportToPrimaryLinks).set({ roles: ['stores'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    for (const [entryPath, unplayable] of [['any_initial_access', 'harvest'], ['already_inside', 'already_inside']] as const) {
      await setScenario({ entryPath });
      const storing = await run();
      expect(storing.vulnerability.mean).toBe(0);
      expect(storing.actors.every((actor) => actor.unplayableObstacleKeys.includes(unplayable))).toBe(true);
    }

    await setScenario({ entryPath: 'outside_perimeter' });
    await exposeCrownJewels();
    expect((await run()).vulnerability.mean).toBe(1);
  });

  it('should record the traffic outside the perimeter, uncontested, only where a data holder is exposed', async () => {
    await setScenario({ entryPath: 'outside_perimeter' });
    const internal = await run();
    expect(internal.vulnerability.mean).toBe(0);
    expect(internal.actors.every((actor) => actor.unplayableObstacleKeys.includes('outside_perimeter'))).toBe(true);

    await exposeCrownJewels();
    const exposed = await run();
    expect(exposed.vulnerability.mean).toBe(1);
    expect(exposed.outcomes.impactUndetected).toBe(1);
    expect(exposed.paths.withoutInitialAccess).toBe(1);
  });

  it('should record the traffic to a third-party endpoint receiving the data outside the perimeter', async () => {
    const scoped = services.withOrigin(adminOrigin);
    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'OpenAEV bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    const idMap = await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).supportingAssets.bulkUpsertAssets([{
      sourceAssetId: 'oaev-payroll-api',
      categoryId: 'host',
      connectorId,
      source: 'openaev',
      name: 'api.payroll.example',
      properties: { family: 'machine', hostname: 'api.payroll.example' },
    }]);
    const endpointId = idMap.get('oaev-payroll-api')!;
    const thirdPartyId = uuidv7();
    await scoped.thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
    await scoped.thirdParties.setThirdPartyEndpoints(thirdPartyId, [endpointId]);
    await setScenario({ entryPath: 'outside_perimeter' });
    expect((await run()).vulnerability.mean).toBe(0);

    await scoped.assetDependencies.createSupportToPrimaryLinks([
      { id: uuidv7(), supportingAssetId: endpointId, primaryAssetId: scenario.primaryAssetId, roles: ['transmits'] },
    ]);
    const result = await run();
    expect(result.vulnerability.mean).toBe(1);
    expect(result.actors.flatMap((actor) => actor.unplayableObstacleKeys)).toEqual([]);
  });

  it('should take the capture as given with the access to the traffic assumed', async () => {
    await db.update(supportToPrimaryLinks).set({ roles: ['processes'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    await setScenario({ framing: 'access_assumed' });
    const result = await run();

    expect(result.vulnerability.mean).toBe(1);
    expect(result.actors.flatMap((actor) => actor.unplayableObstacleKeys)).toEqual([]);
  });

  it('should start from a foothold already held, or from the initial access the scenario names', async () => {
    await setScenario({ entryPath: 'already_inside' });
    const inside = await run();
    expect(inside.paths.withoutInitialAccess).toBe(1);
    expect(inside.vulnerability.mean).toBeGreaterThan(0);

    // Nothing of the estate is internet-facing, so no exploit of a public application lands.
    await setScenario({ entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1190' });
    const throughPublicApplications = await run();
    expect(throughPublicApplications.paths.stoppedAtInitialAccess).toBe(1);
    expect(throughPublicApplications.vulnerability.mean).toBe(0);
  });

  it('should store the year the loss is expected in, read over the worlds that price it', async () => {
    await setScenario({ entryPath: 'outside_perimeter' });
    await exposeCrownJewels();
    const harvestYear = new Date().getUTCFullYear();
    const readLossYear = async () => (await services.withOrigin(adminOrigin).crqIndicators.getScenarioRetentionWhatIf(scenario.riskScenarioId))?.lossYear;

    await setLifetime(null);
    const forever = await run();
    expect(forever.lossYear).not.toBeNull();
    expect(await readLossYear()).toEqual(forever.lossYear);
    const { p10, p50, p90 } = forever.lossYear!;
    expect(p10).toBeLessThanOrEqual(p50);
    expect(p50).toBeLessThanOrEqual(p90);
    // The survey's last timeframe is 30 years after 2025; later arrivals never come and price nothing.
    expect(p90).toBeLessThanOrEqual(2055);

    await setLifetime(2);
    const twoYears = await run();
    expect(await readLossYear()).toEqual(twoYears.lossYear);
    if (twoYears.lossYear !== null) {
      expect(twoYears.lossYear.p90).toBeLessThan(harvestYear + 2);
    }
  });

  it('should cost a harvest in the worlds where decryption comes while the data is still sensitive, and nothing elsewhere', async () => {
    await setScenario({ entryPath: 'outside_perimeter' });
    await exposeCrownJewels();

    await setLifetime(null);
    const forever = await run();
    await setLifetime(100);
    const century = await run();
    await setLifetime(1);
    const oneYear = await run();

    expect(forever.ale.mean).toBeGreaterThan(0);
    expect(century.ale.mean).toBe(forever.ale.mean);
    expect(oneYear.ale.mean).toBeLessThan(forever.ale.mean);
    expect(oneYear.lef.mean).toBe(forever.lef.mean);
  });

  it('should read no renders-unusable link as a block of the capture', async () => {
    const harvest = mitreTechniquesData.filter((technique) => ['T1040', 'T1557'].includes(technique.externalId)).map((technique) => technique.id);
    const read = (rendersUnusableBlocks: boolean) => crqIndicatorsRepository.findAttackRunControlInputs(
      repositoryContextOf(db, adminOrigin),
      harvest,
      tenantId,
      scenario.organizationId,
      { rendersUnusableBlocks },
    );
    const preventOf = (controls: Awaited<ReturnType<typeof read>>, capabilityExternalId: string) =>
      controls.find((control) => control.capabilityExternalId === capabilityExternalId)?.preventTechniqueExternalIds ?? [];

    const blocking = await read(true);
    expect(preventOf(blocking, 'DIT')).toContain('T1040');
    expect(preventOf(blocking, 'WIFI')).toContain('T1040');

    const harvesting = await read(false);
    expect(preventOf(harvesting, 'DIT')).not.toContain('T1040');
    expect(preventOf(harvesting, 'WIFI')).not.toContain('T1040');
    expect(preventOf(harvesting, 'DIT')).toContain('T1557');

    const linksOf = (controls: Awaited<ReturnType<typeof read>>, capabilityExternalId: string) =>
      controls.find((control) => control.capabilityExternalId === capabilityExternalId)?.rendersUnusable ?? [];
    expect(linksOf(harvesting, 'DIT')).toContainEqual({ techniqueExternalId: 'T1040', duration: 'classical' });
    expect(linksOf(harvesting, 'DIT-PQC')).toEqual(expect.arrayContaining([
      { techniqueExternalId: 'T1040', duration: 'beyond_quantum_horizon' },
      { techniqueExternalId: 'T1557', duration: 'beyond_quantum_horizon' },
    ]));
    expect(blocking.every((control) => control.rendersUnusable === undefined)).toBe(true);
  });

  it('should lower the likelihood as the post-quantum control widens its coverage or enforces the exchange', async () => {
    await declare('DIT', 'L2', 'L3');
    for (const framing of ['full_chain', 'access_assumed'] as const) {
      await setScenario({ framing });
      await declare('DIT-PQC', 'L0', 'L0');
      const absent = await run();
      await declare('DIT-PQC', 'L1', 'L1');
      const offeredOnFew = await run();
      await declare('DIT-PQC', 'L1', 'L3');
      const offeredOnAll = await run();
      await declare('DIT-PQC', 'L3', 'L3');
      const enforcedOnAll = await run();

      expect(offeredOnFew.vulnerability.mean).toBeLessThan(absent.vulnerability.mean);
      expect(offeredOnAll.vulnerability.mean).toBeLessThan(offeredOnFew.vulnerability.mean);
      expect(enforcedOnAll.vulnerability.mean).toBeLessThan(offeredOnAll.vulnerability.mean);
      expect(enforcedOnAll.ale.mean).toBeLessThan(absent.ale.mean);
    }
  });

  it('should lower the likelihood by classical encryption only where the data stops being sensitive before the arrival', async () => {
    await setScenario({ entryPath: 'outside_perimeter' });
    await exposeCrownJewels();
    await declare('DIT-PQC', 'L0', 'L0');
    await declare('DIT', 'L0', 'L0');
    await declare('WIFI', 'L0', 'L0');
    await setLifetime(1);
    const clear = await run();
    await declare('DIT', 'L3', 'L3');
    const encrypted = await run();

    expect(encrypted.vulnerability.mean).toBeLessThan(clear.vulnerability.mean);
    expect(encrypted.ale.mean).toBeCloseTo(clear.ale.mean, 2);
  });

  it('should count the post-quantum layer at most at the coverage of DIT, and nothing over an absent DIT', async () => {
    await setScenario({ framing: 'access_assumed' });
    await declare('DIT', 'L0', 'L0');
    await declare('DIT-PQC', 'L0', 'L0');
    const none = await run();
    await declare('DIT-PQC', 'L3', 'L3');
    const overAbsent = await run();
    expect(overAbsent.vulnerability).toEqual(none.vulnerability);
    expect(overAbsent.ale).toEqual(none.ale);

    await declare('DIT', 'L2', 'L1');
    const wider = await run();
    await declare('DIT-PQC', 'L3', 'L1');
    const atControl = await run();
    expect(wider.vulnerability).toEqual(atControl.vulnerability);
    expect(wider.ale).toEqual(atControl.ale);
    expect(atControl.vulnerability.mean).toBeLessThan(none.vulnerability.mean);
  });

  it('should read DIT and its post-quantum layer on one connection as one barrier, the stronger of the two', async () => {
    await setScenario({ framing: 'access_assumed' });
    // Sensitive for a year, so DIT counts in nearly every world, where it stands beside the layer.
    await setLifetime(1);
    await declare('DIT-PQC', 'L3', 'L3');
    await declare('DIT', 'L1', 'L3');
    const weakTls = await run();
    await declare('DIT', 'L2', 'L3');
    const strongerTls = await run();

    // Two independent barriers would let the stronger DIT lower the likelihood further.
    expect(strongerTls.vulnerability.mean).toBe(weakTls.vulnerability.mean);
  });
});

describe('the post-quantum control on another outcome', () => {
  it('should lower none of its figures, declared within DIT or above it', async () => {
    await truncateAllTables(db);
    const { origin, tenantId } = await createTenantWithAdmin(services);
    const ransomware = await seedAttackRunScenario(services, origin, tenantId, { attackOutcome: AttackOutcome_Ransomware });
    const run = async () => (await runAttackRun(services, origin, ransomware.riskScenarioId, tenantId, PRICE_RUN_PROFILE)).result;

    await declarePosture(origin, 'DIT', 'L2', 'L1');
    await declarePosture(origin, 'DIT-PQC', 'L0', 'L0');
    const without = await run();
    await declarePosture(origin, 'DIT-PQC', 'L3', 'L1');
    const within = await run();
    await declarePosture(origin, 'DIT-PQC', 'L3', 'L3');
    const above = await run();

    for (const declared of [within, above]) {
      expect(declared.ale).toEqual(without.ale);
      expect(declared.lef).toEqual(without.lef);
      expect(declared.vulnerability).toEqual(without.vulnerability);
      expect(declared.controlValues).toEqual(without.controlValues);
    }
  });
});

describe('the decrypt-later loss on every other outcome', () => {
  const others = ATTACK_OUTCOMES.filter((outcome) => outcome.id !== AttackOutcome_HarvestNowDecryptLater);

  it.each(others.map((outcome) => [outcome.name, outcome.id]))('should leave %s without a decrypt-later loss and deaf to the data lifetime', async (_name, outcomeId) => {
    await truncateAllTables(db);
    const { origin, tenantId } = await createTenantWithAdmin(services);
    const seeded = await seedAttackRunScenario(services, origin, tenantId, { attackOutcome: outcomeId });
    await db.update(threatAnalysisOutcomeProbabilities).set({ probability: 0.95, judged: true }).where(and(
      eq(threatAnalysisOutcomeProbabilities.tenantId, tenantId),
      eq(threatAnalysisOutcomeProbabilities.attackOutcomeId, seeded.attackOutcomeId),
    ));
    await recomputeAttackOutcomeMixtures(services, tenantId);
    const run = async () => (await runAttackRun(services, origin, seeded.riskScenarioId, tenantId, PRICE_RUN_PROFILE)).result;
    const setLifetime = (sensitivityLifetimeYears: number | null) =>
      db.update(primaryAssets).set({ sensitivityLifetimeYears }).where(eq(primaryAssets.id, seeded.primaryAssetId));

    await setLifetime(null);
    const forever = await run();
    await setLifetime(1);
    const oneYear = await run();

    expect(forever.decryptedWhileSensitiveShare).toBeNull();
    expect(forever.lossYear).toBeNull();
    expect(oneYear.magnitude).toEqual(forever.magnitude);
    expect(oneYear.ale).toEqual(forever.ale);
    expect(oneYear.vulnerability).toEqual(forever.vulnerability);
  });
});

const declarePosture = async (origin: EventOrigin, capabilityExternalId: string, strengthRung: StrengthRung, coverageBucket: CoverageBucket) => {
  const [capability] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, capabilityExternalId));
  await services.withOrigin(origin).controlCapabilities.upsertAssessment(capability.id, strengthRung, coverageBucket, null);
};
