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

  interface ScanRun {
    injectId?: string | null,
    simulationId?: string | null,
    platformTypes?: Array<string>,
  }

  const scan = (supportingAssetId: string, scenarioId: string, result: 'clean' | 'findings', hoursAgo: number, run: ScanRun = {}) => ({
    supportingAssetId,
    scenarioId,
    scenarioName: `Scenario ${scenarioId}`,
    simulationId: run.simulationId === undefined ? `simulation-${scenarioId}` : run.simulationId,
    injectId: run.injectId === undefined ? `inject-${uuidv7()}` : run.injectId,
    observationId: uuidv7(),
    platformTypes: run.platformTypes ?? ['VULNERABILITY_SCANNER'],
    result,
    evaluatedAt: new Date(Date.now() - hoursAgo * 3_600_000),
  });

  /** The post-quantum check's verdicts on the assets, as its sync writes them for the inject that raised them. */
  const checkRun = (supportingAssetIds: Array<string>, injectId: string, simulationId: string | null) => recordCheckRuns(connector(), {
    connectorId,
    verdicts: supportingAssetIds.map((supportingAssetId) => ({
      supportingAssetId,
      openaevAssetId: `oaev-${supportingAssetId}`,
      checkName: 'tls-pqc' as const,
      injectId,
      simulationId,
      verdict: 'failed' as const,
      checkedAt: new Date(Date.now() - 3_600_000),
    })),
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

  it('should count a scanner\'s scan and never the post-quantum check\'s expectation, on the same host in the same simulation', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [
        scan(portalId, 'scenario-both', 'clean', 2, { injectId: 'inject-nuclei', simulationId: 'simulation-both' }),
        scan(portalId, 'scenario-both', 'findings', 1, { injectId: 'inject-pqc', simulationId: 'simulation-both' }),
        scan(mailId, 'scenario-both', 'findings', 1, { injectId: 'inject-pqc', simulationId: 'simulation-both' }),
      ],
    });
    await checkRun([portalId, mailId], 'inject-pqc', 'simulation-both');

    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 1 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(portalId)).toMatchObject({ scenarioId: 'scenario-both', result: 'clean' });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(mailId)).toBeNull();
  });

  it('should never count the post-quantum check\'s expectation raised outside any simulation', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [scan(portalId, 'scenario-atomic', 'findings', 1, { injectId: 'inject-pqc-atomic', simulationId: null })],
    });
    await checkRun([portalId], 'inject-pqc-atomic', null);

    expect(await coverage()).toEqual({ known: 2, scanned: 0, recent: 0, recentClean: 0 });
  });

  it('should tell a scan that names no inject by the run that checked its asset', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [
        scan(portalId, 'scenario-pqc', 'findings', 1, { injectId: null }),
        scan(mailId, 'scenario-nuclei', 'clean', 1, { injectId: null }),
      ],
    });
    await checkRun([portalId], 'inject-pqc', 'simulation-scenario-pqc');

    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 1 });
  });

  it('should set apart a scan whose inject is a recorded check run, with no verdict of any check written', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [
        scan(portalId, 'scenario-both', 'findings', 1, { injectId: 'inject-pqc', simulationId: 'simulation-both' }),
        scan(mailId, 'scenario-both', 'clean', 1, { injectId: 'inject-nuclei', simulationId: 'simulation-both' }),
      ],
    });
    await connector().openaevConnector.recordCheckRuns({
      connectorId,
      runs: [{ supportingAssetId: portalId, injectId: 'inject-pqc', simulationId: 'simulation-both' }],
    });

    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 1 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(portalId)).toBeNull();
  });

  it('should set apart a scan that names no inject by a recorded run of its simulation on its asset, and no other asset\'s', async () => {
    await connector().openaevConnector.upsertScanMeasurements({
      connectorId,
      measurements: [
        scan(portalId, 'scenario-weak', 'findings', 1, { injectId: null }),
        scan(mailId, 'scenario-weak', 'findings', 1, { injectId: null }),
      ],
    });
    await connector().openaevConnector.recordCheckRuns({
      connectorId,
      runs: [{ supportingAssetId: portalId, injectId: null, simulationId: 'simulation-scenario-weak' }],
    });

    expect(await coverage()).toEqual({ known: 2, scanned: 1, recent: 1, recentClean: 0 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(mailId)).toMatchObject({ scenarioId: 'scenario-weak', result: 'findings' });
  });

  it('should never count a vulnerability expectation no scanner reported', async () => {
    await connector().openaevConnector.upsertScanMeasurements({ connectorId, measurements: [scan(portalId, 'scenario-netexec', 'clean', 1, { platformTypes: ['unknown'] })] });

    expect(await coverage()).toEqual({ known: 2, scanned: 0, recent: 0, recentClean: 0 });
    expect(await services.withOrigin(adminOrigin).openaevConnector.getLastScan(portalId)).toBeNull();
  });
});
