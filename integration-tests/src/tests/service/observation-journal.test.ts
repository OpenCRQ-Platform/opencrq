import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { EventOrigin, ObservationMessage, PushedEvidenceInput } from '@app/module';
import {
  assetEvidence, assetEvidenceHistory, assetEvidenceSourceEffects, assetEvidenceSourceEvents, assetEvidenceSourceMetadata, assetEvidenceSources, assetEvidenceSourceSoftware, controlCapabilities, cve,
  decodeJournalValue, decodeObservationJournalValue, portMetadata, supportingAssetSources, users,
} from '@app/module';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { fastify } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createObservationsRouteDeps } from '@app/back/src/features/observations-api/observations-deps';
import { OBSERVATIONS_PATH, registerObservationsRoutes } from '@app/back/src/features/observations-api/observations-routes';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, tlsPqcMessage } from '../../helpers/finding-messages';
import { expectMappingDerived } from '../../helpers/mapping-derivation';
import { db, pool } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-94501';

const JOURNALED = {
  status: 'status', result: 'result', reason: 'reason', scope: 'scope', subSource: 'sub_source', readsVersion: 'reads_version',
  installedVersion: 'installed_version', fixedVersion: 'fixed_version', fixAvailable: 'fix_available', reportedSeverity: 'reported_severity',
  severityLevel: 'severity_level', cvssScore: 'cvss_score', remediation: 'remediation', tags: 'tags', reportingProduct: 'reporting_product',
  reportedCweIds: 'reported_cwe_ids', sourceInjectorContractId: 'source_injector_contract_id', scenarioName: 'scenario_name',
} as const;

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 9, minute));

afterEach(expectMappingDerived);

