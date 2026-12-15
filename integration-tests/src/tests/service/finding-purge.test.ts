import type { EventOrigin } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSources,
  assetEvidenceVerdicts,
  assetPostureHistory,
  findingDefinitions,
  findingScoreHistory,
  findingScores,
  supportingAssets,
} from '@app/module';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, weaknessMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const DAY_MS = 86_400_000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);
const DELAY_DAYS = 400;

const SILENT = 'silent-device';
const OBSERVED = 'observed-device';
const ENTERED = 'entered-device';
const INVESTED = 'invested-device';
const BARE = 'bare-device';
const SCENARIO = 'scenario-purge';

/** Counts each firing of a statement trigger on a delete, as the mapping and state triggers fire. */
const COUNTED_TABLES = ['asset_evidence', 'asset_evidence_sources', 'asset_evidence_source_effects', 'observation_rule_effects', 'asset_evidence_history', 'finding_definitions'];

describe('the purge of the findings nobody observes', () => {
  let tenantId: string;
  let adminUserId: string;
  let adminOrigin: EventOrigin;
  let jobOrigin: EventOrigin;
  let defender: { origin: EventOrigin, id: string };
  let openaev: { origin: EventOrigin, id: string };
  const assets = new Map<string, string>();
  const finding = new Map<string, string>();
  const definitionOf = new Map<string, string>();
  let purged: Awaited<ReturnType<ReturnType<typeof services.withOrigin>['supportingAssets']['purgeUnobservedFindings']>>;
  let firings: Array<{ table: string, rows: number }>;

  const findingOf = async (device: string, code: string): Promise<string> => {
    const [row] = await db.select({ id: assetEvidence.id, definitionId: assetEvidence.definitionId })
      .from(assetEvidence)
      .innerJoin(findingDefinitions, eq(findingDefinitions.id, assetEvidence.definitionId))
      .where(and(eq(assetEvidence.supportingAssetId, assets.get(device)!), eq(findingDefinitions.identifier, code)));
    definitionOf.set(row.id, row.definitionId);
    return row.id;
  };

  /** Dates every observation of these findings, both of the clocks the purge reads, `days` ago. */
  const silenceFor = async (days: number, ids: Array<string>, clocks: { reported?: boolean, observed?: boolean } = { reported: true, observed: true }) => {
    await db.update(assetEvidenceSources).set({
      ...(clocks.reported ? { lastReportedAt: daysAgo(days) } : {}),
      ...(clocks.observed ? { observedAt: daysAgo(days) } : {}),
    }).where(inArray(assetEvidenceSources.assetEvidenceId, ids));
  };

  const report = (device: string, code: string, fixed = false) =>
    fileObservations(services.withOrigin(defender.origin), defender.id, [cveMessage({ id: `${device}:${code}`, assetId: assets.get(device)!, observedAt: new Date(), cve: code, fixed })]);

  const weakness = (device: string, name: string) => fileObservations(services.withOrigin(openaev.origin), openaev.id, [
    weaknessMessage({ id: `${device}:${name}`, assetId: assets.get(device)!, observedAt: new Date(), name }),
  ]);

  const walk = async (device: string) => {
    for (const connector of [defender, openaev]) {
      await services.withOrigin(connector.origin).supportingAssets.applyStatement({
        connectorId: connector.id, pairs: [{ supportingAssetId: assets.get(device)!, scope: '' }], asOf: new Date(), reason: 'No longer reported',
      });
    }
  };

  const setAside = (id: string) => services.withOrigin(adminOrigin).supportingAssets.dismissEvidence({
    evidenceId: id, dismissalType: 'risk_accepted', reasonCode: 'compensatory_control_applied', reason: 'Isolated segment', changedByUserId: adminUserId,
  });

  const exists = async (id: string) => (await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.id, id))).length === 1;
  const definitionExists = async (id: string) => (await db.select({ id: findingDefinitions.id }).from(findingDefinitions).where(eq(findingDefinitions.id, id))).length === 1;

  beforeAll(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    ({ tenantId, userId: adminUserId, origin: adminOrigin } = setup);
    jobOrigin = { type: 'job', tenantId, jobKind: 'jobs-retention', interactive: false };
    const connectorOf = async (integration: 'microsoft_graph' | 'openaev') => {
      const serviceAccountId = uuidv7();
      await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${integration} bot` });
      await services.withOrigin(adminOrigin).integrationSettings.configureIntegration(integration, serviceAccountId);
      const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
      return { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId(integration))! };
    };
    defender = await connectorOf('microsoft_graph');
    openaev = await connectorOf('openaev');
    const devices = [SILENT, OBSERVED, ENTERED, INVESTED, BARE];
    const held = await services.withOrigin(defender.origin).supportingAssets.bulkUpsertAssets(devices.map((device) => ({
      name: device, exposure: 'internal', categoryId: 'host', connectorId: defender.id, source: 'microsoft_graph',
      sourceAssetId: device, criticality: 'medium', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: `${device}.corp.example` },
    })));
    for (const device of devices) {
      assets.set(device, held.get(device)!);
    }
    const codes = ['CVE-2026-90001', 'CVE-2026-90002', 'CVE-2026-90003', 'CVE-2026-90004', 'CVE-2026-90005', 'CVE-2026-90006',
      'CVE-2026-90007', 'CVE-2026-90008', 'CVE-2026-90009', 'CVE-2026-90010', 'CVE-2026-90011', 'CVE-2026-90012'];
    await services.withOrigin(defender.origin).cve.upsertDefenderReports(codes.map((cveId) => ({ cveId, cvss: 7.5, isExploitAvailable: null })));

    // Closed by a walk, then left silent for longer than the delay, whoever decided on them.
    await report(SILENT, 'CVE-2026-90001');
    await report(SILENT, 'CVE-2026-90002');
    await report(SILENT, 'CVE-2026-90003');
    await report(SILENT, 'CVE-2026-90004');
    await report(SILENT, 'CVE-2026-90005');
    await weakness(SILENT, 'SMB signing not required');
    await weakness(SILENT, 'Telnet enabled');
    for (const code of ['CVE-2026-90001', 'CVE-2026-90002', 'CVE-2026-90003', 'CVE-2026-90004', 'CVE-2026-90005']) {
      finding.set(code, await findingOf(SILENT, code));
    }
    finding.set('smb-silent', await findingOf(SILENT, 'smb signing not required'));
    finding.set('telnet', await findingOf(SILENT, 'telnet enabled'));
    await setAside(finding.get('CVE-2026-90002')!);
    await walk(SILENT);
    await setAside(finding.get('CVE-2026-90003')!);
    await services.withOrigin(adminOrigin).supportingAssets.markEvidenceApplicable({ evidenceId: finding.get('CVE-2026-90004')!, changedByUserId: adminUserId });
    await silenceFor(500, ['CVE-2026-90001', 'CVE-2026-90002', 'CVE-2026-90003', 'CVE-2026-90004', 'smb-silent', 'telnet'].map((key) => finding.get(key)!));
    // CVE-2026-90005 was closed by the same walk, today.

    // Still observed: open for two years, reported as fixed today, a weakness another asset still reports.
    await report(OBSERVED, 'CVE-2026-90006');
    await report(OBSERVED, 'CVE-2026-90007');
    await report(OBSERVED, 'CVE-2026-90007', true);
    await weakness(OBSERVED, 'SMB signing not required');
    finding.set('CVE-2026-90006', await findingOf(OBSERVED, 'CVE-2026-90006'));
    finding.set('CVE-2026-90007', await findingOf(OBSERVED, 'CVE-2026-90007'));
    await silenceFor(730, [finding.get('CVE-2026-90006')!]);
    await silenceFor(500, [finding.get('CVE-2026-90007')!], { observed: true });

    // Entered by hand: one still open, one its author closed, both long ago.
    const handOpen = uuidv7();
    const handClosed = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: handOpen, supportingAssetId: assets.get(ENTERED)!, cve: { publishedId: 'CVE-2026-90008' }, userId: adminUserId });
    await services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: handClosed, supportingAssetId: assets.get(ENTERED)!, cve: { publishedId: 'CVE-2026-90009' }, userId: adminUserId });
    finding.set('CVE-2026-90008', await findingOf(ENTERED, 'CVE-2026-90008'));
    finding.set('CVE-2026-90009', await findingOf(ENTERED, 'CVE-2026-90009'));
    await services.withOrigin(adminOrigin).supportingAssets.closeEvidenceEntry({ evidenceId: finding.get('CVE-2026-90009')!, userId: adminUserId });
    await silenceFor(500, [finding.get('CVE-2026-90008')!, finding.get('CVE-2026-90009')!]);

    // A technique test retired long ago: a test is never purged here.
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [techniqueMessage({
      id: `${SILENT}:T1003`, assetId: assets.get(SILENT)!, observedAt: new Date(), technique: 'T1003', tested: 'prevent', family: 'EDR', scenario: SCENARIO, passed: false,
    })]);
    await services.withOrigin(openaev.origin).supportingAssets.applyStatement({
      connectorId: openaev.id, pairs: [{ supportingAssetId: assets.get(SILENT)!, scope: SCENARIO }], asOf: new Date(), reason: 'No longer reported',
    });
    const [technique] = await db.select({ id: assetEvidence.id, definitionId: assetEvidence.definitionId }).from(assetEvidence).where(and(
      eq(assetEvidence.supportingAssetId, assets.get(SILENT)!), sql`${assetEvidence.mitreTechniqueId} is not null`,
    ));
    finding.set('technique', technique.id);
    definitionOf.set(technique.id, technique.definitionId);
    await silenceFor(500, [technique.id]);

    // The only sign of a person's attention on its asset is a decision on a finding the purge takes.
    await report(INVESTED, 'CVE-2026-90010');
    finding.set('CVE-2026-90010', await findingOf(INVESTED, 'CVE-2026-90010'));
    await setAside(finding.get('CVE-2026-90010')!);
    await walk(INVESTED);
    await silenceFor(500, [finding.get('CVE-2026-90010')!]);

    // A finding no longer applicable left with no observation at all, last written long ago.
    await report(BARE, 'CVE-2026-90011');
    finding.set('CVE-2026-90011', await findingOf(BARE, 'CVE-2026-90011'));
    await walk(BARE);
    await db.delete(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, finding.get('CVE-2026-90011')!));
    await db.update(assetEvidence).set({ updatedAt: daysAgo(500) }).where(eq(assetEvidence.id, finding.get('CVE-2026-90011')!));

    // What hangs on a purged finding: its scores, a history line naming its observation, a posture line naming it worst.
    const silent = finding.get('CVE-2026-90001')!;
    const [observation] = await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, silent));
    await db.update(assetEvidenceHistory).set({ assetEvidenceSourceId: observation.id }).where(eq(assetEvidenceHistory.assetEvidenceId, silent));
    await db.insert(findingScores).values({ assetEvidenceId: silent, tenantId, score: 7.5 });
    await db.insert(findingScoreHistory).values({ id: uuidv7(), assetEvidenceId: silent, tenantId, score: 7.5, changedAt: daysAgo(500) });
    await db.insert(assetPostureHistory).values({
      id: uuidv7(), supportingAssetId: assets.get(SILENT)!, tenantId, score: 61, changedAt: daysAgo(450),
      worstAssetEvidenceId: silent, worstExploitability: 39, criticalCount: 0, highCount: 1, mediumCount: 0, lowCount: 0,
    });

    await db.execute(sql`CREATE TABLE purge_trigger_firings (table_name text NOT NULL, row_count integer NOT NULL)`);
    await db.execute(sql`CREATE FUNCTION purge_count_firing() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO purge_trigger_firings SELECT TG_TABLE_NAME, count(*) FROM old_rows;
        RETURN NULL;
      END $$`);
    for (const table of COUNTED_TABLES) {
      await db.execute(sql.raw(`CREATE TRIGGER ${table}_purge_count AFTER DELETE ON ${table} REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION purge_count_firing()`));
    }

    purged = await services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings({ silentSince: daysAgo(DELAY_DAYS) });
    firings = (await db.execute<{ table_name: string, row_count: number }>(sql`SELECT table_name, row_count FROM purge_trigger_firings`))
      .rows.map((row) => ({ table: row.table_name, rows: row.row_count }));
  });

  afterAll(async () => {
    for (const table of COUNTED_TABLES) {
      await db.execute(sql.raw(`DROP TRIGGER IF EXISTS ${table}_purge_count ON ${table}`));
    }
    await db.execute(sql`DROP FUNCTION IF EXISTS purge_count_firing()`);
    await db.execute(sql`DROP TABLE IF EXISTS purge_trigger_firings`);
  });

  it('should delete a finding its source stopped reporting, whatever a person decided on it and when', async () => {
    for (const key of ['CVE-2026-90001', 'CVE-2026-90002', 'CVE-2026-90003', 'CVE-2026-90010', 'smb-silent', 'telnet']) {
      expect(await exists(finding.get(key)!), key).toBe(false);
    }
  });

  it('should delete a finding its author closed by hand, and one left with no observation, dated by its last write', async () => {
    expect(await exists(finding.get('CVE-2026-90009')!)).toBe(false);
    expect(await exists(finding.get('CVE-2026-90011')!)).toBe(false);
  });

  it('should keep a finding a source still reports, opened long ago or reported as fixed today', async () => {
    expect(await exists(finding.get('CVE-2026-90006')!)).toBe(true);
    expect(await exists(finding.get('CVE-2026-90007')!)).toBe(true);
  });

  it('should keep a finding closed within the delay, an open hand entry, an applicable one and a test', async () => {
    expect(await exists(finding.get('CVE-2026-90005')!)).toBe(true);
    expect(await exists(finding.get('CVE-2026-90008')!)).toBe(true);
    expect(await exists(finding.get('CVE-2026-90004')!)).toBe(true);
    expect(await exists(finding.get('technique')!)).toBe(true);
  });

  it('should delete everything hanging on a purged finding and keep the posture line naming no worst finding', async () => {
    const gone = [...['CVE-2026-90001', 'CVE-2026-90002', 'CVE-2026-90009'].map((key) => finding.get(key)!)];
    expect(await db.select().from(assetEvidenceSources).where(inArray(assetEvidenceSources.assetEvidenceId, gone))).toEqual([]);
    expect(await db.select().from(assetEvidenceHistory).where(inArray(assetEvidenceHistory.assetEvidenceId, gone))).toEqual([]);
    expect(await db.select().from(assetEvidenceVerdicts).where(inArray(assetEvidenceVerdicts.assetEvidenceId, gone))).toEqual([]);
    expect(await db.select().from(findingScores).where(inArray(findingScores.assetEvidenceId, gone))).toEqual([]);
    expect(await db.select().from(findingScoreHistory).where(inArray(findingScoreHistory.assetEvidenceId, gone))).toEqual([]);
    expect(await db.select({ score: assetPostureHistory.score, worst: assetPostureHistory.worstAssetEvidenceId, exploitability: assetPostureHistory.worstExploitability })
      .from(assetPostureHistory).where(eq(assetPostureHistory.supportingAssetId, assets.get(SILENT)!))).toEqual([{ score: 61, worst: null, exploitability: 39 }]);
  });

  it('should delete a definition no finding carries any more, and keep one another finding or a test carries', async () => {
    expect(await definitionExists(definitionOf.get(finding.get('telnet')!)!)).toBe(false);
    expect(await definitionExists(definitionOf.get(finding.get('CVE-2026-90001')!)!)).toBe(false);
    expect(await definitionExists(definitionOf.get(finding.get('smb-silent')!)!)).toBe(true);
    expect(await definitionExists(definitionOf.get(finding.get('technique')!)!)).toBe(true);
    expect(purged).toMatchObject({ findings: 8, definitions: 7, definitionsHeld: false, aborted: false });
  });

  it('should fire each statement trigger once for a page, its cascades included', () => {
    expect(firings.toSorted((a, b) => a.table.localeCompare(b.table))).toEqual([
      { table: 'asset_evidence', rows: 8 },
      { table: 'asset_evidence_history', rows: expect.any(Number) },
      { table: 'asset_evidence_source_effects', rows: 0 },
      { table: 'asset_evidence_sources', rows: 7 },
      { table: 'finding_definitions', rows: 7 },
      { table: 'observation_rule_effects', rows: 0 },
    ]);
  });

  it('should leave the asset whose only sign of a person was a purged decision to its connector\'s retirement', async () => {
    const retired = await services.withOrigin(defender.origin).supportingAssets.retireConnectorSources({ connectorId: defender.id, sourceAssetIds: [INVESTED] });

    expect(retired.assets).toBe(1);
    expect(await db.select().from(supportingAssets).where(eq(supportingAssets.id, assets.get(INVESTED)!))).toEqual([]);
  });

  it('should file a purged vulnerability reported again as at its first report', async () => {
    const before = finding.get('CVE-2026-90001')!;
    await report(SILENT, 'CVE-2026-90001');

    const again = await findingOf(SILENT, 'CVE-2026-90001');
    const [row] = await db.select({ reappearances: assetEvidence.reappearanceCount, state: assetEvidence.currentState, createdAt: assetEvidence.createdAt })
      .from(assetEvidence).where(eq(assetEvidence.id, again));
    expect(again).not.toBe(before);
    expect(row).toMatchObject({ reappearances: 0, state: 'applicable' });
    expect(row.createdAt.getTime()).toBeGreaterThan(Date.now() - DAY_MS);
    expect((await db.select({ origin: assetEvidenceHistory.origin }).from(assetEvidenceHistory).where(eq(assetEvidenceHistory.assetEvidenceId, again)))
      .map(({ origin }) => origin)).toEqual(['exposed']);
  });

  it('should file a purged weakness reported again under a new definition', async () => {
    const before = definitionOf.get(finding.get('telnet')!)!;
    await weakness(SILENT, 'Telnet enabled');

    const again = await findingOf(SILENT, 'telnet enabled');
    expect(definitionOf.get(again)).not.toBe(before);
  });

  it('should skip a finding a sync holds, and stop when its signal is aborted', async () => {
    const held = finding.get('CVE-2026-90005')!;
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(500), observedAt: daysAgo(500) }).where(eq(assetEvidenceSources.assetEvidenceId, held));
    const aborted = new AbortController();
    aborted.abort();

    expect(await services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings({ silentSince: daysAgo(DELAY_DAYS), signal: aborted.signal }))
      .toMatchObject({ findings: 0, definitions: 0, aborted: true });
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM asset_evidence WHERE id = ${held} FOR NO KEY UPDATE`);
      await tx.update(assetEvidenceSources).set({ status: 'open', lastReportedAt: new Date() }).where(eq(assetEvidenceSources.assetEvidenceId, held));
      expect((await services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings({ silentSince: daysAgo(DELAY_DAYS) })).findings).toBe(0);
    });
    expect(await exists(held)).toBe(true);
  });
});

