import type { EventOrigin } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSources,
  assetEvidenceVerdicts,
  assetPostureHistory,
  assetTechniqueScores,
  controlCapabilities,
  cve,
  entryOpenings,
  findingDefinitionDescriptions,
  findingDefinitions,
  findingScoreHistory,
  findingScores,
  MAPPING_RULES_LOCK_CLASS,
  mitreTechniques,
  observationRuleEffects,
  supportingAssets,
  supportingAssetsRepository,
} from '@app/module';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { expectMappingDerived } from '../../helpers/mapping-derivation';
import { db, pool } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

afterEach(expectMappingDerived);

const DAY_MS = 86_400_000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);
const silentFor = (days: number) => () => Promise.resolve(daysAgo(days));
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
      id: `${SILENT}:T1003`, assetId: assets.get(SILENT)!, observedAt: new Date(), technique: 'T1003', tested: 'prevent', platformType: 'EDR', scenario: SCENARIO, passed: false,
    })]);
    await services.withOrigin(openaev.origin).supportingAssets.applyStatement({
      connectorId: openaev.id, pairs: [{ supportingAssetId: assets.get(SILENT)!, campaignId: SCENARIO }], asOf: new Date(), reason: 'No longer reported',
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

    for (const key of ['telnet', 'smb-silent']) {
      await db.insert(findingDefinitionDescriptions).values({ id: uuidv7(), tenantId, definitionId: definitionOf.get(finding.get(key)!)!, source: 'xtm_one', subSource: 'wiz', description: `What ${key} is.` });
    }

    await db.execute(sql`CREATE TABLE purge_trigger_firings (table_name text NOT NULL, row_count integer NOT NULL)`);
    await db.execute(sql`CREATE FUNCTION purge_count_firing() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO purge_trigger_firings SELECT TG_TABLE_NAME, count(*) FROM old_rows;
        RETURN NULL;
      END $$`);
    for (const table of COUNTED_TABLES) {
      await db.execute(sql.raw(`CREATE TRIGGER ${table}_purge_count AFTER DELETE ON ${table} REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION purge_count_firing()`));
    }

    purged = await services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings({ silentSince: silentFor(DELAY_DAYS) });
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
    expect((await db.select({ description: findingDefinitionDescriptions.description }).from(findingDefinitionDescriptions)).map((row) => row.description)).toEqual(['What smb-silent is.']);
    expect(purged).toEqual({ findings: 8, definitions: 7, findingPagesHeld: 0, definitionsHeld: false, turnedOff: false, aborted: false });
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

    expect(await services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings({ silentSince: silentFor(DELAY_DAYS), signal: aborted.signal }))
      .toMatchObject({ findings: 0, definitions: 0, aborted: true });
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM asset_evidence WHERE id = ${held} FOR NO KEY UPDATE`);
      await tx.update(assetEvidenceSources).set({ status: 'open', lastReportedAt: new Date() }).where(eq(assetEvidenceSources.assetEvidenceId, held));
      expect((await services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings({ silentSince: silentFor(DELAY_DAYS) })).findings).toBe(0);
    });
    expect(await exists(held)).toBe(true);
  });
});

describe('the delay of each tenant', () => {
  it('should purge each tenant by its own delay, one day included, and nothing where it is turned off', async () => {
    const tenants: Array<string> = [];
    for (const days of [1, null, undefined]) {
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
      await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(2), observedAt: daysAgo(2) }).where(eq(assetEvidenceSources.tenantId, setup.tenantId));
      tenants.push(setup.tenantId);
    }

    const remaining = await Promise.all(tenants.map(async (tenantId) => {
      const origin: EventOrigin = { type: 'job', tenantId, jobKind: 'jobs-retention', interactive: false };
      await services.withOrigin(origin).supportingAssets.purgeUnobservedFindings({ silentSince: async () => {
        const { findingRetentionDays } = await services.withOrigin(origin).crqIndicatorSettings.getCrqIndicatorSettings();
        return findingRetentionDays === null ? null : daysAgo(findingRetentionDays);
      } });
      return (await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId))).length;
    }));

    expect(remaining).toEqual([0, 1, 1]);
  });
});

/** A tenant with an asset both a Defender and an OpenAEV connector report on. */
const newTenant = async () => {
  const setup = await createTenantWithAdmin(services);
  const connectorOf = async (integration: 'microsoft_graph' | 'openaev') => {
    const serviceAccountId = uuidv7();
    await services.withOrigin(setup.origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${integration} bot` });
    await services.withOrigin(setup.origin).integrationSettings.configureIntegration(integration, serviceAccountId);
    const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    return { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId(integration))! };
  };
  const defender = await connectorOf('microsoft_graph');
  const openaev = await connectorOf('openaev');
  const held = await services.withOrigin(defender.origin).supportingAssets.bulkUpsertAssets([{
    name: 'app-01', exposure: 'internal', categoryId: 'host', connectorId: defender.id, source: 'microsoft_graph',
    sourceAssetId: 'app-01', criticality: 'medium', firstSeenAt: new Date(), lastSeenAt: new Date(),
    properties: { family: 'machine', hostname: 'app-01.corp.example' },
  }]);
  const assetId = held.get('app-01')!;
  const jobOrigin: EventOrigin = { type: 'job', tenantId: setup.tenantId, jobKind: 'jobs-retention', interactive: false };
  const purge = (params: { silentSince: () => Promise<Date | null>, signal?: AbortSignal, pageSize?: number }) =>
    services.withOrigin(jobOrigin).supportingAssets.purgeUnobservedFindings(params);
  const cves = async (codes: Array<string>) => {
    await services.withOrigin(defender.origin).cve.upsertDefenderReports(codes.map((cveId) => ({ cveId, cvss: 7.5, isExploitAvailable: null })));
    await fileObservations(services.withOrigin(defender.origin), defender.id, codes.map((code) => cveMessage({ id: `app-01:${code}`, assetId, observedAt: new Date(), cve: code })));
  };
  const walk = (connector: { origin: EventOrigin, id: string } = defender, scope = '') => services.withOrigin(connector.origin).supportingAssets.applyStatement({
    connectorId: connector.id, pairs: [{ supportingAssetId: assetId, scope }], asOf: new Date(), reason: 'No longer reported',
  });
  const silence = (days: number) => db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(days), observedAt: daysAgo(days) })
    .where(eq(assetEvidenceSources.tenantId, setup.tenantId));
  const findings = async () => (await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, setup.tenantId))).length;
  return { ...setup, defender, openaev, assetId, jobOrigin, purge, cves, walk, silence, findings };
};

