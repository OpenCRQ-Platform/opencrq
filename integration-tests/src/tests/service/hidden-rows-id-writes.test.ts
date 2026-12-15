import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  cve,
  dependencyRules,
  dependencyRuleSuppressions,
  supportToPrimaryLinks,
  supportToSupportLinks,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinition } from '../../helpers/finding-definitions';

const services = createTestServices(db);

/**
 * A write keyed on an id the caller sends refuses a row on the TLP:RED asset `srv-red`, or its
 * finding, to a member cleared for nothing exactly as it refuses an id that names nothing. The
 * administrator, cleared for everything, writes the same rows.
 */
describe('Writes keyed on an id refuse the rows a member cannot read', () => {
  let admin: EventOrigin;
  let member: EventOrigin;
  let tenantId: string;
  let adminId: string;
  let red: string;
  let open: string;
  let primaryAssetId: string;
  let ruleId: string;
  let primaryLinkId: string;
  let supportLinkId: string;
  let providerLinkId: string;
  let openLinkId: string;
  let findingId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    admin = setup.origin;
    adminId = setup.userId;
    tenantId = setup.tenantId;
    member = (await createTenantUser(services, db, admin)).origin;
    const scoped = services.withOrigin(admin);
    const redMarking = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === 'TLP:RED')!.stixId;

    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    const input = (sourceAssetId: string, name: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
      sourceAssetId, categoryId: 'host', connectorId, source: 'openaev', name,
      ...(markingRefs ? { markingRefs } : {}),
      properties: { family: 'machine', hostname: `${name}.corp.example` },
    });
    const ids = await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).supportingAssets.bulkUpsertAssets([
      input('oaev-open', 'srv-open'),
      input('oaev-red', 'srv-red', [redMarking]),
    ]);
    open = ids.get('oaev-open')!;
    red = ids.get('oaev-red')!;

    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Test Organization' }]);
    primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Card Transaction Data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    ruleId = uuidv7();
    await db.insert(dependencyRules).values({ id: ruleId, tenantId, name: 'Card hosts', primaryAssetId, categoryId: 'host' });
    primaryLinkId = uuidv7();
    await db.insert(supportToPrimaryLinks).values({ id: primaryLinkId, tenantId, supportingAssetId: red, primaryAssetId, ruleId, roles: ['unknown'] });
    supportLinkId = uuidv7();
    providerLinkId = uuidv7();
    await scoped.assetDependencies.createSupportToSupportLinks([
      { id: supportLinkId, providerAssetId: open, dependentAssetId: red },
      { id: providerLinkId, providerAssetId: red, dependentAssetId: open },
    ]);
    openLinkId = uuidv7();
    await db.insert(supportToPrimaryLinks).values({ id: openLinkId, tenantId, supportingAssetId: open, primaryAssetId, roles: ['unknown'] });

    const cveRowId = uuidv7();
    await db.insert(cve).values({ id: cveRowId, tenantId, cveId: 'CVE-2026-0001' });
    findingId = uuidv7();
    await db.insert(assetEvidence).values(await withDefinition({ id: findingId, supportingAssetId: red, tenantId, cveId: cveRowId, userId: adminId }));
  });

  const dismiss = (origin: EventOrigin) => services.withOrigin(origin).supportingAssets.dismissEvidence({
    evidenceId: findingId,
    dismissalType: 'risk_accepted',
    reasonCode: 'wont_fix',
    reason: 'Checked by hand',
  });
  const linkRow = async () => (await db.select().from(supportToPrimaryLinks).where(eq(supportToPrimaryLinks.id, primaryLinkId)))[0];
  const historyRows = () => db.select().from(assetEvidenceHistory).where(eq(assetEvidenceHistory.assetEvidenceId, findingId));

  it('updateSupportToPrimaryLinks skips the link and leaves it a rule\'s', async () => {
    const outcome = await services.withOrigin(member).assetDependencies.updateSupportToPrimaryLinks([{ id: primaryLinkId, roles: ['stores'] }]);
    expect(outcome.skippedIds).toEqual([primaryLinkId]);
    expect(await linkRow()).toMatchObject({ roles: ['unknown'], ruleId });

    const asAdmin = await services.withOrigin(admin).assetDependencies.updateSupportToPrimaryLinks([{ id: primaryLinkId, roles: ['stores'] }]);
    expect(asAdmin.skippedIds).toEqual([]);
    expect(await linkRow()).toMatchObject({ roles: ['stores'], ruleId: null });
  });

  it('updateSupportToPrimaryLinks writes a visible link named in upper case', async () => {
    const outcome = await services.withOrigin(admin).assetDependencies.updateSupportToPrimaryLinks([{ id: primaryLinkId.toUpperCase(), roles: ['stores'] }]);
    expect(outcome.skippedIds).toEqual([]);
    expect(await linkRow()).toMatchObject({ roles: ['stores'] });
  });

  it('deleteSupportToPrimaryLinks keeps the link and records no suppression', async () => {
    await services.withOrigin(member).assetDependencies.deleteSupportToPrimaryLinks([primaryLinkId]);
    expect(await linkRow()).toBeDefined();
    expect(await db.select().from(dependencyRuleSuppressions)).toHaveLength(0);

    await services.withOrigin(admin).assetDependencies.deleteSupportToPrimaryLinks([primaryLinkId]);
    expect(await linkRow()).toBeUndefined();
    expect(await db.select().from(dependencyRuleSuppressions)).toHaveLength(1);
  });

  it('deleteSupportToSupportLinks keeps a dependency touching the asset at either end', async () => {
    const remaining = async () => (await db.select({ id: supportToSupportLinks.id }).from(supportToSupportLinks)).map((row) => row.id).toSorted();
    await services.withOrigin(member).assetDependencies.deleteSupportToSupportLinks([supportLinkId, providerLinkId]);
    expect(await remaining()).toEqual([supportLinkId, providerLinkId].toSorted());

    await services.withOrigin(admin).assetDependencies.deleteSupportToSupportLinks([supportLinkId, providerLinkId]);
    expect(await remaining()).toEqual([]);
  });

  it('a batch mixing a visible link, a hidden one and an unknown id writes only the visible one', async () => {
    const unknownId = uuidv7();
    const asMember = services.withOrigin(member).assetDependencies;
    const outcome = await asMember.updateSupportToPrimaryLinks([
      { id: openLinkId, roles: ['stores'] },
      { id: primaryLinkId, roles: ['stores'] },
      { id: unknownId, roles: ['stores'] },
    ]);
    expect(outcome.skippedIds.toSorted()).toEqual([primaryLinkId, unknownId].toSorted());
    expect(await linkRow()).toMatchObject({ roles: ['unknown'], ruleId });

    await asMember.deleteSupportToPrimaryLinks([openLinkId, primaryLinkId, unknownId]);
    expect(await linkRow()).toBeDefined();
    const left = await db.select({ id: supportToPrimaryLinks.id }).from(supportToPrimaryLinks);
    expect(left.map((row) => row.id)).toEqual([primaryLinkId]);
    expect(await db.select().from(dependencyRuleSuppressions)).toHaveLength(1);
  });

  it('dismissEvidence and markEvidenceApplicable answer "Evidence not found" and write no history row', async () => {
    await expect(dismiss(member)).rejects.toThrow('Evidence not found');
    await expect(services.withOrigin(member).supportingAssets.markEvidenceApplicable({ evidenceId: findingId })).rejects.toThrow('Evidence not found');
    expect(await historyRows()).toHaveLength(0);

    await dismiss(admin);
    expect(await historyRows()).toHaveLength(1);
  });
});