describe('the delay of each tenant', () => {
  it('should purge each tenant by its own delay, and nothing where it is turned off', async () => {
    const tenants: Array<string> = [];
    for (const days of [30, null, undefined]) {
      const setup = await createTenantWithAdmin(services);
      if (days !== undefined) {
        await services.withOrigin(setup.origin).crqIndicatorSettings.updateCrqIndicatorSettings({ findingRetentionDays: days });
      }
      const serviceAccountId = uuidv7();
      await services.withOrigin(setup.origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'defender bot' });
      await services.withOrigin(setup.origin).integrationSettings.configureIntegration('microsoft_graph', serviceAccountId);
      const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
      const connectorId = (await services.withOrigin(origin).integrationSettings.getConnectorId('microsoft_graph'))!;
      const held = await services.withOrigin(origin).supportingAssets.bulkUpsertAssets([{
        name: 'db-01', exposure: 'internal', categoryId: 'host', connectorId, source: 'microsoft_graph',
        sourceAssetId: 'db-01', criticality: 'medium', firstSeenAt: new Date(), lastSeenAt: new Date(),
        properties: { family: 'machine', hostname: 'db-01.corp.example' },
      }]);
      const assetId = held.get('db-01')!;
      await services.withOrigin(origin).cve.upsertDefenderReports([{ cveId: 'CVE-2026-91001', cvss: 5, isExploitAvailable: null }]);
      await fileObservations(services.withOrigin(origin), connectorId, [cveMessage({ id: 'db-01:CVE-2026-91001', assetId, observedAt: new Date(), cve: 'CVE-2026-91001' })]);
      await services.withOrigin(origin).supportingAssets.applyStatement({ connectorId, pairs: [{ supportingAssetId: assetId, scope: '' }], asOf: new Date(), reason: 'No longer reported' });
      await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(100), observedAt: daysAgo(100) }).where(eq(assetEvidenceSources.tenantId, setup.tenantId));
      tenants.push(setup.tenantId);
    }

    const remaining = await Promise.all(tenants.map(async (tenantId) => {
      const origin: EventOrigin = { type: 'job', tenantId, jobKind: 'jobs-retention', interactive: false };
      const { findingRetentionDays } = await services.withOrigin(origin).crqIndicatorSettings.getCrqIndicatorSettings();
      if (findingRetentionDays !== null) {
        await services.withOrigin(origin).supportingAssets.purgeUnobservedFindings({ silentSince: daysAgo(findingRetentionDays) });
      }
      return (await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId))).length;
    }));

    expect(remaining).toEqual([0, 1, 1]);
  });
});