describe('the walk of the purge', () => {
  it('should cross page boundaries, stop when aborted or turned off between two pages, and finish at the next run', async () => {
    const tenant = await newTenant();
    await tenant.cves(['CVE-2026-92001', 'CVE-2026-92002', 'CVE-2026-92003', 'CVE-2026-92004', 'CVE-2026-92005']);
    await tenant.walk();
    await tenant.silence(500);

    const aborted = new AbortController();
    let asked = 0;
    const abortedRun = await tenant.purge({ pageSize: 2, signal: aborted.signal, silentSince: () => {
      asked += 1;
      if (asked === 2) {
        aborted.abort();
      }
      return Promise.resolve(daysAgo(400));
    } });
    expect(abortedRun).toMatchObject({ findings: 2, aborted: true });
    expect(await tenant.findings()).toBe(3);

    let turnedOffAfter = 0;
    const turnedOffRun = await tenant.purge({ pageSize: 2, silentSince: () => {
      turnedOffAfter += 1;
      return Promise.resolve(turnedOffAfter === 1 ? daysAgo(400) : null);
    } });
    expect(turnedOffRun).toMatchObject({ findings: 2, definitions: 0, turnedOff: true });
    expect(await tenant.findings()).toBe(1);

    expect(await tenant.purge({ pageSize: 2, silentSince: silentFor(400) })).toMatchObject({ findings: 1, definitions: 5, aborted: false, turnedOff: false });
    expect(await tenant.findings()).toBe(0);
  });

  it('should keep a finding last reported exactly at the bound, and take it a millisecond later', async () => {
    const tenant = await newTenant();
    await tenant.cves(['CVE-2026-92011']);
    await tenant.walk();
    const bound = daysAgo(400);
    await db.update(assetEvidenceSources).set({ lastReportedAt: bound, observedAt: bound }).where(eq(assetEvidenceSources.tenantId, tenant.tenantId));

    expect((await tenant.purge({ silentSince: () => Promise.resolve(bound) })).findings).toBe(0);
    expect((await tenant.purge({ silentSince: () => Promise.resolve(new Date(bound.getTime() + 1)) })).findings).toBe(1);
  });

  it('should keep a finding a connector silent for longer than the delay closes today', async () => {
    const tenant = await newTenant();
    await tenant.cves(['CVE-2026-92022']);
    await tenant.silence(500);

    await tenant.walk();

    expect((await db.select({ status: assetEvidenceSources.status }).from(assetEvidenceSources).where(eq(assetEvidenceSources.tenantId, tenant.tenantId)))).toEqual([{ status: 'not_reported' }]);
    expect((await tenant.purge({ silentSince: silentFor(400) })).findings).toBe(0);
    expect(await tenant.findings()).toBe(1);
  });

  it('should ignore a date of the source ahead of the clock, and date the finding by the last message received', async () => {
    const tenant = await newTenant();
    await tenant.cves(['CVE-2026-92021']);
    await tenant.walk();
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(500), observedAt: new Date(Date.now() + 365 * DAY_MS) })
      .where(eq(assetEvidenceSources.tenantId, tenant.tenantId));

    expect((await tenant.purge({ silentSince: silentFor(400) })).findings).toBe(1);
  });

  it('should keep a check filed as an expectation, passed, closed and silent for longer than the delay', async () => {
    const tenant = await newTenant();
    const scope = 'tls-pqc:app-01:443';
    await fileObservations(services.withOrigin(tenant.openaev.origin), tenant.openaev.id, [
      tlsPqcMessage({ id: 'app-01:tls-pqc:no_hybrid_key_exchange:443', assetId: tenant.assetId, observedAt: new Date(), scope, kind: 'no_hybrid_key_exchange', port: 443, failed: false }),
    ]);
    await tenant.walk(tenant.openaev, scope);
    await tenant.silence(500);
    const [check] = await db.select({ state: assetEvidence.currentState, status: assetEvidenceSources.status }).from(assetEvidence)
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.assetEvidenceId, assetEvidence.id))
      .where(eq(assetEvidence.tenantId, tenant.tenantId));
    expect(check.state).not.toBe('applicable');
    expect(check.status).not.toBe('open');

    expect(await tenant.purge({ silentSince: silentFor(400) })).toMatchObject({ findings: 0, definitions: 0 });
    expect(await tenant.findings()).toBe(1);
  });

  it('should keep a finding reopened after it was selected: the delete asks again on its own', async () => {
    const tenant = await newTenant();
    await tenant.cves(['CVE-2026-92031']);
    await tenant.walk();
    await tenant.silence(500);
    const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenant.tenantId));
    const repo = repositoryContextOf(db, tenant.jobOrigin);
    expect((await supportingAssetsRepository.lockUnobservedFindings(repo, [id], daysAgo(400))).map((row) => row.id)).toEqual([id]);

    await db.update(assetEvidenceSources).set({ status: 'open' }).where(eq(assetEvidenceSources.assetEvidenceId, id));

    expect(await supportingAssetsRepository.deleteUnobservedFindings(repo, [id], daysAgo(400))).toBe(0);
    expect(await tenant.findings()).toBe(1);
  });

  it('should leave a page to the next run while a message or a rule write holds the tenant\'s lock', async () => {
    const tenant = await newTenant();
    await tenant.cves(['CVE-2026-92041', 'CVE-2026-92042', 'CVE-2026-92043']);
    await tenant.walk();
    await tenant.silence(500);
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(300), observedAt: daysAgo(300) })
      .where(and(eq(assetEvidenceSources.tenantId, tenant.tenantId), eq(assetEvidenceSources.sourceFindingId, 'app-01:CVE-2026-92043')));
    const other = await pool.connect();
    try {
      await other.query('select pg_advisory_lock_shared($1, hashtext($2))', [MAPPING_RULES_LOCK_CLASS, tenant.tenantId]);
      expect(await tenant.purge({ silentSince: silentFor(400) })).toMatchObject({ findings: 2, definitions: 0, findingPagesHeld: 0, definitionsHeld: true });
      await other.query('select pg_advisory_unlock_shared($1, hashtext($2))', [MAPPING_RULES_LOCK_CLASS, tenant.tenantId]);

      await other.query('select pg_advisory_lock($1, hashtext($2))', [MAPPING_RULES_LOCK_CLASS, tenant.tenantId]);
      expect(await tenant.purge({ silentSince: silentFor(200) })).toMatchObject({ findings: 0, definitions: 0, findingPagesHeld: 1, definitionsHeld: true });
      await other.query('select pg_advisory_unlock($1, hashtext($2))', [MAPPING_RULES_LOCK_CLASS, tenant.tenantId]);
    } finally {
      other.release();
    }

    expect(await tenant.purge({ silentSince: silentFor(200) })).toMatchObject({ findings: 1, definitions: 3, findingPagesHeld: 0, definitionsHeld: false });
  });

  it('should leave a finding to the next run while a sync holds its definition, and keep the counts of what it carries', async () => {
    const tenant = await newTenant();
    const second = (await services.withOrigin(tenant.defender.origin).supportingAssets.bulkUpsertAssets([{
      name: 'app-02', exposure: 'internal', categoryId: 'host', connectorId: tenant.defender.id, source: 'microsoft_graph',
      sourceAssetId: 'app-02', criticality: 'medium', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'app-02.corp.example' },
    }])).get('app-02')!;
    await fileObservations(services.withOrigin(tenant.openaev.origin), tenant.openaev.id, [tenant.assetId, second].map((assetId) => ({
      ...weaknessMessage({ id: `${assetId}:smb`, assetId, observedAt: new Date(), name: 'SMB signing not required' }), effects: { degrades: [{ control: 'OSH' }] },
    })));
    await tenant.walk(tenant.openaev);
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(500), observedAt: daysAgo(500) })
      .where(and(eq(assetEvidenceSources.tenantId, tenant.tenantId), eq(assetEvidenceSources.sourceFindingId, `${tenant.assetId}:smb`)));
    const [{ definitionId }] = await db.select({ definitionId: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenant.tenantId)).limit(1);
    const carriers = async () => (await db.execute<{ n: number }>(sql`select coalesce(sum(carriers), 0)::int as n from finding_definition_mapping_carriers where definition_id = ${definitionId}`)).rows[0].n;
    expect(await carriers()).toBe(1);

    const sync = await pool.connect();
    try {
      await sync.query('begin');
      await sync.query('select 1 from finding_definitions where id = $1 for no key update', [definitionId]);
      expect(await tenant.purge({ silentSince: silentFor(400) })).toMatchObject({ findings: 0, definitions: 0 });
      await sync.query('rollback');
    } finally {
      sync.release();
    }

    expect(await tenant.purge({ silentSince: silentFor(400) })).toMatchObject({ findings: 1, definitions: 0 });
    expect(await tenant.findings()).toBe(1);
    expect(await carriers()).toBe(1);
  });
});

