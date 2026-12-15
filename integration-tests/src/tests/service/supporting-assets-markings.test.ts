import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import { assetEvidence, cve, findingScores, supportingAssets, TECHNIQUE_T1003 } from '@app/module';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinition } from '../../helpers/finding-definitions';

const services = createTestServices(db);

const TLP_RED = 'marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed';
const UNDEFINED_MARKING = 'oaev-marking-the-tenant-does-not-define';

/**
 * An asset a connector reports with markings (CTEM marking parity, G4: OpenAEV's `asset_markings`
 * as STIX ids) carries them on `marking_refs`, the union over its sources, and is read under the
 * reader's OpenCRQ clearance: hidden from a member who holds none of them, its detail not found;
 * an unmarked asset stays visible to all; a marking no clearance names hides the asset (fail closed).
 */
describe('OpenCRQ clearance on connector-marked supporting assets', () => {
  let adminOrigin: EventOrigin;
  let memberOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;

  const input = (sourceAssetId: string, name: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
    sourceAssetId,
    categoryId: 'host',
    connectorId,
    source: 'openaev',
    name,
    ...(markingRefs ? { markingRefs } : {}),
    properties: { family: 'machine', hostname: `${name}.corp.example` },
  });

  const markingsOf = async (assetId: string) =>
    (await db.select({ markingRefs: supportingAssets.markingRefs }).from(supportingAssets).where(eq(supportingAssets.id, assetId)))[0].markingRefs;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    memberOrigin = (await createTenantUser(services, db, adminOrigin)).origin;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
  });

  it('should project the source markings onto the asset, and hide it from a member without clearance', async () => {
    const idMap = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([
      input('oaev-red', 'srv-red', [TLP_RED]),
      input('oaev-open', 'srv-open'),
    ]);
    const redId = idMap.get('oaev-red')!;
    const openId = idMap.get('oaev-open')!;
    expect(await markingsOf(redId)).toEqual([TLP_RED]);
    expect(await markingsOf(openId)).toEqual([]);

    expect(await services.withOrigin(adminOrigin).supportingAssets.getSupportingAsset(redId)).not.toBeNull();
    expect(await services.withOrigin(memberOrigin).supportingAssets.getSupportingAsset(redId)).toBeNull();
    expect(await services.withOrigin(memberOrigin).supportingAssets.getSupportingAsset(openId)).not.toBeNull();
  });

  it('should hide an asset carrying a marking no clearance names', async () => {
    const idMap = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([
      input('oaev-unknown', 'srv-unknown', [UNDEFINED_MARKING]),
    ]);
    expect(await services.withOrigin(memberOrigin).supportingAssets.getSupportingAsset(idMap.get('oaev-unknown')!)).toBeNull();
  });

  it('should clear the asset markings when the source no longer states any', async () => {
    const idMap = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([input('oaev-red', 'srv-red', [TLP_RED])]);
    await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([input('oaev-red', 'srv-red')]);
    expect(await markingsOf(idMap.get('oaev-red')!)).toEqual([]);
  });
});

/**
 * A finding follows its asset: a reader who cannot read the asset does not read its findings either,
 * whoever reads it, while the super administrator, a job and a connector read every finding.
 */
