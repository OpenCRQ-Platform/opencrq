import type { EventOrigin } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';
import { signInAsFirstAdmin } from '../../helpers/sign-in';

const ADMIN_EMAIL = 'admin@test.com';

describe('Risk scenario dependency graph (HTTP/tRPC)', () => {
  let client: ReturnType<typeof createTrpcTestClient>;
  const services = createTestServices(db);

  let tenantId: string;
  let origin: EventOrigin;
  let riskScenarioId: string;
  let primaryAssetId: string;
  let storeId: string;
  let clusterId: string;
  let organizationId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const server = await getTestServer();
    client = createTrpcTestClient(server);

    const adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: ADMIN_EMAIL });

    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId })
      .tenants.createTenant({ id: tenantId, name: 'Graph Tenant' }, adminId);
    origin = { type: 'client', userId: adminId, tenantId };
    const scoped = services.withOrigin(origin);

    organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Graph Org' }]);
    primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Customer billing', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    storeId = uuidv7();
    clusterId = uuidv7();
    for (const [id, name] of [[storeId, 'db-fact-prod'], [clusterId, 'esx-cluster-02']]) {
      await scoped.supportingAssets.createSupportingAsset({
        id, name, description: null, ownerId: null, exposure: 'unknown', categoryId: 'host',
      });
    }
    await scoped.assetDependencies.createSupportToPrimaryLinks([{
      id: uuidv7(), supportingAssetId: storeId, primaryAssetId, roles: ['stores', 'processes'],
    }]);
    await scoped.assetDependencies.createSupportToSupportLinks([{
      id: uuidv7(), providerAssetId: clusterId, dependentAssetId: storeId,
    }]);

    const attackOutcomes = await scoped.attackOutcomes.getAttackOutcomes();
    riskScenarioId = uuidv7();
    await scoped.riskScenarios.createRiskScenario({
      id: riskScenarioId,
      organizationId,
      name: 'Billing outage',
      description: null,
      attackOutcomeId: attackOutcomes[0].id,
      primaryAssetIds: [primaryAssetId],
    });
  });

  it('should carry the roles of each link to a primary asset through the output schema', async () => {
    const res = await client.query('riskScenarios.getDependencyGraph', { riskScenarioId, depth: 3 }, { tenantId });

    expect(res.status).toBe(200);
    expect(res.json.result.data.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ dependentId: primaryAssetId, providerId: storeId, roles: ['stores', 'processes'] }),
      expect.objectContaining({ dependentId: storeId, providerId: clusterId, roles: null }),
    ]));
  });

  it('should carry the primary assets the targeted one depends on, and none depending on it', async () => {
    const scoped = services.withOrigin(origin);
    const ledgerId = uuidv7();
    const reportingId = uuidv7();
    for (const [id, name] of [[ledgerId, 'General ledger'], [reportingId, 'Reporting']]) {
      await scoped.primaryAssets.createPrimaryAsset({ id, organizationId, name, description: null, ownerId: null, businessValueCategoryIds: [] });
    }
    const linkId = uuidv7();
    await scoped.assetDependencies.createPrimaryToPrimaryLinks([
      { id: linkId, dependentAssetId: primaryAssetId, providerAssetId: ledgerId, strength: 'critical' },
      { id: uuidv7(), dependentAssetId: reportingId, providerAssetId: primaryAssetId, strength: 'minor' },
    ]);

    const res = await client.query('riskScenarios.getDependencyGraph', { riskScenarioId, depth: 3 }, { tenantId });

    expect(res.status).toBe(200);
    expect(res.json.result.data.primaryLinkGraph).toEqual({
      primaryAssets: [{ id: ledgerId, name: 'General ledger' }],
      links: [{ id: linkId, dependentId: primaryAssetId, providerId: ledgerId, strength: 'critical' }],
      truncated: [],
    });
  });

  it('should list and draw the supporting assets of a primary asset the targeted one depends on', async () => {
    const scoped = services.withOrigin(origin);
    const ledgerId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({ id: ledgerId, organizationId, name: 'General ledger', description: null, ownerId: null, businessValueCategoryIds: [] });
    const cloudId = uuidv7();
    await scoped.supportingAssets.createSupportingAsset({ id: cloudId, name: 'cloud-hosting', description: null, ownerId: null, exposure: 'unknown', categoryId: 'host' });
    await scoped.assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId: cloudId, primaryAssetId: ledgerId, roles: ['processes'] }]);
    await scoped.assetDependencies.createPrimaryToPrimaryLinks([{ id: uuidv7(), dependentAssetId: primaryAssetId, providerAssetId: ledgerId, strength: 'critical' }]);

    const list = await client.query('riskScenarios.listDerivedSupportingAssets', { riskScenarioId, page: 1, limit: 50 }, { tenantId });
    const graph = await client.query('riskScenarios.getDependencyGraph', { riskScenarioId, depth: 3 }, { tenantId });

    expect(list.status).toBe(200);
    const page = list.json.result.data;
    expect([page.directCount, page.transitiveCount, page.total]).toEqual([1, 2, 3]);
    expect(page.items.find((row: { supportingAssetId: string }) => row.supportingAssetId === cloudId))
      .toEqual(expect.objectContaining({
        throughDependency: true,
        via: [{ id: ledgerId, name: 'General ledger', derivedName: null }],
        impact: 0,
        contributions: [],
        dependencyReach: { primaryAssetId: ledgerId, primaryAssetName: 'General ledger', weakestLink: 'critical' },
      }));
    expect(graph.json.result.data.assets.find((asset: { id: string }) => asset.id === cloudId))
      .toEqual(expect.objectContaining({ impact: null, contributions: [] }));
  });

  it('should order the assets reached through a dependency by the strength of their chain, both ways with the impact order', async () => {
    const scoped = services.withOrigin(origin);
    const strongId = uuidv7();
    const weakId = uuidv7();
    const strongAssetId = uuidv7();
    const weakAssetId = uuidv7();
    for (const [id, name] of [[strongId, 'Ledger'], [weakId, 'Reporting']]) {
      await scoped.primaryAssets.createPrimaryAsset({ id, organizationId, name, description: null, ownerId: null, businessValueCategoryIds: [] });
    }
    for (const [id, name] of [[strongAssetId, 'ledger-db'], [weakAssetId, 'reporting-db']]) {
      await scoped.supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'unknown', categoryId: 'host' });
    }
    await scoped.assetDependencies.createSupportToPrimaryLinks([
      { id: uuidv7(), supportingAssetId: strongAssetId, primaryAssetId: strongId, roles: ['processes'] },
      { id: uuidv7(), supportingAssetId: weakAssetId, primaryAssetId: weakId, roles: ['processes'] },
    ]);
    await scoped.assetDependencies.createPrimaryToPrimaryLinks([
      { id: uuidv7(), dependentAssetId: primaryAssetId, providerAssetId: strongId, strength: 'critical' },
      { id: uuidv7(), dependentAssetId: primaryAssetId, providerAssetId: weakId, strength: 'minor' },
    ]);

    const throughDependency = async (sortDesc: boolean) => {
      const res = await client.query('riskScenarios.listDerivedSupportingAssets', { riskScenarioId, page: 1, limit: 50, sortBy: 'impact', sortDesc }, { tenantId });
      return res.json.result.data.items
        .filter((row: { throughDependency: boolean }) => row.throughDependency)
        .map((row: { supportingAssetId: string }) => row.supportingAssetId);
    };

    expect(await throughDependency(true)).toEqual([strongAssetId, weakAssetId]);
    expect(await throughDependency(false)).toEqual([weakAssetId, strongAssetId]);
  });
});
