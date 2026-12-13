import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceSources, cve, findingSourceRegistrations, integrationSettings, mitreTechniques, TECHNIQUE_T1003 } from '@app/module';
import { and, asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const MIGRATION = join(import.meta.dirname, '../../../../module/src/db/migrations/0059_observation_with_a_status.sql');

/** The statements of `0060` that store a check's port as its observation's location. */
const locationBackfill = () => {
  const text = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0060_one_message_per_source.sql'), 'utf8');
  const start = text.indexOf('ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER');
  const end = text.indexOf('ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER');
  return text.slice(start, end).split('--> statement-breakpoint').map((statement) => statement.trim()).filter((statement) => statement !== '');
};

/** The statements of `0059` that fill the source rows, from its first temporary table to its last drop. */
const backfillStatements = (): Array<string> => {
  const text = readFileSync(MIGRATION, 'utf8');
  const start = text.indexOf('CREATE TEMPORARY TABLE "observation_asset_sources"');
  const end = text.indexOf('DROP TABLE "observation_asset_sources";') + 'DROP TABLE "observation_asset_sources";'.length;
  return text.slice(start, end).split('--> statement-breakpoint').map((statement) => statement.trim()).filter((statement) => statement !== '');
};

const DEVICE = 'b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0';
const OPENAEV_ASSET = 'oaev-asset-7';
const CVE_ID = 'CVE-2026-78201';
const SCENARIO = 'scenario-hndl-3';

describe('evidence observations', () => {
  let tenantId: string;
  let adminUserId: string;
  let adminOrigin: EventOrigin;
  let defender: { origin: EventOrigin, id: string };
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;
  let cveRowId: string;
  let techniqueId: string;
  let techniqueExternalId: string;

  const observationsOf = (assetEvidenceId?: string) => db
    .select({
      id: assetEvidenceSources.id,
      assetEvidenceId: assetEvidenceSources.assetEvidenceId,
      connectorId: assetEvidenceSources.connectorId,
      sourceFindingId: assetEvidenceSources.sourceFindingId,
      origin: assetEvidenceSources.origin,
      source: assetEvidenceSources.source,
      status: assetEvidenceSources.status,
      result: assetEvidenceSources.result,
      scope: assetEvidenceSources.scope,
      createdBy: assetEvidenceSources.createdBy,
    })
    .from(assetEvidenceSources)
    .where(and(eq(assetEvidenceSources.tenantId, tenantId), assetEvidenceId === undefined ? undefined : eq(assetEvidenceSources.assetEvidenceId, assetEvidenceId)))
    .orderBy(asc(assetEvidenceSources.sourceFindingId));

  const findingStates = () => db
    .select({ id: assetEvidence.id, state: assetEvidence.currentState, origin: assetEvidence.currentStateOrigin })
    .from(assetEvidence)
    .where(eq(assetEvidence.tenantId, tenantId))
    .orderBy(asc(assetEvidence.id));

  const defenderReport = (evaluatedAt: Date, sourceFindingId = `${DEVICE}:${CVE_ID}`) => services.withOrigin(defender.origin).supportingAssets.bulkUpsertEvidence([{
    id: uuidv7(),
    supportingAssetId: assetId,
    cveId: cveRowId,
    mitreTechniqueId: null,
    expectationType: null,
    isExposed: true,
    connectorId: defender.id,
    sourceFindingId,
    externalReference: DEVICE,
    evaluatedAt,
  }]);

  const techniqueReport = (isExposed: boolean, evaluatedAt: Date, sourceFindingId = `${OPENAEV_ASSET}:${techniqueExternalId}:prevention:EDR:${SCENARIO}`) =>
    services.withOrigin(openaev.origin).supportingAssets.bulkUpsertEvidence([{
      id: uuidv7(),
      supportingAssetId: assetId,
      cveId: null,
      mitreTechniqueId: techniqueId,
      expectationType: 'prevention',
      securityPlatformType: 'EDR',
      sourceScenarioId: SCENARIO,
      isExposed,
      connectorId: openaev.id,
      sourceFindingId,
      scope: SCENARIO,
      evaluatedAt,
    }]);

  const tlsPqcReport = (evaluatedAt: Date) => services.withOrigin(openaev.origin).supportingAssets.bulkUpsertEvidence([{
    id: uuidv7(),
    supportingAssetId: assetId,
    cveId: null,
    mitreTechniqueId: null,
    expectationType: null,
    misconfigurationCheck: 'tls-pqc',
    misconfigurationKind: 'no_tls13',
    misconfigurationPort: 443,
    isExposed: true,
    connectorId: openaev.id,
    sourceFindingId: `${OPENAEV_ASSET}:tls-pqc:no_tls13:443`,
    scope: `tls-pqc:${OPENAEV_ASSET}:443`,
    evaluatedAt,
  }]);

  const openaevVulnerabilityReport = (evaluatedAt: Date) => services.withOrigin(openaev.origin).supportingAssets.bulkUpsertEvidence([
    {
      id: uuidv7(),
      supportingAssetId: assetId,
      cveId: cveRowId,
      mitreTechniqueId: null,
      expectationType: null,
      isExposed: true,
      connectorId: openaev.id,
      sourceFindingId: `${OPENAEV_ASSET}:${CVE_ID}`,
      scope: OPENAEV_ASSET,
      evaluatedAt,
    },
    {
      id: uuidv7(),
      supportingAssetId: assetId,
      cveId: null,
      mitreTechniqueId: null,
      expectationType: null,
      misconfigurationCheck: 'openaev-weakness',
      misconfigurationKind: 'openaev_weakness',
      misconfigurationDetail: 'SMB signing not required',
      isExposed: true,
      connectorId: openaev.id,
      sourceFindingId: `${OPENAEV_ASSET}:weakness:SMB signing not required`,
      scope: OPENAEV_ASSET,
      evaluatedAt,
    },
  ]);

  const push = (status: 'open' | 'fixed', observedAt: Date) => services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([{
    source: 'tenable',
    externalId: 'finding-8f3a',
    asset: { supportingAssetId: assetId },
    cveId: CVE_ID,
    status,
    observedAt,
    readsVersion: true,
  }]);

  const walk = async (connector: { origin: EventOrigin, id: string }, scope: string) => {
    await services.withOrigin(connector.origin).supportingAssets.applyStatement({
      connectorId: connector.id, pairs: [{ supportingAssetId: assetId, scope }], asOf: new Date(), reason: 'No longer reported',
    });
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    const connectorOf = async (integration: 'microsoft_graph' | 'openaev') => {
      const serviceAccountId = uuidv7();
      await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${integration} bot` });
      await services.withOrigin(adminOrigin).integrationSettings.configureIntegration(integration, serviceAccountId);
      const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
      return { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId(integration))! };
    };
    defender = await connectorOf('microsoft_graph');
    openaev = await connectorOf('openaev');
    const assetIds = await services.withOrigin(defender.origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-01', exposure: 'internet_facing', categoryId: 'host', connectorId: defender.id, source: 'microsoft_graph',
      sourceAssetId: DEVICE, criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-01.corp.example' },
    }]);
    assetId = assetIds.get(DEVICE)!;
    await services.withOrigin(openaev.origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-01', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
      sourceAssetId: OPENAEV_ASSET, criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-01.corp.example' },
    }]);
    await services.withOrigin(defender.origin).cve.upsertDefenderReports([{ cveId: CVE_ID, cvss: null, isExploitAvailable: null }]);
    [{ id: cveRowId }] = await db.select({ id: cve.id }).from(cve).where(and(eq(cve.tenantId, tenantId), eq(cve.cveId, CVE_ID)));
    techniqueId = TECHNIQUE_T1003;
    [{ externalId: techniqueExternalId }] = await db.select({ externalId: mitreTechniques.externalId }).from(mitreTechniques).where(eq(mitreTechniques.id, techniqueId));
  });

  it('stores a status, a time of observation, a scope and a source on every write, and a result on an expectation only', async () => {
    const evaluatedAt = new Date('2026-11-02T10:00:00Z');
    await defenderReport(evaluatedAt);
    await techniqueReport(false, evaluatedAt);
    await push('open', evaluatedAt);

    const rows = await db.select({
      source: assetEvidenceSources.source,
      status: assetEvidenceSources.status,
      result: assetEvidenceSources.result,
      scope: assetEvidenceSources.scope,
      observedAt: assetEvidenceSources.observedAt,
    }).from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.source));
    expect(rows).toEqual([
      { source: 'microsoft_graph', status: 'open', result: null, scope: '', observedAt: evaluatedAt },
      { source: 'openaev', status: 'open', result: 'pass', scope: SCENARIO, observedAt: evaluatedAt },
      { source: 'xtm_one', status: 'open', result: null, scope: 'tenable', observedAt: evaluatedAt },
    ]);
  });

  it('closes a source its connector walked past by the kind of its finding, and opens it again when the source reports it again', async () => {
    await defenderReport(new Date());
    await techniqueReport(true, new Date());
    await walk(defender, '');
    await walk(openaev, SCENARIO);
    expect((await observationsOf()).map(({ source, status, result }) => ({ source, status, result }))).toEqual([
      { source: 'microsoft_graph', status: 'not_reported', result: null },
      { source: 'openaev', status: 'retired', result: 'fail' },
    ]);

    await defenderReport(new Date());
    await techniqueReport(true, new Date());
    expect((await observationsOf()).map(({ status }) => status)).toEqual(['open', 'open']);
  });

  it('marks a pushed finding its source fixed as fixed, and a withdrawn one as withdrawn', async () => {
    await push('open', new Date(Date.now() - 1000));
    await push('fixed', new Date());
    expect((await observationsOf()).map(({ status }) => status)).toEqual(['fixed']);
    await services.withOrigin(adminOrigin).supportingAssets.withdrawPushedEvidence([{ source: 'tenable', externalId: 'finding-8f3a' }]);
    expect((await observationsOf()).map(({ status }) => status)).toEqual(['withdrawn']);
  });

  it('closes the observations of a connector deleted afterwards', async () => {
    await defenderReport(new Date());
    await techniqueReport(false, new Date());
    await db.delete(integrationSettings).where(eq(integrationSettings.id, openaev.id));
    expect((await observationsOf()).map(({ source, status, connectorId }) => ({ source, status, connectorId }))).toEqual([
      { source: 'microsoft_graph', status: 'open', connectorId: defender.id },
      { source: 'openaev', status: 'retired', connectorId: null },
    ]);
    expect((await db.select({ source: findingSourceRegistrations.source }).from(findingSourceRegistrations)
      .where(eq(findingSourceRegistrations.tenantId, tenantId))).map(({ source }) => source)).toEqual(['microsoft_graph']);
  });

  it('registers each connector writing findings with the connector, with its namespaces, closing nothing itself', async () => {
    expect(await db.select({ source: findingSourceRegistrations.source, connectorId: findingSourceRegistrations.connectorId, namespaces: findingSourceRegistrations.namespaces, defaultNamespace: findingSourceRegistrations.defaultNamespace, closesItself: findingSourceRegistrations.closesItself })
      .from(findingSourceRegistrations).where(eq(findingSourceRegistrations.tenantId, tenantId)).orderBy(asc(findingSourceRegistrations.source))).toEqual([
      { source: 'microsoft_graph', connectorId: defender.id, namespaces: ['cve'], defaultNamespace: 'cve', closesItself: false },
      { source: 'openaev', connectorId: openaev.id, namespaces: ['cve', 'openaev', 'tls-pqc'], defaultNamespace: 'cve', closesItself: false },
    ]);
  });

  it('stores the port of a check written before the location as its observation\'s location, moving no updated_at', async () => {
    await tlsPqcReport(new Date());
    await db.execute(sql`ALTER TABLE asset_evidence_sources DISABLE TRIGGER asset_evidence_sources_notify_data_changed`);
    await db.update(assetEvidenceSources).set({ locationPort: null });
    await db.execute(sql`ALTER TABLE asset_evidence_sources ENABLE TRIGGER asset_evidence_sources_notify_data_changed`);
    const [{ updatedAt }] = await db.select({ updatedAt: assetEvidenceSources.updatedAt }).from(assetEvidenceSources);

    for (const statement of locationBackfill()) {
      await db.execute(sql.raw(statement));
    }

    expect(await db.select({ port: assetEvidenceSources.locationPort, updatedAt: assetEvidenceSources.updatedAt }).from(assetEvidenceSources))
      .toEqual([{ port: 443, updatedAt }]);
  });

  it('keeps the location an observation holds when a later message names none', async () => {
    const report = (evaluatedAt: Date, location?: { port: number, url: string }) => services.withOrigin(defender.origin).supportingAssets.bulkUpsertEvidence([{
      id: uuidv7(), supportingAssetId: assetId, cveId: cveRowId, mitreTechniqueId: null, expectationType: null, isExposed: true,
      connectorId: defender.id, sourceFindingId: `${DEVICE}:${CVE_ID}`, evaluatedAt, ...(location === undefined ? {} : { location }),
    }]);
    await report(new Date('2026-11-01T00:00:00Z'), { port: 8443, url: 'https://portal.example/login' });
    await report(new Date('2026-11-02T00:00:00Z'));

    expect(await db.select({ port: assetEvidenceSources.locationPort, url: assetEvidenceSources.locationUrl }).from(assetEvidenceSources))
      .toEqual([{ port: 8443, url: 'https://portal.example/login' }]);
  });

  describe('a test a connector sends as an expectation', () => {
    const checkRow = (isExposed: boolean, evaluatedAt: Date, kind: 'no_tls13' | 'weak_certificate' = 'no_tls13') => ({
      id: uuidv7(),
      supportingAssetId: assetId,
      cveId: null,
      mitreTechniqueId: null,
      expectationType: null,
      misconfigurationCheck: 'tls-pqc' as const,
      misconfigurationKind: kind,
      misconfigurationPort: 443,
      isExposed,
      connectorId: openaev.id,
      sourceFindingId: `${OPENAEV_ASSET}:tls-pqc:no_tls13:443`,
      scope: `tls-pqc:${OPENAEV_ASSET}:443`,
      evaluatedAt,
    });
    const techniqueRow = (isExposed: boolean, evaluatedAt: Date, securityPlatformType = 'EDR') => ({
      id: uuidv7(),
      supportingAssetId: assetId,
      cveId: null,
      mitreTechniqueId: techniqueId,
      expectationType: 'prevention' as const,
      securityPlatformType,
      sourceScenarioId: SCENARIO,
      isExposed,
      connectorId: openaev.id,
      sourceFindingId: `${OPENAEV_ASSET}:${techniqueExternalId}:prevention:EDR:${SCENARIO}`,
      scope: SCENARIO,
      evaluatedAt,
    });
    const send = (rows: Parameters<ReturnType<typeof services.withOrigin>['supportingAssets']['applyObservations']>[1]) => services.withOrigin(openaev.origin).supportingAssets.applyObservations(openaev.id, rows);
    const runsOf = async (sourceFindingId: string) => {
      const [{ assetEvidenceId }] = (await observationsOf()).filter((row) => row.sourceFindingId === sourceFindingId);
      return (await services.withOrigin(adminOrigin).supportingAssets.listEvidenceRuns({ evidenceId: assetEvidenceId, limit: 10 }))
        .map(({ isExposed, observedAt }) => ({ isExposed, observedAt }));
    };
    const day = (n: number) => new Date(Date.UTC(2026, 11, n, 10));

    it('stores the result of every new run with one history row each, and nothing for a replay or an older run', async () => {
      const check = `${OPENAEV_ASSET}:tls-pqc:no_tls13:443`;
      const technique = `${OPENAEV_ASSET}:${techniqueExternalId}:prevention:EDR:${SCENARIO}`;

      expect((await send([checkRow(true, day(1)), techniqueRow(false, day(1))])).map(({ answer }) => answer.outcome)).toEqual(['accepted', 'accepted']);
      await send([checkRow(false, day(2)), techniqueRow(false, day(2))]);
      await send([checkRow(false, day(2)), techniqueRow(false, day(2))]);
      expect((await send([checkRow(true, day(1)), techniqueRow(true, day(1))])).map(({ answer }) => answer)).toEqual([
        { outcome: 'ignored', reason: 'older' },
        { outcome: 'ignored', reason: 'older' },
      ]);

      expect((await observationsOf()).map(({ sourceFindingId, status, result }) => ({ sourceFindingId, status, result }))).toEqual([
        { sourceFindingId: technique, status: 'open', result: 'pass' },
        { sourceFindingId: check, status: 'open', result: 'pass' },
      ]);
      expect(await runsOf(check)).toEqual([{ isExposed: false, observedAt: day(2) }, { isExposed: true, observedAt: day(1) }]);
      expect(await runsOf(technique)).toEqual([{ isExposed: false, observedAt: day(2) }, { isExposed: false, observedAt: day(1) }]);
    });

    it('refuses an expectation id that comes back on another subject', async () => {
      await send([checkRow(true, day(1)), techniqueRow(true, day(1))]);

      expect((await send([checkRow(true, day(2), 'weak_certificate'), techniqueRow(true, day(2), 'SIEM')])).map(({ answer }) => answer)).toEqual([
        { outcome: 'refused', reason: 'moved_subject' },
        { outcome: 'refused', reason: 'moved_subject' },
      ]);
    });
  });

  describe('a finding added by hand', () => {
    let evidenceId: string;

    beforeEach(async () => {
      evidenceId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
        id: evidenceId, supportingAssetId: assetId, cve: { rowId: cveRowId }, userId: adminUserId, changedByUserId: adminUserId,
      });
    });

    it('has one manual observation carrying its author', async () => {
      expect(await observationsOf(evidenceId)).toEqual([expect.objectContaining({
        connectorId: null, origin: 'manual', source: 'manual', status: 'open', result: null, createdBy: adminUserId,
      })]);
    });

    it('is still reported by nobody, counted among no connector\'s findings, shows no source and can be removed', async () => {
      await services.withOrigin(adminOrigin).findingScore.recomputeFindingScores();
      const counts = await services.withOrigin(adminOrigin).findingScore.getFindingCountsBySource();
      expect(counts).toEqual([{ source: 'user', findingCount: 1 }]);
      expect((await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(evidenceId))?.sources).toEqual([]);
      const ingested = await services.withOrigin(adminOrigin).connectors.countIngestedRecords(tenantId);

      await services.withOrigin(adminOrigin).supportingAssets.deleteEvidence({ evidenceId });
      expect(await observationsOf()).toEqual([]);
      expect(await services.withOrigin(adminOrigin).connectors.countIngestedRecords(tenantId)).toBe(ingested);
    });

    it('keeps its state when its asset is walked', async () => {
      const before = await findingStates();
      await walk(defender, '');
      expect(await findingStates()).toEqual(before);
    });
  });

  it('inserts no observation and changes no finding state when each source replays its sync on migrated data', async () => {
    const evaluatedAt = new Date('2026-11-02T10:00:00Z');
    // Written as the previous code wrote them: Defender keyed on the asset, an expectation on its scenario alone, XTM One unscoped.
    await defenderReport(evaluatedAt, `${assetId}:${CVE_ID}`);
    await techniqueReport(true, evaluatedAt, `scenario-${SCENARIO}`);
    await tlsPqcReport(evaluatedAt);
    await openaevVulnerabilityReport(evaluatedAt);
    await push('open', evaluatedAt);
    await db.update(assetEvidenceSources).set({ source: 'unknown', status: 'open', result: null, scope: sql`case when ${assetEvidenceSources.origin} = 'xtm_one' then '' else ${assetEvidenceSources.scope} end` });
    await db.transaction(async (tx) => {
      for (const statement of backfillStatements()) {
        await tx.execute(sql.raw(statement));
      }
    });
    const migrated = await observationsOf();
    const states = await findingStates();
    expect(migrated.map(({ sourceFindingId, source, status, result }) => ({ sourceFindingId, source, status, result }))).toEqual([
      { sourceFindingId: `${DEVICE}:${CVE_ID}`, source: 'microsoft_graph', status: 'open', result: null },
      { sourceFindingId: `${OPENAEV_ASSET}:${CVE_ID}`, source: 'openaev', status: 'open', result: null },
      { sourceFindingId: `${OPENAEV_ASSET}:${techniqueExternalId}:prevention:EDR:${SCENARIO}`, source: 'openaev', status: 'open', result: 'fail' },
      { sourceFindingId: `${OPENAEV_ASSET}:tls-pqc:no_tls13:443`, source: 'openaev', status: 'open', result: 'fail' },
      { sourceFindingId: `${OPENAEV_ASSET}:weakness:SMB signing not required`, source: 'openaev', status: 'open', result: null },
      { sourceFindingId: 'xtm_one:tenable:finding-8f3a', source: 'xtm_one', status: 'open', result: null },
    ]);

    await defenderReport(evaluatedAt);
    await techniqueReport(true, evaluatedAt);
    await tlsPqcReport(evaluatedAt);
    await openaevVulnerabilityReport(evaluatedAt);
    await push('open', evaluatedAt);

    expect((await observationsOf()).map(({ id, sourceFindingId, status, scope }) => ({ id, sourceFindingId, status, scope })))
      .toEqual(migrated.map(({ id, sourceFindingId, status, scope }) => ({ id, sourceFindingId, status, scope })));
    expect(await findingStates()).toEqual(states);
  });
});
