import { Capability_ManageSecurity } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin, grantCapability } from '../../helpers/factories';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';
import { signInAs } from '../../helpers/sign-in';

const services = createTestServices(db);

const loginAs = async (user: { userId: string }) => {
  const client = createTrpcTestClient(await getTestServer());
  await signInAs(client, user.userId);
  return client;
};

describe('Asset dependency rules require MANAGE_SECURITY (HTTP/tRPC)', () => {
  let adminClient: ReturnType<typeof createTrpcTestClient>;
  let memberClient: ReturnType<typeof createTrpcTestClient>;
  let managerClient: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let primaryAssetId: string;
  let supportingAssetId: string;
  let ruleId: string;

  const conditions = { categoryId: 'host', subcategoryId: null, namePattern: null, namePatternKind: null, tagId: null, source: null } as const;
  const ruleInput = (id: string) => ({ ...conditions, id, name: 'Hosts', primaryAssetId, roles: ['stores'], enabled: true });

  beforeEach(async () => {
    await truncateAllTables(db);
    const admin = await createTenantWithAdmin(services);
    tenantId = admin.tenantId;
    adminClient = await loginAs(admin);
    memberClient = await loginAs(await createTenantUser(services, db, admin.origin));
    const manager = await createTenantUser(services, db, admin.origin);
    await grantCapability(services, admin.origin, manager.userId, Capability_ManageSecurity);
    managerClient = await loginAs(manager);

    const scoped = services.withOrigin(admin.origin);
    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Org' }]);
    primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Customer billing', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    supportingAssetId = uuidv7();
    await scoped.supportingAssets.createSupportingAsset({
      id: supportingAssetId, name: 'Web Server', description: null, ownerId: null, exposure: 'unknown', categoryId: 'host',
    });
    ruleId = uuidv7();
    const created = await adminClient.mutation('assetDependencies.createDependencyRule', ruleInput(ruleId), { tenantId });
    expect(created.status).toBe(200);
  });

  it('should return FORBIDDEN to a member without the capability on each dependency rule procedure', async () => {
    const results = await Promise.all([
      memberClient.query('assetDependencies.listDependencyRules', undefined, { tenantId }),
      memberClient.query('assetDependencies.previewDependencyRule', { ...conditions, primaryAssetId }, { tenantId }),
      memberClient.mutation('assetDependencies.createDependencyRule', ruleInput(uuidv7()), { tenantId }),
      memberClient.mutation('assetDependencies.updateDependencyRule', { ...ruleInput(ruleId), name: 'Renamed' }, { tenantId }),
      memberClient.mutation('assetDependencies.deleteDependencyRules', [ruleId], { tenantId }),
    ]);

    for (const res of results) {
      expect(res.status).toBe(403);
      expect(res.json.error.data.code).toBe('FORBIDDEN');
    }
  });

  it('should leave the rule untouched after a member without the capability tried to rename then delete it', async () => {
    await memberClient.mutation('assetDependencies.updateDependencyRule', { ...ruleInput(ruleId), name: 'Renamed' }, { tenantId });
    await memberClient.mutation('assetDependencies.deleteDependencyRules', [ruleId], { tenantId });

    const list = await adminClient.query('assetDependencies.listDependencyRules', undefined, { tenantId });
    expect(list.json.result.data).toMatchObject([{ id: ruleId, name: 'Hosts' }]);
  });

  it.each([['admin'], ['manager']] as const)('should let the %s run each dependency rule procedure', async (who) => {
    const client = who === 'admin' ? adminClient : managerClient;
    const newId = uuidv7();

    const list = await client.query('assetDependencies.listDependencyRules', undefined, { tenantId });
    const preview = await client.query('assetDependencies.previewDependencyRule', { ...conditions, primaryAssetId }, { tenantId });
    const create = await client.mutation('assetDependencies.createDependencyRule', { ...ruleInput(newId), name: 'Second' }, { tenantId });
    const update = await client.mutation('assetDependencies.updateDependencyRule', { ...ruleInput(newId), name: 'Second renamed' }, { tenantId });
    const remove = await client.mutation('assetDependencies.deleteDependencyRules', [newId], { tenantId });

    for (const res of [list, preview, create, update, remove]) {
      expect(res.status).toBe(200);
    }
  });

  it('should keep the manual link procedures open to a member without the capability', async () => {
    const create = await memberClient.mutation('assetDependencies.createSupportToPrimaryLinks', [
      { id: uuidv7(), supportingAssetId, primaryAssetId, roles: ['stores'] },
    ], { tenantId });
    const read = await memberClient.query('assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId', { primaryAssetId }, { tenantId });

    expect(create.status).toBe(200);
    expect(read.status).toBe(200);
  });
});
