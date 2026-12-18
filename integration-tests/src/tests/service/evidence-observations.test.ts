import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceSourceEffects, assetEvidenceSources, assetEvidenceSourceSoftware, cve, findingDefinitions, findingSourceRegistrations, integrationSettings, users } from '@app/module';
import { and, asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { expectMappingDerived } from '../../helpers/mapping-derivation';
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

/** The statements of `0059` that fill the source rows, from its first temporary table to its last drop, on the columns `0064` and `0087` renamed. */
const backfillStatements = (): Array<string> => {
  const text = readFileSync(MIGRATION, 'utf8').replaceAll('"pushed_source"', '"sub_source"').replaceAll('"external_reference"', '"link"').replaceAll("= 'expectation'", "IN ('attack_simulation', 'compliance_check')");
  const start = text.indexOf('CREATE TEMPORARY TABLE "observation_asset_sources"');
  const end = text.indexOf('DROP TABLE "observation_asset_sources";') + 'DROP TABLE "observation_asset_sources";'.length;
  return text.slice(start, end).split('--> statement-breakpoint').map((statement) => statement.trim()).filter((statement) => statement !== '');
};

const DEVICE = 'b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0';
const OPENAEV_ASSET = 'oaev-asset-7';
const CVE_ID = 'CVE-2026-78201';
const SCENARIO = 'scenario-hndl-3';
const TECHNIQUE = 'T1003';

afterEach(expectMappingDerived);

describe('evidence observations', () => {
  let tenantId: string;
  let adminUserId: string;
  let adminOrigin: EventOrigin;
  let defender: { origin: EventOrigin, id: string };
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;
  let cveRowId: string;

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

  const defenderReport = (observedAt: Date, id = `${DEVICE}:${CVE_ID}`) =>
    fileObservations(services.withOrigin(defender.origin), defender.id, [cveMessage({ id, assetId, observedAt, cve: CVE_ID, provenance: { link: DEVICE } })]);

  const techniqueReport = (isExposed: boolean, observedAt: Date, id = `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR:${SCENARIO}`) =>
    fileObservations(services.withOrigin(openaev.origin), openaev.id, [
      techniqueMessage({ id, assetId, observedAt, technique: TECHNIQUE, tested: 'prevent', family: 'EDR', scenario: SCENARIO, passed: !isExposed }),
    ]);

  const tlsPqcReport = (observedAt: Date) => fileObservations(services.withOrigin(openaev.origin), openaev.id, [
    tlsPqcMessage({ id: `${OPENAEV_ASSET}:tls-pqc:no_tls13:443`, assetId, observedAt, scope: `tls-pqc:${OPENAEV_ASSET}:443`, kind: 'no_tls13', port: 443, failed: true }),
  ]);

  const openaevVulnerabilityReport = (observedAt: Date) => fileObservations(services.withOrigin(openaev.origin), openaev.id, [
    cveMessage({ id: `${OPENAEV_ASSET}:${CVE_ID}`, assetId, observedAt, scope: OPENAEV_ASSET, cve: CVE_ID }),
    weaknessMessage({ id: `${OPENAEV_ASSET}:weakness:SMB signing not required`, assetId, observedAt, scope: OPENAEV_ASSET, name: 'SMB signing not required' }),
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

  const walk = async (connector: { origin: EventOrigin, id: string }, part: { scope: string } | { campaignId: string }) => {
    await services.withOrigin(connector.origin).supportingAssets.applyStatement({
      connectorId: connector.id, pairs: [{ supportingAssetId: assetId, ...part }], asOf: new Date(), reason: 'No longer reported',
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
      { source: 'openaev', status: 'open', result: 'pass', scope: '', observedAt: evaluatedAt },
      { source: 'xtm_one', status: 'open', result: null, scope: 'tenable', observedAt: evaluatedAt },
    ]);
  });

  it('closes a source its connector walked past by the kind of its finding, and opens it again when the source reports it again', async () => {
    await defenderReport(new Date());
    await techniqueReport(true, new Date());
    await walk(defender, { scope: '' });
    await walk(openaev, { campaignId: SCENARIO });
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

  it('registers each connector writing findings with the connector, closing nothing itself', async () => {
    expect(await db.select({ source: findingSourceRegistrations.source, connectorId: findingSourceRegistrations.connectorId, closesItself: findingSourceRegistrations.closesItself })
      .from(findingSourceRegistrations).where(eq(findingSourceRegistrations.tenantId, tenantId)).orderBy(asc(findingSourceRegistrations.source))).toEqual([
      { source: 'microsoft_graph', connectorId: defender.id, closesItself: false },
      { source: 'openaev', connectorId: openaev.id, closesItself: false },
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

  it('keeps the location of the latest message, which an older message does not move and a newer one naming none clears', async () => {
    const report = async (observedAt: Date, location?: { port: number, url: string }) => (await services.withOrigin(defender.origin).supportingAssets.applyObservations(defender.id, [{
      ...cveMessage({ id: `${DEVICE}:${CVE_ID}`, assetId, observedAt, cve: CVE_ID }),
      ...(location === undefined ? {} : { location }),
    }]))[0].answer;
    const held = async () => (await db.select({ port: assetEvidenceSources.locationPort, url: assetEvidenceSources.locationUrl, updatedAt: assetEvidenceSources.updatedAt })
      .from(assetEvidenceSources))[0];
    const portal = { port: 8443, url: 'https://portal.example/login' };

    await report(new Date('2026-11-02T00:00:00Z'), portal);
    const first = await held();
    expect(first).toEqual({ ...portal, updatedAt: expect.any(Date) });
    await report(new Date('2026-11-02T00:00:00Z'), portal);
    expect(await held()).toEqual(first);
    expect(await report(new Date('2026-11-01T00:00:00Z'))).toEqual({ outcome: 'ignored', reason: 'older' });
    expect(await held()).toEqual(first);
    expect(await report(new Date('2026-11-03T00:00:00Z'))).toEqual({ outcome: 'accepted' });

    expect(await held()).toEqual({ port: null, url: null, updatedAt: expect.any(Date) });
  });

  it('keeps the location, the software and the effects of an observation a statement of its source closes', async () => {
    await fileObservations(services.withOrigin(defender.origin), defender.id, [{
      ...cveMessage({ id: `${DEVICE}:${CVE_ID}`, assetId, observedAt: new Date(), cve: CVE_ID, software: [{ vendor: 'acme', name: 'httpd', version: '2.4.1' }] }),
      location: { port: 8443 },
    }]);
    await tlsPqcReport(new Date());
    const said = async () => ({
      observations: await db.select({ source: assetEvidenceSources.source, status: assetEvidenceSources.status, port: assetEvidenceSources.locationPort })
        .from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.source)),
      software: await db.select({ name: assetEvidenceSourceSoftware.name }).from(assetEvidenceSourceSoftware),
      effects: (await db.select({ id: assetEvidenceSourceEffects.id }).from(assetEvidenceSourceEffects)).length,
    });
    const before = await said();
    expect(before.software).toEqual([{ name: 'httpd' }]);
    expect(before.effects).toBeGreaterThan(0);

    await walk(defender, { scope: '' });
    await walk(openaev, { scope: `tls-pqc:${OPENAEV_ASSET}:443` });

    expect(await said()).toEqual({
      ...before,
      observations: [
        { source: 'microsoft_graph', status: 'not_reported', port: 8443 },
        { source: 'openaev', status: 'retired', port: 443 },
      ],
    });
  });

  it('files a message whose values run past the message bounds, cut to them', async () => {
    const [answer] = await services.withOrigin(defender.origin).supportingAssets.applyObservations(defender.id, [
      cveMessage({ id: `${DEVICE}:${CVE_ID}`, assetId, observedAt: new Date(), cve: CVE_ID, severity: { reported: 'S'.repeat(80) } }),
    ]);

    expect(answer.answer).toEqual({ outcome: 'accepted' });
    expect(await db.select({ severity: assetEvidenceSources.reportedSeverity }).from(assetEvidenceSources)).toEqual([{ severity: 'S'.repeat(64) }]);
  });

  it('files one definition for a weakness two sources word alike, and one for a CVE two sources report, each holding both observations', async () => {
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [
      weaknessMessage({ id: `${OPENAEV_ASSET}:weakness`, assetId, observedAt: new Date(), scope: OPENAEV_ASSET, name: 'SMB signing not required' }),
      cveMessage({ id: `${OPENAEV_ASSET}:${CVE_ID}`, assetId, observedAt: new Date(), cve: CVE_ID }),
    ]);
    await defenderReport(new Date());
    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
      { source: 'tenable', externalId: 'weakness-1', asset: { supportingAssetId: assetId }, weakness: '  SMB  Signing not REQUIRED ', status: 'open', observedAt: new Date() },
    ]);

    const definitions = await db
      .select({ identifier: findingDefinitions.identifier, sources: sql<Array<string>>`array_agg(${assetEvidenceSources.source} order by ${assetEvidenceSources.source})` })
      .from(findingDefinitions)
      .innerJoin(assetEvidence, eq(assetEvidence.definitionId, findingDefinitions.id))
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.assetEvidenceId, assetEvidence.id))
      .where(eq(findingDefinitions.tenantId, tenantId))
      .groupBy(findingDefinitions.identifier)
      .orderBy(asc(findingDefinitions.identifier));
    expect(definitions).toEqual([
      { identifier: CVE_ID, sources: ['microsoft_graph', 'openaev'] },
      { identifier: 'smb signing not required', sources: ['openaev', 'xtm_one'] },
    ]);
  });

  describe('the observations a finding page lists', () => {
    const cveFindingId = async () => (await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(and(eq(assetEvidence.tenantId, tenantId), eq(assetEvidence.cveId, cveRowId))))[0].id;

    it('lists every source of a finding, the person who added it and an XTM One push included, each named by itself', async () => {
      const evidenceId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
        id: evidenceId, supportingAssetId: assetId, cve: { rowId: cveRowId }, userId: adminUserId,
      });
      await defenderReport(new Date('2026-11-02T10:00:00Z'));
      await push('open', new Date('2026-11-03T10:00:00Z'));
      await push('fixed', new Date('2026-11-04T10:00:00Z'));
      expect(await cveFindingId()).toBe(evidenceId);
      const [{ name: adminName }] = await db.select({ name: users.name }).from(users).where(eq(users.id, adminUserId));

      const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(evidenceId);
      expect(read?.findingKind).toBe('vulnerability');
      expect(read?.observations.map(({ source, origin, subSource, scope, status, result }) => ({ source, origin, subSource, scope, status, result }))
        .toSorted((a, b) => a.source.localeCompare(b.source))).toEqual([
        { source: 'manual', origin: 'manual', subSource: null, scope: adminName, status: 'open', result: null },
        { source: 'microsoft_graph', origin: 'connector', subSource: null, scope: 'web-01', status: 'open', result: null },
        { source: 'xtm_one', origin: 'xtm_one', subSource: 'tenable', scope: 'tenable', status: 'fixed', result: null },
      ]);
      const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(evidenceId);
      expect(detail?.observationSources.toSorted()).toEqual(['manual', 'microsoft_graph', 'xtm_one']);
    });

    it('reads a check as a compliance check behind tls-pqc, on the asset as OpenAEV names it and at its port', async () => {
      await tlsPqcReport(new Date('2026-11-02T10:00:00Z'));
      const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId));

      const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(id);
      expect(read).toMatchObject({
        findingKind: 'compliance_check',
        observations: [{ source: 'openaev', subSource: 'tls-pqc', scope: 'web-01', locationPort: 443, result: 'fail', status: 'open' }],
      });
    });

    it('reads nothing of a finding that does not exist', async () => {
      expect(await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(uuidv7())).toBeNull();
    });
  });

  describe('a finding added by hand', () => {
    let evidenceId: string;

    beforeEach(async () => {
      evidenceId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
        id: evidenceId, supportingAssetId: assetId, cve: { rowId: cveRowId }, userId: adminUserId,
      });
    });

    it('has one manual observation carrying its author', async () => {
      expect(await observationsOf(evidenceId)).toEqual([expect.objectContaining({
        connectorId: null, origin: 'manual', source: 'manual', status: 'open', result: null, createdBy: adminUserId,
      })]);
    });

    it('is still reported by nobody, counted among no connector\'s findings, shows no source, and closes through the message path', async () => {
      await services.withOrigin(adminOrigin).findingScore.recomputeFindingScores();
      const counts = await services.withOrigin(adminOrigin).findingScore.getFindingCountsBySource();
      expect(counts).toEqual([{ source: 'user', findingCount: 1 }]);
      expect((await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(evidenceId))?.sources).toEqual([]);
      const ingested = await services.withOrigin(adminOrigin).connectors.countIngestedRecords(tenantId);

      await services.withOrigin(adminOrigin).supportingAssets.closeEvidenceEntry({ evidenceId, userId: adminUserId });
      expect(await observationsOf()).toEqual([expect.objectContaining({ origin: 'manual', status: 'withdrawn', createdBy: adminUserId })]);
      expect(await services.withOrigin(adminOrigin).connectors.countIngestedRecords(tenantId)).toBe(ingested);
    });

    it('holds the finding applicable while the person\'s entry is open, whatever a source then reports on it, until they decide', async () => {
      const aloneId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
        id: aloneId, name: 'web-02', description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
      });
      const stateOn = async (supportingAssetId: string) => (await db
        .select({ state: assetEvidence.currentState, origin: assetEvidence.currentStateOrigin })
        .from(assetEvidence)
        .where(eq(assetEvidence.supportingAssetId, supportingAssetId)))[0];
      const report = (fixed: boolean, minutes: number) => fileObservations(services.withOrigin(defender.origin), defender.id, [assetId, aloneId].map((onAsset) => cveMessage({
        id: `${onAsset}:${CVE_ID}`, assetId: onAsset, observedAt: new Date(Date.now() + minutes * 60_000), cve: CVE_ID, fixed,
      })));
      const steps: Array<{ entered: unknown, alone: unknown }> = [];
      const step = async () => steps.push({ entered: await stateOn(assetId), alone: await stateOn(aloneId) });

      await report(false, 1);
      await step();
      await report(true, 2);
      await step();
      await report(false, 3);
      await step();
      for (const { id } of await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId))) {
        await services.withOrigin(adminOrigin).supportingAssets.dismissEvidence({ evidenceId: id, dismissalType: 'false_positive', reasonCode: 'not_applicable', reason: 'Decommissioned.' });
      }
      await step();
      await report(false, 4);
      await step();

      const applicable = (origin: string) => ({ state: 'applicable', origin });
      const dismissed = (origin: string) => ({ state: 'dismissed', origin });
      expect(steps).toEqual([
        { entered: applicable('entered'), alone: applicable('exposed') },
        { entered: applicable('entered'), alone: dismissed('not_exposed') },
        { entered: applicable('entered'), alone: applicable('exposed') },
        { entered: dismissed('user'), alone: dismissed('user') },
        { entered: dismissed('user'), alone: dismissed('user') },
      ]);
    });

    it('keeps its state when its asset is walked', async () => {
      const before = await findingStates();
      await walk(defender, { scope: '' });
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
      { sourceFindingId: `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR:${SCENARIO}`, source: 'openaev', status: 'open', result: 'fail' },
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
