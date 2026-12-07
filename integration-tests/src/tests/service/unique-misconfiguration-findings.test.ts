import type { EventOrigin, IntegrationSource, MisconfigurationKind } from '@app/module';
import { assetEvidence, assetEvidenceHistory, assetEvidenceSources, cve, findingScores, resolveSeverityBand, thirdPartyAssets, uniqueFindingScores } from '@app/module';
import { and, eq, isNotNull } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { MAXIMAL_CVSS_VECTOR } from '../../helpers/finding-score-fixtures';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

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
    options: { port?: number, state?: 'applicable' | 'dismissed', createdAt?: Date, evaluatedAt?: Date } = {},
  ): Promise<string> => {
    const id = uuidv7();
    const createdAt = options.createdAt ?? new Date();
    await db.insert(assetEvidence).values([{
      id,
      supportingAssetId,
      tenantId,
      misconfigurationCheck: 'tls-pqc',
      misconfigurationKind: kind,
      misconfigurationPort: options.port ?? 443,
      createdAt,
      evaluatedAt: options.evaluatedAt ?? createdAt,
    }]);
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
      id: uuidv7(), tenantId, assetEvidenceId: id, connectorId: openaevConnectorId, sourceFindingId: `finding-${id}`, evaluatedAt: new Date(),
    }]);
    return id;
  };

  const recompute = () => scoped().findingScore.recomputeFindingScores();

  const listUnique = (params: { type?: 'vulnerability' | 'technique' | 'misconfiguration' | null, search?: string | null, source?: IntegrationSource | null } = {}) =>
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

  const ref = { check: 'tls-pqc', kind: 'no_hybrid_key_exchange', mappedToOrganizationId: null } as const;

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
    await db.insert(assetEvidence).values([{ id: cveFindingId, supportingAssetId: assetIds[0], tenantId, cveId: cveRef, userId }]);
    await db.insert(findingScores).values([{ assetEvidenceId: cveFindingId, tenantId, score: 80, band: resolveSeverityBand(80) }]);
  });

  describe('the unique findings list', () => {
    it('should store one group per test and kind whatever the port, with no score and no band', async () => {
      await recompute();

      const rows = await db.select().from(uniqueFindingScores).where(isNotNull(uniqueFindingScores.misconfigurationKind));
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.misconfigurationKind === 'no_hybrid_key_exchange')).toMatchObject({
        misconfigurationCheck: 'tls-pqc', cveId: null, mitreTechniqueId: null, score: null, band: null, affectedAssetCount: 3,
      });
    });

    it('should list a misconfiguration group with its kind, test, assets and sources, and narrow the list to it by type', async () => {
      await recompute();

      const all = await listUnique();
      expect(all.total).toBe(3);
      expect(all.items.find((row) => row.misconfigurationKind === 'no_hybrid_key_exchange')).toMatchObject({
        key: 'misconfiguration:tls-pqc:no_hybrid_key_exchange',
        misconfigurationCheck: 'tls-pqc',
        score: null,
        band: null,
        affectedAssetCount: 3,
        sources: ['openaev'],
      });
      // A group with no score sorts after every scored one.
      expect(all.items.at(0)?.cveId).toBe('CVE-2026-1000');

      const misconfigurations = await listUnique({ type: 'misconfiguration' });
      expect(misconfigurations.total).toBe(2);
      expect(misconfigurations.items.every((row) => row.misconfigurationKind !== null)).toBe(true);
      expect((await listUnique({ type: 'vulnerability' })).items.map((row) => row.cveId)).toEqual(['CVE-2026-1000']);
    });

    it('should find a misconfiguration group by the words of its kind and by its test', async () => {
      await recompute();

      expect((await listUnique({ search: 'hybrid' })).items.map((row) => row.misconfigurationKind)).toEqual(['no_hybrid_key_exchange']);
      expect((await listUnique({ search: 'tls-pqc' })).total).toBe(2);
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

  describe('the misconfiguration unique finding page', () => {
    it('should figure the kind over its applicable findings: assets, third party assets, ports, dates and sources', async () => {
      const finding = await scoped().findingScore.getUniqueMisconfigurationFinding(ref);

      expect(finding).toMatchObject({
        check: 'tls-pqc',
        kind: 'no_hybrid_key_exchange',
        affectedAssetCount: 3,
        thirdPartyAssetCount: 1,
        ports: [22, 443, 8443],
        sources: ['openaev'],
      });
      expect(finding.firstSeenAt?.getTime()).toBeLessThan(daysAgo(39).getTime());
      expect(finding.latestEvidenceId).not.toBeNull();
    });

    it('should list the affected assets in the state asked, each with the third party whose fix it is', async () => {
      const applicable = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, state: 'applicable', operatedBy: 'all', page: 1, limit: 50 });
      expect(applicable.total).toBe(4);
      expect(applicable.items.map((row) => [row.port, row.thirdParty?.name ?? null])).toEqual([
        [443, null],
        [8443, null],
        [8443, 'Partner Analytics'],
        [22, null],
      ]);

      const dismissed = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, state: 'dismissed', operatedBy: 'all', page: 1, limit: 50 });
      expect(dismissed.items.map((row) => row.evidenceId)).toEqual([dismissedId]);
    });

    it('should name the first third party by name when several operate the asset, as its share of the gain is priced', async () => {
      const otherId = uuidv7();
      await scoped().thirdParties.createThirdParty({ id: otherId, name: 'Alpha Hosting', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
      await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId: otherId, supportingAssetId: assetIds[2] });

      const operated = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, state: null, operatedBy: 'third-party', page: 1, limit: 50 });
      expect(operated.items.map((row) => row.thirdParty)).toEqual([{ id: otherId, name: 'Alpha Hosting' }]);
    });

    it('should narrow the affected assets to the tenant\'s or to the third parties\'', async () => {
      const operated = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, state: null, operatedBy: 'third-party', page: 1, limit: 50 });
      expect(operated.items.map((row) => row.supportingAssetId)).toEqual([assetIds[2]]);

      const own = await scoped().findingScore.listUniqueMisconfigurationAssets({ ...ref, state: null, operatedBy: 'tenant', page: 1, limit: 50 });
      expect(own.total).toBe(4);
      expect(own.items.every((row) => row.thirdParty === null)).toBe(true);
    });

    it('should list the changes of the kind\'s findings newest first, each with the change it followed', async () => {
      const events = await scoped().findingScore.listUniqueMisconfigurationEvents({ ...ref, page: 1, limit: 2 });

      expect(events.total).toBe(6);
      expect(events.items).toHaveLength(2);
      const dismissal = (await scoped().findingScore.listUniqueMisconfigurationEvents({ ...ref, page: 1, limit: 50 })).items
        .find((event) => event.evidenceId === dismissedId && event.state === 'dismissed');
      expect(dismissal).toMatchObject({ origin: 'not_exposed', previous: { state: 'applicable', origin: 'exposed' }, port: 443 });
      const [newest, older] = events.items;
      expect(newest.stateChangedAt.getTime()).toBeGreaterThanOrEqual(older.stateChangedAt.getTime());
    });

    it('should never read another tenant\'s findings of the same kind', async () => {
      const other = await createTenantWithAdmin(services);
      const foreignAsset = await createAsset(other.origin, 'Foreign');
      await db.insert(assetEvidence).values([{
        id: uuidv7(), supportingAssetId: foreignAsset, tenantId: other.tenantId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_hybrid_key_exchange', misconfigurationPort: 9443,
      }]);

      expect((await scoped().findingScore.getUniqueMisconfigurationFinding(ref)).ports).not.toContain(9443);
      const theirs = await scoped(other.origin).findingScore.getUniqueMisconfigurationFinding(ref);
      expect(theirs).toMatchObject({ affectedAssetCount: 1, ports: [9443], thirdPartyAssetCount: 0 });
      const rows = await db.select().from(assetEvidence).where(and(eq(assetEvidence.tenantId, other.tenantId), isNotNull(assetEvidence.misconfigurationKind)));
      expect(rows).toHaveLength(1);
    });
  });
});
