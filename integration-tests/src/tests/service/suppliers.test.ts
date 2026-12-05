import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import { SupplierEndpointNotFromOpenaevError, UnknownThreatIntelOrganizationError } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const ORGANIZATION_STIX_ID = 'identity--7c1f1e3a-5f3c-4d1e-9a52-0a3c8f0b1a01';
const THREAT_STIX_ID = 'intrusion-set--1b6d4a0c-2c71-4a3b-8f5e-6c0c1e2d3f40';

describe('Suppliers service', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let organizationId: string;
  let openaevAssetId: string;
  let manualAssetId: string;
  let primaryAssetId: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const createSupplier = async (values: { name?: string, openctiOrganizationStixId?: string | null } = {}) => {
    const id = uuidv7();
    await scoped().suppliers.createSupplier({
      id,
      name: values.name ?? 'Payroll Cloud',
      description: 'Runs the payroll',
      openctiOrganizationStixId: values.openctiOrganizationStixId ?? null,
    });
    return id;
  };

  const mirrorOrganization = async (forTenantId: string, origin: EventOrigin) =>
    services.withOrigin(origin).openctiConnector.upsertStreamObject(forTenantId, ORGANIZATION_STIX_ID, 'identity', {
      id: ORGANIZATION_STIX_ID, type: 'identity', identity_class: 'organization', name: 'Payroll Cloud Inc.',
    });

  const linkToPrimaryAsset = async (supportingAssetId: string, roles: Array<'transmits' | 'stores' | 'reads'>) =>
    scoped().assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId, primaryAssetId, roles }]);

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;

    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped().integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    const endpoint: ConnectorAssetInput = {
      sourceAssetId: 'oaev-payroll-api',
      categoryId: 'host',
      connectorId,
      source: 'openaev',
      name: 'api.payroll.example',
      properties: { family: 'machine', hostname: 'api.payroll.example' },
    };
    const idMap = await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).supportingAssets.bulkUpsertAssets([endpoint]);
    openaevAssetId = idMap.get('oaev-payroll-api')!;

    manualAssetId = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id: manualAssetId, name: 'Hand-typed host', exposure: 'unknown', categoryId: 'host' });

    organizationId = uuidv7();
    await scoped().organizations.createOrganizations([{ id: organizationId, name: 'Risk scope' }]);
    primaryAssetId = uuidv7();
    await scoped().primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Payroll data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
  });

  describe('CRUD', () => {
    it('should create, rename and delete a supplier', async () => {
      const id = await createSupplier();
      await scoped().suppliers.updateSupplier(id, { name: 'Payroll Cloud EU', description: '  ' });

      expect(await scoped().suppliers.getSupplier(id)).toMatchObject({ id, name: 'Payroll Cloud EU', description: null });

      await scoped().suppliers.deleteSuppliers([id]);
      expect(await scoped().suppliers.getSupplier(id)).toBeNull();
    });

    it('should list each supplier with its endpoint count and the name of its organization', async () => {
      await mirrorOrganization(tenantId, adminOrigin);
      const id = await createSupplier({ openctiOrganizationStixId: ORGANIZATION_STIX_ID });
      await scoped().suppliers.setSupplierEndpoints(id, [openaevAssetId]);

      expect(await scoped().suppliers.getSuppliers()).toEqual([expect.objectContaining({
        id, organizationName: 'Payroll Cloud Inc.', endpointCount: 1,
      })]);
    });
  });

  describe('threat intelligence organization', () => {
    it('should find an organization of the mirror by part of its name, whatever its case and accents', async () => {
      await mirrorOrganization(tenantId, adminOrigin);

      expect(await scoped().suppliers.searchThreatIntelOrganizations('PAYRÔLL')).toEqual([{ stixId: ORGANIZATION_STIX_ID, name: 'Payroll Cloud Inc.' }]);
    });

    it('should refuse an organization the mirror does not hold', async () => {
      await expect(createSupplier({ openctiOrganizationStixId: ORGANIZATION_STIX_ID })).rejects.toThrow(UnknownThreatIntelOrganizationError);
    });
  });

  describe('endpoints', () => {
    it('should list the primary assets whose data an endpoint transmits or stores, and no other', async () => {
      const id = await createSupplier();
      await scoped().suppliers.setSupplierEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['transmits']);
      const otherPrimaryAssetId = uuidv7();
      await scoped().primaryAssets.createPrimaryAsset({
        id: otherPrimaryAssetId, organizationId, name: 'Read only', description: null, ownerId: null, businessValueCategoryIds: [],
      });
      await scoped().assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId: openaevAssetId, primaryAssetId: otherPrimaryAssetId, roles: ['reads'] }]);

      const endpoints = await scoped().suppliers.getSupplierEndpoints(id);

      expect(endpoints).toEqual([expect.objectContaining({
        id: openaevAssetId,
        dataLinks: [expect.objectContaining({ primaryAssetId, primaryAssetName: 'Payroll data', roles: ['transmits'] })],
      })]);
    });

    it('should refuse an endpoint OpenAEV does not report', async () => {
      const id = await createSupplier();

      await expect(scoped().suppliers.setSupplierEndpoints(id, [manualAssetId])).rejects.toThrow(SupplierEndpointNotFromOpenaevError);
      expect(await scoped().suppliers.getSupplierEndpoints(id)).toEqual([]);
    });

    it('should replace the endpoint list with the one given', async () => {
      const id = await createSupplier();
      await scoped().suppliers.setSupplierEndpoints(id, [openaevAssetId]);
      await scoped().suppliers.setSupplierEndpoints(id, []);

      expect(await scoped().suppliers.getSupplierEndpoints(id)).toEqual([]);
    });

    it('should leave the endpoints and their links in place when the supplier is deleted', async () => {
      const id = await createSupplier();
      await scoped().suppliers.setSupplierEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['stores']);

      await scoped().suppliers.deleteSuppliers([id]);

      expect(await scoped().supportingAssets.getSupportingAsset(openaevAssetId)).toBeTruthy();
      expect(await scoped().assetDependencies.getSupportToPrimaryLinksBySupportingAssetId(openaevAssetId))
        .toEqual([expect.objectContaining({ primaryAssetId, roles: ['stores'] })]);
    });
  });

  describe('supplier endpoints of a primary asset', () => {
    it('should name each supplier endpoint transmitting or storing the asset\'s data, with its supplier', async () => {
      const id = await createSupplier();
      await scoped().suppliers.setSupplierEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['transmits', 'stores']);

      expect(await scoped().suppliers.getSupplierEndpointsOfPrimaryAsset(primaryAssetId)).toEqual([expect.objectContaining({
        supplierId: id,
        supplierName: 'Payroll Cloud',
        supportingAssetId: openaevAssetId,
        supportingAssetName: 'api.payroll.example',
        roles: ['stores', 'transmits'],
      })]);
    });

    it('should leave out an endpoint that only reads the asset\'s data', async () => {
      const id = await createSupplier();
      await scoped().suppliers.setSupplierEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['reads']);

      expect(await scoped().suppliers.getSupplierEndpointsOfPrimaryAsset(primaryAssetId)).toEqual([]);
    });
  });

  describe('compromise signal', () => {
    it('should count and date the claims naming the supplier\'s organization as a victim', async () => {
      await mirrorOrganization(tenantId, adminOrigin);
      const mirror = scoped().openctiConnector;
      await mirror.upsertStreamObject(tenantId, THREAT_STIX_ID, 'intrusion-set', { id: THREAT_STIX_ID, type: 'intrusion-set', name: 'Harvest Panda' });
      const claim = (suffix: string, dates: Record<string, string>) => mirror.upsertStreamObject(tenantId, `relationship--${suffix}`, 'relationship', {
        id: `relationship--${suffix}`, type: 'relationship', relationship_type: 'targets', source_ref: THREAT_STIX_ID, target_ref: ORGANIZATION_STIX_ID, ...dates,
      });
      await claim('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d01', { start_time: '2025-03-01T00:00:00.000Z', created: '2025-04-01T00:00:00.000Z' });
      await claim('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d02', { created: '2026-02-10T00:00:00.000Z' });
      const id = await createSupplier({ openctiOrganizationStixId: ORGANIZATION_STIX_ID });

      const signal = await scoped().suppliers.getSupplierCompromiseSignal(id);

      expect(signal).toMatchObject({ count: 2, firstAt: '2025-03-01T00:00:00.000Z', lastAt: '2026-02-10T00:00:00.000Z' });
      expect(signal.latestClaims.map((latest) => [latest.threatName, latest.at])).toEqual([
        ['Harvest Panda', '2026-02-10T00:00:00.000Z'],
        ['Harvest Panda', '2025-03-01T00:00:00.000Z'],
      ]);
    });

    it('should have no signal for a supplier matched to no organization', async () => {
      const id = await createSupplier();

      expect(await scoped().suppliers.getSupplierCompromiseSignal(id)).toEqual({ count: 0, firstAt: null, lastAt: null, latestClaims: [] });
    });
  });

  describe('tenant isolation', () => {
    it('should hide a supplier from another tenant, which can neither change nor delete it', async () => {
      const id = await createSupplier();
      const other = await createTenantWithAdmin(services);
      const otherScoped = services.withOrigin(other.origin);

      expect(await otherScoped.suppliers.getSuppliers()).toEqual([]);
      expect(await otherScoped.suppliers.getSupplier(id)).toBeNull();
      await expect(otherScoped.suppliers.updateSupplier(id, { name: 'Taken over' })).rejects.toThrow('Access Denied');
      await otherScoped.suppliers.deleteSuppliers([id]);

      expect(await scoped().suppliers.getSupplier(id)).toMatchObject({ name: 'Payroll Cloud' });
    });

    it('should refuse another tenant\'s asset as an endpoint', async () => {
      const other = await createTenantWithAdmin(services);
      const otherSupplierId = uuidv7();
      await services.withOrigin(other.origin).suppliers.createSupplier({ id: otherSupplierId, name: 'Other', description: null, openctiOrganizationStixId: null });

      await expect(services.withOrigin(other.origin).suppliers.setSupplierEndpoints(otherSupplierId, [openaevAssetId]))
        .rejects.toThrow(SupplierEndpointNotFromOpenaevError);
    });
  });
});
