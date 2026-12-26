import type { EventOrigin, PushedAssetInput } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/** A host an OpenAEV connector reports and XTM One pushes: whose operating system version the asset reads. */
describe('XTM One asset push: operating system version', () => {
  let adminOrigin: EventOrigin;
  let openaevOrigin: EventOrigin;
  let openaevConnectorId: string;
  let assetId: string;
  let scenarioId: string;

  const reportFromOpenaev = async (os: { operatingSystem?: string, osVersion?: string } = {}) => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([{
      sourceAssetId: 'oaev-1',
      categoryId: 'host',
      connectorId: openaevConnectorId,
      source: 'openaev',
      name: 'srv-01',
      lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'srv-01.corp.example', macAddresses: ['02:00:00:00:00:01'], ...os },
    }]);
    return ids.get('oaev-1')!;
  };

  const push = async (properties: PushedAssetInput['properties'] = {}) => {
    const { items: [item] } = await services.withOrigin(openaevOrigin).supportingAssets.upsertPushedAssets([{
      sourceAssetId: 'xtm-1',
      categoryId: 'host',
      name: 'srv-01',
      properties: { hostname: 'srv-01.corp.example', macAddresses: ['02:00:00:00:00:01'], ...properties },
    }]);
    expect(item.supportingAssetId).toBe(assetId);
  };

  const readOs = async () => {
    const asset = await services.withOrigin(adminOrigin).supportingAssets.getSupportingAsset(assetId);
    return asset!.properties;
  };

  // Read off the counts: `assets` leaves out an asset that is current.
  const healthState = async () => {
    const health = await services.withOrigin(adminOrigin).riskScenarios.getEvidenceHealth(scenarioId, 30, 100);
    expect(health!.total).toBe(1);
    return Object.entries(health!.counts).find(([, count]) => count === 1)?.[0];
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const scoped = services.withOrigin(adminOrigin);
    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    openaevConnectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    openaevOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    assetId = await reportFromOpenaev();

    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Test Organization' }]);
    const primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Card Transaction Data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    await scoped.assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId: assetId, primaryAssetId, roles: ['stores'] }]);
    const attackOutcomeId = (await scoped.attackOutcomes.getAttackOutcomes())[0].id;
    scenarioId = uuidv7();
    await scoped.riskScenarios.createRiskScenario({
      id: scenarioId, organizationId, name: 'Evidence Scenario', description: null, attackOutcomeId, primaryAssetIds: [primaryAssetId],
    });
  });

  it('should fill the version no connector reports, and end version_unknown', async () => {
    expect(await healthState()).toBe('version_unknown');

    await push({ operatingSystem: 'Windows 11', osVersion: '10.0.26200' });

    expect(await readOs()).toMatchObject({ operatingSystem: 'Windows 11', osVersion: '10.0.26200' });
    expect(await healthState()).toBe('current');
  });

  it('should follow the version of the next push', async () => {
    await push({ osVersion: '10.0.26100' });
    await push({ osVersion: '10.0.26200' });

    expect(await readOs()).toMatchObject({ osVersion: '10.0.26200' });
  });

  it('should clear the version a push no longer carries', async () => {
    await push({ operatingSystem: 'Windows 11', osVersion: '10.0.26200' });
    await push();

    expect(await readOs()).toMatchObject({ operatingSystem: null, osVersion: null });
    expect(await healthState()).toBe('version_unknown');
  });

  it.each(['Unknown', 'N/A', '-'])('should still read version_unknown when the push carries %j', async (placeholder) => {
    await push({ operatingSystem: placeholder, osVersion: placeholder });

    expect(await readOs()).toMatchObject({ operatingSystem: null, osVersion: null });
    expect(await healthState()).toBe('version_unknown');
  });

  it('should read a placeholder a connector reports as absent, and take the pushed version', async () => {
    await reportFromOpenaev({ operatingSystem: 'unknown', osVersion: 'N/A' });
    expect(await healthState()).toBe('version_unknown');

    await push({ operatingSystem: 'Ubuntu', osVersion: '24.04' });

    expect(await readOs()).toMatchObject({ operatingSystem: 'Ubuntu', osVersion: '24.04' });
  });

  it('should keep the version OpenAEV reports over the pushed one', async () => {
    await push({ operatingSystem: 'Ubuntu', osVersion: '22.04' });
    await reportFromOpenaev({ operatingSystem: 'Ubuntu', osVersion: '24.04' });
    await push({ operatingSystem: 'Ubuntu', osVersion: '22.04' });

    expect(await readOs()).toMatchObject({ osVersion: '24.04' });
  });

  it('should keep the version a person typed over the pushed one', async () => {
    await services.withOrigin(adminOrigin).supportingAssets.updateSupportingAsset(assetId, { properties: { family: 'machine', osVersion: '12' } });
    await push({ osVersion: '22.04' });

    expect(await readOs()).toMatchObject({ osVersion: '12' });
  });
});
