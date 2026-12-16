import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPlatformAdmin, createUser } from '../../helpers/factories';
import { signInAs } from '../../helpers/sign-in';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { setTestEdition } from '../../setup/create-test-app';
import { db } from '../../setup/db';
import { testConnectorsConfig } from '../../setup/mock';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const GRAPH_CONFIG = { azure_tenant_id: 'azure-of-b', client_id: 'client-of-b', client_secret: 'secret-of-b' };

interface TenantProcedureCall {
  path: string,
  input: unknown,
  /** What a caller reaching the tenant reads: the deployment configuration of tenant B, where the procedure exposes it. */
  answered: unknown,
}

const GRAPH_PLATFORM_CONFIGURED = { source: 'microsoft_graph', platformConfigured: true };

const calls: Array<TenantProcedureCall> = [
  { path: 'connectors.listConnectors', input: undefined, answered: expect.arrayContaining([expect.objectContaining(GRAPH_PLATFORM_CONFIGURED)]) },
  { path: 'connectors.getConnector', input: { source: 'microsoft_graph' }, answered: expect.objectContaining(GRAPH_PLATFORM_CONFIGURED) },
  { path: 'connectors.getSchedule', input: { source: 'microsoft_graph' }, answered: expect.anything() },
  { path: 'connectors.getStreamState', input: { source: 'opencti' }, answered: expect.anything() },
  { path: 'jobs.listSchedules', input: undefined, answered: expect.anything() },
  { path: 'connectors.getPipelineSnapshot', input: undefined, answered: expect.anything() },
];

describe('Tenant procedure reachability (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantA: string;
  let tenantB: string;
  let memberOfA: string;
  let memberOfB: string;
  let outsider: string;
  let superAdmin: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    setTestEdition('ee');
    const ownerA = (await createPlatformAdmin(db)).userId;
    const ownerB = (await createPlatformAdmin(db)).userId;
    tenantA = uuidv7();
    tenantB = uuidv7();
    await services.withOrigin({ type: 'platform', userId: ownerA }).tenants.createTenant({ id: tenantA, name: 'A' }, ownerA);
    await services.withOrigin({ type: 'platform', userId: ownerB }).tenants.createTenant({ id: tenantB, name: 'B' }, ownerB);
    memberOfA = ownerA;
    memberOfB = ownerB;
    outsider = (await createUser(db)).userId;
    superAdmin = (await createUser(db)).userId;
    await db.execute(sql`UPDATE users SET is_super_admin = true WHERE id = ${superAdmin}`);
    testConnectorsConfig.microsoft_graph = { [tenantB]: GRAPH_CONFIG };
  });

  afterEach(() => {
    delete testConnectorsConfig.microsoft_graph;
    setTestEdition('ee');
  });

  describe.each(calls)('$path', ({ path, input, answered }) => {
    it('should refuse an account that belongs to no tenant', async () => {
      await signInAs(client, outsider);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.json).not.toHaveProperty('result');
      expect(res.json.error.data.code).toBe('FORBIDDEN');
      expect(res.json.error.data.reason).toBe('TENANT_ACCESS_DENIED');
    });

    it('should refuse a member of another tenant', async () => {
      await signInAs(client, memberOfA);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.json).not.toHaveProperty('result');
      expect(res.json.error.data.code).toBe('FORBIDDEN');
      expect(res.json.error.data.reason).toBe('TENANT_ACCESS_DENIED');
    });

    it('should answer a member of the tenant', async () => {
      await signInAs(client, memberOfB);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.status).toBe(200);
      expect(res.json.result.data).toEqual(answered);
    });

    it('should answer the super administrator, who is a member of no tenant', async () => {
      await signInAs(client, superAdmin);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.status).toBe(200);
      expect(res.json.result.data).toEqual(answered);
    });
  });

  it('should refuse a non-member with its own message on Enterprise Edition', async () => {
    await signInAs(client, memberOfA);

    const res = await client.query('connectors.listConnectors', undefined, { tenantId: tenantB });

    expect(res.json.error.message).toBe('You do not have access to this tenant');
  });

  it('should refuse a non-member on Community Edition for their membership, not for the licence', async () => {
    setTestEdition('ce');
    await signInAs(client, memberOfA);

    const own = await client.query('connectors.listConnectors', undefined, { tenantId: tenantA });
    const other = await client.query('connectors.listConnectors', undefined, { tenantId: tenantB });

    expect(own.status).toBe(200);
    expect(other.json).not.toHaveProperty('result');
    expect(other.json.error.data.reason).toBe('TENANT_ACCESS_DENIED');
    expect(other.json.error.message).toBe('You do not have access to this tenant');
  });

  it('should give the licence message to a member of a tenant the Community Edition put out of reach', async () => {
    await services.withOrigin({ type: 'client', userId: memberOfB, tenantId: tenantB }).tenants.addTenantUser(tenantB, memberOfA);
    setTestEdition('ce');
    await signInAs(client, memberOfA);

    const res = await client.query('connectors.listConnectors', undefined, { tenantId: tenantB });

    expect(res.json).not.toHaveProperty('result');
    expect(res.json.error.data.code).toBe('FORBIDDEN');
    expect(res.json.error.data.reason).toBeNull();
    expect(res.json.error.message).toBe('Reaching more than one tenant requires an Enterprise Edition license');
  });

  it('should refuse an x-tenant-id that is not a uuid as a bad request', async () => {
    await signInAs(client, memberOfB);

    const res = await client.query('connectors.listConnectors', undefined, { tenantId: 'not-a-tenant' });

    expect(res.status).toBe(400);
    expect(res.json).not.toHaveProperty('result');
    expect(res.json.error.data.code).toBe('BAD_REQUEST');
    expect(res.json.error.message).toBe('Invalid x-tenant-id header');
  });
});
