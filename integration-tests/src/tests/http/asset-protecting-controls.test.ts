import { assetEvidence, controlCapabilities, mitreTechniquesData } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { insertSyncedVerdict } from '../../helpers/evidence-rows';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';
import { signInAsFirstAdmin } from '../../helpers/sign-in';
import { withDefinitions } from '../../helpers/finding-definitions';

const ADMIN_EMAIL = 'admin@test.com';

describe('Asset protecting controls (HTTP/tRPC)', () => {
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let supportingAssetId: string;
  const services = createTestServices(db);

  beforeEach(async () => {
    await truncateAllTables(db);
    const server = await getTestServer();
    client = createTrpcTestClient(server);

    const adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: ADMIN_EMAIL });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId })
      .tenants.createTenant({ id: tenantId, name: 'Tenant' }, adminId);
    supportingAssetId = uuidv7();
    await services.withOrigin({ type: 'client', userId: adminId, tenantId }).supportingAssets.createSupportingAsset({
      id: supportingAssetId,
      name: 'Card Authorization Engine',
      description: null,
      ownerId: null,
      exposure: 'internet_facing',
      categoryId: 'web_application',
      criticality: 'unknown',
    });
  });

  it('should serve the controls protecting a tenant asset', async () => {
    const res = await client.query('supportingAssets.getProtectingControls', { supportingAssetId }, { tenantId });

    expect(res.status).toBe(200);
    expect(res.json.result.data.inScope).toBe(true);
    expect(res.json.result.data.controls.map((control: { externalId: string }) => control.externalId)).toContain('IDP');
  });

  it('should surface NOT_FOUND for an asset the tenant does not hold', async () => {
    const res = await client.query('supportingAssets.getProtectingControls', { supportingAssetId: uuidv7() }, { tenantId });

    expect(res.json.error.data.code).toBe('NOT_FOUND');
  });

  it('should surface NOT_FOUND for a risk scope the tenant does not hold', async () => {
    const res = await client.query(
      'supportingAssets.getProtectingControls',
      { supportingAssetId, organizationId: uuidv7() },
      { tenantId },
    );

    expect(res.json.error.data.code).toBe('NOT_FOUND');
  });

  it('should reject a malformed asset id', async () => {
    const res = await client.query('supportingAssets.getProtectingControls', { supportingAssetId: 'not-a-uuid' }, { tenantId });

    expect(res.json.error.data.code).toBe('BAD_REQUEST');
  });

  it('should reject a malformed scope id', async () => {
    const res = await client.query(
      'supportingAssets.getProtectingControls',
      { supportingAssetId, organizationId: 'not-a-uuid' },
      { tenantId },
    );

    expect(res.json.error.data.code).toBe('BAD_REQUEST');
  });

  it('should reject an unauthenticated read', async () => {
    client.clearCookies();

    const res = await client.query('supportingAssets.getProtectingControls', { supportingAssetId }, { tenantId });

    expect(res.json.error.data.code).toBe('UNAUTHORIZED');
  });

  it('should reject an authenticated read without tenant context', async () => {
    const res = await client.query('supportingAssets.getProtectingControls', { supportingAssetId });

    expect(res.json.error.data.code).toBe('BAD_REQUEST');
  });

  describe('one control on the asset', () => {
    const readOne = async (capabilityId: string) =>
      client.query('supportingAssets.getProtectingControl', { supportingAssetId, capabilityId }, { tenantId });

    it('should read a listed control as the list reads it', async () => {
      const list = await client.query('supportingAssets.getProtectingControls', { supportingAssetId }, { tenantId });
      const [listed] = list.json.result.data.controls;

      const res = await readOne(listed.capabilityId);

      expect(res.status).toBe(200);
      expect(res.json.result.data).toEqual(listed);
    });

    it('should read a control the list leaves out as untested', async () => {
      const list = await client.query('supportingAssets.getProtectingControls', { supportingAssetId }, { tenantId });
      const listedIds = new Set(list.json.result.data.controls.map((control: { capabilityId: string }) => control.capabilityId));
      const catalogue = await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities);
      const unlisted = catalogue.find((capability) => !listedIds.has(capability.id));
      if (unlisted === undefined) {
        throw new Error('every control of the catalogue is listed');
      }

      const res = await readOne(unlisted.id);

      expect(res.json.result.data).toEqual(expect.objectContaining({
        capabilityId: unlisted.id,
        externalId: unlisted.externalId,
        result: 'untested',
        testedHere: null,
        results: [],
        findingCount: 0,
      }));
    });

    it('should read nothing for a control the catalogue does not hold', async () => {
      const res = await readOne(uuidv7());

      expect(res.status).toBe(200);
      expect(res.json.result.data).toBeNull();
    });

    it('should surface NOT_FOUND for an asset the tenant does not hold', async () => {
      const [capability] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).limit(1);

      const res = await client.query('supportingAssets.getProtectingControl', { supportingAssetId: uuidv7(), capabilityId: capability.id }, { tenantId });

      expect(res.json.error.data.code).toBe('NOT_FOUND');
    });

    it('should reject an unauthenticated read', async () => {
      client.clearCookies();

      const res = await readOne(uuidv7());

      expect(res.json.error.data.code).toBe('UNAUTHORIZED');
    });
  });

  describe('the findings list filtered on a control', () => {
    const insertResult = async (technique: string, securityPlatformType: string): Promise<string> => {
      const evidenceId = uuidv7();
      const evaluatedAt = new Date(Date.now() - 86_400_000);
      await db.insert(assetEvidence).values(await withDefinitions([{
        id: evidenceId,
        supportingAssetId,
        tenantId,
        mitreTechniqueId: mitreTechniquesData.find((entry) => entry.externalId === technique)!.id,
        expectationType: 'prevention',
        securityPlatformType,
        sourceScenarioId: 'scenario-1',
        sourceScenarioName: 'Credential attack drill',
        sourceSimulationId: 'simulation-1',
        evaluatedAt,
      }]));
      await insertSyncedVerdict(evidenceId, 'applicable', evaluatedAt);
      return evidenceId;
    };

    const listFindings = (input: Record<string, unknown>) => client.query('findingScore.listAssetFindings', {
      supportingAssetId, page: 1, limit: 50, states: ['applicable', 'passed', 'resolved', 'set_aside'], ...input,
    }, { tenantId });

    it('should list only the findings behind the control results on the asset', async () => {
      // ISPM implements IDP and the EDR family does not, so only the first result speaks for IDP.
      const counted = await insertResult('T1110', 'ISPM');
      await insertResult('T1110', 'EDR');

      const all = await listFindings({});
      const idp = await listFindings({ controlExternalId: 'IDP' });

      expect(all.json.result.data.total).toBe(2);
      expect(idp.status).toBe(200);
      expect(idp.json.result.data.items.map((item: { evidenceId: string }) => item.evidenceId)).toEqual([counted]);
    });

    it('should list the findings behind any of several controls at once', async () => {
      const counted = await insertResult('T1110', 'ISPM');
      await insertResult('T1110', 'EDR');

      const res = await listFindings({ controlExternalIds: ['NOPE', 'IDP'] });

      expect(res.status).toBe(200);
      expect(res.json.result.data.items.map((item: { evidenceId: string }) => item.evidenceId)).toEqual([counted]);
    });

    it('should list nothing for a control the tab does not list', async () => {
      await insertResult('T1110', 'ISPM');

      const res = await listFindings({ controlExternalId: 'NOPE' });

      expect(res.json.result.data.items).toEqual([]);
    });

    it('should surface NOT_FOUND for an asset the tenant does not hold', async () => {
      const res = await client.query('findingScore.listAssetFindings', {
        supportingAssetId: uuidv7(), page: 1, limit: 50, controlExternalId: 'IDP',
      }, { tenantId });

      expect(res.json.error.data.code).toBe('NOT_FOUND');
    });
  });
});
