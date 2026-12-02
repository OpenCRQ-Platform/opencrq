import type { EventOrigin } from '@app/module';
import {
  AFFECTS_LINK_TYPE,
  affectsLinkId,
  assetEvidence,
  assetEvidenceHistory,
  computeUniqueScore,
  cve,
  findingScores,
  resolveSeverityBand,
  TECHNIQUE_T1003,
  UNIQUE_FINDING_NODE_TYPE,
  uniqueFindingScores,
} from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { MAXIMAL_CVSS_VECTOR } from '../../helpers/finding-score-fixtures';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

describe('Unique finding graph', () => {
  let adminOrigin: EventOrigin;
  let adminTenantId: string;
  let adminUserId: string;
  let assetIds: Array<string>;
  let groups: { wide: string, single: string, dismissedOnly: string, technique: string };
  let wideCve: string;

  const createAsset = async (origin: EventOrigin, name: string): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(origin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'unknown', categoryId: 'host',
    });
    return id;
  };

  const insertCve = async (cveId: string, tenantId = adminTenantId): Promise<string> => {
    const id = uuidv7();
    await db.insert(cve).values([{ id, tenantId, cveId, cveTitle: `${cveId} title`, cvssVector: MAXIMAL_CVSS_VECTOR }]);
    return id;
  };

  const cveFinding = async (
    supportingAssetId: string,
    cveRef: string,
    score: number,
    options: { dismissed?: boolean, tenantId?: string } = {},
  ): Promise<void> => {
    const id = uuidv7();
    const tenantId = options.tenantId ?? adminTenantId;
    await db.insert(assetEvidence).values([{ id, supportingAssetId, tenantId, cveId: cveRef, userId: adminUserId }]);
    await db.insert(findingScores).values([{ assetEvidenceId: id, tenantId, score, band: resolveSeverityBand(score) }]);
    if (options.dismissed === true) {
      const at = new Date();
      await db.insert(assetEvidenceHistory).values([{
        id: uuidv7(), tenantId, assetEvidenceId: id, stateChangedAt: at, observedAt: at, state: 'dismissed', origin: 'not_exposed',
      }]);
    }
  };

  const techniqueFinding = async (supportingAssetId: string): Promise<void> => {
    await db.insert(assetEvidence).values([{
      id: uuidv7(), supportingAssetId, tenantId: adminTenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType: 'prevention', evaluatedAt: new Date(),
    }]);
  };

  /** The row a recompute would leave for a group. */
  const storeUnique = async (
    group: { cveRef: string } | { technique: true },
    figures: { scores: Array<number>, affectedAssetCount: number, firstSeenAt?: Date },
    scope: { organizationId?: string, tenantId?: string } = {},
  ): Promise<string> => {
    const id = uuidv7();
    const score = computeUniqueScore(figures.scores);
    await db.insert(uniqueFindingScores).values([{
      id,
      tenantId: scope.tenantId ?? adminTenantId,
      organizationId: scope.organizationId ?? null,
      cveId: 'cveRef' in group ? group.cveRef : null,
      mitreTechniqueId: 'technique' in group ? TECHNIQUE_T1003 : null,
      expectationType: 'technique' in group ? 'prevention' : null,
      score,
      band: score === null ? null : resolveSeverityBand(Math.trunc(score)),
      worstScore: figures.scores.length === 0 ? null : Math.max(...figures.scores),
      affectedAssetCount: figures.affectedAssetCount,
      firstSeenAt: figures.firstSeenAt ?? new Date(),
    }]);
    return id;
  };

  const graphOf = (supportingAssetIds: Array<string>, mappedToOrganizationId: string | null = null, origin = adminOrigin) =>
    services.withOrigin(origin).findingScore.getUniqueFindingGraph({ supportingAssetIds, mappedToOrganizationId });

  const linkPairs = (graph: Awaited<ReturnType<typeof graphOf>>) =>
    graph.links.map((link) => `${link.source}>${link.target}`).toSorted();

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminTenantId = setup.tenantId;
    adminUserId = setup.userId;
    assetIds = [];
    for (const name of ['asset-a', 'asset-b', 'asset-c']) {
      assetIds.push(await createAsset(adminOrigin, name));
    }

    const wide = await insertCve('CVE-2026-1000');
    wideCve = wide;
    await cveFinding(assetIds[0], wide, 85);
    await cveFinding(assetIds[1], wide, 84);
    await cveFinding(assetIds[2], wide, 90, { dismissed: true });
    const single = await insertCve('CVE-2026-2000');
    await cveFinding(assetIds[2], single, 30);
    const dismissedOnly = await insertCve('CVE-2026-3000');
    await cveFinding(assetIds[0], dismissedOnly, 95, { dismissed: true });
    await techniqueFinding(assetIds[1]);

    groups = {
      wide: await storeUnique({ cveRef: wide }, { scores: [85, 84], affectedAssetCount: 2, firstSeenAt: daysAgo(12) }),
      single: await storeUnique({ cveRef: single }, { scores: [30], affectedAssetCount: 1 }),
      dismissedOnly: await storeUnique({ cveRef: dismissedOnly }, { scores: [], affectedAssetCount: 0 }),
      technique: await storeUnique({ technique: true }, { scores: [], affectedAssetCount: 1 }),
    };
  });

  it('should draw each unique finding once, with a derived link to every asset it is applicable on', async () => {
    const graph = await graphOf(assetIds);

    expect(graph.nodes.map((node) => node.id).toSorted()).toEqual([groups.wide, groups.single, groups.technique].toSorted());
    expect(linkPairs(graph)).toEqual([
      `${groups.wide}>${assetIds[0]}`,
      `${groups.wide}>${assetIds[1]}`,
      `${groups.technique}>${assetIds[1]}`,
      `${groups.single}>${assetIds[2]}`,
    ].toSorted());
    expect(graph.links.every((link) => link.type === AFFECTS_LINK_TYPE && link.derived)).toBe(true);
    expect(graph.links.find((link) => link.target === assetIds[0])?.id).toBe(affectsLinkId(groups.wide, assetIds[0]));
  });

  it('should carry the figures the unique findings tab shows', async () => {
    const graph = await graphOf(assetIds);
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const wideScore = Math.trunc(computeUniqueScore([85, 84])!);

    expect(byId.get(groups.wide)).toEqual({
      id: groups.wide,
      type: UNIQUE_FINDING_NODE_TYPE,
      data: {
        kind: 'cve',
        name: 'CVE-2026-1000',
        title: 'CVE-2026-1000 title',
        expectationType: null,
        score: wideScore,
        band: resolveSeverityBand(wideScore),
        worstScore: 85,
        affectedAssetCount: 2,
        firstSeenAt: expect.any(Date),
      },
    });
    expect(byId.get(groups.technique)?.data).toMatchObject({
      kind: 'technique', name: 'T1003', expectationType: 'prevention', score: null, band: null, worstScore: null, affectedAssetCount: 1,
    });
  });

  it('should leave out a finding dismissed on an asset, and the assets not asked for', async () => {
    const graph = await graphOf([assetIds[0]]);

    expect(graph.nodes.map((node) => node.id)).toEqual([groups.wide]);
    expect(linkPairs(graph)).toEqual([`${groups.wide}>${assetIds[0]}`]);
  });

  it('should answer an empty graph for no asset', async () => {
    expect(await graphOf([])).toEqual({ nodes: [], links: [] });
  });

  it('should read the rows of a closed scope over the assets mapped to it', async () => {
    const scopeId = uuidv7();
    await services.withOrigin(adminOrigin).organizations.createOrganizations([
      { id: scopeId, name: 'Closed scope', estateMode: 'closed', mappedAssetIds: [assetIds[0]] },
    ]);
    const scoped = await storeUnique({ cveRef: wideCve }, { scores: [85], affectedAssetCount: 1 }, { organizationId: scopeId });

    const graph = await graphOf(assetIds, scopeId);

    expect(graph.nodes.map((node) => node.id)).toEqual([scoped]);
    expect(linkPairs(graph)).toEqual([`${scoped}>${assetIds[0]}`]);
  });

  it("should never read another tenant's findings, even on its asset ids", async () => {
    const otherTenantId = await createTenant(services, adminUserId);
    const otherOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };
    const otherAsset = await createAsset(otherOrigin, 'other-asset');
    const otherCve = await insertCve('CVE-2026-1000', otherTenantId);
    await cveFinding(otherAsset, otherCve, 99, { tenantId: otherTenantId });
    const otherGroup = await storeUnique({ cveRef: otherCve }, { scores: [99], affectedAssetCount: 1 }, { tenantId: otherTenantId });

    expect(await graphOf([otherAsset])).toEqual({ nodes: [], links: [] });
    expect((await graphOf([...assetIds, otherAsset], null, otherOrigin)).nodes.map((node) => node.id)).toEqual([otherGroup]);
  });
});