describe('the dates a closing gives', () => {
  it('should keep a finding a source closed today with a date of its own long past', async () => {
    const tenant = await newTenant();
    await services.withOrigin(tenant.defender.origin).cve.upsertDefenderReports([{ cveId: 'CVE-2026-93001', cvss: 7.5, isExploitAvailable: null }]);
    const registered = await services.withOrigin(tenant.origin).findingSources.registerOutsideSource({ sourceType: 'acme', closesItself: true });
    const acme = services.withOrigin({ type: 'connector', serviceAccountId: registered.serviceAccountId, tenantId: tenant.tenantId });
    const source = { id: registered.id, sourceType: 'acme', closesItself: true };
    const message = (status: 'open' | 'withdrawn', observedAt: Date) => ({ ...cveMessage({ id: 'f-1', assetId: tenant.assetId, observedAt, cve: 'CVE-2026-93001' }), status });
    expect((await acme.supportingAssets.applyOutsideMessages(source, [message('open', daysAgo(600))]))[0]).toMatchObject({ answer: { outcome: 'accepted' } });
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(500) }).where(eq(assetEvidenceSources.tenantId, tenant.tenantId));

    expect((await acme.supportingAssets.applyOutsideMessages(source, [message('withdrawn', daysAgo(450))]))[0]).toMatchObject({ answer: { outcome: 'accepted' } });

    expect((await tenant.purge({ silentSince: silentFor(400) })).findings).toBe(0);
    expect(await tenant.findings()).toBe(1);
  });

  it('should leave the CVE retirement of a connector as it was: its own closing widens no pair it walks', async () => {
    const tenant = await newTenant();
    const scope = 'oaev-asset-1';
    await services.withOrigin(tenant.defender.origin).cve.upsertDefenderReports(['CVE-2026-93011', 'CVE-2026-93012'].map((cveId) => ({ cveId, cvss: 7.5, isExploitAvailable: null })));
    const openaev = (status: 'open' | 'withdrawn', code: string) => ({ ...cveMessage({ id: `${scope}:${code}`, assetId: tenant.assetId, observedAt: new Date(), scope, cve: code }), status });
    await fileObservations(services.withOrigin(tenant.openaev.origin), tenant.openaev.id, [openaev('open', 'CVE-2026-93011'), openaev('open', 'CVE-2026-93012')]);
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(2), observedAt: daysAgo(2) }).where(eq(assetEvidenceSources.tenantId, tenant.tenantId));
    const since = daysAgo(1);

    await fileObservations(services.withOrigin(tenant.openaev.origin), tenant.openaev.id, [openaev('withdrawn', 'CVE-2026-93011')]);
    const pairs = await services.withOrigin(tenant.openaev.origin).supportingAssets.findCveScopePairsSince(tenant.openaev.id, since);
    if (pairs.length > 0) {
      await services.withOrigin(tenant.openaev.origin).supportingAssets.applyStatement({ connectorId: tenant.openaev.id, pairs, asOf: since, reason: 'No longer reported by OpenAEV' });
    }

    expect(pairs).toEqual([]);
    expect((await db.select({ id: assetEvidenceSources.sourceFindingId, status: assetEvidenceSources.status }).from(assetEvidenceSources)
      .where(eq(assetEvidenceSources.tenantId, tenant.tenantId)).orderBy(assetEvidenceSources.sourceFindingId))).toEqual([
      { id: `${scope}:CVE-2026-93011`, status: 'withdrawn' },
      { id: `${scope}:CVE-2026-93012`, status: 'open' },
    ]);
  });
});

