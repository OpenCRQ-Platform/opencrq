import type { EventOrigin, PushedEvidenceInput } from '@app/module';
import { assetEvidence, assetEvidenceSources, cve, supportingAssets } from '@app/module';
import { and, asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-71301';

/** opencrq #713: XTM One's findings land on the one finding per asset and CVE, as one more source. */
describe('XTM One evidence push', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let defenderOrigin: EventOrigin;
  let openaevOrigin: EventOrigin;
  let defenderId: string;
  let openaevId: string;

  const push = (findings: Array<PushedEvidenceInput>) => services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence(findings);
  const withdraw = (findings: Array<{ source: string, externalId: string }>) =>
    services.withOrigin(adminOrigin).supportingAssets.withdrawPushedEvidence(findings);

  const pushedHost = async (sourceAssetId: string, categoryId: 'host' | 'source_code' = 'host') => {
    const [item] = await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets([{
      sourceAssetId, categoryId, name: `asset ${sourceAssetId}`, criticality: 'high',
      ...(categoryId === 'source_code' ? { subcategoryId: 'code_repository' as const } : {}),
      ...(categoryId === 'host' ? { properties: { hostname: `${sourceAssetId}.corp.example` } } : {}),
    }]);
    return item.supportingAssetId;
  };

  const finding = (externalId: string, overrides: Partial<PushedEvidenceInput> = {}): PushedEvidenceInput => ({
    source: 'tenable',
    externalId,
    asset: { sourceAssetId: 'xtm-host-1' },
    cveId: CVE_ID,
    status: 'open',
    observedAt: new Date(),
    readsVersion: true,
    ...overrides,
  });

  const findingsOf = (supportingAssetId: string) => db
    .select({ id: assetEvidence.id, state: assetEvidence.currentState })
    .from(assetEvidence)
    .where(eq(assetEvidence.supportingAssetId, supportingAssetId));

  const sourcesOf = (assetEvidenceId: string) => db
    .select({ origin: assetEvidenceSources.origin, connectorId: assetEvidenceSources.connectorId, pushedSource: assetEvidenceSources.pushedSource })
    .from(assetEvidenceSources)
    .where(eq(assetEvidenceSources.assetEvidenceId, assetEvidenceId))
    .orderBy(asc(assetEvidenceSources.origin), asc(assetEvidenceSources.pushedSource));

  const connectorReport = (connector: 'defender' | 'openaev', supportingAssetId: string, cveRowId: string) => ({
    id: uuidv7(),
    evaluatedAt: new Date(),
    supportingAssetId,
    cveId: cveRowId,
    mitreTechniqueId: null,
    expectationType: null,
    isExposed: true,
    connectorId: connector === 'defender' ? defenderId : openaevId,
    sourceFindingId: `${supportingAssetId}:${CVE_ID}`,
    scope: connector === 'defender' ? '' : 'openaev-asset-1',
  });

  const cveRowId = async () => (await db.select({ id: cve.id }).from(cve)
    .where(and(eq(cve.tenantId, tenantId), eq(cve.cveId, CVE_ID))))[0].id;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const connectorOf = async (integration: 'microsoft_graph' | 'openaev') => {
      const serviceAccountId = uuidv7();
      await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${integration} bot` });
      await services.withOrigin(adminOrigin).integrationSettings.configureIntegration(integration, serviceAccountId);
      const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
      return { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId(integration))! };
    };
    ({ origin: defenderOrigin, id: defenderId } = await connectorOf('microsoft_graph'));
    ({ origin: openaevOrigin, id: openaevId } = await connectorOf('openaev'));
  });

  it('is idempotent on the source and external id: a second push adds nothing', async () => {
    const assetId = await pushedHost('xtm-host-1');

    const first = await push([finding('f-1')]);
    const second = await push([finding('f-1')]);

    expect(first.map((item) => item.outcome)).toEqual(['created']);
    expect(second.map((item) => item.outcome)).toEqual(['updated']);
    const findings = await findingsOf(assetId);
    expect(findings).toHaveLength(1);
    expect(await sourcesOf(findings[0].id)).toEqual([{ origin: 'xtm_one', connectorId: null, pushedSource: 'tenable' }]);
  });

  it('gives one finding with three sources when XTM One, Defender and OpenAEV report the same CVE', async () => {
    const assetId = await pushedHost('xtm-host-1');
    await push([finding('f-1')]);
    const cveId = await cveRowId();

    await services.withOrigin(defenderOrigin).supportingAssets.bulkUpsertEvidence([connectorReport('defender', assetId, cveId)]);
    await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertEvidence([connectorReport('openaev', assetId, cveId)]);

    const findings = await findingsOf(assetId);
    expect(findings).toHaveLength(1);
    const sources = await sourcesOf(findings[0].id);
    expect(sources.map((s) => s.origin).sort()).toEqual(['connector', 'connector', 'xtm_one']);
    expect(new Set(sources.map((s) => s.connectorId))).toEqual(new Set([defenderId, openaevId, null]));
  });

  it('joins a finding a connector already holds, answering matched', async () => {
    const assetId = await pushedHost('xtm-host-1');
    await services.withOrigin(adminOrigin).cve.upsertCves([{ cveId: CVE_ID }]);
    await services.withOrigin(defenderOrigin).supportingAssets.bulkUpsertEvidence([connectorReport('defender', assetId, await cveRowId())]);

    const [item] = await push([finding('f-1')]);

    expect(item).toMatchObject({ outcome: 'matched', supportingAssetId: assetId });
    expect(await findingsOf(assetId)).toHaveLength(1);
  });

  it('closes the finding only when its last source goes', async () => {
    const assetId = await pushedHost('xtm-host-1');
    await push([finding('f-1')]);
    await services.withOrigin(defenderOrigin).supportingAssets.bulkUpsertEvidence([connectorReport('defender', assetId, await cveRowId())]);

    const withdrawn = await withdraw([{ source: 'tenable', externalId: 'f-1' }]);

    expect(withdrawn).toEqual({ withdrawn: 1, closed: 0 });
    expect((await findingsOf(assetId))[0].state).toBe('applicable');

    const alone = await pushedHost('xtm-host-2');
    await push([finding('f-2', { asset: { sourceAssetId: 'xtm-host-2' } })]);
    expect(await withdraw([{ source: 'tenable', externalId: 'f-2' }])).toEqual({ withdrawn: 1, closed: 1 });
    expect((await findingsOf(alone))[0].state).toBe('dismissed');
    expect(await withdraw([{ source: 'tenable', externalId: 'f-2' }])).toEqual({ withdrawn: 0, closed: 0 });
  });

  it('answers asset_unknown for an asset the tenant does not hold, and writes nothing', async () => {
    const [item] = await push([finding('f-1', { asset: { supportingAssetId: uuidv7() } })]);

    expect(item.outcome).toBe('asset_unknown');
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence)).toHaveLength(0);
  });

  it('files a finding without a CVE as one weakness finding on its asset, refreshed and withdrawn by its key (opencrq #762)', async () => {
    const repositoryId = await pushedHost('xtm-repo-1', 'source_code');
    const weaknessFinding = (externalId: string): PushedEvidenceInput => ({
      source: 'github_code_scanning',
      externalId,
      asset: { sourceAssetId: 'xtm-repo-1' },
      weakness: 'codeql: js/sql-injection',
      status: 'open',
      observedAt: new Date(),
    });

    expect((await push([weaknessFinding('cs-1')])).map((item) => item.outcome)).toEqual(['created']);
    expect((await push([weaknessFinding('cs-1')])).map((item) => item.outcome)).toEqual(['updated']);
    expect((await push([weaknessFinding('cs-2')])).map((item) => item.outcome)).toEqual(['matched']);

    const rows = await db.select({
      cveId: assetEvidence.cveId,
      check: assetEvidence.misconfigurationCheck,
      kind: assetEvidence.misconfigurationKind,
      detail: assetEvidence.misconfigurationDetail,
    }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, repositoryId));
    expect(rows).toEqual([{ cveId: null, check: 'xtm-one-weakness', kind: 'xtm_one_weakness', detail: 'codeql: js/sql-injection' }]);

    expect(await withdraw([{ source: 'github_code_scanning', externalId: 'cs-1' }])).toEqual({ withdrawn: 1, closed: 0 });
    expect(await withdraw([{ source: 'github_code_scanning', externalId: 'cs-2' }])).toEqual({ withdrawn: 1, closed: 1 });
    expect((await findingsOf(repositoryId))[0].state).toBe('dismissed');
  });

  it('reads a pushed CVE or weakness its source fixed, and a pushed finding it withdrew, as resolved', async () => {
    const hostId = await pushedHost('xtm-host-1');
    const weakness = (externalId: string, status: 'open' | 'fixed'): PushedEvidenceInput => ({
      source: 'tenable', externalId, asset: { sourceAssetId: 'xtm-host-1' }, weakness: `weakness ${externalId}`, status, observedAt: new Date(),
    });
    await push([finding('cve-1'), weakness('w-1', 'open'), weakness('w-2', 'open')]);

    await push([finding('cve-1', { status: 'fixed' }), weakness('w-1', 'fixed')]);
    await withdraw([{ source: 'tenable', externalId: 'w-2' }]);

    const page = await services.withOrigin(adminOrigin).findingScore.listAssetFindings({
      supportingAssetId: hostId, page: 1, limit: 50, state: null, states: null, mitreTechniqueExternalId: null, expectationType: null,
      search: null, sortBy: 'score', sortDesc: true,
    });
    expect(page.items.map((row) => [row.cveId ?? row.misconfigurationDetail, row.listState]).sort()).toEqual([
      [CVE_ID, 'resolved'],
      ['weakness w-1', 'resolved'],
      ['weakness w-2', 'resolved'],
    ]);
    expect(page.stateCounts.passed).toBe(0);
  });

  it('dates a measurement on a repository asset from a pushed Dependabot finding', async () => {
    const repositoryId = await pushedHost('xtm-repo-1', 'source_code');
    const observedAt = new Date('2026-12-01T10:00:00Z');

    await push([finding('dep-1', { source: 'dependabot', asset: { sourceAssetId: 'xtm-repo-1' }, observedAt })]);

    // The evidence health of the asset reads its newest verdict: a never measured asset is measured now.
    const [row] = await db.select({ observedAt: assetEvidence.latestVerdictObservedAt }).from(assetEvidence)
      .where(eq(assetEvidence.supportingAssetId, repositoryId));
    expect(row?.observedAt?.toISOString()).toBe(observedAt.toISOString());
    expect(await db.select({ id: supportingAssets.id }).from(supportingAssets)).toHaveLength(1);
  });
});
