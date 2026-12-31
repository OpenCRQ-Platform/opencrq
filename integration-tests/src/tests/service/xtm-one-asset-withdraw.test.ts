import type { ConnectorAssetInput, EventOrigin, PushedAssetInput } from '@app/module';
import { assetGroupMembers, supportingAssets, supportingAssetSources, supportingAssetTags, supportToPrimaryLinks, tags } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/** opencrq #1099: what XTM One pushed on an asset never keeps it once XTM One withdraws it. */
describe('XTM One asset withdrawal', () => {
  let adminOrigin: EventOrigin;
  let serviceOrigin: EventOrigin;
  let jobOrigin: EventOrigin;
  let tenantId: string;
  let userId: string;
  let connectorId: string;
  let primaryAssetId: string;

  const as = (origin: EventOrigin) => services.withOrigin(origin);
  const assets = (origin: EventOrigin = adminOrigin) => as(origin).supportingAssets;

  const pushedHost = (name: string): PushedAssetInput => ({
    sourceAssetId: name,
    categoryId: 'host',
    name,
    properties: { hostname: name, macAddresses: [`02:00:00:00:00:0${name.at(-1)}`] },
    tags: ['Production', 'Paris'],
    groups: [{ name: 'Servers' }],
  });

  const push = async (name: string, origin: EventOrigin = adminOrigin) =>
    (await assets(origin).upsertPushedAssets([pushedHost(name)])).items[0].supportingAssetId;
  const withdraw = (name: string) => assets().withdrawPushedAssets([name]);
  const purge = () => assets(jobOrigin).purgeWithdrawnPushLeftovers();
  const isHeld = async (id: string) => (await db.select().from(supportingAssets).where(eq(supportingAssets.id, id))).length === 1;

  const tagLinksOf = async (id: string) => (await db
    .select({ name: tags.name, pushedByXtmOne: supportingAssetTags.pushedByXtmOne })
    .from(supportingAssetTags)
    .innerJoin(tags, eq(tags.id, supportingAssetTags.tagId))
    .where(eq(supportingAssetTags.supportingAssetId, id)))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const membershipSourcesOf = async (id: string) => (await db
    .select({ source: assetGroupMembers.source })
    .from(assetGroupMembers)
    .where(eq(assetGroupMembers.supportingAssetId, id)))
    .map((row) => row.source);

  /** What a withdrawal of an earlier version left: the observation gone, everything pushed still there. */
  const leaveBehind = (id: string) => db.delete(supportingAssetSources).where(eq(supportingAssetSources.supportingAssetId, id));

  const createThroughApi = async (origin: EventOrigin, id: string) => {
    await assets(origin).createSupportingAsset({ id, name: 'Created', description: null, exposure: 'unknown', categoryId: 'host', tagNames: ['Production'] });
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    userId = setup.userId;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await as(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await as(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await as(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    serviceOrigin = { type: 'connector', serviceAccountId, tenantId };
    jobOrigin = { type: 'job', tenantId, jobKind: 'withdrawn-assets-purge', interactive: false };
    const organizationId = uuidv7();
    await as(adminOrigin).organizations.createOrganizations([{ id: organizationId, name: 'Org' }]);
    primaryAssetId = uuidv7();
    await as(adminOrigin).primaryAssets.createPrimaryAsset({ id: primaryAssetId, organizationId, name: 'Billing', description: null, ownerId: null, businessValueCategoryIds: [] });
  });

  it.each([
    ['a person\'s token', () => adminOrigin],
    ['a service account', () => serviceOrigin],
  ])('files a push signed by %s as XTM One\'s, and deletes the asset on withdrawal', async (_, origin) => {
    const id = await push('srv-1', origin());
    expect(await tagLinksOf(id)).toEqual([{ name: 'Paris', pushedByXtmOne: true }, { name: 'Production', pushedByXtmOne: true }]);
    expect(await membershipSourcesOf(id)).toEqual(['xtm_one']);

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 1 });

    expect(await isHeld(id)).toBe(false);
  });

  it('keeps an asset a person tagged, with that tag alone', async () => {
    const id = await push('srv-1');
    await assets().updateSupportingAsset(id, { tagNames: ['Mine'] });

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 0 });

    expect(await tagLinksOf(id)).toEqual([{ name: 'Mine', pushedByXtmOne: false }]);
    expect(await membershipSourcesOf(id)).toEqual([]);
  });

  it('keeps an asset on a tag both a person and XTM One set', async () => {
    const id = await push('srv-1');
    await assets().updateSupportingAsset(id, { tagNames: ['Production'] });
    await push('srv-1');

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 0 });

    expect(await tagLinksOf(id)).toEqual([{ name: 'Production', pushedByXtmOne: false }]);
  });

  // A push signed with a person's token used to store its tags as that person's: nothing tells such a
  // link from one the person typed, so it still counts as theirs.
  it('keeps an asset whose pushed tags an earlier version stored as a person\'s', async () => {
    const id = await push('srv-1');
    await db.update(supportingAssetTags).set({ pushedByXtmOne: false }).where(eq(supportingAssetTags.supportingAssetId, id));
    await push('srv-1');

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 0 });

    expect((await tagLinksOf(id)).every((link) => !link.pushedByXtmOne)).toBe(true);
    expect(await purge()).toBe(0);
  });

  it.each<[string, (id: string) => Promise<unknown>]>([
    ['an owner', (id) => assets().updateSupportingAsset(id, { ownerId: userId })],
    ['a value set by hand', (id) => assets().updateSupportingAsset(id, { criticality: 'high' })],
    ['a link to a primary asset', (id) => as(adminOrigin).assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId: id, primaryAssetId, roles: ['stores'] }])],
  ])('keeps an asset a person gave %s', async (_, invest) => {
    const id = await push('srv-1');
    await invest(id);

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 0 });

    expect(await isHeld(id)).toBe(true);
  });

  it('deletes an asset whose owner was only resolved from a name', async () => {
    const id = await push('srv-1');
    await db.update(supportingAssets).set({ ownerId: userId, ownerSource: 'resolved' }).where(eq(supportingAssets.id, id));

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 1 });
  });

  it('deletes an asset only a dependency rule linked', async () => {
    const id = await push('srv-1');
    await as(adminOrigin).assetDependencies.createDependencyRule({
      name: 'Hosts', primaryAssetId, roles: ['processes'], enabled: true,
      categoryId: 'host', subcategoryId: null, namePattern: null, namePatternKind: null, tagId: null, source: null,
    });
    await as({ type: 'job', tenantId, jobKind: 'dependency-rules-apply', interactive: false }).assetDependencies.applyDependencyRules();
    expect(await db.select().from(supportToPrimaryLinks).where(eq(supportToPrimaryLinks.supportingAssetId, id))).toHaveLength(1);

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 1 });
  });

  it('keeps an asset a connector still reports, without what XTM One pushed', async () => {
    const reported: ConnectorAssetInput = {
      sourceAssetId: 'oaev-1',
      categoryId: 'host',
      connectorId,
      source: 'openaev',
      name: 'From OpenAEV',
      properties: { family: 'machine', hostname: 'srv-1', macAddresses: ['02:00:00:00:00:01'] },
    };
    const id = (await assets(serviceOrigin).bulkUpsertAssets([reported])).get('oaev-1')!;
    expect(await push('srv-1')).toBe(id);

    expect(await withdraw('srv-1')).toEqual({ sources: 1, assets: 0 });

    expect(await tagLinksOf(id)).toEqual([]);
    expect(await membershipSourcesOf(id)).toEqual([]);
    expect((await assets().getSupportingAsset(id))!.name).toBe('From OpenAEV');
  });

  it('deletes an asset only pushed tags are left on when its connector leaves', async () => {
    const reported: ConnectorAssetInput = { sourceAssetId: 'oaev-1', categoryId: 'host', connectorId, source: 'openaev', name: 'From OpenAEV' };
    const id = (await assets(serviceOrigin).bulkUpsertAssets([reported])).get('oaev-1')!;
    await assets(serviceOrigin).updateSupportingAsset(id, { tagNames: ['Production'] });

    expect(await assets(serviceOrigin).retireConnectorSources({ connectorId, sourceAssetIds: ['oaev-1'] })).toEqual({ sources: 1, assets: 1 });
  });

  it('purges what an earlier withdrawal left, once, and nothing a person made or put something into', async () => {
    const leftover = await push('srv-1');
    await leaveBehind(leftover);
    const invested = await push('srv-2');
    await assets().updateSupportingAsset(invested, { tagNames: ['Mine'] });
    await leaveBehind(invested);
    const live = await push('srv-3');
    const grouped = await push('srv-4');
    await assets().updateSupportingAsset(grouped, { groups: [{ name: 'My group' }] });
    await leaveBehind(grouped);
    const byHand = await createThroughApi(adminOrigin, uuidv7());
    const byAgent = await createThroughApi(serviceOrigin, crypto.randomUUID());

    expect(await purge()).toBe(1);

    expect(await isHeld(leftover)).toBe(false);
    expect(await Promise.all([invested, live, grouped, byHand, byAgent].map(isHeld))).toEqual([true, true, true, true, true]);
    expect(await purge()).toBe(0);
  });

  it('is purged by its job alone', async () => {
    await expect(assets().purgeWithdrawnPushLeftovers()).rejects.toThrow('purged by their job alone');
  });
});
