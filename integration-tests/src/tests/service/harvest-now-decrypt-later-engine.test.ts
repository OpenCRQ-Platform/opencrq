import type { EventOrigin } from '@app/module';
import {
  AttackOutcome_HarvestNowDecryptLater,
  crqIndicatorsRepository,
  mitreTechniquesData,
  primaryAssets,
  riskScenarios,
  supportingAssets,
  supportToPrimaryLinks,
  threatAnalyses,
  threatAnalysisOutcomeProbabilities,
} from '@app/module';
import { eq, like } from 'drizzle-orm';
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
 * Harvest now, decrypt later on a real tenant: the four crown jewels transmit the customer records,
 * and both admitted actors carry the outcome's harvest techniques.
 */
describe('the harvest now, decrypt later outcome on a real tenant', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let scenario: AttackRunScenario;

  const run = async () => (await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId)).result;

  const setScenario = (values: Partial<typeof riskScenarios.$inferInsert>) =>
    db.update(riskScenarios).set(values).where(eq(riskScenarios.id, scenario.riskScenarioId));

  const setLifetime = (sensitivityLifetimeYears: number | null) =>
    db.update(primaryAssets).set({ sensitivityLifetimeYears }).where(eq(primaryAssets.id, scenario.primaryAssetId));

  const exposeCrownJewels = () =>
    db.update(supportingAssets).set({ exposure: 'internet_facing' }).where(like(supportingAssets.name, 'Crown jewel %'));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    scenario = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_HarvestNowDecryptLater });
    await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    // The outcome counter scores no harvest yet, so the actors are admitted by a judged probability.
    const analyses = await db.select({ id: threatAnalyses.id }).from(threatAnalyses).where(eq(threatAnalyses.tenantId, tenantId));
    await db.insert(threatAnalysisOutcomeProbabilities).values(analyses.map(({ id }) => ({
      analysisId: id,
      attackOutcomeId: scenario.attackOutcomeId,
      tenantId,
      probability: 0.95,
      judged: true,
    })));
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

  it('should harvest only the assets that transmit or store the scenario data', async () => {
    await db.update(supportToPrimaryLinks).set({ roles: ['unknown'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    expect((await run()).vulnerability.mean).toBe(0);

    await db.update(supportToPrimaryLinks).set({ roles: ['processes'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    const processing = await run();
    expect(processing.vulnerability.mean).toBe(0);
    expect(processing.actors.every((actor) => actor.unplayableObstacleKeys.includes('harvest'))).toBe(true);

    await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    expect((await run()).vulnerability.mean).toBeGreaterThan(0);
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

  it('should record the traffic to a supplier endpoint receiving the data outside the perimeter', async () => {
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
    const supplierId = uuidv7();
    await scoped.suppliers.createSupplier({ id: supplierId, name: 'Payroll Cloud', description: null, openctiOrganizationStixId: null });
    await scoped.suppliers.setSupplierEndpoints(supplierId, [endpointId]);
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

  it('should cost a harvest in full in the worlds where decryption comes while the data is still sensitive, and nothing elsewhere', async () => {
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
    expect(preventOf(blocking, 'TLS')).toContain('T1040');
    expect(preventOf(blocking, 'WIFI')).toContain('T1040');

    const harvesting = await read(false);
    expect(preventOf(harvesting, 'TLS')).not.toContain('T1040');
    expect(preventOf(harvesting, 'WIFI')).not.toContain('T1040');
    expect(preventOf(harvesting, 'TLS')).toContain('T1557');
  });
});
