import type { EventOrigin, SecurityNeedLevel, SupportToPrimaryLinkRole } from '@app/module';
import { ASSET_CRITICALITY_SEVERITY, ASSET_CRITICALITY_VALUES, cve, DECLARED_CRITICALITY_VALUES, primaryAssetReach, supportingAssets } from '@app/module';
import { retainedCriticalityOfLevel } from '@app/module/client';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { recomputePrimaryAssetReach } from '../../helpers/primary-asset-reach';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

type Needs = Partial<Record<'availability' | 'integrity' | 'confidentiality' | 'traceability', SecurityNeedLevel | null>>;

describe('derived criticality', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;
  let organizationId: string;

  const as = (origin: EventOrigin = adminOrigin) => services.withOrigin(origin);

  const createPrimaryAsset = async (name: string, needs: Needs, origin: EventOrigin = adminOrigin, forOrganizationId = organizationId) => {
    const id = uuidv7();
    await as(origin).primaryAssets.createPrimaryAsset({
      id, organizationId: forOrganizationId, name, description: null, ownerId: null, businessValueCategoryIds: [], ...needs,
    });
    return id;
  };

  const createSupportingAsset = async (name: string, criticality?: 'unknown' | 'low' | 'medium' | 'high' | 'very_high', origin: EventOrigin = adminOrigin) => {
    const id = uuidv7();
    await as(origin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'unknown', categoryId: 'host', criticality,
    });
    return id;
  };

  const link = async (supportingAssetId: string, primaryAssetId: string, roles: Array<SupportToPrimaryLinkRole>, origin: EventOrigin = adminOrigin) => {
    const id = uuidv7();
    await as(origin).assetDependencies.createSupportToPrimaryLinks([{ id, supportingAssetId, primaryAssetId, roles }]);
    return id;
  };

  const derivedOf = async (supportingAssetId: string) => (await as().supportingAssets.getSupportingAsset(supportingAssetId))!.derivedCriticality;

  const levelsOf = async (supportingAssetId: string) => Object.fromEntries((await derivedOf(supportingAssetId)).criteria.map((entry) => [entry.criterion, entry.level]));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    organizationId = uuidv7();
    await as().organizations.createOrganizations([{ id: organizationId, name: 'Org' }]);
  });

  it('should pass a stores link the primary asset\'s level in full, and traceability one level lower', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high', availability: 'high', traceability: 'high' });
    const server = await createSupportingAsset('Payroll server');
    await link(server, payroll, ['stores']);

    await recomputePrimaryAssetReach(services, tenantId);

    expect(await levelsOf(server)).toEqual({ availability: 'high', confidentiality: 'very_high', traceability: 'medium' });
    expect(await derivedOf(server)).toMatchObject({ level: 'very_high', criterion: 'confidentiality' });
  });

  it('should pass one level less through a lower role, a low need giving not applicable', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high', integrity: 'low' });
    const probe = await createSupportingAsset('Probe');
    await link(probe, payroll, ['reads']);

    await recomputePrimaryAssetReach(services, tenantId);

    expect(await levelsOf(probe)).toEqual({ confidentiality: 'very_high', integrity: 'not_applicable' });
    const monitored = await createSupportingAsset('Monitoring');
    await link(monitored, payroll, ['monitors']);
    await recomputePrimaryAssetReach(services, tenantId);
    expect(await levelsOf(monitored)).toEqual({ confidentiality: 'high' });
  });

  it('should pass nothing on a criterion the role does not inherit', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high', availability: 'medium' });
    const ups = await createSupportingAsset('UPS');
    await link(ups, payroll, ['supports_availability']);

    await recomputePrimaryAssetReach(services, tenantId);

    expect(await levelsOf(ups)).toEqual({ availability: 'medium' });
  });

  it('should keep the highest of two links per criterion, naming the primary asset and the role behind it', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high', availability: 'medium' });
    const billing = await createPrimaryAsset('Billing', { confidentiality: 'medium', availability: 'very_high' });
    const app = await createSupportingAsset('ERP');
    await link(app, payroll, ['reads']);
    await link(app, billing, ['supports_availability']);

    await recomputePrimaryAssetReach(services, tenantId);

    expect((await derivedOf(app)).criteria).toEqual([
      { criterion: 'availability', level: 'very_high', origins: [{ primaryAssetId: billing, primaryAssetName: 'Billing', roles: ['supports_availability'] }] },
      { criterion: 'confidentiality', level: 'very_high', origins: [{ primaryAssetId: payroll, primaryAssetName: 'Payroll', roles: ['reads'] }] },
    ]);
  });

  it('should give no level to an asset reached only through a supporting asset', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high' });
    const app = await createSupportingAsset('App');
    const database = await createSupportingAsset('Database');
    await link(app, payroll, ['stores']);
    await as().assetDependencies.createSupportToSupportLinks([{ id: uuidv7(), dependentAssetId: app, providerAssetId: database }]);

    await recomputePrimaryAssetReach(services, tenantId);

    const [row] = await db.select().from(primaryAssetReach).where(and(eq(primaryAssetReach.primaryAssetId, payroll), eq(primaryAssetReach.supportingAssetId, database)));
    expect(row).toMatchObject({ depth: 1, derivedAvailability: null, derivedIntegrity: null, derivedConfidentiality: null, derivedTraceability: null });
    expect(await derivedOf(database)).toEqual({ level: null, criterion: null, criteria: [] });
  });

  it('should follow a changed need and changed roles on the next run, and write nothing on a run with nothing to change', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high', availability: 'high' });
    const billing = await createPrimaryAsset('Billing', { confidentiality: 'medium' });
    const app = await createSupportingAsset('App');
    const linkId = await link(app, payroll, ['stores']);
    await link(app, billing, ['stores']);
    await recomputePrimaryAssetReach(services, tenantId);

    await as().primaryAssets.updatePrimaryAsset(payroll, { confidentiality: 'low' });
    await recomputePrimaryAssetReach(services, tenantId);
    expect(await levelsOf(app)).toEqual({ availability: 'high', confidentiality: 'medium' });

    await as().assetDependencies.updateSupportToPrimaryLinks([{ id: linkId, roles: ['monitors'] }]);
    await recomputePrimaryAssetReach(services, tenantId);
    expect(await levelsOf(app)).toEqual({ confidentiality: 'medium' });

    expect(await recomputePrimaryAssetReach(services, tenantId)).toMatchObject({ upserted: 0, deleted: 0 });
  });

  it('should leave the declared criticality as it was', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high' });
    const server = await createSupportingAsset('Server', 'low');
    await link(server, payroll, ['stores']);

    await recomputePrimaryAssetReach(services, tenantId);

    const [row] = await db.select({ criticality: supportingAssets.criticality }).from(supportingAssets).where(eq(supportingAssets.id, server));
    expect(row.criticality).toBe('low');
    expect((await as().supportingAssets.getSupportingAsset(server))!).toMatchObject({ criticality: 'low', derivedCriticality: { level: 'very_high' } });
  });

  it('should sort the assets list on the highest of the declared criticality and the derived level', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high' });
    const notes = await createPrimaryAsset('Notes', { confidentiality: 'not_applicable' });
    const derivedVeryHigh = await createSupportingAsset('Derived very high');
    const declaredHigh = await createSupportingAsset('Declared high', 'high');
    const declaredLow = await createSupportingAsset('Declared low but derived very high', 'low');
    const notApplicableOnly = await createSupportingAsset('Not applicable only');
    const unlinked = await createSupportingAsset('Unlinked');
    await link(derivedVeryHigh, payroll, ['stores']);
    await link(declaredLow, payroll, ['stores']);
    await link(notApplicableOnly, notes, ['stores']);
    await recomputePrimaryAssetReach(services, tenantId);

    const page = await as().supportingAssets.listSupportingAssets({
      page: 1, limit: 10, search: null, source: null, mappedToOrganizationId: null, membershipOrganizationId: null, sortBy: 'criticality', sortDesc: true,
    });

    expect(page.items.map((item) => item.id)).toEqual([derivedVeryHigh, declaredLow, declaredHigh, notApplicableOnly, unlinked]);
    expect(page.items[0].derivedCriticality).toMatchObject({ level: 'very_high', criterion: 'confidentiality' });
    expect(page.items[1]).toMatchObject({ criticality: 'low', derivedCriticality: { level: 'very_high' } });
    expect(page.items[3].derivedCriticality).toMatchObject({ level: null, criteria: [{ criterion: 'confidentiality', level: 'not_applicable' }] });
  });

  it('should sort the assets list by the rule the finding score retains, on every pair of declared and derived', async () => {
    const primaryOf = Object.fromEntries(await Promise.all(DECLARED_CRITICALITY_VALUES.map(async (level) => [level, await createPrimaryAsset(`Needs ${level}`, { confidentiality: level })] as const)));
    for (const declared of ASSET_CRITICALITY_VALUES) {
      for (const derived of [null, ...DECLARED_CRITICALITY_VALUES]) {
        const id = await createSupportingAsset(`${declared} ${derived ?? 'none'}`, declared);
        if (derived !== null) {
          await link(id, primaryOf[derived], ['stores']);
        }
      }
    }
    await recomputePrimaryAssetReach(services, tenantId);

    const page = await as().supportingAssets.listSupportingAssets({
      page: 1, limit: 50, search: null, source: null, mappedToOrganizationId: null, membershipOrganizationId: null, sortBy: 'criticality', sortDesc: true,
    });

    const rankOf = (item: (typeof page.items)[number]) => ASSET_CRITICALITY_SEVERITY[retainedCriticalityOfLevel(item.criticality, item.derivedCriticality.level).criticality];
    const expected = page.items.toSorted((a, b) => rankOf(b) - rankOf(a) || a.id.localeCompare(b.id));
    expect(page.items).toHaveLength(ASSET_CRITICALITY_VALUES.length * (DECLARED_CRITICALITY_VALUES.length + 1));
    expect(page.items.map((item) => item.id)).toEqual(expected.map((item) => item.id));
  });

  it('should read the derived level beside the declared criticality on a CVE\'s affected assets, and sort them by the highest of the two', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high' });
    const declaredLow = await createSupportingAsset('Declared low but derived very high', 'low');
    const declaredHigh = await createSupportingAsset('Declared high', 'high');
    await link(declaredLow, payroll, ['stores']);
    await recomputePrimaryAssetReach(services, tenantId);
    const cveRowId = uuidv7();
    const cveId = 'CVE-2024-3094';
    await db.insert(cve).values([{ id: cveRowId, tenantId, cveId }]);
    for (const supportingAssetId of [declaredHigh, declaredLow]) {
      await as().supportingAssets.createEvidence({ id: uuidv7(), supportingAssetId, cve: { rowId: cveRowId }, userId: adminUserId });
    }

    const page = await as().supportingAssets.listAffectedAssets({ flaw: { cveId }, page: 1, limit: 10, sortBy: 'assetCriticality', sortDesc: true });

    expect(page.items.map((item) => [item.supportingAssetId, item.assetCriticality, item.assetDerivedCriticality])).toEqual([
      [declaredLow, 'low', 'very_high'],
      [declaredHigh, 'high', null],
    ]);
  });

  it('should read the derived level beside the declared criticality on an asset\'s findings and on the dependency graph', async () => {
    const payroll = await createPrimaryAsset('Payroll', { confidentiality: 'very_high' });
    const server = await createSupportingAsset('Declared low but derived very high', 'low');
    await link(server, payroll, ['stores']);
    await recomputePrimaryAssetReach(services, tenantId);
    const cveRowId = uuidv7();
    await db.insert(cve).values([{ id: cveRowId, tenantId, cveId: 'CVE-2024-3094' }]);
    await as().supportingAssets.createEvidence({ id: uuidv7(), supportingAssetId: server, cve: { rowId: cveRowId }, userId: adminUserId });

    const findings = await as().findingScore.listAssetFindings({
      supportingAssetId: server, page: 1, limit: 10, state: null, mitreTechniqueExternalId: null, expectationType: null, search: null, sortBy: 'name', sortDesc: false,
    });
    const graph = await as().assetDependencies.getPrimaryAssetDependencyGraph(payroll, 1);

    expect(findings.items.map((item) => [item.assetCriticality, item.assetDerivedCriticality])).toEqual([['low', 'very_high']]);
    expect(graph.assets.find((asset) => asset.id === server)).toMatchObject({ criticality: 'low', derivedCriticality: 'very_high' });
  });

  it('should not read another tenant\'s derived levels', async () => {
    const otherTenantId = await createTenant(services, adminUserId);
    const otherOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId } as const satisfies EventOrigin;
    const otherOrganizationId = uuidv7();
    await as(otherOrigin).organizations.createOrganizations([{ id: otherOrganizationId, name: 'Foreign Org' }]);
    const foreignPrimary = await createPrimaryAsset('Foreign payroll', { confidentiality: 'very_high' }, otherOrigin, otherOrganizationId);
    const foreignAsset = await createSupportingAsset('Foreign server', undefined, otherOrigin);
    await link(foreignAsset, foreignPrimary, ['stores'], otherOrigin);
    await recomputePrimaryAssetReach(services, otherTenantId);

    expect(await as(otherOrigin).supportingAssets.getSupportingAsset(foreignAsset)).toMatchObject({ derivedCriticality: { level: 'very_high' } });
    expect(await as().supportingAssets.getSupportingAsset(foreignAsset)).toBeNull();
  });
});
