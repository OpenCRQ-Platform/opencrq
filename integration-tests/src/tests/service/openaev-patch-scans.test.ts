import type { EventOrigin } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { recordCheckRuns } from '../../helpers/check-runs';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('OpenAEV scans measuring patch management', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let portalId: string;
  let mailId: string;

  const connector = () => services.withOrigin(connectorOrigin);

  const scan = (supportingAssetId: string, scenarioId: string, result: 'clean' | 'findings', hoursAgo: number, platformTypes = ['VULNERABILITY_SCANNER']) => ({
    supportingAssetId,
    scenarioId,
    scenarioName: `Scenario ${scenarioId}`,
    simulationId: `simulation-${scenarioId}`,
    observationId: uuidv7(),
    platformTypes,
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
  });

  it('should count every scan a vulnerability scanner reported, whatever scenario ran it', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [scan(portalId, 'scenario-weekly', 'clean', 2), scan(mailId, 'scenario-adhoc', 'findings', 1)],
    });

    expect(await coverage()).toEqual({ known: 2, scanned: 2, recent: 2, recentClean: 1 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(mailId)).toMatchObject({ scenarioId: 'scenario-adhoc', result: 'findings' });
  });

  it('should never count the vulnerability expectation of a check, raised in a run that checked the asset', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [scan(portalId, 'scenario-nuclei', 'clean', 2), scan(portalId, 'scenario-pqc', 'findings', 1), scan(mailId, 'scenario-pqc', 'findings', 1)],
    });
    await recordCheckRuns(connector(), {
      connectorId,
      verdicts: [portalId, mailId].map((supportingAssetId) => ({
        supportingAssetId,
        openaevAssetId: `oaev-${supportingAssetId}`,
        checkName: 'tls-pqc' as const,
        injectId: 'inject-pqc',
        simulationId: 'simulation-scenario-pqc',
        verdict: 'failed' as const,
        checkedAt: new Date(Date.now() - 3_600_000),
      })),
    });

    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 1 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(portalId)).toMatchObject({ scenarioId: 'scenario-nuclei', result: 'clean' });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(mailId)).toBeNull();
  });

  it('should never count a vulnerability expectation no scanner reported', async () => {
    await connector().openaevConnector.upsertScanMeasurements({ connectorId, measurements: [scan(portalId, 'scenario-netexec', 'clean', 1, ['unknown'])] });

    expect(await coverage()).toEqual({ known: 2, scanned: 0, recent: 0, recentClean: 0 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(portalId)).toBeNull();
  });
});
