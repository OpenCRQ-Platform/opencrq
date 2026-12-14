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

  const calls: Array<[string, unknown]> = [
    ['connectors.listConnectors', undefined],
    ['connectors.getConnector', { source: 'microsoft_graph' }],
    ['connectors.getSchedule', { source: 'microsoft_graph' }],
    ['connectors.getStreamState', { source: 'opencti' }],
    ['jobs.listSchedules', undefined],
  ];

  describe.each(calls)('%s', (path, input) => {
    it('should refuse an account that belongs to no tenant', async () => {
      await signInAs(client, outsider);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.json.error.data.code).toBe('FORBIDDEN');
      expect(JSON.stringify(res.json)).not.toContain('azure-of-b');
    });

    it('should refuse a member of another tenant', async () => {
      await signInAs(client, memberOfA);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.json.error.data.code).toBe('FORBIDDEN');
      expect(JSON.stringify(res.json)).not.toContain('azure-of-b');
    });

    it('should answer a member of the tenant', async () => {
      await signInAs(client, memberOfB);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.status).toBe(200);
    });

    it('should answer the super administrator, who is a member of no tenant', async () => {
      await signInAs(client, superAdmin);

      const res = await client.query(path, input, { tenantId: tenantB });

      expect(res.status).toBe(200);
    });
  });

  it('should keep the Community Edition refusal and its message for a tenant out of reach', async () => {
    setTestEdition('ce');
    await signInAs(client, memberOfA);

    const own = await client.query('connectors.listConnectors', undefined, { tenantId: tenantA });
    const other = await client.query('connectors.listConnectors', undefined, { tenantId: tenantB });

    expect(own.status).toBe(200);
    expect(other.json.error.data.code).toBe('FORBIDDEN');
    expect(other.json.error.message).toBe('Reaching more than one tenant requires an Enterprise Edition license');
  });

  it('should refuse a non-member with its own message on Enterprise Edition', async () => {
    await signInAs(client, memberOfA);

    const res = await client.query('connectors.listConnectors', undefined, { tenantId: tenantB });

    expect(res.json.error.message).toBe('You do not have access to this tenant');
  });
});
