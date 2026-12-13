import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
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

interface RuleRow {
  id: string,
  name: string,
  enabled: boolean,
  isDefault: boolean,
  type: string,
  misconfigurationKind: string | null,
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

    beforeEach(async () => {
      await truncateAllTables(db);
      const admin = await createTenantWithAdmin(services);
      tenantId = admin.tenantId;
      adminClient = await loginAs(admin);
      memberClient = await loginAs(await createTenantUser(services, db, admin.origin));
    });

    it('should let a member without the capability read the rules and leave them as they are when he disables one', async () => {
      const [rule] = await listAs(memberClient);

      const refused = await memberClient.mutation('measurementRules.setMeasurementRuleEnabled', { id: rule.id, enabled: false }, { tenantId });

      expect(refused.status).toBe(403);
      expect((await listAs(adminClient)).find(({ id }) => id === rule.id)?.enabled).toBe(true);
    });

    it('should let the tenant admin disable a built-in rule, and answer NOT_FOUND for a rule that does not exist', async () => {
      const rule = (await listAs(adminClient)).find(({ misconfigurationKind }) => misconfigurationKind === 'legacy_protocol')!;

      const res = await adminClient.mutation('measurementRules.setMeasurementRuleEnabled', { id: rule.id, enabled: false }, { tenantId });
      expect(res.status).toBe(200);
      expect((await listAs(memberClient)).find(({ id }) => id === rule.id)).toMatchObject({ enabled: false, isDefault: true });

      const missing = await adminClient.mutation('measurementRules.setMeasurementRuleEnabled', { id: '0190f0a0-0000-7000-8000-000000000000', enabled: false }, { tenantId });
      expect(missing.status).toBe(404);
    });

    it('should offer the built-in rules, the engine reading four by their kind, none naming an OpenAEV scenario', async () => {
      const rules = await listAs(adminClient);

      expect(rules).toHaveLength(17);
      expect(rules.filter((rule) => rule.type === 'misconfiguration').every((rule) => rule.misconfigurationKind !== null)).toBe(true);
      expect(rules.filter((rule) => rule.type === 'misconfiguration')).toHaveLength(4);
      expect(proceduresOf('measurementRules').map(({ path }) => path).filter((path) => /scenario/i.test(path))).toEqual([]);
    });
  });
});
