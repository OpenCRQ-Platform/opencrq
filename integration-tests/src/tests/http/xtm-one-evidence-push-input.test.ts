import { assetEvidence, assetEvidenceSources } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInAsFirstAdmin } from '../../helpers/sign-in';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

/** The push input names the CWE and the versions, and refuses a CWE id it cannot read. */
describe('XTM One evidence push, input (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;

  const pushed = (cwes: Array<string>, versions: { installedVersion?: string, fixedVersion?: string } = { installedVersion: '4.17.20', fixedVersion: '4.17.21' }) => ({
    origin: 'xtm_one',
    findings: [{
      source: 'github',
      externalId: 'cs-1',
      asset: { sourceAssetId: 'xtm-repo-1' },
      weakness: 'github: js/sql-injection',
      status: 'open',
      observedAt: new Date().toISOString(),
      cwes,
      ...versions,
      fixAvailable: true,
    }],
  });

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    const adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: 'admin@test.com' });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: tenantId, name: 'Tenant' }, adminId);
    await services.withOrigin({ type: 'client', userId: adminId, tenantId }).supportingAssets.upsertPushedAssets([{
      sourceAssetId: 'xtm-repo-1', categoryId: 'source_code', subcategoryId: 'code_repository', name: 'repository', criticality: 'high',
    }]);
  });

  it('refuses a CWE id that is not CWE- followed by a number, and writes nothing', async () => {
    for (const cwe of ['CWE-', 'cwe-89', 'CWE-89a', '89']) {
      const res = await client.mutation('supportingAssets.upsertPushedEvidence', pushed([cwe]), { tenantId });
      expect(res.json.error.data.code).toBe('BAD_REQUEST');
    }
    const tooMany = await client.mutation('supportingAssets.upsertPushedEvidence', pushed(Array.from({ length: 11 }, (_, i) => `CWE-${i + 1}`)), { tenantId });

    expect(tooMany.json.error.data.code).toBe('BAD_REQUEST');
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence)).toHaveLength(0);
  });

  it('keeps the CWE and the versions it accepts on the source that pushed them', async () => {
    const res = await client.mutation('supportingAssets.upsertPushedEvidence', pushed(['CWE-89']), { tenantId });

    expect(res.json.result.data.items).toMatchObject([{ outcome: 'created' }]);
    expect(await db.select({
      reportedCweIds: assetEvidenceSources.reportedCweIds,
      installedVersion: assetEvidenceSources.installedVersion,
      fixedVersion: assetEvidenceSources.fixedVersion,
      fixAvailable: assetEvidenceSources.fixAvailable,
    }).from(assetEvidenceSources)).toEqual([{ reportedCweIds: ['CWE-89'], installedVersion: '4.17.20', fixedVersion: '4.17.21', fixAvailable: true }]);
  });

  it('reads an empty or blank version as none, and keeps the rest of the finding', async () => {
    const res = await client.mutation('supportingAssets.upsertPushedEvidence', pushed(['CWE-89'], { installedVersion: '', fixedVersion: '   ' }), { tenantId });

    expect(res.json.result.data.items).toMatchObject([{ outcome: 'created' }]);
    expect(await db.select({
      reportedCweIds: assetEvidenceSources.reportedCweIds,
      installedVersion: assetEvidenceSources.installedVersion,
      fixedVersion: assetEvidenceSources.fixedVersion,
    }).from(assetEvidenceSources)).toEqual([{ reportedCweIds: ['CWE-89'], installedVersion: null, fixedVersion: null }]);
  });

  it('refuses a name beside a CVE, and takes a name and a description beside a weakness', async () => {
    const [weaknessItem] = pushed(['CWE-89']).findings;
    const withCve = { ...pushed(['CWE-89']), findings: [{ ...weaknessItem, weakness: undefined, cveId: 'CVE-2026-1234', name: 'Windows RCE' }] };

    expect((await client.mutation('supportingAssets.upsertPushedEvidence', withCve, { tenantId })).json.error.data.code).toBe('BAD_REQUEST');
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence)).toHaveLength(0);

    const named = { ...pushed(['CWE-89']), findings: [{ ...weaknessItem, name: 'SQL injection', description: 'User input reaches a query.' }] };
    expect((await client.mutation('supportingAssets.upsertPushedEvidence', named, { tenantId })).json.result.data.items).toMatchObject([{ outcome: 'created' }]);

    const cveWithDescription = { ...pushed(['CWE-89']), findings: [{ ...weaknessItem, externalId: 'cs-2', weakness: undefined, cveId: 'CVE-2026-1234', name: null, description: null }] };
    expect((await client.mutation('supportingAssets.upsertPushedEvidence', cveWithDescription, { tenantId })).json.result.data.items).toMatchObject([{ outcome: 'created' }]);
  });
});