describe('The journal of what an observation said', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let connectorOrigin: EventOrigin;
  let serviceAccountId: string;
  let connectorId: string;
  let assetId: string;

  const createAsset = async (origin: EventOrigin = adminOrigin) => {
    const id = uuidv7();
    await services.withOrigin(origin).supportingAssets.createSupportingAsset({ id, name: `Host ${id.slice(-6)}`, exposure: 'internal', categoryId: 'host' });
    return id;
  };

  const send = (...messages: Array<ObservationMessage>) => fileObservations(services.withOrigin(connectorOrigin), connectorId, messages);

  const observationOf = async (sourceFindingId: string) => {
    const [row] = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.sourceFindingId, sourceFindingId));
    return row;
  };

  const journalOf = (observationId: string) => db
    .select({
      field: assetEvidenceSourceEvents.field,
      oldValue: assetEvidenceSourceEvents.oldValue,
      newValue: assetEvidenceSourceEvents.newValue,
      userId: assetEvidenceSourceEvents.userId,
      serviceAccountId: assetEvidenceSourceEvents.serviceAccountId,
      observedAt: assetEvidenceSourceEvents.observedAt,
      handedOverFrom: assetEvidenceSourceEvents.handedOverFrom,
    })
    .from(assetEvidenceSourceEvents)
    .where(eq(assetEvidenceSourceEvents.assetEvidenceSourceId, observationId))
    .orderBy(asc(assetEvidenceSourceEvents.createdAt), asc(assetEvidenceSourceEvents.id));

  const lineCount = async () => (await db.select({ value: count() }).from(assetEvidenceSourceEvents))[0].value;

  const linesWrittenBy = async (step: () => Promise<unknown>) => {
    const before = await lineCount();
    await step();
    return (await lineCount()) - before;
  };

  const byConnector = { userId: null, serviceAccountId: '' };

  const byDate = (a: { observedAt: Date, field: string | null }, b: { observedAt: Date, field: string | null }) =>
    a.observedAt.getTime() - b.observedAt.getTime() || (a.field ?? '').localeCompare(b.field ?? '');

  beforeEach(async () => {
    await truncateAllTables(db);
    ({ tenantId, origin: adminOrigin, userId: adminUserId } = await createTenantWithAdmin(services));
    serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
    byConnector.serviceAccountId = serviceAccountId;
    assetId = await createAsset();
    await db.insert(cve).values({ id: uuidv7(), tenantId, cveId: CVE_ID });
  });

  describe('a message', () => {
    const report = (observedAt: Date, said: {
      cvss: number,
      tags: ReadonlyArray<string>,
      level: 'critical' | 'high' | 'medium' | 'low',
      installed: string,
      port: number,
      fixAvailable: boolean,
      fixed?: boolean,
      run?: string,
    }): ObservationMessage => ({
      ...cveMessage({
        id: 'vuln-1',
        assetId,
        observedAt,
        cve: CVE_ID,
        fixed: said.fixed,
        cwe: ['CWE-79'],
        severity: { reported: said.level.toUpperCase(), level: said.level, cvss: said.cvss },
        versions: { installed: said.installed, fixed: '2.4.62', fixAvailable: said.fixAvailable },
        provenance: { link: `https://scanner.example/${said.run ?? 'run-1'}` },
      }),
      tags: [...said.tags],
      metadata: [portMetadata(said.port), { label: 'Protocol', value: 'tcp', type: 'text' }],
      remediation: 'Upgrade the web server',
    });

    const v1 = { cvss: 7.5, tags: ['pci'], level: 'high', installed: '2.4.58', port: 443, fixAvailable: false } as const;
    const v2 = { cvss: 9.8, tags: ['pci', 'internet'], level: 'critical', installed: '2.4.58', port: 8443, fixAvailable: true } as const;
    const v3 = { cvss: 9.8, tags: ['internet'], level: 'critical', installed: '2.4.60', port: 8443, fixAvailable: true, fixed: true } as const;

    const journaledOf = (row: typeof assetEvidenceSources.$inferSelect): Record<string, unknown> =>
      Object.fromEntries(Object.entries(row).filter(([property]) => Object.hasOwn(JOURNALED, property)));

    it('should write one line naming its sender and no field for the first message, then one line per field a newer one changes', async () => {
      await send(report(at(1), v1));
      const observation = await observationOf('vuln-1');

      expect(await journalOf(observation.id)).toEqual([{ field: null, oldValue: null, newValue: null, ...byConnector, observedAt: at(1), handedOverFrom: null }]);

      await send(report(at(2), v2));

      const byField = (a: { field: string | null }, b: { field: string | null }) => (a.field ?? '').localeCompare(b.field ?? '');
      expect((await journalOf(observation.id)).slice(1).toSorted(byField)).toEqual([
        { field: 'cvss_score', oldValue: '7.5', newValue: '9.8' },
        { field: 'fix_available', oldValue: 'false', newValue: 'true' },
        { field: 'metadata', oldValue: '{"label":"Port","value":"443","type":"number"}', newValue: null },
        { field: 'metadata', oldValue: null, newValue: '{"label":"Port","value":"8443","type":"number"}' },
        { field: 'reported_severity', oldValue: '"HIGH"', newValue: '"CRITICAL"' },
        { field: 'severity_level', oldValue: '"high"', newValue: '"critical"' },
        { field: 'tags', oldValue: '["pci"]', newValue: '["pci","internet"]' },
      ].map((line) => ({ ...line, ...byConnector, observedAt: at(2), handedOverFrom: null })));
    });

    it('should give back, read in order from what the observation holds now, each version it held and who sent it', async () => {
      const versions: Array<Record<string, unknown>> = [];
      for (const [minute, said] of [[1, v1], [2, v2], [3, v3]] as const) {
        await send(report(at(minute), said));
        versions.push(journaledOf(await observationOf('vuln-1')));
      }
      const observation = await observationOf('vuln-1');
      const lines = await journalOf(observation.id);

      // Undoing the lines of each message, newest first, walks back through the versions.
      const rebuilt: Array<{ said: Record<string, unknown>, sentBy: string | null }> = [];
      const current: Record<string, unknown> = journaledOf(observation);
      for (const date of [...new Set(lines.map((line) => line.observedAt.getTime()))].toSorted((a, b) => b - a)) {
        const ofMessage = lines.filter((line) => line.observedAt.getTime() === date);
        rebuilt.unshift({ said: { ...current }, sentBy: ofMessage[0].serviceAccountId ?? ofMessage[0].userId });
        for (const line of ofMessage.filter((one) => one.field !== null && one.field !== 'metadata')) {
          const property = Object.entries(JOURNALED).find(([, field]) => field === line.field)![0];
          expect(decodeJournalValue(line.newValue)).toEqual(current[property]);
          current[property] = decodeJournalValue(line.oldValue);
        }
      }

      expect(rebuilt).toEqual(versions.map((said) => ({ said, sentBy: serviceAccountId })));
      expect(lines[0].field).toBeNull();
      expect(new Set(lines.flatMap((line) => (line.field === null ? [] : [line.field])))).toEqual(new Set(['status', 'severity_level', 'cvss_score', 'tags', 'metadata', 'reported_severity', 'fix_available', 'installed_version']));
    });

    it('should write no line for the same message sent again, nor for an older one, nor for a newer one that only moves the link and the dates', async () => {
      await send(report(at(2), v1));
      const observation = await observationOf('vuln-1');

      expect(await linesWrittenBy(() => send(report(at(2), v1)))).toBe(0);
      expect(await linesWrittenBy(() => services.withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [report(at(1), v2)]))).toBe(0);
      expect(await linesWrittenBy(() => send(report(at(5), { ...v1, run: 'run-2' })))).toBe(0);

      const after = await observationOf('vuln-1');
      expect(after).toMatchObject({ link: 'https://scanner.example/run-2', cvssScore: 7.5 });
      expect(await journalOf(observation.id)).toHaveLength(1);
    });

    it('should write a line when the source rewords the description of what it saw', async () => {
      const described = (observedAt: Date, description: string): ObservationMessage =>
        ({ ...cveMessage({ id: 'vuln-1', assetId, observedAt, cve: CVE_ID }), subject: { code: CVE_ID, description } });
      await send(described(at(1), 'xz 5.6.0 carries a backdoor.'));
      await send(described(at(2), 'xz 5.6.0 and 5.6.1 carry a backdoor.'));
      const observation = await observationOf('vuln-1');

      expect((await journalOf(observation.id)).map(({ field, oldValue, newValue }) => [field, decodeObservationJournalValue(oldValue), decodeObservationJournalValue(newValue)])).toEqual([
        [null, null, null],
        ['reported_description', 'xz 5.6.0 carries a backdoor.', 'xz 5.6.0 and 5.6.1 carry a backdoor.'],
      ]);
    });

    it('should refuse a message under an origin naming neither a person nor a service account, writing nothing', async () => {
      const jobOrigin: EventOrigin = { type: 'job', tenantId, jobKind: 'openaev-findings-sync', interactive: false };

      await expect(services.withOrigin(jobOrigin).supportingAssets.applyObservations(connectorId, [report(at(1), v1)])).rejects.toThrow('names none');

      expect(await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources)).toEqual([]);
      expect(await lineCount()).toBe(0);
    });

    it('should write a line for the status of a closing message, of a closing statement and of a reopening', async () => {
      const technique = (observedAt: Date, status: 'open' | 'retired' = 'open') =>
        ({ ...techniqueMessage({ id: 'test-1', assetId, observedAt, technique: 'T1003', tested: 'detect', platformType: 'EDR', scenario: 'scn-1' }), status });
      // A statement closes what was last received before it: the dates follow the clock of the sync.
      const later = (minutes: number) => new Date(Math.ceil(Date.now() / 60_000) * 60_000 + minutes * 60_000);
      await send(technique(at(1)));
      const observation = await observationOf('test-1');

      await services.withOrigin(connectorOrigin).supportingAssets.applyStatement({ connectorId, pairs: [{ supportingAssetId: assetId, campaignId: 'scn-1' }], asOf: later(1), reason: 'Not run again' });
      const [finding] = await db.select().from(assetEvidence).where(eq(assetEvidence.id, observation.assetEvidenceId));
      await services.withOrigin(connectorOrigin).supportingAssets.refreshEvidenceSources({
        connectorId,
        keys: [{ supportingAssetId: assetId, campaignId: 'scn-1', mitreTechniqueId: finding.mitreTechniqueId!, expectationType: finding.expectationType!, securityPlatformTypes: [finding.securityPlatformType!] }],
        reportedAt: later(2),
      });
      await services.withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [technique(later(3), 'retired')]);

      expect((await journalOf(observation.id)).map(({ field, oldValue, newValue, observedAt }) => ({ field, oldValue, newValue, observedAt }))).toEqual([
        { field: null, oldValue: null, newValue: null, observedAt: at(1) },
        { field: 'status', oldValue: '"open"', newValue: '"retired"', observedAt: later(1) },
        { field: 'status', oldValue: '"retired"', newValue: '"open"', observedAt: later(2) },
        { field: 'status', oldValue: '"open"', newValue: '"retired"', observedAt: later(3) },
      ]);
      expect((await journalOf(observation.id)).every((line) => line.serviceAccountId === serviceAccountId && line.userId === null)).toBe(true);
    });

    it('should close by a line on the observation it leaves an id that moves to another asset, naming the sender', async () => {
      const elsewhere = await createAsset();
      await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(1), cve: CVE_ID }));
      const left = await observationOf('vuln-1');

      await send(cveMessage({ id: 'vuln-1', assetId: elsewhere, observedAt: at(2), cve: CVE_ID }));

      expect((await journalOf(left.id)).map(({ field, newValue, serviceAccountId: account }) => ({ field, newValue, account }))).toEqual([
        { field: null, newValue: null, account: serviceAccountId },
        { field: 'status', newValue: '"not_reported"', account: serviceAccountId },
      ]);
    });

    it('should chain the values before of two closings of one observation sent at once', async () => {
      await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(1), cve: CVE_ID }));
      const observation = await observationOf('vuln-1');
      const waitingOnLocks = async (wanted: number) => {
        for (let tries = 0; tries < 200; tries += 1) {
          const { rows: [{ waiting }] } = await pool.query<{ waiting: number }>(
            'select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = \'Lock\' and pid <> pg_backend_pid()',
          );
          if (waiting >= wanted) {
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        throw new Error(`fewer than ${wanted} closings waiting`);
      };
      // The first closing waits, its observation closed, on the history its finding's state is derived into.
      const gate = await pool.connect();
      await gate.query('begin');
      await gate.query('lock table asset_evidence_history in exclusive mode');
      const first = send({ ...cveMessage({ id: 'vuln-1', assetId, observedAt: at(2), cve: CVE_ID }), status: 'not_reported' });
      await waitingOnLocks(1);
      const second = send({ ...cveMessage({ id: 'vuln-1', assetId, observedAt: at(3), cve: CVE_ID }), status: 'withdrawn' });
      await waitingOnLocks(2);
      await gate.query('commit');
      gate.release();
      await Promise.all([first, second]);

      expect((await journalOf(observation.id)).map(({ field, oldValue, newValue }) => ({ field, oldValue, newValue }))).toEqual([
        { field: null, oldValue: null, newValue: null },
        { field: 'status', oldValue: '"open"', newValue: '"not_reported"' },
        { field: 'status', oldValue: '"not_reported"', newValue: '"withdrawn"' },
      ]);
    });
  });

  describe('the software and the effects', () => {
    const setLinesOf = async (observationId: string) => (await journalOf(observationId))
      .filter((line) => line.field === 'software' || line.field === 'effects')
      .map(({ field, oldValue, newValue, observedAt, serviceAccountId: account }) => ({ field, before: decodeObservationJournalValue(oldValue), after: decodeObservationJournalValue(newValue), observedAt, account }));

    it('should write a line per software removed and per software added, and none for the first message, the same one sent again or an older one', async () => {
      const openssl = (version: string) => ({ vendor: 'openssl', name: 'openssl', version });
      const nginx = { vendor: null, name: 'nginx', version: '1.25.3' };
      const vulnerability = (observedAt: Date, software: NonNullable<ObservationMessage['software']>) => cveMessage({ id: 'vuln-1', assetId, observedAt, cve: CVE_ID, software });
      await send(vulnerability(at(1), [openssl('3.0.1')]));
      const observation = await observationOf('vuln-1');

      await send(vulnerability(at(2), [openssl('3.0.2'), nginx]));

      expect(await linesWrittenBy(() => send(vulnerability(at(2), [nginx, openssl('3.0.2')])))).toBe(0);
      expect(await linesWrittenBy(() => services.withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [vulnerability(at(1), [])]))).toBe(0);
      expect((await journalOf(observation.id))[0].field).toBeNull();
      expect(await setLinesOf(observation.id)).toEqual([
        { field: 'software', before: openssl('3.0.1'), after: null },
        { field: 'software', before: null, after: openssl('3.0.2') },
        { field: 'software', before: null, after: nginx },
      ].map((line) => ({ ...line, observedAt: at(2), account: serviceAccountId })));
    });

    it('should write a line per effect removed and per effect added, an effect whose reach moved read as removed then added', async () => {
      const capabilityOf = async (externalId: string) => (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;
      const [osh, ndr] = [await capabilityOf('OSH'), await capabilityOf('NDR')];
      const effect = (capabilityId: string, reach: number | null) => ({ capabilityId, techniqueExternalId: null, function: null, measures: reach !== null, reach });
      const test = (observedAt: Date, declaration: Pick<ObservationMessage, 'effects' | 'compliance'>): ObservationMessage =>
        ({ ...tlsPqcMessage({ id: 'test-1', assetId, observedAt, kind: 'no_tls13', port: null, failed: true }), effects: declaration.effects, compliance: declaration.compliance });
      const widened = { compliance: { controls: [{ control: 'OSH', reach: 0.8 }] }, effects: { degrades: [{ control: 'NDR' }] } };
      await send(test(at(1), { compliance: { controls: [{ control: 'OSH', reach: 0.5 }] } }));
      const observation = await observationOf('test-1');

      await send(test(at(2), widened));

      expect(await linesWrittenBy(() => send(test(at(3), widened)))).toBe(0);
      const lines = await setLinesOf(observation.id);
      expect(lines[0]).toEqual({ field: 'effects', before: effect(osh, 0.5), after: null, observedAt: at(2), account: serviceAccountId });
      expect(lines.slice(1).map(({ after }) => after)).toEqual(expect.arrayContaining([effect(osh, 0.8), effect(ndr, null)]));
      expect(lines.slice(1)).toHaveLength(2);
      expect(lines.slice(1).every((line) => line.before === null)).toBe(true);
    });
  });

  describe('a finding entered by hand', () => {
    it('should keep who entered it and who closed it, each on a line of their own', async () => {
      const closer = await createTenantUser(services, db, adminOrigin);
      const evidenceId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: evidenceId, supportingAssetId: assetId, cve: { publishedId: CVE_ID }, userId: adminUserId });
      const [entry] = await db.select().from(assetEvidenceSources).where(and(eq(assetEvidenceSources.assetEvidenceId, evidenceId), eq(assetEvidenceSources.origin, 'manual')));

      await services.withOrigin(closer.origin).supportingAssets.closeEvidenceEntry({ evidenceId, userId: closer.userId });

      expect((await journalOf(entry.id)).map(({ field, oldValue, newValue, userId, serviceAccountId: account }) => ({ field, oldValue, newValue, userId, account }))).toEqual([
        { field: null, oldValue: null, newValue: null, userId: adminUserId, account: null },
        { field: 'status', oldValue: '"open"', newValue: '"withdrawn"', userId: closer.userId, account: null },
      ]);
    });

    it('should keep a line for each person who enters it again while it is open, and none for its author saying it again', async () => {
      const other = await createTenantUser(services, db, adminOrigin);
      const evidenceId = uuidv7();
      const enter = (by: { origin: EventOrigin, userId: string }) => services.withOrigin(by.origin).supportingAssets.createEvidence({ id: evidenceId, supportingAssetId: assetId, cve: { publishedId: CVE_ID }, userId: by.userId });
      const author = { origin: adminOrigin, userId: adminUserId };

      await enter(author);
      await enter(other);
      await enter(other);
      await enter(author);

      const [entry] = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.origin, 'manual'));
      expect((await journalOf(entry.id)).map(({ field, userId }) => ({ field, userId }))).toEqual([
        { field: null, userId: adminUserId },
        { field: null, userId: other.userId },
        { field: null, userId: adminUserId },
      ]);
    });

    describe('after the upgrade', () => {
      const upgrade = () => {
        const statements = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0082_observation_journal.sql'), 'utf8')
          .split('--> statement-breakpoint')
          .filter((statement) => statement.includes('INSERT INTO asset_evidence_source_events'));
        expect(statements).toHaveLength(1);
        return db.execute(sql.raw(statements[0]));
      };

      it('should name as the first line of a hand entry the person who entered it, though another closed it, and give no other observation one', async () => {
        const closer = await createTenantUser(services, db, adminOrigin);
        const evidenceId = uuidv7();
        await services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: evidenceId, supportingAssetId: assetId, cve: { publishedId: CVE_ID }, userId: adminUserId });
        await services.withOrigin(closer.origin).supportingAssets.closeEvidenceEntry({ evidenceId, userId: closer.userId });
        await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(1), cve: CVE_ID }));
        const [entry] = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.origin, 'manual'));
        expect(entry.createdBy).toBe(closer.userId);
        const [entered] = await db.select().from(assetEvidenceHistory).where(and(eq(assetEvidenceHistory.assetEvidenceId, evidenceId), eq(assetEvidenceHistory.origin, 'entered')));

        await db.delete(assetEvidenceSourceEvents);
        await upgrade();

        expect(await journalOf(entry.id)).toEqual([{ field: null, oldValue: null, newValue: null, userId: adminUserId, serviceAccountId: null, observedAt: entered.observedAt, handedOverFrom: null }]);
        expect(await journalOf((await observationOf('vuln-1')).id)).toEqual([]);
      });

      it('should give no line to a hand entry whose entry names nobody', async () => {
        const evidenceId = uuidv7();
        await services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: evidenceId, supportingAssetId: assetId, cve: { publishedId: CVE_ID }, userId: adminUserId });
        await db.update(assetEvidenceHistory).set({ changedByUserId: null }).where(eq(assetEvidenceHistory.assetEvidenceId, evidenceId));

        await db.delete(assetEvidenceSourceEvents);
        await upgrade();

        expect(await lineCount()).toBe(0);
      });
    });
  });

  describe('a second sync of unchanged data', () => {
    it('should write no line from a connector, sent again as it was or dated later', async () => {
      const messages = [cveMessage({ id: 'vuln-1', assetId, observedAt: at(1), cve: CVE_ID }), techniqueMessage({ id: 'test-1', assetId, observedAt: at(1), technique: 'T1003', tested: 'detect', platformType: 'EDR', scenario: 'scn-1' })];
      expect(await linesWrittenBy(() => send(...messages))).toBe(2);

      expect(await linesWrittenBy(() => send(...messages))).toBe(0);
      expect(await linesWrittenBy(() => send(...messages.map((message) => ({ ...message, observedAt: at(2) }))))).toBe(0);
      expect(await linesWrittenBy(() => services.withOrigin(connectorOrigin).supportingAssets.applyStatement({ connectorId, pairs: [{ supportingAssetId: assetId, campaignId: 'scn-1' }], asOf: at(0), reason: 'Read whole' }))).toBe(0);
    });

    it('should write no line from an outside source posting the same messages again', async () => {
      const server = fastify();
      registerObservationsRoutes(server, createObservationsRouteDeps(db, () => undefined));
      const { plainToken, serviceAccountId: outsideAccount } = await services.withOrigin(adminOrigin).findingSources.registerOutsideSource({ sourceType: 'acme', closesItself: true });
      const post = () => server.inject({
        method: 'POST',
        url: OBSERVATIONS_PATH,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${plainToken}` },
        payload: JSON.stringify({ messages: [cveMessage({ id: 'm-1', assetId, observedAt: at(1), cve: CVE_ID })] }),
      });

      expect(await linesWrittenBy(post)).toBe(1);
      expect(await linesWrittenBy(post)).toBe(0);
      expect((await journalOf((await observationOf('acme:m-1')).id))[0]).toMatchObject({ userId: null, serviceAccountId: outsideAccount });
    });

    it('should write no line from an XTM One push sent again, and name the person who pushed it', async () => {
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets([{ sourceAssetId: 'xtm-host-1', categoryId: 'host', name: 'xtm host', criticality: 'high', properties: { hostname: 'xtm-host-1.corp.example' } }]);
      const finding: PushedEvidenceInput = { source: 'tenable', externalId: 'f-1', asset: { sourceAssetId: 'xtm-host-1' }, cveId: CVE_ID, status: 'open', observedAt: at(1), readsVersion: true };
      const push = () => services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([finding]);

      expect(await linesWrittenBy(push)).toBe(1);
      expect(await linesWrittenBy(push)).toBe(0);
      const [pushed] = await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.origin, 'xtm_one'));
      expect((await journalOf(pushed.id))[0]).toMatchObject({ field: null, userId: adminUserId, serviceAccountId: null });
    });

    it('should write no line from a hand entry entered again by its author', async () => {
      const enter = () => services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: uuidv7(), supportingAssetId: assetId, cve: { publishedId: CVE_ID }, userId: adminUserId });

      expect(await linesWrittenBy(enter)).toBe(1);
      expect(await linesWrittenBy(enter)).toBe(0);
    });
  });

  describe('a closing from outside', () => {
    it('should write a status line naming the outside source for a closing of a scope', async () => {
      const server = fastify();
      registerObservationsRoutes(server, createObservationsRouteDeps(db, () => undefined));
      const { plainToken, serviceAccountId: outsideAccount } = await services.withOrigin(adminOrigin).findingSources.registerOutsideSource({ sourceType: 'scanner', closesItself: false });
      const post = (messages: Array<unknown>) => server.inject({
        method: 'POST',
        url: OBSERVATIONS_PATH,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${plainToken}` },
        payload: JSON.stringify({ messages }),
      });
      await post([{ ...cveMessage({ id: 'm-1', assetId, observedAt: at(1), cve: CVE_ID }), scope: 'web' }]);
      const closedAt = new Date(Date.now() + 1000);

      expect((await post([{ asset: { assetId }, scope: 'web', asOf: closedAt.toISOString() }])).json()).toEqual({ answers: [{ id: null, outcome: 'accepted' }] });

      expect((await journalOf((await observationOf('scanner:m-1')).id)).map(({ field, oldValue, newValue, userId, serviceAccountId: account, observedAt }) => ({ field, oldValue, newValue, userId, account, observedAt }))).toEqual([
        { field: null, oldValue: null, newValue: null, userId: null, account: outsideAccount, observedAt: at(1) },
        { field: 'status', oldValue: '"open"', newValue: '"not_reported"', userId: null, account: outsideAccount, observedAt: closedAt },
      ]);
    });

    it('should write a status line naming the person who withdrew an XTM One finding', async () => {
      const withdrawer = await createTenantUser(services, db, adminOrigin);
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets([{ sourceAssetId: 'xtm-host-1', categoryId: 'host', name: 'xtm host', criticality: 'high', properties: { hostname: 'xtm-host-1.corp.example' } }]);
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([{ source: 'tenable', externalId: 'f-1', asset: { sourceAssetId: 'xtm-host-1' }, cveId: CVE_ID, status: 'open', observedAt: at(1), readsVersion: true }]);

      await services.withOrigin(withdrawer.origin).supportingAssets.withdrawPushedEvidence([{ source: 'tenable', externalId: 'f-1' }]);

      const [pushed] = await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.origin, 'xtm_one'));
      expect((await journalOf(pushed.id)).map(({ field, oldValue, newValue, userId }) => ({ field, oldValue, newValue, userId }))).toEqual([
        { field: null, oldValue: null, newValue: null, userId: adminUserId },
        { field: 'status', oldValue: '"open"', newValue: '"withdrawn"', userId: withdrawer.userId },
      ]);
    });
  });

  describe('a merge of two assets', () => {
    const fieldOf = (property: string) => Object.entries(JOURNALED).find(([, field]) => field === property)?.[0];

    /** What an observation says: its journaled columns, its software and its effects. */
    const saidBy = async (observation: typeof assetEvidenceSources.$inferSelect) => ({
      values: Object.fromEntries(Object.entries(observation).filter(([property]) => Object.hasOwn(JOURNALED, property))) as Record<string, unknown>,
      software: (await db.select({ vendor: assetEvidenceSourceSoftware.vendor, name: assetEvidenceSourceSoftware.name, version: assetEvidenceSourceSoftware.version })
        .from(assetEvidenceSourceSoftware).where(eq(assetEvidenceSourceSoftware.assetEvidenceSourceId, observation.id))) as Array<unknown>,
      metadata: (await db.select({ label: assetEvidenceSourceMetadata.label, value: assetEvidenceSourceMetadata.value, type: assetEvidenceSourceMetadata.type })
        .from(assetEvidenceSourceMetadata).where(eq(assetEvidenceSourceMetadata.assetEvidenceSourceId, observation.id))) as Array<unknown>,
      effects: (await db.select({
        capabilityId: assetEvidenceSourceEffects.capabilityId,
        techniqueExternalId: assetEvidenceSourceEffects.techniqueExternalId,
        function: assetEvidenceSourceEffects.function,
        measures: assetEvidenceSourceEffects.measures,
        reach: assetEvidenceSourceEffects.reach,
      }).from(assetEvidenceSourceEffects).where(eq(assetEvidenceSourceEffects.assetEvidenceSourceId, observation.id))) as Array<unknown>,
    });

    /** Undoes `lines`, newest first, from `said`: each value a line says now must be what the line before it replaced. */
    const undo = (said: Awaited<ReturnType<typeof saidBy>>, lines: ReadonlyArray<{ field: string | null, oldValue: string | null, newValue: string | null }>) => {
      const values = { ...said.values };
      const sets: Record<string, Array<unknown>> = { software: [...said.software], effects: [...said.effects], metadata: [...said.metadata] };
      for (const line of lines.toReversed().filter((one) => one.field !== null)) {
        const before = decodeObservationJournalValue(line.oldValue);
        const now = decodeObservationJournalValue(line.newValue);
        const set = sets[line.field!];
        if (set === undefined) {
          const property = fieldOf(line.field!)!;
          expect(now, line.field!).toEqual(values[property]);
          values[property] = before;
          continue;
        }
        if (now !== null) {
          const index = set.findIndex((value) => isDeepStrictEqual(value, now));
          expect(index, line.newValue!).toBeGreaterThanOrEqual(0);
          set.splice(index, 1);
        }
        if (before !== null) {
          set.push(before);
        }
      }
      return { values, software: sets.software, effects: sets.effects, metadata: sets.metadata };
    };

    const canonical = (value: unknown) => JSON.stringify(value, Object.keys(Object(value)).toSorted());
    const sameSaid = (said: Awaited<ReturnType<typeof saidBy>>) => ({
      values: said.values,
      software: said.software.map(canonical).toSorted(),
      effects: said.effects.map(canonical).toSorted(),
      metadata: said.metadata.map(canonical).toSorted(),
    });

    /** Walks an observation's own lines back from what it holds now: each line's value now must be what the next one replaced. */
    const walkBack = (now: typeof assetEvidenceSources.$inferSelect, lines: ReadonlyArray<{ field: string | null, oldValue: string | null, newValue: string | null }>) => {
      const current: Record<string, unknown> = Object.fromEntries(Object.entries(now).filter(([property]) => Object.hasOwn(JOURNALED, property)));
      for (const line of lines.toReversed().filter((one) => one.field !== null)) {
        const property = fieldOf(line.field!)!;
        expect(decodeJournalValue(line.newValue), line.field!).toEqual(current[property]);
        current[property] = decodeJournalValue(line.oldValue);
      }
      expect(lines[0]?.field).toBeNull();
    };

    it.each([
      ['a person', () => adminOrigin, () => ({ userId: adminUserId, serviceAccountId: null })],
      ['a service account', () => connectorOrigin, () => ({ userId: null, serviceAccountId })],
    ])('should hand, called by %s, the lines of the observation it folds over to the one kept, ending on what the folded one said and the kept one does not', async (_caller, callerOrigin, callerActor) => {
      const openaevIds = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([{
        sourceAssetId: 'oaev-dmz', categoryId: 'host', connectorId, source: 'openaev', name: 'air-dmz.dev.example', properties: { family: 'machine', hostname: 'air-dmz.dev.example', platform: 'linux' },
      }]);
      const survivorId = openaevIds.get('oaev-dmz')!;
      const duplicateId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: duplicateId, name: 'air-dmz.dev.example', categoryId: 'host', exposure: 'unknown' });
      await db.insert(supportingAssetSources).values({
        id: uuidv7(), supportingAssetId: duplicateId, tenantId, connectorId: null, origin: 'xtm_one', sourceAssetId: 'xtm_one:dmz-1',
        reportedName: 'air-dmz.dev.example', reportedCategoryId: 'host', reportedExposure: 'unknown', reportedCriticality: 'unknown',
      });
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets([{ sourceAssetId: 'dmz-1', categoryId: 'host', name: 'air-dmz.dev.example', properties: { hostname: 'air-dmz.dev.example' } }]);
      // One id of the connector on the duplicate, then on the survivor: two observations of one id, one closed.
      await send({
        ...cveMessage({ id: 'vuln-1', assetId: duplicateId, observedAt: at(1), cve: CVE_ID, software: [{ vendor: 'openssl', name: 'openssl', version: '3.0.1' }] }),
        metadata: [portMetadata(8443)],
        effects: { degrades: [{ control: 'OSH' }] },
      });
      await send(cveMessage({ id: 'vuln-1', assetId: survivorId, observedAt: at(2), cve: CVE_ID, severity: { level: 'high' } }));
      await send(cveMessage({ id: 'vuln-1', assetId: survivorId, observedAt: at(3), cve: CVE_ID, severity: { level: 'high', cvss: 9.8 } }));
      const both = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.sourceFindingId, 'vuln-1'));
      const journals = new Map(await Promise.all(both.map(async ({ id }) => [id, await journalOf(id)] as const)));
      const saidBefore = new Map(await Promise.all(both.map(async (observation) => [observation.id, await saidBy(observation)] as const)));
      expect([...journals.values()].flat()).toHaveLength(4);

      await services.withOrigin(callerOrigin()).supportingAssets.dedupeTenantAssets({ dryRun: false });

      const [kept] = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.sourceFindingId, 'vuln-1'));
      const [foldedId] = [...journals.keys()].filter((id) => id !== kept.id);
      const after = await journalOf(kept.id);
      const own = after.filter((line) => line.handedOverFrom === null);
      const handedOver = after.filter((line) => line.handedOverFrom !== null);
      const handedLines = journals.get(foldedId)!;
      expect(own).toEqual(journals.get(kept.id));
      expect(handedOver.slice(0, handedLines.length)).toEqual(handedLines.map((line) => ({ ...line, handedOverFrom: foldedId })));
      walkBack(kept, own);
      expect(() => walkBack(kept, after.toSorted(byDate))).toThrow();

      // What the folded one said and the kept one does not: its closing, its port metadata, its software and its control.
      const folding = handedOver.slice(handedLines.length);
      expect(folding.map(({ field }) => field).toSorted()).toEqual(['cvss_score', 'effects', 'metadata', 'severity_level', 'software', 'status']);
      expect(folding.every((line) => line.handedOverFrom === foldedId && line.userId === callerActor().userId && line.serviceAccountId === callerActor().serviceAccountId)).toBe(true);
      const keptSaid = await saidBy(kept);
      expect(sameSaid(keptSaid)).toEqual(sameSaid(saidBefore.get(kept.id)!));
      expect(sameSaid(undo(keptSaid, folding))).toEqual(sameSaid(saidBefore.get(foldedId)!));
      expect(undo(keptSaid, handedOver).values).toEqual(expect.objectContaining({ status: 'open' }));
      expect(undo(keptSaid, handedOver).metadata).toEqual([{ label: 'Port', value: '8443', type: 'number' }]);
    });
  });

  describe('read through the API', () => {
    const read = (origin: EventOrigin, observationId: string, page = 1, limit = 50) =>
      services.withOrigin(origin).supportingAssets.listObservationJournal({ observationId, page, limit });

    it('should give the lines in the order they were written, a page at a time, with each value typed and each sender by name', async () => {
      await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(1), cve: CVE_ID }));
      await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(2), cve: CVE_ID, severity: { level: 'high', cvss: 7.5 } }));
      await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(3), cve: CVE_ID, severity: { level: 'critical', cvss: 9.8 }, software: [{ vendor: null, name: 'nginx', version: '1.25.3' }] }));
      const observation = await observationOf('vuln-1');
      const written = await journalOf(observation.id);
      expect(written).toHaveLength(6);

      const first = await read(adminOrigin, observation.id, 1, 4);
      const second = await read(adminOrigin, observation.id, 2, 4);

      expect([first?.total, first?.page, first?.limit, first?.items.length, second?.items.length]).toEqual([6, 1, 4, 4, 2]);
      const items = [...first!.items, ...second!.items];
      expect(items.map(({ field, before, after, observedAt }) => ({ field, before, after, observedAt }))).toEqual(written.map((line) => ({
        field: line.field, before: decodeObservationJournalValue(line.oldValue), after: decodeObservationJournalValue(line.newValue), observedAt: line.observedAt,
      })));
      expect(items.find((item) => item.field === 'cvss_score' && item.before === 7.5)?.after).toBe(9.8);
      expect(items.every((item) => item.serviceAccountId === serviceAccountId && item.serviceAccountName === 'openaev bot' && item.userId === null && item.userName === null)).toBe(true);
    });

    it('should give the newest line first when asked, and name the control of an effect', async () => {
      const declared = (observedAt: Date, reach: number) =>
        ({ ...tlsPqcMessage({ id: 'test-1', assetId, observedAt, kind: 'no_tls13', port: null, failed: true }), effects: undefined, compliance: { controls: [{ control: 'OSH', reach }] } });
      await send(declared(at(1), 0.5));
      await send(declared(at(2), 0.8));
      const observation = await observationOf('test-1');
      const [{ name: oshName }] = await db.select({ name: controlCapabilities.name }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'OSH'));

      const newest = await services.withOrigin(adminOrigin).supportingAssets.listObservationJournal({ observationId: observation.id, page: 1, limit: 50, newestFirst: true });

      expect(newest?.items.map(({ field }) => field)).toEqual(['effects', 'effects', null]);
      expect(newest?.items.slice(0, 2).map(({ before, after }) => before ?? after)).toEqual(expect.arrayContaining([
        expect.objectContaining({ controlExternalId: 'OSH', controlName: oshName, reach: 0.5 }),
        expect.objectContaining({ controlExternalId: 'OSH', controlName: oshName, reach: 0.8 }),
      ]));
    });

    it('should name the person who entered a finding by hand', async () => {
      const evidenceId = uuidv7();
      await services.withOrigin(adminOrigin).supportingAssets.createEvidence({ id: evidenceId, supportingAssetId: assetId, cve: { publishedId: CVE_ID }, userId: adminUserId });
      const [entry] = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, evidenceId));
      const [admin] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, adminUserId));

      expect((await read(adminOrigin, entry.id))?.items).toEqual([expect.objectContaining({ field: null, userId: adminUserId, userName: admin.name ?? admin.email, serviceAccountId: null })]);
    });

    it('should give nothing of an observation of another tenant, nor of one that does not exist', async () => {
      await send(cveMessage({ id: 'vuln-1', assetId, observedAt: at(1), cve: CVE_ID }));
      const observation = await observationOf('vuln-1');
      const other = await createTenantWithAdmin(services);

      expect(await read(other.origin, observation.id)).toBeNull();
      expect(await read(adminOrigin, uuidv7())).toBeNull();
      expect((await read(adminOrigin, observation.id))?.total).toBe(1);
    });
  });
});
