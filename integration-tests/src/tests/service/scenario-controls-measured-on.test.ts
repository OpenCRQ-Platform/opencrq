import type { AttackObservationMirror, EventOrigin } from '@app/module';
import {
  AttackOutcome_Ransomware,
  BusinessValueCategory_PersonalData,
  controlCapabilityEdges,
  deriveSeedId,
  supportingAssetSources,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const OAEV_TENANT = 'oaev-tenant';

/** What a declared control's figure is counted over on a scenario: its scope's estate, and the assets an OpenAEV attack has a result on. */
describe('the assets a scenario\'s controls are measured on', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let tenantId: string;
  let connectorId: string;
  let scenarioId: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internal', categoryId: 'host' });
    return id;
  };

  const reportedAs = async (supportingAssetId: string, sourceAssetId: string) => {
    await db.insert(supportingAssetSources).values({ id: uuidv7(), supportingAssetId, tenantId, connectorId, sourceAssetId, reportedCategoryId: 'host' });
  };

  const observation = (sourceAssetId: string, attackPatternExternalId: string): AttackObservationMirror => ({
    observationId: uuidv7(),
    sourceAssetId,
    scenarioId: 'scenario-1',
    attackPatternExternalId,
    expectationType: 'PREVENTION',
    simulationStartDate: new Date('2026-11-01T00:00:00.000Z'),
    simulationStatus: 'FINISHED',
  });

  const observe = (observations: Array<AttackObservationMirror>) => services.withOrigin(connectorOrigin).openaevConnector
    .upsertAttackObservations({ connectorId, openaevTenantId: OAEV_TENANT, observations, reportedAt: new Date() });

  const controlsOn = async (techniqueExternalId: string): Promise<Array<string>> =>
    (await db.select({ capabilityId: controlCapabilityEdges.capabilityId }).from(controlCapabilityEdges)
      .where(eq(controlCapabilityEdges.techniqueExternalId, techniqueExternalId)))
      .map((row) => row.capabilityId);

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
    const organizationId = uuidv7();
    await scoped().organizations.createOrganizations([{ id: organizationId, name: 'Acme Industries' }]);
    const primaryAssetId = uuidv7();
    await scoped().primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Customer records', description: null, ownerId: null,
      businessValueCategoryIds: [deriveSeedId(tenantId, BusinessValueCategory_PersonalData)],
    });
    scenarioId = uuidv7();
    await scoped().riskScenarios.createRiskScenario({
      id: scenarioId, organizationId, name: 'Ransomware on customer records', description: null,
      attackOutcomeId: deriveSeedId(tenantId, AttackOutcome_Ransomware), primaryAssetIds: [primaryAssetId],
    });
  });

  it('should count the scope\'s estate, and per control the assets with a result on one of its techniques or their sub-techniques', async () => {
    const laptop = await createAsset('laptop');
    const server = await createAsset('server');
    await createAsset('printer');
    await reportedAs(laptop, 'oaev-laptop');
    await reportedAs(server, 'oaev-server');
    await observe([
      observation('oaev-laptop', 'T1059.001'),
      observation('oaev-laptop', 'T1059'),
      observation('oaev-server', 'T1059'),
      observation('oaev-unknown', 'T1059'),
    ]);

    const measuredOn = await scoped().crqIndicators.getScenarioControlsMeasuredOn(scenarioId);

    expect(measuredOn?.estateAssets).toBe(3);
    const onT1059 = await controlsOn('T1059');
    expect(onT1059.length).toBeGreaterThan(0);
    const tested = new Map(measuredOn!.tested.map((row) => [row.capabilityId, row.tested]));
    for (const capabilityId of onT1059) {
      expect(tested.get(capabilityId)).toBe(2);
    }
  });

  it('should leave out a control no OpenAEV result reaches', async () => {
    await createAsset('laptop');

    expect(await scoped().crqIndicators.getScenarioControlsMeasuredOn(scenarioId)).toEqual({ estateAssets: 1, tested: [] });
  });

  it('should read nothing of a scenario the caller cannot read', async () => {
    expect(await scoped().crqIndicators.getScenarioControlsMeasuredOn(uuidv7())).toBeNull();
  });
});
