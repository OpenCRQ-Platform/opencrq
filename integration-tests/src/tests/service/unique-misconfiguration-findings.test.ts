import type { EventOrigin, IntegrationSource, MisconfigurationCheck, MisconfigurationKind } from '@app/module';
import { assetEvidence, assetEvidenceHistory, assetEvidenceSources, assetEvidenceVerdicts, cve, findingDefinitions, findingScores, isTlsPqcCheckKind, resolveSeverityBand, thirdPartyAssets, uniqueFindingScores } from '@app/module';
import { and, eq, isNotNull } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { MAXIMAL_CVSS_VECTOR } from '../../helpers/finding-score-fixtures';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinitions, withTlsPqcCheckDefinition } from '../../helpers/finding-definitions';
import { tlsPqcCheckRef, tlsPqcFoldedName } from '../../helpers/finding-messages';

const services = createTestServices(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

/**
 * `no_hybrid_key_exchange` on three assets, one of them on two ports and one operated by a third
 * party, plus a dismissed one on a fourth asset; `legacy_protocol` on one asset; one CVE finding.
 */
describe('Misconfigurations as unique findings', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let userId: string;
  let assetIds: Array<string>;
  let openaevConnectorId: string;
  let thirdPartyId: string;
  let dismissedId: string;

  const scoped = (origin: EventOrigin = adminOrigin) => services.withOrigin(origin);

  const createAsset = async (origin: EventOrigin, name: string): Promise<string> => {
    const id = uuidv7();
    await scoped(origin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'web_application',
    });
    return id;
  };

  const createConnector = async (source: IntegrationSource): Promise<string> => {
    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${source} bot` });
    await scoped().integrationSettings.configureIntegration(source, serviceAccountId);
    return (await scoped().integrationSettings.getConnectorId(source))!;
  };

  const misconfiguration = async (
    supportingAssetId: string,
    kind: MisconfigurationKind,
    options: { port?: number | null, state?: 'applicable' | 'dismissed', createdAt?: Date, evaluatedAt?: Date, check?: MisconfigurationCheck, detail?: string } = {},
  ): Promise<string> => {
    const createdAt = options.createdAt ?? new Date();
    const port = options.port === undefined ? 443 : options.port;
    const row = { id: uuidv7(), supportingAssetId, tenantId, createdAt, evaluatedAt: options.evaluatedAt ?? createdAt };
    const identity = isTlsPqcCheckKind(kind) ? eq(assetEvidence.checkName, tlsPqcFoldedName(kind)) : eq(assetEvidence.misconfigurationKind, kind);
    const [filed] = await db.insert(assetEvidence).values(isTlsPqcCheckKind(kind)
      ? await withTlsPqcCheckDefinition(row, kind)
      : (await withDefinitions([{ ...row, misconfigurationCheck: options.check ?? 'tls-pqc', misconfigurationKind: kind, misconfigurationDetail: options.detail ?? null }]))[0])
      .onConflictDoNothing().returning({ id: assetEvidence.id });
    if (filed === undefined) {
      // A second port of a check the asset already holds is an observation of its finding.
      const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
        .where(and(eq(assetEvidence.supportingAssetId, supportingAssetId), identity));
      await db.insert(assetEvidenceSources).values([{
        source: 'openaev', id: uuidv7(), tenantId, assetEvidenceId: id, connectorId: openaevConnectorId, sourceFindingId: `finding-${id}:${port}`,
        observedAt: createdAt, evaluatedAt: options.evaluatedAt ?? createdAt,
      }]);
      return id;
    }
    const { id } = filed;
    await db.insert(assetEvidenceHistory).values([{
      id: uuidv7(), tenantId, assetEvidenceId: id, stateChangedAt: createdAt, observedAt: createdAt, state: 'applicable', origin: 'exposed',
    }]);
    if (options.state === 'dismissed') {
      const dismissedAt = new Date(createdAt.getTime() + 1000);
      await db.insert(assetEvidenceHistory).values([{
        id: uuidv7(), tenantId, assetEvidenceId: id, stateChangedAt: dismissedAt, observedAt: dismissedAt, state: 'dismissed', origin: 'not_exposed',
      }]);
    }
    await db.insert(assetEvidenceSources).values([{
      source: 'openaev', id: uuidv7(), tenantId, assetEvidenceId: id, connectorId: openaevConnectorId, sourceFindingId: `finding-${id}`, evaluatedAt: new Date(),
      isExposed: options.state !== 'dismissed',
    }]);
    return id;
  };

  /** One run's verdict on a finding, as the sync logs it. */
  const run = async (assetEvidenceId: string, isExposed: boolean, observedAt: Date, port?: number): Promise<void> => {
    await db.insert(assetEvidenceVerdicts).values([{
      id: uuidv7(), tenantId, assetEvidenceId, connectorId: openaevConnectorId, sourceFindingId: port === undefined ? `finding-${assetEvidenceId}` : `finding-${assetEvidenceId}:${port}`,
      isExposed, observedAt, recordedAt: observedAt,
    }]);
  };

  const recompute = () => scoped().findingScore.recomputeFindingScores();

  const listUnique = (params: { type?: 'vulnerability' | 'compliance_check' | 'misconfiguration' | null, search?: string | null, source?: IntegrationSource | null } = {}) =>
    scoped().findingScore.listUniqueFindings({
      page: 1,
      limit: 50,
      source: params.source ?? null,
      mappedToOrganizationId: null,
      search: params.search ?? null,
      type: params.type ?? null,
      sortBy: 'score',
      sortDesc: true,
    });

  const ref = { ...tlsPqcCheckRef('no_hybrid_key_exchange'), mappedToOrganizationId: null };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    userId = setup.userId;
    assetIds = [];
    for (const name of ['Customer API Gateway', 'Legacy Partner Portal', 'files.partner.io', 'Archive']) {
      assetIds.push(await createAsset(adminOrigin, name));
    }
    openaevConnectorId = await createConnector('openaev');
    thirdPartyId = uuidv7();
    await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Partner Analytics', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
    await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: assetIds[2] });

    await misconfiguration(assetIds[0], 'no_hybrid_key_exchange', { port: 443, createdAt: daysAgo(40), evaluatedAt: daysAgo(2) });
    await misconfiguration(assetIds[0], 'no_hybrid_key_exchange', { port: 8443, createdAt: daysAgo(9), evaluatedAt: daysAgo(1) });
    await misconfiguration(assetIds[1], 'no_hybrid_key_exchange', { port: 22, createdAt: daysAgo(9) });
    await misconfiguration(assetIds[2], 'no_hybrid_key_exchange', { port: 8443, createdAt: daysAgo(9) });
    dismissedId = await misconfiguration(assetIds[3], 'no_hybrid_key_exchange', { port: 443, state: 'dismissed', createdAt: daysAgo(60) });
    await misconfiguration(assetIds[1], 'legacy_protocol', { port: 443, createdAt: daysAgo(5) });

    const cveRef = uuidv7();
    await db.insert(cve).values([{ id: cveRef, tenantId, cveId: 'CVE-2026-1000', cveTitle: 'title', cvssVector: MAXIMAL_CVSS_VECTOR }]);
    const cveFindingId = uuidv7();
    await db.insert(assetEvidence).values(await withDefinitions([{ id: cveFindingId, supportingAssetId: assetIds[0], tenantId, cveId: cveRef, userId }]));
    await db.insert(findingScores).values([{ assetEvidenceId: cveFindingId, tenantId, score: 80, band: resolveSeverityBand(80) }]);
  });

  describe('the unique findings list', () => {
    it('should store one group per test and kind whatever the port, with no score and no band', async () => {
      await recompute();

      const rows = await db
        .select({ checkName: findingDefinitions.identifier, stored: uniqueFindingScores })
        .from(uniqueFindingScores)
        .innerJoin(findingDefinitions, and(eq(findingDefinitions.id, uniqueFindingScores.definitionId), eq(findingDefinitions.kind, 'compliance_check')));
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.checkName === 'hybrid key exchange')?.stored).toMatchObject({
        misconfigurationCheck: null, misconfigurationKind: null, mitreTechniqueId: null, score: null, band: null, affectedAssetCount: 3,
      });
    });

    it('should list a misconfiguration group with its kind, test, assets and sources, and narrow the list to it by type', async () => {
      await recompute();

      const all = await listUnique();
      expect(all.total).toBe(3);
      expect(all.items.find((row) => row.checkName === 'hybrid key exchange')).toMatchObject({
        misconfigurationCheck: null,
        score: null,
        band: null,
        affectedAssetCount: 3,
        sources: ['openaev'],
      });
      // A group with no score sorts after every scored one.
      expect(all.items.at(0)?.cveId).toBe('CVE-2026-1000');

      const checks = await listUnique({ type: 'compliance_check' });
      expect(checks.total).toBe(2);
      expect(checks.items.every((row) => row.checkName !== null && row.type === 'compliance_check')).toBe(true);
      expect((await listUnique({ type: 'misconfiguration' })).total).toBe(0);
      expect((await listUnique({ type: 'vulnerability' })).items.map((row) => row.cveId)).toEqual(['CVE-2026-1000']);
    });

    it('should find a misconfiguration group by the words of its kind and by its test', async () => {
      await recompute();

      expect((await listUnique({ search: 'hybrid' })).items.map((row) => row.checkName)).toEqual(['hybrid key exchange']);
      expect((await listUnique({ search: 'legacy protocols' })).items.map((row) => row.checkName)).toEqual(['legacy protocols refused']);
      expect((await listUnique({ source: 'openaev' })).total).toBe(2);
    });

    it('should count the misconfiguration groups among the unique findings and in no band', async () => {
      await recompute();

      const counts = await scoped().findingScore.getUniqueFindingsPanelCounts(null);
      expect(counts.uniqueFindings).toBe(3);
      expect(counts.misconfigurationGroups).toBe(2);
      expect(counts.techniqueGroups).toBe(0);
      expect(counts.bands.reduce((total, band) => total + band.total, 0)).toBe(1);
      expect(counts.newInWindow).toBe(1);
    });

    it('should leave the misconfigurations out of the dashboards', async () => {
      await recompute();

      const top = await scoped().findingScore.getTopVulnerabilities(null, 10);
      expect(top.map((row) => row.cveId)).toEqual(['CVE-2026-1000']);
    });
  });

  describe('the weaknesses a check names in its own words', () => {
    const weakness = (supportingAssetId: string, detail: string, options: { state?: 'applicable' | 'dismissed' } = {}) =>
      misconfiguration(supportingAssetId, 'reported_weakness', { check: 'reported-weakness', detail, port: null, ...options });
    const weaknessRef = (detail: string) => ({ check: 'reported-weakness', kind: 'reported_weakness', detail, mappedToOrganizationId: null } as const);

    beforeEach(async () => {
      await weakness(assetIds[0], 'TLS 1.0 enabled');
      await weakness(assetIds[1], 'TLS 1.0 enabled');
      await weakness(assetIds[2], 'Self-signed certificate');
      // A source reporting the weakness fixed, as it reports a defect: no test held.
      await run(await weakness(assetIds[3], 'Self-signed certificate', { state: 'dismissed' }), false, daysAgo(1));
    });

    it('should store one unique finding per wording, never one for the kind', async () => {
      await recompute();

      const rows = await db.select().from(uniqueFindingScores).where(eq(uniqueFindingScores.misconfigurationCheck, 'reported-weakness'));
      expect(rows.map((row) => [row.misconfigurationDetail, row.affectedAssetCount]).sort()).toEqual([['Self-signed certificate', 1], ['TLS 1.0 enabled', 2]]);
    });

    it('should list each wording as its own unique finding, found by its words', async () => {
      await recompute();

      const weaknesses = (await listUnique({ type: 'misconfiguration' })).items.filter((row) => row.misconfigurationCheck === 'reported-weakness');
      expect(weaknesses.map((row) => [row.misconfigurationDetail, row.affectedAssetCount])).toEqual([
        ['TLS 1.0 enabled', 2],
        ['Self-signed certificate', 1],
      ]);
      expect((await listUnique({ search: 'self-signed' })).items.map((row) => row.misconfigurationDetail)).toEqual(['Self-signed certificate']);
      expect((await listUnique({ source: 'openaev' })).total).toBe(4);
    });

    it('should figure a wording\'s page over its own findings alone, and count no asset passed on a closed weakness', async () => {
      expect(await scoped().findingScore.getUniqueMisconfigurationFinding(weaknessRef('TLS 1.0 enabled')))
        .toMatchObject({ detail: 'TLS 1.0 enabled', affectedAssetCount: 2, passedAssetCount: 0 });
      expect(await scoped().findingScore.getUniqueMisconfigurationFinding(weaknessRef('Self-signed certificate')))
        .toMatchObject({ affectedAssetCount: 1, passedAssetCount: 0, thirdPartyAssetCount: 1 });

      const assets = await scoped().findingScore.listUniqueMisconfigurationAssets({
        ...weaknessRef('Self-signed certificate'), states: null, operatedBy: 'all', page: 1, limit: 50,
      });
      expect(assets.items.map((row) => [row.supportingAssetId, row.currentState, row.passed])).toEqual(expect.arrayContaining([
        [assetIds[2], 'applicable', false],
        [assetIds[3], 'dismissed', false],
      ]));
      expect(assets.total).toBe(2);
    });

    it.each([null, '', ' ', '\t\n '])('should answer a weakness with no wording (%j) as one no definition stands for, never as an error', async (detail) => {
      const unworded = { check: 'reported-weakness', kind: 'reported_weakness', detail, mappedToOrganizationId: null } as const;
      const service = scoped().findingScore;

      expect(await service.getUniqueMisconfigurationFinding(unworded)).toBeNull();
      expect(await service.getUniqueMisconfigurationAssetIds(unworded)).toEqual([]);
      expect((await service.listUniqueMisconfigurationAssets({ ...unworded, states: null, operatedBy: 'all', page: 1, limit: 50 })).total).toBe(0);
      expect(await service.getUniqueMisconfigurationMonthlyTests({ ...unworded, timeZone: 'UTC' })).toEqual([]);
      expect((await service.listUniqueMisconfigurationEvents({ ...unworded, page: 1, limit: 50 })).total).toBe(0);
    });
  });

  describe('the misconfiguration unique finding page', () => {
    it('should figure the kind over its applicable findings: assets, third party assets, dates and sources', async () => {
      const finding = await scoped().findingScore.getUniqueMisconfigurationFinding(ref);

      expect(finding).toMatchObject({
        check: null,
        kind: null,
        checkName: 'hybrid key exchange',
        affectedAssetCount: 3,
        passedAssetCount: 0,
        thirdPartyAssetCount: 1,
        sources: ['openaev'],
      });
      expect(finding?.firstSeenAt?.getTime()).toBeLessThan(daysAgo(39).getTime());
      expect(finding?.latestEvidenceId).not.toBeNull();
    });

    it('should list each asset once, in the state asked, with the third party operating it', async () => {
      const applicable = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, states: ['applicable'], operatedBy: 'all', page: 1, limit: 50 });
      expect(applicable.total).toBe(3);
      expect(applicable.items.map((row) => [row.supportingAssetId, row.thirdParty?.name ?? null])).toEqual([
        [assetIds[0], null],
        [assetIds[2], 'Partner Analytics'],
        [assetIds[1], null],
      ]);

      const dismissed = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, states: ['undetermined', 'passed', 'resolved', 'set_aside'], operatedBy: 'all', page: 1, limit: 50 });
      expect(dismissed.items.map((row) => [row.evidenceId, row.passed])).toEqual([[dismissedId, false]]);
    });

    it('should read an asset in the state of its worst port, and count it passed only when every port passed', async () => {
      const gatewayId = await misconfiguration(assetIds[0], 'no_hybrid_key_exchange', { port: 9443, createdAt: daysAgo(3) });
      await run(gatewayId, false, daysAgo(1), 9443);
      await run(dismissedId, false, daysAgo(1));

      const assets = async () => (await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, states: null, operatedBy: 'all', page: 1, limit: 50 })).items;
      const all = await assets();
      expect(all).toHaveLength(4);
      expect(all.find((row) => row.supportingAssetId === assetIds[0])).toMatchObject({ evidenceId: gatewayId, currentState: 'applicable', passed: false });
      expect(all.find((row) => row.supportingAssetId === assetIds[3])).toMatchObject({ evidenceId: dismissedId, currentState: 'dismissed', passed: true });
      expect(await scoped().findingScore.getUniqueMisconfigurationFinding(ref)).toMatchObject({ affectedAssetCount: 3, passedAssetCount: 1 });

      await db.insert(assetEvidenceSources).values([{
        source: 'openaev', id: uuidv7(), tenantId, assetEvidenceId: dismissedId, connectorId: openaevConnectorId, sourceFindingId: `finding-${dismissedId}:993`,
        isExposed: true, status: 'open', observedAt: daysAgo(2),
      }]);

      expect((await assets()).find((row) => row.supportingAssetId === assetIds[3])).toMatchObject({ evidenceId: dismissedId, passed: false });
      expect(await scoped().findingScore.getUniqueMisconfigurationFinding(ref)).toMatchObject({ passedAssetCount: 0 });
    });

    it('should count the assets tested each month, failed when one run of the month reported the defect', async () => {
      const [{ id: gateway }] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
        .where(and(eq(assetEvidence.supportingAssetId, assetIds[0]), eq(assetEvidence.checkName, 'hybrid key exchange')));
      const thisMonth = new Date();
      const lastMonth = new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth() - 1, 15));
      await run(gateway, false, thisMonth);
      await run(gateway, true, thisMonth, 8443);
      await run(dismissedId, false, thisMonth);
      await run(gateway, false, lastMonth);
      await run(dismissedId, false, new Date(Date.UTC(thisMonth.getUTCFullYear() - 2, 0, 15)));

      const months = await scoped().findingScore.getUniqueMisconfigurationMonthlyTests({ ...ref, timeZone: 'UTC' });

      expect(months).toEqual([
        { month: lastMonth.toISOString().slice(0, 7), failed: 0, passed: 1 },
        { month: thisMonth.toISOString().slice(0, 7), failed: 1, passed: 1 },
      ]);
    });

    it('should list a finding\'s runs newest first, with the connector that sent each', async () => {
      await run(dismissedId, true, daysAgo(20));
      await run(dismissedId, false, daysAgo(10));

      const runs = await scoped().supportingAssets.listEvidenceRuns({ evidenceId: dismissedId, limit: 10 });

      expect(runs.map((row) => [row.isExposed, row.source])).toEqual([[false, 'openaev'], [true, 'openaev']]);
      expect(await scoped().supportingAssets.listEvidenceRuns({ evidenceId: dismissedId, limit: 1 })).toHaveLength(1);
    });

    it('should name the first third party by name when several operate the asset', async () => {
      const otherId = uuidv7();
      await scoped().thirdParties.createThirdParty({ id: otherId, name: 'Alpha Hosting', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
      await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId: otherId, supportingAssetId: assetIds[2] });

      const operated = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, states: null, operatedBy: 'third-party', page: 1, limit: 50 });
      expect(operated.items.map((row) => row.thirdParty)).toEqual([{ id: otherId, name: 'Alpha Hosting' }]);
    });

    it('should narrow the affected assets to the tenant\'s or to the third parties\'', async () => {
      const operated = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, states: null, operatedBy: 'third-party', page: 1, limit: 50 });
      expect(operated.items.map((row) => row.supportingAssetId)).toEqual([assetIds[2]]);

      const own = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, states: null, operatedBy: 'tenant', page: 1, limit: 50 });
      expect(own.total).toBe(3);
      expect(own.items.every((row) => row.thirdParty === null)).toBe(true);
    });

    it('should list the changes of the kind\'s findings newest first, each with the change it followed', async () => {
      const events = await scoped().findingScore.listUniqueMisconfigurationEvents({ ...ref, page: 1, limit: 2 });

      expect(events.total).toBe(5);
      expect(events.items).toHaveLength(2);
      const dismissal = (await scoped().findingScore.listUniqueMisconfigurationEvents({ ...ref, page: 1, limit: 50 })).items
        .find((event) => event.evidenceId === dismissedId && event.state === 'dismissed');
      expect(dismissal).toMatchObject({ origin: 'not_exposed', previous: { state: 'applicable', origin: 'exposed' } });
      const [newest, older] = events.items;
      expect(newest.stateChangedAt.getTime()).toBeGreaterThanOrEqual(older.stateChangedAt.getTime());
    });

    it('should never read another tenant\'s findings of the same kind', async () => {
      const other = await createTenantWithAdmin(services);
      const foreignAsset = await createAsset(other.origin, 'Foreign');
      await db.insert(assetEvidence).values(await withDefinitions([{
        id: uuidv7(), supportingAssetId: foreignAsset, tenantId: other.tenantId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_hybrid_key_exchange',
      }]));

      expect((await scoped().findingScore.getUniqueMisconfigurationFinding(ref))?.affectedAssetCount).toBe(3);
      const theirs = await scoped(other.origin).findingScore.getUniqueMisconfigurationFinding(ref);
      expect(theirs).toMatchObject({ affectedAssetCount: 1, thirdPartyAssetCount: 0 });
      const rows = await db.select().from(assetEvidence).where(and(eq(assetEvidence.tenantId, other.tenantId), isNotNull(assetEvidence.misconfigurationKind)));
      expect(rows).toHaveLength(1);
    });
  });
});
