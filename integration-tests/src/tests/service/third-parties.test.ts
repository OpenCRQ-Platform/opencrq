import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConnectorAssetInput, EventOrigin, ThirdPartyRelationship } from '@app/module';
import { InvalidThirdPartyDomainError, ThirdPartyEndpointNotFromOpenaevError, threatAnalyses, UnknownThreatIntelOrganizationError, users } from '@app/module';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const ORGANIZATION_STIX_ID = 'identity--7c1f1e3a-5f3c-4d1e-9a52-0a3c8f0b1a01';
const THREAT_STIX_ID = 'intrusion-set--1b6d4a0c-2c71-4a3b-8f5e-6c0c1e2d3f40';

describe('Third parties service', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let adminUserId: string;
  let organizationId: string;
  let openaevAssetId: string;
  let manualAssetId: string;
  let primaryAssetId: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const createThirdParty = async (values: {
    name?: string,
    relationship?: ThirdPartyRelationship,
    domains?: Array<string>,
    openctiOrganizationStixId?: string | null,
  } = {}) => {
    const id = uuidv7();
    await scoped().thirdParties.createThirdParty({
      id,
      name: values.name ?? 'Payroll Cloud',
      description: 'Runs the payroll',
      relationship: values.relationship ?? 'provider',
      domains: values.domains ?? [],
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
    adminUserId = setup.userId;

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
    it('should create, rename and delete a third party', async () => {
      const id = await createThirdParty();
      await scoped().thirdParties.updateThirdParty(id, { name: 'Payroll Cloud EU', description: '  ' });

      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ id, name: 'Payroll Cloud EU', description: null });

      await scoped().thirdParties.deleteThirdParties([id]);
      expect(await scoped().thirdParties.getThirdParty(id)).toBeNull();
    });

    it('should list each third party with its endpoint count and the name of its organization', async () => {
      await mirrorOrganization(tenantId, adminOrigin);
      const id = await createThirdParty({ openctiOrganizationStixId: ORGANIZATION_STIX_ID });
      await scoped().thirdParties.setThirdPartyEndpoints(id, [openaevAssetId]);

      expect(await scoped().thirdParties.getThirdParties()).toEqual([expect.objectContaining({
        id, organizationName: 'Payroll Cloud Inc.', endpointCount: 1,
      })]);
    });
  });

  describe('relationship and domains', () => {
    it('should store the domains lower-cased without scheme, port, path or duplicate, in their first order', async () => {
      const id = await createThirdParty({
        relationship: 'customer',
        domains: ['HTTPS://Payroll.Example/login', 'api.payroll.example:443', 'payroll.example.', 'payroll.example'],
      });

      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ relationship: 'customer', domains: ['payroll.example', 'api.payroll.example'] });
      expect(await scoped().thirdParties.getThirdParties()).toEqual([expect.objectContaining({ id, relationship: 'customer', domains: ['payroll.example', 'api.payroll.example'] })]);
    });

    it('should change the relationship and replace the domains, leaving them alone when the update names neither', async () => {
      const id = await createThirdParty({ domains: ['payroll.example'] });

      await scoped().thirdParties.updateThirdParty(id, { relationship: 'subsidiary', domains: ['Payroll-Group.example'] });
      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ relationship: 'subsidiary', domains: ['payroll-group.example'] });

      await scoped().thirdParties.updateThirdParty(id, { name: 'Payroll Group' });
      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ relationship: 'subsidiary', domains: ['payroll-group.example'] });

      await scoped().thirdParties.updateThirdParty(id, { domains: [] });
      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ domains: [] });
    });

    it('should refuse a name that is not a domain, naming it, and write nothing', async () => {
      await expect(createThirdParty({ domains: ['payroll.example', '10.0.0.1'] })).rejects.toThrow(InvalidThirdPartyDomainError);
      expect(await scoped().thirdParties.getThirdParties()).toEqual([]);

      const id = await createThirdParty({ domains: ['payroll.example'] });
      await expect(scoped().thirdParties.updateThirdParty(id, { name: 'Renamed', domains: ['not a domain'] })).rejects.toThrow('Not a domain name: not a domain');
      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ name: 'Payroll Cloud', domains: ['payroll.example'] });
    });

    it('should let two third parties name the same domain', async () => {
      const first = await createThirdParty({ name: 'Payroll Cloud', domains: ['shared-host.example'] });
      const second = await createThirdParty({ name: 'Payroll Cloud reseller', relationship: 'partner', domains: ['shared-host.example'] });

      expect((await scoped().thirdParties.getThirdParties()).map((row) => [row.id, row.domains])).toEqual([
        [first, ['shared-host.example']],
        [second, ['shared-host.example']],
      ]);
    });

    it('should refuse a relationship outside the four', async () => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a value the router's schema would refuse, to reach the database check
      await expect(createThirdParty({ relationship: 'vendor' as ThirdPartyRelationship })).rejects.toThrow();
    });

    it('should make every third party already recorded a provider with no domain', async () => {
      await createThirdParty({ name: 'Customer', relationship: 'customer', domains: ['customer.example'] });
      await createThirdParty({ name: 'Partner', relationship: 'partner' });
      const migrationsDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../module/src/db/migrations');
      const [file] = readdirSync(migrationsDir).filter((name) => name.endsWith('_third_party_relationship_and_domains.sql'));
      const statements = readFileSync(resolve(migrationsDir, file), 'utf8').split('--> statement-breakpoint').map((statement) => statement.trim()).filter(Boolean);

      const rollback = new Error('rollback');
      await expect(db.transaction(async (tx) => {
        await tx.execute(sql`alter table third_parties drop constraint third_parties_relationship_ck, drop column relationship, drop column domains`);
        for (const statement of statements) {
          await tx.execute(sql.raw(statement));
        }
        expect((await tx.execute(sql`select name, relationship, domains from third_parties order by name`)).rows).toEqual([
          { name: 'Customer', relationship: 'provider', domains: [] },
          { name: 'Partner', relationship: 'provider', domains: [] },
        ]);
        throw rollback;
      })).rejects.toBe(rollback);
    });
  });

  describe('threat intelligence organization', () => {
    it('should find an organization of the mirror by part of its name, whatever its case and accents', async () => {
      await mirrorOrganization(tenantId, adminOrigin);

      expect(await scoped().thirdParties.searchThreatIntelOrganizations('PAYRÔLL')).toEqual([{ stixId: ORGANIZATION_STIX_ID, name: 'Payroll Cloud Inc.' }]);
    });

    it('should refuse an organization the mirror does not hold', async () => {
      await expect(createThirdParty({ openctiOrganizationStixId: ORGANIZATION_STIX_ID })).rejects.toThrow(UnknownThreatIntelOrganizationError);
    });
  });

  describe('endpoints', () => {
    it('should list the primary assets whose data an endpoint transmits or stores, and no other', async () => {
      const id = await createThirdParty();
      await scoped().thirdParties.setThirdPartyEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['transmits']);
      const otherPrimaryAssetId = uuidv7();
      await scoped().primaryAssets.createPrimaryAsset({
        id: otherPrimaryAssetId, organizationId, name: 'Read only', description: null, ownerId: null, businessValueCategoryIds: [],
      });
      await scoped().assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId: openaevAssetId, primaryAssetId: otherPrimaryAssetId, roles: ['reads'] }]);

      const endpoints = await scoped().thirdParties.getThirdPartyEndpoints(id);

      expect(endpoints).toEqual([expect.objectContaining({
        id: openaevAssetId,
        dataLinks: [expect.objectContaining({ primaryAssetId, primaryAssetName: 'Payroll data', roles: ['transmits'] })],
      })]);
    });

    it('should refuse an endpoint OpenAEV does not report', async () => {
      const id = await createThirdParty();

      await expect(scoped().thirdParties.setThirdPartyEndpoints(id, [manualAssetId])).rejects.toThrow(ThirdPartyEndpointNotFromOpenaevError);
      expect(await scoped().thirdParties.getThirdPartyEndpoints(id)).toEqual([]);
    });

    it('should replace the endpoint list with the one given', async () => {
      const id = await createThirdParty();
      await scoped().thirdParties.setThirdPartyEndpoints(id, [openaevAssetId]);
      await scoped().thirdParties.setThirdPartyEndpoints(id, []);

      expect(await scoped().thirdParties.getThirdPartyEndpoints(id)).toEqual([]);
    });

    it('should leave the endpoints and their links in place when the third party is deleted', async () => {
      const id = await createThirdParty();
      await scoped().thirdParties.setThirdPartyEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['stores']);

      await scoped().thirdParties.deleteThirdParties([id]);

      expect(await scoped().supportingAssets.getSupportingAsset(openaevAssetId)).toBeTruthy();
      expect(await scoped().assetDependencies.getSupportToPrimaryLinksBySupportingAssetId(openaevAssetId))
        .toEqual([expect.objectContaining({ primaryAssetId, roles: ['stores'] })]);
    });
  });

  describe('third-party endpoints of a primary asset', () => {
    it('should name each third-party endpoint transmitting or storing the asset\'s data, with its third party', async () => {
      const id = await createThirdParty();
      await scoped().thirdParties.setThirdPartyEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['transmits', 'stores']);

      expect(await scoped().thirdParties.getThirdPartyEndpointsOfPrimaryAsset(primaryAssetId)).toEqual([expect.objectContaining({
        thirdPartyId: id,
        thirdPartyName: 'Payroll Cloud',
        supportingAssetId: openaevAssetId,
        supportingAssetName: 'api.payroll.example',
        roles: ['stores', 'transmits'],
      })]);
    });

    it('should leave out an endpoint that only reads the asset\'s data', async () => {
      const id = await createThirdParty();
      await scoped().thirdParties.setThirdPartyEndpoints(id, [openaevAssetId]);
      await linkToPrimaryAsset(openaevAssetId, ['reads']);

      expect(await scoped().thirdParties.getThirdPartyEndpointsOfPrimaryAsset(primaryAssetId)).toEqual([]);
    });
  });

  describe('compromise signal', () => {
    it('should count and date the claims naming the third party\'s organization as a victim', async () => {
      await mirrorOrganization(tenantId, adminOrigin);
      const mirror = scoped().openctiConnector;
      await mirror.upsertStreamObject(tenantId, THREAT_STIX_ID, 'intrusion-set', { id: THREAT_STIX_ID, type: 'intrusion-set', name: 'Harvest Panda' });
      const claim = (suffix: string, dates: Record<string, string>) => mirror.upsertStreamObject(tenantId, `relationship--${suffix}`, 'relationship', {
        id: `relationship--${suffix}`, type: 'relationship', relationship_type: 'targets', source_ref: THREAT_STIX_ID, target_ref: ORGANIZATION_STIX_ID, ...dates,
      });
      await claim('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d01', { start_time: '2025-03-01T00:00:00.000Z', created: '2025-04-01T00:00:00.000Z' });
      await claim('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d02', { created: '2026-02-10T00:00:00.000Z' });
      const id = await createThirdParty({ openctiOrganizationStixId: ORGANIZATION_STIX_ID });

      const signal = await scoped().thirdParties.getThirdPartyCompromiseSignal(id);

      expect(signal).toMatchObject({ count: 2, firstAt: '2025-03-01T00:00:00.000Z', lastAt: '2026-02-10T00:00:00.000Z' });
      expect(signal.latestClaims.map((latest) => [latest.threatName, latest.at])).toEqual([
        ['Harvest Panda', '2026-02-10T00:00:00.000Z'],
        ['Harvest Panda', '2025-03-01T00:00:00.000Z'],
      ]);
    });

    it('should have no signal for a third party matched to no organization', async () => {
      const id = await createThirdParty();

      expect(await scoped().thirdParties.getThirdPartyCompromiseSignal(id)).toEqual({ count: 0, firstAt: null, lastAt: null, latestClaims: [] });
    });
  });

  describe('threats that target it', () => {
    const AUTHOR_STIX_ID = 'identity--0b8c1f2e-3d4a-4b5c-8d6e-7f8091a2b3c4';
    const CAMPAIGN_STIX_ID = 'campaign--5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';

    it('should list every targeting relationship, newest first, with its threat, author and OpenCRQ threat, naming no threat the reader cannot read', async () => {
      await mirrorOrganization(tenantId, adminOrigin);
      const mirror = scoped().openctiConnector;
      await mirror.upsertStreamObject(tenantId, AUTHOR_STIX_ID, 'identity', { id: AUTHOR_STIX_ID, type: 'identity', identity_class: 'organization', name: 'CERT-EU' });
      await mirror.upsertStreamObject(tenantId, THREAT_STIX_ID, 'intrusion-set', { id: THREAT_STIX_ID, type: 'intrusion-set', name: 'Harvest Panda' });
      await mirror.upsertStreamObject(tenantId, CAMPAIGN_STIX_ID, 'campaign', { id: CAMPAIGN_STIX_ID, type: 'campaign', name: 'Cobalt Meridian' });
      const targets = (suffix: string, sourceRef: string, extra: Record<string, string>) => mirror.upsertStreamObject(tenantId, `relationship--${suffix}`, 'relationship', {
        id: `relationship--${suffix}`, type: 'relationship', relationship_type: 'targets', source_ref: sourceRef, target_ref: ORGANIZATION_STIX_ID, ...extra,
      });
      await targets('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d11', THREAT_STIX_ID, { start_time: '2026-11-20T00:00:00.000Z', created_by_ref: AUTHOR_STIX_ID });
      await targets('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d12', CAMPAIGN_STIX_ID, { created: '2026-11-17T00:00:00.000Z' });
      await targets('0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d13', 'intrusion-set--6e7f8a9b-0c1d-4e2f-8a3b-4c5d6e7f8a9b', { created: '2026-11-01T00:00:00.000Z' });
      const threatId = uuidv7();
      await db.insert(threatAnalyses).values([{ id: threatId, tenantId, stixId: THREAT_STIX_ID, entityType: 'intrusion-set', kind: 'connector', name: 'Harvest Panda', markingRefs: [] }]);
      const id = await createThirdParty({ openctiOrganizationStixId: ORGANIZATION_STIX_ID });

      expect(await scoped().thirdParties.getThirdPartyTargetingThreats(id)).toEqual([
        {
          relationshipStixId: 'relationship--0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d11',
          threatStixId: THREAT_STIX_ID,
          threatId,
          threatName: 'Harvest Panda',
          threatType: 'intrusion-set',
          startAt: '2026-11-20T00:00:00.000Z',
          authorName: 'CERT-EU',
        },
        {
          relationshipStixId: 'relationship--0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d12',
          threatStixId: CAMPAIGN_STIX_ID,
          threatId: null,
          threatName: 'Cobalt Meridian',
          threatType: 'campaign',
          startAt: '2026-11-17T00:00:00.000Z',
          authorName: null,
        },
        {
          relationshipStixId: 'relationship--0d2a5a6c-1f0e-4b1a-9b7e-0c4a2f1e6d13',
          threatStixId: null,
          threatId: null,
          threatName: null,
          threatType: null,
          startAt: '2026-11-01T00:00:00.000Z',
          authorName: null,
        },
      ]);
    });

    it('should list no threat for a third party matched to no organization', async () => {
      const id = await createThirdParty();

      expect(await scoped().thirdParties.getThirdPartyTargetingThreats(id)).toEqual([]);
    });
  });

  describe('owners of XTM One cases', () => {
    it('should name the tenant members among XTM One user ids, and no one else', async () => {
      await db.update(users).set({ xtmSubject: 'xtm-user-member', name: 'Member Name' }).where(eq(users.id, adminUserId));
      const other = await createTenantWithAdmin(services);
      await db.update(users).set({ xtmSubject: 'xtm-user-outsider', name: 'Outsider' }).where(eq(users.id, other.userId));

      expect(await scoped().thirdParties.getMemberNamesByXtmSubjects(['xtm-user-member', 'xtm-user-outsider', 'xtm-user-unknown']))
        .toEqual({ 'xtm-user-member': 'Member Name' });
    });
  });

  describe('tenant isolation', () => {
    it('should hide a third party from another tenant, which can neither change nor delete it', async () => {
      const id = await createThirdParty({ domains: ['payroll.example'] });
      const other = await createTenantWithAdmin(services);
      const otherScoped = services.withOrigin(other.origin);

      expect(await otherScoped.thirdParties.getThirdParties()).toEqual([]);
      expect(await otherScoped.thirdParties.getThirdParty(id)).toBeNull();
      await expect(otherScoped.thirdParties.updateThirdParty(id, { name: 'Taken over' })).rejects.toThrow('Access Denied');
      await expect(otherScoped.thirdParties.updateThirdParty(id, { relationship: 'customer', domains: ['taken-over.example'] })).rejects.toThrow('Access Denied');
      await otherScoped.thirdParties.deleteThirdParties([id]);

      expect(await scoped().thirdParties.getThirdParty(id)).toMatchObject({ name: 'Payroll Cloud', relationship: 'provider', domains: ['payroll.example'] });
    });

    it('should refuse another tenant\'s asset as an endpoint', async () => {
      const other = await createTenantWithAdmin(services);
      const otherThirdPartyId = uuidv7();
      await services.withOrigin(other.origin).thirdParties.createThirdParty({ id: otherThirdPartyId, name: 'Other', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });

      await expect(services.withOrigin(other.origin).thirdParties.setThirdPartyEndpoints(otherThirdPartyId, [openaevAssetId]))
        .rejects.toThrow(ThirdPartyEndpointNotFromOpenaevError);
    });
  });
});
