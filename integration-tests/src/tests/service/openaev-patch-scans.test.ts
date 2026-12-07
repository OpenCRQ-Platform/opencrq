import type { EventOrigin } from '@app/module';
import { controlCapabilities, openaevControlPoints } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const scenario = (openaevScenarioId: string, injectorTypes: Array<string>) => ({
  openaevScenarioId,
  name: `Scenario ${openaevScenarioId}`,
  tags: [],
  injectorTypes,
  recurrence: null,
  recurrenceStart: null,
  recurrenceEnd: null,
  lastSimulationId: null,
  lastRunAt: null,
});

describe('OpenAEV scans measuring patch management', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let portalId: string;
  let mailId: string;

  const connector = () => services.withOrigin(connectorOrigin);

  const scan = (supportingAssetId: string, scenarioId: string, result: 'clean' | 'findings', hoursAgo: number) => ({
    supportingAssetId,
    scenarioId,
    scenarioName: `Scenario ${scenarioId}`,
    simulationId: `simulation-${scenarioId}`,
    observationId: uuidv7(),
    platformTypes: ['VULNERABILITY_SCANNER'],
    result,
    evaluatedAt: new Date(Date.now() - hoursAgo * 3_600_000),
  });

  const coverage = () => services.withOrigin(adminOrigin).openaevConnector.getScanCoverage(new Date(Date.now() - 24 * 3_600_000));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    portalId = uuidv7();
    mailId = uuidv7();
    for (const [id, name] of [[portalId, 'portal'], [mailId, 'mail']]) {
      await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host' });
    }
    await connector().openaevConnector.upsertAssets({
      connectorId,
      assets: ['oaev-portal', 'oaev-mail'].map((sourceAssetId) => ({ sourceAssetId, openaevTenantId: 'oaev-tenant', needsDescriptionFetch: false, isEndpoint: true })),
    });
    await connector().controlPoints.recordControlPoints({
      connectorId,
      openaevTenantId: 'oaev-tenant',
      controlPoints: [scenario('scenario-nuclei', ['openaev_nuclei']), scenario('scenario-pqc', ['openaev_tls_pqc'])],
      goneScenarioIds: [],
    });
  });

  it('should give a new tenant a default rule attaching the scenarios running the Nuclei scanner to patch management', async () => {
    const [{ id: patchId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'PATCH'));
    const points = await services.withOrigin(adminOrigin).controlPoints.getControlPointsOfCapability(patchId);

    expect(points.map((point) => ({ openaevScenarioId: point.openaevScenarioId, origin: point.origin, rule: point.rule?.name })))
      .toEqual([{ openaevScenarioId: 'scenario-nuclei', origin: 'rule', rule: 'Scenarios running the Nuclei scanner' }]);
  });

  it('should count the scans of a scenario attached to patch management only, never a post-quantum check', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [scan(portalId, 'scenario-nuclei', 'clean', 2), scan(portalId, 'scenario-pqc', 'findings', 1), scan(mailId, 'scenario-pqc', 'findings', 1)],
    });

    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 1 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(portalId)).toMatchObject({ scenarioId: 'scenario-nuclei', result: 'clean' });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(mailId)).toBeNull();
  });

  it('should stop counting the scans of a scenario once a person detaches it from patch management', async () => {
    await connector().openaevConnector.upsertScanMeasurements({ connectorId, measurements: [scan(portalId, 'scenario-nuclei', 'findings', 2)] });
    const [{ id: patchId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'PATCH'));
    const [{ id: controlPointId }] = await db.select({ id: openaevControlPoints.id }).from(openaevControlPoints).where(eq(openaevControlPoints.openaevScenarioId, 'scenario-nuclei'));
    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 0 });

    await services.withOrigin(adminOrigin).controlPoints.detachControlPoint({ controlPointId, capabilityId: patchId });

    expect(await coverage()).toEqual({ known: 2, scanned: 0, recent: 0, recentClean: 0 });
  });
});