describe('OpenCRQ clearance on the findings of a marked asset', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let findings: { open: string, red: string };
  let cveFindings: { open: string, red: string };

  const visibleFindings = async (origin: EventOrigin) => {
    const scoped = services.withOrigin(origin);
    const read = async (id: string) => (await scoped.supportingAssets.getEvidenceDetail(id)) !== null;
    return { open: await read(findings.open), red: await read(findings.red) };
  };

  /** The reads that join or filter on a finding's asset, each as the asset keys of the findings it returns or counts. */
  const findingsThroughReads = async (origin: EventOrigin) => {
    const scoped = services.withOrigin(origin);
    const keyOf = new Map([[findings.open, 'open'], [findings.red, 'red'], [cveFindings.open, 'open'], [cveFindings.red, 'red']]);
    const keys = (ids: Array<string>) => ids.map((id) => keyOf.get(id));
    const listParams = { page: 1, limit: 50, state: null, source: null, mappedToOrganizationId: null } as const;
    const byAsset = await scoped.findingScore.listScoredFindings({ ...listParams, sortBy: 'assetName', sortDesc: false });
    const byScore = await scoped.findingScore.listScoredFindings({ ...listParams, sortBy: 'score', sortDesc: true });
    const affected = await scoped.supportingAssets.listAffectedAssets({
      flaw: { mitreTechniqueId: TECHNIQUE_T1003 }, page: 1, limit: 50, sortBy: 'assetName', sortDesc: false,
    });
    const [top] = await scoped.findingScore.getTopVulnerabilities(null, 5);
    const bySource = await scoped.findingScore.getFindingCountsBySource(null);
    return {
      listByAsset: keys(byAsset.items.map((item) => item.evidenceId)).sort(),
      listByScore: keys(byScore.items.map((item) => item.evidenceId)),
      listTotal: byScore.total,
      countsBySource: bySource.reduce((sum, row) => sum + row.findingCount, 0),
      affected: keys(affected.items.map((item) => item.evidenceId)).sort(),
      affectedTotal: affected.total,
      topVulnerabilityAssets: top?.impactedAssetCount ?? 0,
      openFindings: (await scoped.findingScore.getOpenFindingFigures(null)).open,
      dashboardActiveCves: (await scoped.dashboard.getFindingsOverview()).summary.activeCount,
    };
  };

  /** Each asset holds a scored CVE finding (the red one scored higher) and an unscored technique finding. */
  const throughReads = (visible: Array<'open' | 'red'>) => {
    const seen = (keys: Array<'open' | 'red'>) => keys.filter((key) => visible.includes(key));
    return {
      listByAsset: visible.flatMap((key) => [key, key]),
      // The scored findings by score, then the unscored ones by id, which follows their creation.
      listByScore: [...seen(['red', 'open']), ...seen(['open', 'red'])],
      listTotal: 2 * visible.length,
      countsBySource: 2 * visible.length,
      affected: visible,
      affectedTotal: visible.length,
      topVulnerabilityAssets: visible.length,
      openFindings: 2 * visible.length,
      dashboardActiveCves: visible.length,
    };
  };

  const clearedFor = async (definition: string): Promise<EventOrigin> => {
    const { userId, origin } = await createTenantUser(services, db, adminOrigin);
    const scoped = services.withOrigin(adminOrigin);
    const marking = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!;
    const groupId = uuidv7();
    await scoped.groups.createGroup({ id: groupId, name: `Cleared for ${definition}` });
    await scoped.markingDefinitions.addMarkingToGroup(groupId, marking.id);
    await scoped.groups.addUserToGroup(groupId, userId);
    return origin;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    tenantId = setup.tenantId;
    adminOrigin = setup.origin;
    const scoped = services.withOrigin(adminOrigin);
    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    const asset = (sourceAssetId: string, markingRefs: Array<string>): ConnectorAssetInput => ({
      sourceAssetId,
      categoryId: 'host',
      connectorId,
      source: 'openaev',
      name: `srv-${sourceAssetId}`,
      markingRefs,
      properties: { family: 'machine', hostname: `${sourceAssetId}.corp.example` },
    });
    const assetIds = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([asset('open', []), asset('red', [TLP_RED])]);
    const cveId = uuidv7();
    await db.insert(cve).values({ id: cveId, tenantId, cveId: 'CVE-2024-3094' });
    findings = { open: uuidv7(), red: uuidv7() };
    cveFindings = { open: uuidv7(), red: uuidv7() };
    for (const key of ['open', 'red'] as const) {
      await db.insert(assetEvidence).values(await withDefinition({
        id: findings[key], supportingAssetId: assetIds.get(key)!, tenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType: 'prevention', evaluatedAt: new Date(),
      }));
      await db.insert(assetEvidence).values(await withDefinition({ id: cveFindings[key], supportingAssetId: assetIds.get(key)!, tenantId, cveId, evaluatedAt: new Date() }));
    }
    await db.insert(findingScores).values([
      { assetEvidenceId: cveFindings.open, tenantId, score: 6, band: 'medium' },
      { assetEvidenceId: cveFindings.red, tenantId, score: 9, band: 'critical' },
    ]);
  });

  it('should show both findings to a member cleared for the asset marking', async () => {
    const origin = await clearedFor('TLP:RED');

    expect(await visibleFindings(origin)).toEqual({ open: true, red: true });
    expect(await findingsThroughReads(origin)).toEqual(throughReads(['open', 'red']));
  });

  it('should show only the finding of the unmarked asset to a member with no clearance', async () => {
    const { origin } = await createTenantUser(services, db, adminOrigin);

    expect(await visibleFindings(origin)).toEqual({ open: true, red: false });
    expect(await findingsThroughReads(origin)).toEqual(throughReads(['open']));
  });

  it('should show both findings to the super administrator, who is no member of the tenant', async () => {
    const { userId } = await createUser(db);
    await db.execute(sql`UPDATE users SET is_super_admin = true WHERE id = ${userId}`);

    expect(await visibleFindings({ type: 'client', userId, tenantId })).toEqual({ open: true, red: true });
    expect(await findingsThroughReads({ type: 'client', userId, tenantId })).toEqual(throughReads(['open', 'red']));
  });

  it('should show neither finding to a member of another tenant', async () => {
    const other = await createTenantWithAdmin(services);

    expect(await visibleFindings(other.origin)).toEqual({ open: false, red: false });
    expect(await visibleFindings({ ...other.origin, tenantId })).toEqual({ open: false, red: false });
    expect(await findingsThroughReads({ ...other.origin, tenantId })).toEqual(throughReads([]));
  });

  it('should show both findings to a job and to a connector', async () => {
    expect(await visibleFindings({ type: 'job', tenantId, jobKind: 'finding-score', interactive: false })).toEqual({ open: true, red: true });
    expect(await visibleFindings(connectorOrigin)).toEqual({ open: true, red: true });
    expect(await findingsThroughReads({ type: 'job', tenantId, jobKind: 'finding-score', interactive: false })).toEqual(throughReads(['open', 'red']));
    expect(await findingsThroughReads(connectorOrigin)).toEqual(throughReads(['open', 'red']));
  });
});