describe('what goes with a purged finding', () => {
  it('should empty every table hanging on it, and keep each posture line, naming no worst finding where it named it', async () => {
    const tenant = await newTenant();
    await services.withOrigin(tenant.defender.origin).cve.upsertDefenderReports(['CVE-2026-94001', 'CVE-2026-94002'].map((cveId) => ({ cveId, cvss: 7.5, isExploitAvailable: null })));
    await fileObservations(services.withOrigin(tenant.defender.origin), tenant.defender.id, [
      cveMessage({ id: 'app-01:CVE-2026-94001', assetId: tenant.assetId, observedAt: new Date(), cve: 'CVE-2026-94001', software: [{ vendor: 'acme', name: 'gateway', version: '2.1.0' }] }),
      cveMessage({ id: 'app-01:CVE-2026-94002', assetId: tenant.assetId, observedAt: new Date(), cve: 'CVE-2026-94002' }),
    ]);
    await fileObservations(services.withOrigin(tenant.openaev.origin), tenant.openaev.id, [
      { ...weaknessMessage({ id: 'app-01:smb', assetId: tenant.assetId, observedAt: new Date(), name: 'SMB signing not required' }), effects: { degrades: [{ control: 'OSH' }] } },
    ]);
    const idOf = async (code: string) => (await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .innerJoin(findingDefinitions, eq(findingDefinitions.id, assetEvidence.definitionId))
      .where(and(eq(assetEvidence.tenantId, tenant.tenantId), eq(findingDefinitions.identifier, code))))[0].id;
    const purged = await idOf('CVE-2026-94001');
    const weakness = await idOf('smb signing not required');
    const kept = await idOf('CVE-2026-94002');
    const [observation] = await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, purged));
    const [capability] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).limit(1);
    const [technique] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).limit(1);
    const [cveRow] = await db.select({ id: cve.id }).from(cve).where(and(eq(cve.tenantId, tenant.tenantId), eq(cve.cveId, 'CVE-2026-94001')));
    await db.insert(observationRuleEffects).values({ id: uuidv7(), tenantId: tenant.tenantId, assetEvidenceSourceId: observation.id, ruleId: uuidv7(), ruleName: 'Gateways', ruleMode: 'add', capabilityId: capability.id });
    await db.insert(assetTechniqueScores).values({ tenantId: tenant.tenantId, supportingAssetId: tenant.assetId, mitreTechniqueId: technique.id, score: 70, assetEvidenceId: purged });
    await db.insert(entryOpenings).values({ tenantId: tenant.tenantId, assetEvidenceId: purged, supportingAssetId: tenant.assetId, mitreTechniqueId: technique.id, cveId: cveRow.id, opening: 0.4, threat: 0.5 });
    const posture = (changedAt: Date, worst: string) => ({
      id: uuidv7(), supportingAssetId: tenant.assetId, tenantId: tenant.tenantId, score: 60, changedAt,
      worstAssetEvidenceId: worst, worstExploitability: 40, criticalCount: 0, highCount: 1, mediumCount: 0, lowCount: 0,
    });
    await db.insert(assetPostureHistory).values([posture(daysAgo(450), purged), posture(daysAgo(300), kept)]);
    await tenant.walk();
    await tenant.walk(tenant.openaev);
    await db.update(assetEvidenceSources).set({ lastReportedAt: daysAgo(500), observedAt: daysAgo(500) }).where(inArray(assetEvidenceSources.assetEvidenceId, [purged, weakness]));
    await fileObservations(services.withOrigin(tenant.defender.origin), tenant.defender.id, [cveMessage({ id: 'app-01:CVE-2026-94002', assetId: tenant.assetId, observedAt: new Date(), cve: 'CVE-2026-94002' })]);
    const count = async (table: string) =>
      (await db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)} where tenant_id = ${tenant.tenantId}`)).rows[0].n;
    const namingWorst = async () => (await db.select({ n: sql<number>`count(*)::int` }).from(assetPostureHistory)
      .where(and(eq(assetPostureHistory.tenantId, tenant.tenantId), isNotNull(assetPostureHistory.worstAssetEvidenceId))))[0].n;
    const before = {
      software: await count('asset_evidence_source_software'), effects: await count('asset_evidence_source_effects'), ruleEffects: await count('observation_rule_effects'),
      techniqueScores: await count('asset_technique_scores'), entryOpenings: await count('entry_openings'), postureLines: await count('asset_posture_history'), namingWorst: await namingWorst(),
    };

    expect(await tenant.purge({ silentSince: silentFor(400) })).toMatchObject({ findings: 2 });

    expect(before).toEqual({ software: 1, effects: 1, ruleEffects: 1, techniqueScores: 1, entryOpenings: 1, postureLines: 2, namingWorst: 2 });
    expect({
      software: await count('asset_evidence_source_software'), effects: await count('asset_evidence_source_effects'), ruleEffects: await count('observation_rule_effects'),
      techniqueScores: await count('asset_technique_scores'), entryOpenings: await count('entry_openings'), postureLines: await count('asset_posture_history'), namingWorst: await namingWorst(),
    }).toEqual({ software: 0, effects: 0, ruleEffects: 0, techniqueScores: 0, entryOpenings: 0, postureLines: 2, namingWorst: 1 });
    expect((await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenant.tenantId))).map(({ id }) => id)).toEqual([kept]);
  });
});
