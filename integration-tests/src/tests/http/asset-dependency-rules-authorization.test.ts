import { Capability_ManageSecurity } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin, grantCapability } from '../../helpers/factories';
import { callWithoutInput, proceduresOf } from '../../helpers/router-procedures';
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
  describe('every procedure', () => {
    const procedures = proceduresOf('assetDependencies');
    const ruleProcedures = procedures.filter(({ path }) => path.includes('DependencyRule'));
    const otherProcedures = procedures.filter(({ path }) => !path.includes('DependencyRule'));
    let adminClient: ReturnType<typeof createTrpcTestClient>;
    let memberClient: ReturnType<typeof createTrpcTestClient>;
    let tenantId: string;

    // Called without input, a mutation fails validation and a query only reads: nothing writes, so one setup serves the whole enumeration.
    beforeAll(async () => {
      await truncateAllTables(db);
      const admin = await createTenantWithAdmin(services);
      tenantId = admin.tenantId;
      adminClient = await loginAs(admin);
      memberClient = await loginAs(await createTenantUser(services, db, admin.origin));
    });

    it('should expose rule procedures and others, so the enumerations below test something', () => {
      expect(ruleProcedures.length).toBeGreaterThan(0);
      expect(otherProcedures.length).toBeGreaterThan(0);
    });

    it.each(ruleProcedures)('should return FORBIDDEN for $path to a member without the capability, before any input validation', async (procedure) => {
      const res = await callWithoutInput(memberClient, procedure, tenantId);

      expect(res.status).toBe(403);
      expect(res.json.error.data.code).toBe('FORBIDDEN');
    });

    it.each(ruleProcedures)('should not refuse $path as FORBIDDEN to the tenant admin', async (procedure) => {
      const res = await callWithoutInput(adminClient, procedure, tenantId);

      expect(res.json.error?.data.code).not.toBe('FORBIDDEN');
    });

    it.each(otherProcedures)('should not refuse $path as FORBIDDEN to a member without the capability', async (procedure) => {
      const res = await callWithoutInput(memberClient, procedure, tenantId);

      expect(res.json.error?.data.code).not.toBe('FORBIDDEN');
    });
  });

  describe('behaviours', () => {
    let adminClient: ReturnType<typeof createTrpcTestClient>;
    let memberClient: ReturnType<typeof createTrpcTestClient>;
    let managerClient: ReturnType<typeof createTrpcTestClient>;
    let tenantId: string;
    let primaryAssetId: string;
    let ruleId: string;
    let admin: Awaited<ReturnType<typeof createTenantWithAdmin>>;

    const conditions = { categoryId: 'host', subcategoryId: null, namePattern: null, namePatternKind: null, tagId: null, source: null } as const;
    const ruleInput = (id: string) => ({ ...conditions, id, name: 'Hosts', primaryAssetId, roles: ['stores'], enabled: true });

    beforeEach(async () => {
      await truncateAllTables(db);
      admin = await createTenantWithAdmin(services);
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
      ruleId = uuidv7();
      const created = await adminClient.mutation('assetDependencies.createDependencyRule', ruleInput(ruleId), { tenantId });
      expect(created.status).toBe(200);
    });

    it('should leave the rule untouched after a member without the capability tried to rename then delete it', async () => {
      await memberClient.mutation('assetDependencies.updateDependencyRule', { ...ruleInput(ruleId), name: 'Renamed' }, { tenantId });
      await memberClient.mutation('assetDependencies.deleteDependencyRules', [ruleId], { tenantId });

      const list = await adminClient.query('assetDependencies.listDependencyRules', undefined, { tenantId });
      expect(list.json.result.data).toMatchObject([{ id: ruleId, name: 'Hosts' }]);
    });

    it('should let a non-admin member holding MANAGE_SECURITY run each dependency rule procedure', async () => {
      const newId = uuidv7();

      const list = await managerClient.query('assetDependencies.listDependencyRules', undefined, { tenantId });
      const preview = await managerClient.query('assetDependencies.previewDependencyRule', { ...conditions, primaryAssetId }, { tenantId });
      const create = await managerClient.mutation('assetDependencies.createDependencyRule', { ...ruleInput(newId), name: 'Second' }, { tenantId });
      const update = await managerClient.mutation('assetDependencies.updateDependencyRule', { ...ruleInput(newId), name: 'Second renamed' }, { tenantId });
      const remove = await managerClient.mutation('assetDependencies.deleteDependencyRules', [newId], { tenantId });

      for (const res of [list, preview, create, update, remove]) {
        expect(res.status).toBe(200);
      }
    });

    it('should let a member without the capability create and read a manual link', async () => {
      const supportingAssetId = uuidv7();
      await services.withOrigin(admin.origin).supportingAssets.createSupportingAsset({
        id: supportingAssetId, name: 'Web Server', description: null, ownerId: null, exposure: 'unknown', categoryId: 'host',
      });

      const create = await memberClient.mutation('assetDependencies.createSupportToPrimaryLinks', [
        { id: uuidv7(), supportingAssetId, primaryAssetId, roles: ['stores'] },
      ], { tenantId });
      const read = await memberClient.query('assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId', { primaryAssetId }, { tenantId });

      expect(create.status).toBe(200);
      expect(read.status).toBe(200);
      expect(read.json.result.data).toMatchObject([{ supportingAssetId }]);
    });
  });
});
