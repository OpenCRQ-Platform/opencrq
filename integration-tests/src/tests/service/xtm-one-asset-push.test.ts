import type { ConnectorAssetInput, EventOrigin, PushedAssetInput } from '@app/module';
import { cve, supportingAssets, supportingAssetSources } from '@app/module';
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
  let adminUserId: string;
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

  const push = (assets: Array<PushedAssetInput>) => services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets(assets);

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
    adminUserId = setup.userId;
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
      openaevHost('oaev-1', 'srv-01.corp.example', { hardwareUuid: '11111111-1111-1111-1111-111111111111' }),
    ]);

    const [item] = await push([pushedHost('xtm-1', 'srv-01.corp.example', { hardwareUuid: '22222222-2222-2222-2222-222222222222' })]);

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

  it('keeps a pushed-only asset a person entered a finding on, though the entry was closed since', async () => {
    await push([pushedHost('xtm-1', 'srv-01.corp.example')]);
    const [{ id: assetId }] = await db.select({ id: supportingAssets.id }).from(supportingAssets).where(eq(supportingAssets.tenantId, tenantId));
    const cveRowId = uuidv7();
    await db.insert(cve).values({ id: cveRowId, tenantId, cveId: 'CVE-2024-1111' });
    const evidenceId = uuidv7();
    const scoped = services.withOrigin(adminOrigin);
    await scoped.supportingAssets.createEvidence({ id: evidenceId, supportingAssetId: assetId, cve: { rowId: cveRowId }, userId: adminUserId });
    await scoped.supportingAssets.closeEvidenceEntry({ evidenceId, userId: adminUserId });

    expect(await scoped.supportingAssets.withdrawPushedAssets(['xtm-1'])).toEqual({ sources: 1, assets: 0 });
    expect(await assetCount()).toBe(1);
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

    const applied = await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: false });

    expect(applied.report).toEqual([expect.objectContaining({ survivor: expect.objectContaining({ id: openaevAssetId }) })]);
    expect(await assetCount()).toBe(1);
    expect(await resolve()).toEqual([{ sourceAssetId: 'dmz-1', supportingAssetId: openaevAssetId }]);
    // A fresh push of a new copy joins the host on its name: nothing is created.
    const [item] = await push([{ sourceAssetId: 'dmz-2', categoryId: 'host', name: 'AIR-DMZ.dev.example', properties: { hostname: 'AIR-DMZ.dev.example.' } }]);
    expect(item).toEqual({ sourceAssetId: 'dmz-2', supportingAssetId: openaevAssetId, outcome: 'matched' });
    expect(await assetCount()).toBe(1);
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
