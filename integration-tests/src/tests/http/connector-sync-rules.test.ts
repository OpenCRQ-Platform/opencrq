import type { EventOrigin } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser } from '../../helpers/factories';
import { signInAs, signInAsFirstAdmin } from '../../helpers/sign-in';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

describe('connector synchronization rules (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let adminOrigin: EventOrigin;

  const read = async (source = 'openaev') => (await client.query('connectors.getSyncRules', { source }, { tenantId })).json.result.data;
  const history = async () => (await client.query('connectors.getSyncRulesHistory', { source: 'openaev' }, { tenantId })).json.result.data;
  const weaknessOff = { source: 'openaev', rules: [{ findingType: 'weakness', enabled: false, scanners: null }] };

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    const adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: 'admin@test.com' });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: tenantId, name: 'Tenant' }, adminId);
    adminOrigin = { type: 'client', userId: adminId, tenantId };
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
  });

  it('offers a scanner once the source has named it, on the types that take one', async () => {
    const connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    await services.withOrigin(adminOrigin).connectorSyncRules.recordScanners({ connectorId, scanners: [{ findingType: 'cve', scanner: 'openaev_nmap' }] });

    expect(await read()).toEqual([
      { findingType: 'cve', enabled: true, scanners: null, scannerChoices: ['openaev_nmap'] },
      { findingType: 'weakness', enabled: true, scanners: null, scannerChoices: [] },
      { findingType: 'tls_pqc_check', enabled: true, scanners: null, scannerChoices: [] },
      { findingType: 'security_result', enabled: true, scanners: null, scannerChoices: [] },
    ]);
    expect(await read('drata')).toEqual([]);
  });

  it('saves the rules of an administrator and lists the change', async () => {
    const saved = await client.mutation('connectors.saveSyncRules', weaknessOff, { tenantId });

    expect(saved.status).toBe(200);
    expect((await read())[1]).toMatchObject({ findingType: 'weakness', enabled: false });
    expect(await history()).toEqual([expect.objectContaining({
      findingType: 'weakness', before: { enabled: true, scanners: null }, after: { enabled: false, scanners: null },
    })]);
  });

  it('refuses a tenant member who cannot manage security, and changes nothing', async () => {
    const member = await createTenantUser(services, db, adminOrigin);
    const memberClient = createTrpcTestClient(await getTestServer());
    await signInAs(memberClient, member.userId);

    const refused = await memberClient.mutation('connectors.saveSyncRules', weaknessOff, { tenantId });

    expect(refused.status).toBe(403);
    expect(await history()).toEqual([]);
  });

  it('refuses a type that is not offered, a condition its type does not take, and a connector with no rule', async () => {
    const save = async (source: string, rule: Record<string, unknown>) =>
      (await client.mutation('connectors.saveSyncRules', { source, rules: [{ enabled: true, scanners: null, ...rule }] }, { tenantId })).status;

    expect(await save('openaev', { findingType: 'credentials' })).toBe(400);
    expect(await save('openaev', { findingType: 'tls_pqc_check', scanners: ['nmap'] })).toBe(400);
    expect(await save('drata', { findingType: 'cve' })).toBe(400);
  });
});
