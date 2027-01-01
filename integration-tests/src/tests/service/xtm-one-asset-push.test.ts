import type { ConnectorAssetInput, EventOrigin, PushedAssetInput } from '@app/module';
import { supportingAssetMachineProperties, supportingAssets, supportingAssetSources } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/** opencrq #669: an XTM One push resolves through the identity matcher instead of duplicating. */
describe('XTM One asset push', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let openaevOrigin: EventOrigin;
  let openaevConnectorId: string;

  /**
   * The network card both sides know a host by. The matcher never merges on a bare hostname (tier 3
   * needs a platform and an address overlap, and XTM One sends no platform), so the host carries the
   * MAC an OpenAEV agent and XTM One both report: the realistic join, and the one the veto guards.
   */
  const macOf = (hostname: string) => `02:00:00:00:00:${hostname.slice(4, 6)}`;

  const openaevHost = (sourceAssetId: string, hostname: string, extra: Record<string, string> = {}): ConnectorAssetInput => ({
    sourceAssetId,
    categoryId: 'host',
    connectorId: openaevConnectorId,
    source: 'openaev',
    name: hostname,
    properties: { family: 'machine', hostname, macAddresses: [macOf(hostname)], ...extra },
  });

  const pushedHost = (sourceAssetId: string, hostname: string, extra: PushedAssetInput['properties'] = {}): PushedAssetInput => ({
    sourceAssetId,
    categoryId: 'host',
    name: hostname,
    criticality: 'high',
    properties: { hostname, macAddresses: [macOf(hostname)], ...extra },
  });

  const push = async (assets: Array<PushedAssetInput>) => (await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets(assets)).items;

  const assetCount = async () => (await db.select({ id: supportingAssets.id }).from(supportingAssets).where(eq(supportingAssets.tenantId, tenantId))).length;

  const originsOf = async (assetId: string) => (await db
    .select({ origin: supportingAssetSources.origin })
    .from(supportingAssetSources)
    .where(eq(supportingAssetSources.supportingAssetId, assetId)))
    .map((row) => row.origin)
    .sort();

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    const scoped = services.withOrigin(adminOrigin);
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    openaevConnectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    openaevOrigin = { type: 'connector', serviceAccountId, tenantId };
  });

  it('joins the asset OpenAEV already reports: one asset, two sources', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([openaevHost('oaev-1', 'srv-01.corp.example')]);
    const openaevAssetId = ids.get('oaev-1')!;

    const [item] = await push([pushedHost('xtm-1', 'srv-01.corp.example')]);

    expect(item).toEqual({ sourceAssetId: 'xtm-1', supportingAssetId: openaevAssetId, outcome: 'matched' });
    expect(await assetCount()).toBe(1);
    expect(await originsOf(openaevAssetId)).toEqual(['connector', 'xtm_one']);
  });

  it('creates nothing on a second push of the same batch', async () => {
    const first = await push([pushedHost('xtm-1', 'srv-01.corp.example'), pushedHost('xtm-2', 'srv-02.corp.example')]);
    expect(first.map((item) => item.outcome)).toEqual(['created', 'created']);
    expect(await assetCount()).toBe(2);

    const second = await push([pushedHost('xtm-1', 'srv-01.corp.example'), pushedHost('xtm-2', 'srv-02.corp.example')]);

    expect(second.map((item) => item.outcome)).toEqual(['updated', 'updated']);
    expect(second.map((item) => item.supportingAssetId)).toEqual(first.map((item) => item.supportingAssetId));
    expect(await assetCount()).toBe(2);
  });

  it('lets a later OpenAEV observation of a pushed host merge into it', async () => {
    const [item] = await push([pushedHost('xtm-1', 'srv-01.corp.example')]);
    expect(item.outcome).toBe('created');

    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([openaevHost('oaev-1', 'srv-01.corp.example')]);

    expect(ids.get('oaev-1')).toBe(item.supportingAssetId);
    expect(await assetCount()).toBe(1);
  });

  it('keeps apart a host a stronger identifier disagrees on', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      openaevHost('oaev-1', 'srv-01.corp.example', { hardwareUuid: '4C4C4544-0051-3510-8052-B4C04F4A5931' }),
    ]);

    const [item] = await push([pushedHost('xtm-1', 'srv-01.corp.example', { hardwareUuid: '4C4C4544-0051-3510-8052-B4C04F4A5932' })]);

    expect(item.outcome).toBe('created');
    expect(item.supportingAssetId).not.toBe(ids.get('oaev-1'));
    expect(await assetCount()).toBe(2);
  });

  it('withdraws only XTM One observation: an asset OpenAEV reports stays, a pushed-only one goes', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([openaevHost('oaev-1', 'srv-01.corp.example')]);
    const openaevAssetId = ids.get('oaev-1')!;
    await push([pushedHost('xtm-1', 'srv-01.corp.example'), pushedHost('xtm-2', 'srv-02.corp.example')]);
    expect(await assetCount()).toBe(2);

    const withdrawn = await services.withOrigin(adminOrigin).supportingAssets.withdrawPushedAssets(['xtm-1', 'xtm-2']);

    expect(withdrawn).toEqual({ sources: 2, assets: 1 });
    expect(await assetCount()).toBe(1);
    expect(await originsOf(openaevAssetId)).toEqual(['connector']);
  });

  // opencrq #767: XTM One reads the same OpenAEV assets the connector reads, so the record it names in
  // `sameAs` joins the OpenAEV asset whatever the family, and an application joins on its address.
  it('joins a host, a web app and a repository OpenAEV reports through sameAs, and creates nothing on a second push', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      // A laptop with a short name and no MAC: no machine tier joins it.
      { sourceAssetId: 'oaev-host', categoryId: 'host', connectorId: openaevConnectorId, source: 'openaev', name: 'Some-MacBook-Air', properties: { family: 'machine', hostname: 'Some-MacBook-Air' } },
      { sourceAssetId: 'oaev-web', categoryId: 'web_application', connectorId: openaevConnectorId, source: 'openaev', name: 'kibana.corp.example' },
      { sourceAssetId: 'oaev-repo', categoryId: 'source_code', connectorId: openaevConnectorId, source: 'openaev', name: 'Corp/platform: CI' },
    ]);
    const pushed: Array<PushedAssetInput> = [
      { sourceAssetId: 'xtm-host', categoryId: 'host', name: 'Some-MacBook-Air', properties: { hostname: 'Some-MacBook-Air' }, sameAs: [{ source: 'openaev', sourceAssetId: 'oaev-host' }] },
      { sourceAssetId: 'xtm-web', categoryId: 'web_application', name: 'kibana.corp.example', sameAs: [{ source: 'openaev', sourceAssetId: 'oaev-web' }] },
      { sourceAssetId: 'xtm-repo', categoryId: 'source_code', name: 'Corp/platform: CI', sameAs: [{ source: 'openaev', sourceAssetId: 'oaev-repo' }] },
    ];

    const first = await push(pushed);

    expect(first).toEqual([
      { sourceAssetId: 'xtm-host', supportingAssetId: ids.get('oaev-host'), outcome: 'matched' },
      { sourceAssetId: 'xtm-web', supportingAssetId: ids.get('oaev-web'), outcome: 'matched' },
      { sourceAssetId: 'xtm-repo', supportingAssetId: ids.get('oaev-repo'), outcome: 'matched' },
    ]);
    expect(await assetCount()).toBe(3);

    const second = await push(pushed);

    expect(second.map((item) => item.outcome)).toEqual(['updated', 'updated', 'updated']);
    expect(await assetCount()).toBe(3);
  });

  it('joins a web application pushed by URL onto the one OpenAEV names by FQDN, with no sameAs', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      { sourceAssetId: 'oaev-web', categoryId: 'web_application', connectorId: openaevConnectorId, source: 'openaev', name: 'kibana.corp.example' },
    ]);

    const [item] = await push([{ sourceAssetId: 'xtm-web', categoryId: 'web_application', name: 'Kibana', url: 'https://kibana.corp.example/' }]);

    expect(item).toEqual({ sourceAssetId: 'xtm-web', supportingAssetId: ids.get('oaev-web'), outcome: 'matched' });
    expect(await assetCount()).toBe(1);
  });

  describe('a container package, no URL and no sameAs', () => {
    const openaevPackage = (sourceAssetId: string, name: string): ConnectorAssetInput => ({ sourceAssetId, categoryId: 'source_code', connectorId: openaevConnectorId, source: 'openaev', name });
    const pushedPackage = (sourceAssetId: string, name: string): PushedAssetInput => ({ sourceAssetId, categoryId: 'source_code', name });
    const sync = (assets: Array<ConnectorAssetInput>) => services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets(assets);

    it('is one asset when the push comes before the OpenAEV sync', async () => {
      const [item] = await push([pushedPackage('xtm-1', 'Acme/app/image-a (container)')]);

      const ids = await sync([openaevPackage('oaev-1', 'Acme/app/image-a (container)')]);

      expect(ids.get('oaev-1')).toBe(item.supportingAssetId);
      expect(await assetCount()).toBe(1);
      expect(await originsOf(item.supportingAssetId)).toEqual(['connector', 'xtm_one']);
    });

    it('is one asset when the OpenAEV sync comes first, and another package of its path stays apart', async () => {
      const ids = await sync([openaevPackage('oaev-1', 'Acme/app/image-a (container)')]);

      const items = await push([pushedPackage('xtm-1', 'acme/app/image-a (container)'), pushedPackage('xtm-2', 'Acme/app/image-a (npm)'), pushedPackage('xtm-3', 'Acme/app/image-a')]);

      expect(items.map((item) => item.outcome)).toEqual(['matched', 'created', 'created']);
      expect(items[0].supportingAssetId).toBe(ids.get('oaev-1'));
      expect(await assetCount()).toBe(3);
    });

    it('is listed by the dry run when its two copies are already on file, the OpenAEV asset as survivor', async () => {
      const ids = await sync([openaevPackage('oaev-1', 'Acme/app/image-a (container)')]);
      const duplicateId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: duplicateId, name: 'Acme/app/image-a (container)', categoryId: 'source_code', exposure: 'unknown' });
      await db.insert(supportingAssetSources).values({
        id: uuidv7(), supportingAssetId: duplicateId, tenantId, connectorId: null, origin: 'xtm_one', sourceAssetId: 'xtm_one:package-1',
        reportedName: 'Acme/app/image-a (container)', reportedCategoryId: 'source_code', reportedExposure: 'unknown', reportedCriticality: 'unknown',
      });

      const plan = await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: true });

      expect(plan.report).toEqual([expect.objectContaining({
        survivor: expect.objectContaining({ id: ids.get('oaev-1') }),
        duplicates: [expect.objectContaining({ id: duplicateId, joinedBy: 'applicationAddress' })],
      })]);
      expect(await assetCount()).toBe(2);
    });
  });

  it('folds a duplicate the push made before the matcher existed into the OpenAEV asset, dry run first, then idempotent', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      { sourceAssetId: 'oaev-web', categoryId: 'web_application', connectorId: openaevConnectorId, source: 'openaev', name: 'kibana.corp.example' },
    ]);
    const openaevAssetId = ids.get('oaev-web')!;
    // The duplicate as the old push left it: an asset of its own carrying only the XTM One observation.
    const duplicateId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: duplicateId, name: 'kibana.corp.example', categoryId: 'web_application', exposure: 'unknown' });
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), supportingAssetId: duplicateId, tenantId, connectorId: null, origin: 'xtm_one', sourceAssetId: 'xtm_one:web-1',
      reportedName: 'kibana.corp.example', reportedCategoryId: 'web_application', reportedExposure: 'unknown', reportedCriticality: 'unknown',
    });
    expect(await assetCount()).toBe(2);
    const dedupe = (dryRun: boolean) => services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun });

    const plan = await dedupe(true);
    expect(plan.assetsMerged).toBe(1);
    expect(plan.report[0]?.survivor.id).toBe(openaevAssetId);
    expect(await assetCount()).toBe(2);

    const applied = await dedupe(false);
    expect(applied.assetsMerged).toBe(1);
    expect(await assetCount()).toBe(1);
    expect(await originsOf(openaevAssetId)).toEqual(['connector', 'xtm_one']);

    // The next push finds its own observation on the survivor: updated, nothing created.
    const [item] = await push([{ sourceAssetId: 'web-1', categoryId: 'web_application', name: 'kibana.corp.example' }]);
    expect(item).toEqual({ sourceAssetId: 'web-1', supportingAssetId: openaevAssetId, outcome: 'updated' });
    expect((await dedupe(false)).assetsMerged).toBe(0);
  });

  // opencrq #769: a pushed host sharing only its hostname with the OpenAEV host is the same machine,
  // and XTM One reads where its asset went after the merge instead of updating the id merged away.
  it('folds a pushed host copy on its hostname and answers the survivor for the merged-away id', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      { sourceAssetId: 'oaev-dmz', categoryId: 'host', connectorId: openaevConnectorId, source: 'openaev', name: 'air-dmz.dev.example', properties: { family: 'machine', hostname: 'air-dmz.dev.example', platform: 'linux' } },
    ]);
    const openaevAssetId = ids.get('oaev-dmz')!;
    // The copy as the 11 Dec push left it: an asset of its own, the XTM One observation alone.
    const duplicateId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: duplicateId, name: 'air-dmz.dev.example', categoryId: 'host', exposure: 'unknown' });
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), supportingAssetId: duplicateId, tenantId, connectorId: null, origin: 'xtm_one', sourceAssetId: 'xtm_one:dmz-1',
      reportedName: 'air-dmz.dev.example', reportedCategoryId: 'host', reportedExposure: 'unknown', reportedCriticality: 'unknown',
    });
    const resolve = () => services.withOrigin(adminOrigin).supportingAssets.resolvePushedAssets(['dmz-1', 'never-pushed']);
    // The pushed observation's hostname row is what the name tier reads: push it once to write it.
    await push([{ sourceAssetId: 'dmz-1', categoryId: 'host', name: 'air-dmz.dev.example', properties: { hostname: 'air-dmz.dev.example' } }]);
    expect(await resolve()).toEqual([{ sourceAssetId: 'dmz-1', supportingAssetId: duplicateId }]);

    const dedupe = (input: { dryRun: boolean, survivorIds?: Array<string> }) => services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets(input);
    const group = expect.objectContaining({
      survivor: expect.objectContaining({ id: openaevAssetId }),
      duplicates: [expect.objectContaining({ id: duplicateId, joinedBy: 'hostname' })],
      nameOnly: true,
    });
    // A hostname alone proves nothing: the group is listed, and stays until a caller names it.
    const unnamed = await dedupe({ dryRun: false });
    expect(unnamed).toMatchObject({ groups: 1, assetsMerged: 0, report: [{ selected: false }] });
    expect(unnamed.report).toEqual([group]);
    expect(await assetCount()).toBe(2);

    const planned = await dedupe({ dryRun: true, survivorIds: [openaevAssetId] });
    expect(planned).toMatchObject({ groups: 1, assetsMerged: 1, report: [{ selected: true }] });
    expect(await assetCount()).toBe(2);

    const applied = await dedupe({ dryRun: false, survivorIds: [openaevAssetId] });

    expect(applied.assetsMerged).toBe(1);
    expect(applied.report).toEqual([group]);
    expect(await assetCount()).toBe(1);
    expect(await resolve()).toEqual([{ sourceAssetId: 'dmz-1', supportingAssetId: openaevAssetId }]);
    // A fresh push of a new copy joins the host on its name: nothing is created.
    const [item] = await push([{ sourceAssetId: 'dmz-2', categoryId: 'host', name: 'AIR-DMZ.dev.example', properties: { hostname: 'AIR-DMZ.dev.example.' } }]);
    expect(item).toEqual({ sourceAssetId: 'dmz-2', supportingAssetId: openaevAssetId, outcome: 'matched' });
    expect(await assetCount()).toBe(1);
  });

  it.each([['in one order', ['id-1', 'id-2']], ['in the other', ['id-2', 'id-1']]])('joins no machine to a host on a default name two of them carry, pushed %s', async (_, deviceIds) => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      { sourceAssetId: 'oaev-1', categoryId: 'host', connectorId: openaevConnectorId, source: 'openaev', name: 'macbook-pro', properties: { family: 'machine', hostname: 'macbook-pro' } },
    ]);

    const items = await push(deviceIds.map((directoryDeviceId) => ({
      sourceAssetId: directoryDeviceId, categoryId: 'host', name: 'macbook-pro', properties: { hostname: 'macbook-pro', directoryDeviceId },
    })));

    expect(items.map((item) => item.outcome)).toEqual(['created', 'created']);
    expect(items.map((item) => item.supportingAssetId)).not.toContain(ids.get('oaev-1'));
    expect(await assetCount()).toBe(3);
    expect((await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: true })).report).toEqual([]);
  });

  it('never joins two hosts on a placeholder serial, one stored before it was dropped included', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      { sourceAssetId: 'oaev-1', categoryId: 'host', connectorId: openaevConnectorId, source: 'openaev', name: 'desk-0058', properties: { family: 'machine', hostname: 'desk-0058', directoryDeviceId: 'id-1' } },
    ]);
    await db.update(supportingAssetMachineProperties).set({ hardwareUuid: 'Defaultstring' }).where(eq(supportingAssetMachineProperties.tenantId, tenantId));

    const [item] = await push([{ sourceAssetId: 'xtm-1', categoryId: 'host', name: 'desk-0099', properties: { hostname: 'desk-0099', hardwareUuid: 'Defaultstring', directoryDeviceId: 'id-2' } }]);

    expect(item.outcome).toBe('created');
    expect(item.supportingAssetId).not.toBe(ids.get('oaev-1'));
    await db.update(supportingAssetMachineProperties).set({ hardwareUuid: 'Defaultstring' }).where(eq(supportingAssetMachineProperties.tenantId, tenantId));
    expect((await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: true })).report).toEqual([]);
  });

  it('counts an XTM One criticality like a connector\'s: the most severe band of the sources wins', async () => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([
      { ...openaevHost('oaev-1', 'srv-01.corp.example'), criticality: 'low' },
    ]);
    const assetId = ids.get('oaev-1')!;

    const [item] = await push([pushedHost('xtm-1', 'srv-01.corp.example')]);
    expect(item.supportingAssetId).toBe(assetId);

    // opencrq #669: XTM One's stated band counts like a connector's, so OpenAEV's `low` and XTM One's
    // `high` resolve to `high`; only a person's manual value outranks the sources.
    const [row] = await db.select({ criticality: supportingAssets.criticality }).from(supportingAssets).where(eq(supportingAssets.id, assetId));
    expect(row.criticality).toBe('high');
    expect(await originsOf(assetId)).toEqual(['connector', 'xtm_one']);
  });
});
