import type { EventOrigin } from '@app/module';
import { knownSources } from '@app/module';
import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { weaknessMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('the names a pushed finding and a pushed asset are shown and filtered by', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let xtmOneAssetId: string;
  let acmeAssetId: string;

  const read = () => services.withOrigin(adminOrigin);

  const findingsFrom = (source: string | null) => read().findingScore.listScoredFindings({
    page: 1, limit: 50, state: null, source, type: null, mappedToOrganizationId: null, sortBy: 'score', sortDesc: true,
  });

  const assetsFrom = async (filter: { source?: string, findingSource?: string }) => (await read().supportingAssets.listSupportingAssets({
    page: 1, limit: 50, search: null, source: filter.source ?? null, findingSource: filter.findingSource ?? null,
    mappedToOrganizationId: null, membershipOrganizationId: null, sortBy: 'name', sortDesc: false,
  })).items.map((asset) => ({ id: asset.id, findingSourceNames: asset.findingSourceNames }));

  beforeEach(async () => {
    await truncateAllTables(db);
    ({ origin: adminOrigin, tenantId } = await createTenantWithAdmin(services));

    const [pushed] = await read().supportingAssets.upsertPushedAssets([{ sourceAssetId: 'xtm-host-1', categoryId: 'host', name: 'acme-core-db-01', properties: { hostname: 'acme-core-db-01' } }]);
    xtmOneAssetId = pushed.supportingAssetId;
    await read().supportingAssets.upsertPushedEvidence([
      { source: 'wiz', externalId: 'w-1', asset: { sourceAssetId: 'xtm-host-1' }, weakness: 'Storage bucket allows public read', status: 'open', observedAt: new Date() },
      { source: 'github', externalId: 'g-1', asset: { sourceAssetId: 'xtm-host-1' }, weakness: 'Branch protection disabled', status: 'open', observedAt: new Date() },
    ]);

    acmeAssetId = uuidv7();
    await read().supportingAssets.createSupportingAsset({ id: acmeAssetId, name: 'pay-gw-01', exposure: 'unknown', categoryId: 'host' });
    const registered = await read().findingSources.registerOutsideSource({ sourceType: 'acme', closesItself: true });
    const acme = services.withOrigin({ type: 'connector', serviceAccountId: registered.serviceAccountId, tenantId });
    const answers = await acme.supportingAssets.applyOutsideMessages({ id: registered.id, sourceType: 'acme', closesItself: true }, [
      { ...weaknessMessage({ id: 'q-1', assetId: acmeAssetId, observedAt: new Date(), name: 'TLS 1.0 enabled' }), subSource: 'qualys' },
    ]);
    expect(answers.map((item) => item.answer.outcome)).toEqual(['accepted']);
  });

  it('should name each pushed finding by the source that pushed it, then by the scanner behind it', async () => {
    const findings = await findingsFrom(null);

    expect(findings.items.map((finding) => finding.sources).sort()).toEqual([
      ['acme', 'qualys'],
      ['xtm_one', 'github'],
      ['xtm_one', 'wiz'],
    ]);
  });

  it('should count and filter the findings under every one of those names, and none as set by a user', async () => {
    expect(await read().findingScore.getFindingCountsBySource()).toEqual([
      { source: 'acme', findingCount: 1 },
      { source: 'github', findingCount: 1 },
      { source: 'qualys', findingCount: 1 },
      { source: 'wiz', findingCount: 1 },
      { source: 'xtm_one', findingCount: 2 },
    ]);
    expect((await findingsFrom('xtm_one')).total).toBe(2);
    expect((await findingsFrom('wiz')).items.map((finding) => finding.sources)).toEqual([['xtm_one', 'wiz']]);
    expect((await findingsFrom('qualys')).items.map((finding) => finding.sources)).toEqual([['acme', 'qualys']]);
    expect((await findingsFrom('user')).total).toBe(0);
  });

  it('should name a pushed finding\'s observation by its sender and its tool on the finding\'s page', async () => {
    const [wizFinding] = (await findingsFrom('wiz')).items;
    const detail = await read().supportingAssets.getEvidenceDetail(wizFinding.evidenceId);

    expect(detail?.sources.map((source) => [source.sourceName, source.subSourceName])).toEqual([['xtm_one', 'wiz']]);
  });

  it('should show a pushed asset with the source that pushed it apart from the sources of its findings, and the dates of its pushes', async () => {
    const asset = await read().supportingAssets.getSupportingAsset(xtmOneAssetId);

    expect(asset?.sources.map((source) => source.source)).toEqual(['xtm_one']);
    expect(asset?.findingSourceNames).toEqual(['github', 'wiz', 'xtm_one']);
    expect(asset?.firstSeenAt).toBeInstanceOf(Date);
    expect(asset?.lastSeenAt).toBeInstanceOf(Date);
  });

  it('should count and filter the assets by their own source', async () => {
    expect(await read().supportingAssets.getAssetCountsBySource()).toEqual([
      { source: 'xtm_one', assetCount: 1 },
      { source: 'user', assetCount: 1 },
    ]);
    expect((await assetsFrom({ source: 'xtm_one' })).map((asset) => asset.id)).toEqual([xtmOneAssetId]);
    expect((await assetsFrom({ source: 'wiz' })).map((asset) => asset.id)).toEqual([]);
  });

  it('should count and filter the assets by the sources of their findings', async () => {
    expect(await read().supportingAssets.getAssetCountsByFindingSource()).toEqual([
      { source: 'acme', assetCount: 1 },
      { source: 'github', assetCount: 1 },
      { source: 'qualys', assetCount: 1 },
      { source: 'wiz', assetCount: 1 },
      { source: 'xtm_one', assetCount: 1 },
    ]);
    expect(await assetsFrom({ findingSource: 'wiz' })).toEqual([{ id: xtmOneAssetId, findingSourceNames: ['github', 'wiz', 'xtm_one'] }]);
    expect(await assetsFrom({ findingSource: 'qualys' })).toEqual([{ id: acmeAssetId, findingSourceNames: ['acme', 'qualys'] }]);
  });

  it('should keep every name the tenant was reported under as a source, once, with the logo XTM One shows for it', async () => {
    const held = await db.select({ name: knownSources.name, logo: knownSources.logo }).from(knownSources).where(eq(knownSources.tenantId, tenantId)).orderBy(asc(knownSources.name));

    expect(held).toEqual([
      { name: 'acme', logo: null },
      { name: 'github', logo: '/img/sources/github.svg' },
      { name: 'qualys', logo: '/img/sources/qualys.svg' },
      { name: 'wiz', logo: '/img/sources/wiz.svg' },
      { name: 'xtm_one', logo: null },
    ]);
  });
});
