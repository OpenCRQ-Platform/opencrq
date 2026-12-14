import type { EventOrigin } from '@app/module';
import { controlCapabilities } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { callWithoutInput, proceduresOf } from '../../helpers/router-procedures';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';
import { signInAs } from '../../helpers/sign-in';
import { ruleInput } from '../../helpers/mapping-rules';

const services = createTestServices(db);

const loginAs = async (user: { userId: string }) => {
  const client = createTrpcTestClient(await getTestServer());
  await signInAs(client, user.userId);
  return client;
};

interface RuleRow {
  id: string,
  name: string,
  enabled: boolean,
  mode: string,
  controls: Array<{ capabilityId: string, type: string, misconfigurationKind: string | null }>,
}

describe('Measurement rules router: every member reads, MANAGE_SECURITY edits (HTTP/tRPC)', () => {
  describe('every procedure', () => {
    const mutations = proceduresOf('measurementRules').filter(({ type }) => type === 'mutation');
    const queries = proceduresOf('measurementRules').filter(({ type }) => type === 'query');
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

    it('should expose mutations and queries, so the enumerations below test something', () => {
      expect(mutations.length).toBeGreaterThan(0);
      expect(queries.length).toBeGreaterThan(0);
    });

    it.each(mutations)('should return FORBIDDEN for $path to a member without the capability, before any input validation', async (procedure) => {
      const res = await callWithoutInput(memberClient, procedure, tenantId);

      expect(res.status).toBe(403);
      expect(res.json.error.data.code).toBe('FORBIDDEN');
    });

    it.each(mutations)('should not refuse $path as FORBIDDEN to the tenant admin', async (procedure) => {
      const res = await callWithoutInput(adminClient, procedure, tenantId);

      expect(res.json.error?.data.code).not.toBe('FORBIDDEN');
    });

    it.each(queries)('should not refuse $path as FORBIDDEN to a member without the capability', async (procedure) => {
      const res = await callWithoutInput(memberClient, procedure, tenantId);

      expect(res.json.error?.data.code).not.toBe('FORBIDDEN');
    });
  });

  describe('behaviours', () => {
    let adminClient: ReturnType<typeof createTrpcTestClient>;
    let memberClient: ReturnType<typeof createTrpcTestClient>;
    let tenantId: string;

    const listAs = async (client: ReturnType<typeof createTrpcTestClient>): Promise<Array<RuleRow>> => {
      const res = await client.query('measurementRules.listMeasurementRules', undefined, { tenantId });
      expect(res.status).toBe(200);
      return res.json.result.data;
    };

    let adminOrigin: EventOrigin;

    const ownRule = async (): Promise<string> => {
      const [{ id: capabilityId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'OSH'));
      return (await services.withOrigin(adminOrigin).controlPoints.createMappingRule(ruleInput('SMB', capabilityId, { kind: 'misconfiguration', code: { match: 'exact', value: 'smb-001' } }))).id;
    };

    beforeEach(async () => {
      await truncateAllTables(db);
      const admin = await createTenantWithAdmin(services);
      tenantId = admin.tenantId;
      adminOrigin = admin.origin;
      adminClient = await loginAs(admin);
      memberClient = await loginAs(await createTenantUser(services, db, admin.origin));
    });

    it('should offer a member the sources and sub-sources the observations name, and an outside source registered that sent nothing yet', async () => {
      const supportingAssetId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
        id: supportingAssetId, name: 'Host', description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
      });
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
        { source: 'scanner', externalId: 'push-1', asset: { supportingAssetId }, weakness: 'SMB v1 enabled', status: 'open', observedAt: new Date() },
      ]);
      await services.withOrigin(adminOrigin).findingSources.registerOutsideSource({ sourceType: 'acme', closesItself: true });

      const res = await memberClient.query('measurementRules.getMappingRuleSources', undefined, { tenantId });

      expect(res.status).toBe(200);
      expect(res.json.result.data).toMatchObject({ reported: [{ source: 'xtm_one', subSource: 'scanner' }], registered: expect.arrayContaining(['acme']) });
    });

    it('should let a member without the capability read the rules and leave them as they are when he disables one', async () => {
      const id = await ownRule();

      const refused = await memberClient.mutation('measurementRules.setMeasurementRuleEnabled', { id, enabled: false }, { tenantId });

      expect(refused.status).toBe(403);
      expect((await listAs(memberClient)).find((rule) => rule.id === id)?.enabled).toBe(true);
    });

    it('should let the tenant admin disable a rule, and answer NOT_FOUND for a rule that does not exist', async () => {
      const id = await ownRule();

      const res = await adminClient.mutation('measurementRules.setMeasurementRuleEnabled', { id, enabled: false }, { tenantId });
      expect(res.status).toBe(200);
      expect((await listAs(memberClient)).find((rule) => rule.id === id)).toMatchObject({ enabled: false });
      expect((await listAs(memberClient)).find((rule) => rule.id === id)).not.toHaveProperty('isDefault');

      const missing = await adminClient.mutation('measurementRules.setMeasurementRuleEnabled', { id: '0190f0a0-0000-7000-8000-000000000000', enabled: false }, { tenantId });
      expect(missing.status).toBe(404);
    });

    it('should give a new tenant no rule, and name no OpenAEV scenario in a procedure', async () => {
      expect(await listAs(adminClient)).toEqual([]);
      expect(proceduresOf('measurementRules').map(({ path }) => path).filter((path) => /scenario/i.test(path))).toEqual([]);
    });

    it('should save a rule naming two controls as one row, and refuse a rule with no condition or a regular expression that does not compile', async () => {
      const targetsAs = async (client: ReturnType<typeof createTrpcTestClient>): Promise<Array<{ id: string }>> =>
        (await client.query('measurementRules.getMeasurementRuleOptions', undefined, { tenantId })).json.result.data.targets;
      const [first, second] = await targetsAs(adminClient);
      const rule = (condition: Record<string, unknown>) => ({
        name: 'SMB on the wire',
        enabled: true,
        mode: 'add',
        condition: { source: null, subSource: null, kind: null, code: null, name: null, testsFamily: null, testsFunction: null, ...condition },
        controls: [first, second].map((target) => ({ capabilityId: target.id, measures: false, reach: null })),
      });

      const noCondition = await adminClient.mutation('measurementRules.createMappingRule', rule({}), { tenantId });
      const badPattern = await adminClient.mutation('measurementRules.createMappingRule', rule({ name: { match: 'regex', value: 'smb (' } }), { tenantId });
      const badPreview = await adminClient.query('measurementRules.previewMappingRule', { condition: rule({ code: { match: 'regex', value: '[' } }).condition }, { tenantId });
      const created = await adminClient.mutation('measurementRules.createMappingRule', rule({ source: 'openaev', name: { match: 'regex', value: '^smb' } }), { tenantId });

      expect(noCondition.status).toBe(400);
      expect(badPattern.status).toBe(400);
      expect(badPreview.status).toBe(400);
      expect(created.status).toBe(200);
      const saved = (await listAs(memberClient)).find(({ id }) => id === created.json.result.data.id);
      expect(saved?.controls.map(({ capabilityId }) => capabilityId)).toEqual(expect.arrayContaining([first.id, second.id]));
      expect(saved?.controls).toHaveLength(2);
    });
  });
});
