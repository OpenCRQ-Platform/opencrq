import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, PushedEvidenceInput } from '@app/module';
import { assetEvidence, assetEvidenceSources, cve, findingDefinitions, findingSourceRegistrations, supportingAssets } from '@app/module';
import { and, asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-71301';

/** The statements of `0060` that move the XTM One weakness definitions under their provider. */
const refilingStatements = () => {
  const text = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0060_one_message_per_source.sql'), 'utf8');
  const start = text.indexOf('ALTER TABLE "finding_definitions" DISABLE TRIGGER');
  return text.slice(start).split('--> statement-breakpoint').map((statement) => statement.trim()).filter((statement) => statement !== '');
};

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

    expect(withdrawn).toMatchObject({ withdrawn: 1, closed: 0, items: [{ outcome: 'accepted' }] });
    expect((await findingsOf(assetId))[0].state).toBe('applicable');

    const alone = await pushedHost('xtm-host-2');
    await push([finding('f-2', { asset: { sourceAssetId: 'xtm-host-2' } })]);
    expect(await withdraw([{ source: 'tenable', externalId: 'f-2' }])).toMatchObject({ withdrawn: 1, closed: 1 });
    expect((await findingsOf(alone))[0].state).toBe('dismissed');
    expect(await withdraw([{ source: 'tenable', externalId: 'f-2' }])).toMatchObject({ withdrawn: 0, closed: 0, items: [{ outcome: 'ignored', reason: 'already_closed' }] });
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

    expect(await withdraw([{ source: 'github_code_scanning', externalId: 'cs-1' }])).toMatchObject({ withdrawn: 1, closed: 0 });
    expect(await withdraw([{ source: 'github_code_scanning', externalId: 'cs-2' }])).toMatchObject({ withdrawn: 1, closed: 1 });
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

  it('writes nothing for a closing of a finding never pushed open, and answers it ignored', async () => {
    await pushedHost('xtm-host-1');

    const [fixed] = await push([finding('f-1', { status: 'fixed' })]);
    const { items: [withdrawal] } = await withdraw([{ source: 'tenable', externalId: 'f-2' }]);

    expect(fixed).toMatchObject({ outcome: 'ignored', reason: 'never_opened' });
    expect(withdrawal).toMatchObject({ outcome: 'ignored', reason: 'never_opened' });
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence)).toHaveLength(0);
  });

  it('ignores a push older than the one applied, yet dates its last report, and takes an undated withdrawal at its receipt', async () => {
    const assetId = await pushedHost('xtm-host-1');
    await push([finding('f-1', { observedAt: new Date('2026-12-02T00:00:00Z') })]);
    const reportedAt = async () => (await db.select({ at: assetEvidenceSources.lastReportedAt, observedAt: assetEvidenceSources.observedAt, status: assetEvidenceSources.status })
      .from(assetEvidenceSources).where(eq(assetEvidenceSources.sourceFindingId, 'xtm_one:tenable:f-1')))[0];
    const before = await reportedAt();

    const [older] = await push([finding('f-1', { status: 'fixed', observedAt: new Date('2026-12-01T00:00:00Z') })]);
    const after = await reportedAt();
    const receivedFrom = new Date();
    await withdraw([{ source: 'tenable', externalId: 'f-1' }]);

    expect(older).toMatchObject({ outcome: 'ignored', reason: 'older' });
    expect(after.status).toBe('open');
    expect(after.at.getTime()).toBeGreaterThan(before.at.getTime());
    expect((await findingsOf(assetId))[0].state).toBe('dismissed');
    const withdrawn = await reportedAt();
    expect(withdrawn.status).toBe('withdrawn');
    expect(withdrawn.observedAt.getTime()).toBeGreaterThanOrEqual(receivedFrom.getTime());
  });

  it('keeps a closing XTM One holds against an older open, which only a connector\'s statement closing gives way to', async () => {
    const assetId = await pushedHost('xtm-host-1');
    await push([finding('f-1', { observedAt: new Date('2026-12-02T00:00:00Z') })]);
    await db.update(assetEvidenceSources).set({ status: 'not_reported' }).where(eq(assetEvidenceSources.sourceFindingId, 'xtm_one:tenable:f-1'));

    const [older] = await push([finding('f-1', { observedAt: new Date('2026-12-01T00:00:00Z') })]);

    expect(older).toMatchObject({ outcome: 'ignored', reason: 'older' });
    expect(await db.select({ status: assetEvidenceSources.status, observedAt: assetEvidenceSources.observedAt }).from(assetEvidenceSources))
      .toEqual([{ status: 'not_reported', observedAt: new Date('2026-12-02T00:00:00Z') }]);
    expect(await findingsOf(assetId)).toHaveLength(1);
  });

  it('refuses a push that moves an observation to another asset, and applies the rest of its batch', async () => {
    await pushedHost('xtm-host-1');
    const otherId = await pushedHost('xtm-host-2');
    await push([finding('f-1')]);

    const items = await push([finding('f-1', { asset: { sourceAssetId: 'xtm-host-2' } }), finding('f-2', { asset: { sourceAssetId: 'xtm-host-2' } })]);

    expect(items.map((item) => [item.outcome, item.reason])).toEqual([['refused', 'moved_asset'], ['created', undefined]]);
    expect(await findingsOf(otherId)).toHaveLength(1);
  });

  describe('the CWE and the versions a source reports', () => {
    const reportedBy = async (assetId: string) => {
      const [{ id }] = await findingsOf(assetId);
      const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(id);
      return detail!.sources.map(({ sourceFindingId, reportedCweIds, installedVersion, fixedVersion, fixAvailable }) =>
        ({ sourceFindingId, reportedCweIds, installedVersion, fixedVersion, fixAvailable }));
    };

    it('serves the CWE of a pushed weakness and the versions of a pushed CVE with their source, and nothing for a push naming none', async () => {
      const repositoryId = await pushedHost('xtm-repo-1', 'source_code');
      const hostId = await pushedHost('xtm-host-1');
      const plainId = await pushedHost('xtm-host-2');

      await push([
        { source: 'github', externalId: 'cs-1', asset: { sourceAssetId: 'xtm-repo-1' }, weakness: 'github: js/sql-injection', status: 'open', observedAt: new Date(), cwes: ['CWE-89', 'CWE-89', 'CWE-564'] },
        finding('f-1', { installedVersion: '2.14.1', fixedVersion: '2.17.1', fixAvailable: true }),
        finding('f-2', { asset: { sourceAssetId: 'xtm-host-2' } }),
      ]);

      expect(await reportedBy(repositoryId)).toEqual([
        { sourceFindingId: 'xtm_one:github:cs-1', reportedCweIds: ['CWE-89', 'CWE-564'], installedVersion: null, fixedVersion: null, fixAvailable: null },
      ]);
      expect(await reportedBy(hostId)).toEqual([
        { sourceFindingId: 'xtm_one:tenable:f-1', reportedCweIds: null, installedVersion: '2.14.1', fixedVersion: '2.17.1', fixAvailable: true },
      ]);
      expect(await reportedBy(plainId)).toEqual([
        { sourceFindingId: 'xtm_one:tenable:f-2', reportedCweIds: null, installedVersion: null, fixedVersion: null, fixAvailable: null },
      ]);
    });

    it('replaces them at a later push, clears the one it leaves out, and keeps them at an older push', async () => {
      const assetId = await pushedHost('xtm-host-1');
      await push([finding('f-1', { observedAt: new Date('2026-12-02T00:00:00Z'), cwes: ['CWE-79'], installedVersion: '1.0', fixedVersion: '1.1', fixAvailable: true })]);

      await push([finding('f-1', { observedAt: new Date('2026-12-03T00:00:00Z'), cwes: ['CWE-89'], installedVersion: '1.0.1', fixAvailable: false })]);
      const replaced = await reportedBy(assetId);
      const [older] = await push([finding('f-1', { observedAt: new Date('2026-12-01T00:00:00Z'), cwes: ['CWE-20'], installedVersion: '0.9', fixedVersion: '0.9.1', fixAvailable: true })]);

      expect(replaced).toEqual([{ sourceFindingId: 'xtm_one:tenable:f-1', reportedCweIds: ['CWE-89'], installedVersion: '1.0.1', fixedVersion: null, fixAvailable: false }]);
      expect(older).toMatchObject({ outcome: 'ignored', reason: 'older' });
      expect(await reportedBy(assetId)).toEqual(replaced);
    });

    it('keeps each source\'s own values when two sources and a connector report the same finding', async () => {
      const assetId = await pushedHost('xtm-host-1');
      await push([
        finding('t-1', { installedVersion: '2.14.1', fixedVersion: '2.17.1', fixAvailable: true }),
        finding('d-1', { source: 'defender_tvm', installedVersion: '2.14.0', fixAvailable: false }),
      ]);
      await services.withOrigin(defenderOrigin).supportingAssets.bulkUpsertEvidence([connectorReport('defender', assetId, await cveRowId())]);

      await push([finding('t-1', { installedVersion: '2.17.1', fixedVersion: '2.17.1', fixAvailable: true })]);

      expect((await reportedBy(assetId)).sort((a, b) => (a.sourceFindingId ?? '').localeCompare(b.sourceFindingId ?? ''))).toEqual([
        { sourceFindingId: `${assetId}:${CVE_ID}`, reportedCweIds: null, installedVersion: null, fixedVersion: null, fixAvailable: null },
        { sourceFindingId: 'xtm_one:defender_tvm:d-1', reportedCweIds: null, installedVersion: '2.14.0', fixedVersion: null, fixAvailable: false },
        { sourceFindingId: 'xtm_one:tenable:t-1', reportedCweIds: null, installedVersion: '2.17.1', fixedVersion: '2.17.1', fixAvailable: true },
      ]);
    });
  });

  it('registers XTM One at its first push, and files a weakness under its provider when declared, else under xtm-one', async () => {
    await pushedHost('xtm-repo-1', 'source_code');
    const weaknessOf = (source: string, weakness: string): PushedEvidenceInput => ({
      source, externalId: weakness, asset: { sourceAssetId: 'xtm-repo-1' }, weakness, status: 'open', observedAt: new Date(),
    });

    await push([weaknessOf('github', 'github: js/sql-injection'), weaknessOf('codeql', 'codeql: js/xss')]);

    const registrations = await db.select({ source: findingSourceRegistrations.source, closesItself: findingSourceRegistrations.closesItself })
      .from(findingSourceRegistrations).where(eq(findingSourceRegistrations.tenantId, tenantId)).orderBy(asc(findingSourceRegistrations.source));
    expect(registrations).toEqual([
      { source: 'microsoft_graph', closesItself: false },
      { source: 'openaev', closesItself: false },
      { source: 'xtm_one', closesItself: true },
    ]);
    const definitions = await db.select({ namespace: findingDefinitions.namespace, identifier: findingDefinitions.identifier })
      .from(findingDefinitions).where(eq(findingDefinitions.kind, 'misconfiguration')).orderBy(asc(findingDefinitions.namespace));
    expect(definitions).toEqual([
      { namespace: 'github', identifier: 'github: js/sql-injection' },
      { namespace: 'xtm-one', identifier: 'codeql: js/xss' },
    ]);
  });

  it('moves an XTM One weakness filed under xtm-one to its declared provider in place, and leaves a weakness two providers report', async () => {
    await pushedHost('xtm-repo-1', 'source_code');
    const weaknessOf = (source: string, externalId: string, weakness: string): PushedEvidenceInput => ({
      source, externalId, asset: { sourceAssetId: 'xtm-repo-1' }, weakness, status: 'open', observedAt: new Date(),
    });
    await push([weaknessOf('github', 'g-1', 'github: js/sql-injection'), weaknessOf('github', 'g-2', 'snyk: lodash'), weaknessOf('snyk', 's-1', 'snyk: lodash')]);
    // As the previous code filed them: one definition per weakness, under xtm-one.
    await db.delete(findingDefinitions).where(sql`${findingDefinitions.kind} = 'misconfiguration' AND NOT EXISTS (SELECT 1 FROM asset_evidence e WHERE e.definition_id = ${findingDefinitions.id})`);
    await db.update(findingDefinitions).set({ namespace: 'xtm-one' }).where(eq(findingDefinitions.kind, 'misconfiguration'));
    const before = await db.select({ id: findingDefinitions.id, updatedAt: findingDefinitions.updatedAt }).from(findingDefinitions).orderBy(asc(findingDefinitions.id));
    const findingsBefore = await db.select({ id: assetEvidence.id, definitionId: assetEvidence.definitionId, state: assetEvidence.currentState }).from(assetEvidence).orderBy(asc(assetEvidence.id));

    for (const statement of refilingStatements()) {
      await db.execute(sql.raw(statement));
    }

    expect(await db.select({ namespace: findingDefinitions.namespace, identifier: findingDefinitions.identifier })
      .from(findingDefinitions).orderBy(asc(findingDefinitions.identifier))).toEqual([
      { namespace: 'github', identifier: 'github: js/sql-injection' },
      { namespace: 'xtm-one', identifier: 'snyk: lodash' },
    ]);
    expect(await db.select({ id: findingDefinitions.id, updatedAt: findingDefinitions.updatedAt }).from(findingDefinitions).orderBy(asc(findingDefinitions.id))).toEqual(before);
    expect(await db.select({ id: assetEvidence.id, definitionId: assetEvidence.definitionId, state: assetEvidence.currentState }).from(assetEvidence).orderBy(asc(assetEvidence.id))).toEqual(findingsBefore);
  });
});
