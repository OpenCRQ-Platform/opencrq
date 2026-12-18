import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import {
  assetDependenciesRepository,
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSourceEvents,
  assetEvidenceSources,
  assetGroupMembers,
  assetGroups,
  assetPostureHistory,
  assetTechniqueScores,
  AttackOutcome_HarvestNowDecryptLater,
  controlCapabilities,
  crqIndicatorsRepository,
  cve,
  dependencyRules,
  dependencyRuleSuppressions,
  deriveSeedId,
  findingDefinitionMappings,
  findingScoreHistory,
  findingScoreRepository,
  findingScores,
  mitreTechniques,
  openaevScanMeasurements,
  organizationAssets,
  primaryAssetReach,
  riskScenariosRepository,
  supportingAssetCriticalityLifts,
  supportingAssetRelations,
  supportingAssetsRepository,
  supportingAssetTags,
  supportToPrimaryLinks,
  tags,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { insertSyncedVerdict } from '../../helpers/evidence-rows';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';
import { withDefinition, withDefinitions } from '../../helpers/finding-definitions';

const services = createTestServices(db);

/**
 * The tables keyed on a supporting asset or a finding carry the tenant policy only, so each member
 * read returning rows joins the asset or the finding view itself. A member cleared for nothing reads,
 * through each of those reads, no row, id or name of the TLP:RED asset `srv-red` and its finding, while
 * the counts and the figures computed from them count it: a marking hides a record, not a count. The
 * administrator, cleared for everything, reads them, which proves each fixture is there.
 *
 * `srv-open` provides to `srv-red`, which provides to `srv-open-2`; `srv-red` and `srv-open-2` support
 * the primary asset directly, so `srv-open` reaches it at depth 1 through `srv-red` alone.
 */
describe('Reads of the tables hanging off an asset or a finding follow its markings, counts do not', () => {
  let admin: EventOrigin;
  let adminId: string;
  let member: EventOrigin;
  let tenantId: string;
  let open: string;
  let openToo: string;
  let red: string;
  let redFinding: string;
  let redMarking: string;
  let primaryAssetId: string;
  let organizationId: string;
  let connectorId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    admin = setup.origin;
    adminId = setup.userId;
    tenantId = setup.tenantId;
    member = (await createTenantUser(services, db, admin)).origin;
    const scoped = services.withOrigin(admin);
    redMarking = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === 'TLP:RED')!.stixId;

    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    const input = (sourceAssetId: string, name: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
      sourceAssetId, categoryId: 'host', connectorId, source: 'openaev', name,
      ...(markingRefs ? { markingRefs } : {}),
      properties: { family: 'machine', hostname: `${name}.corp.example` },
    });
    const ids = await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).supportingAssets.bulkUpsertAssets([
      input('oaev-open', 'srv-open'),
      input('oaev-open-2', 'srv-open-2'),
      input('oaev-red', 'srv-red', [redMarking]),
    ]);
    open = ids.get('oaev-open')!;
    openToo = ids.get('oaev-open-2')!;
    red = ids.get('oaev-red')!;

    organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Test Organization' }]);
    primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Card Transaction Data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    const ruleId = uuidv7();
    await db.insert(dependencyRules).values({ id: ruleId, tenantId, name: 'Card hosts', primaryAssetId, categoryId: 'host' });
    for (const supportingAssetId of [red, openToo]) {
      await db.insert(supportToPrimaryLinks).values({ id: uuidv7(), tenantId, supportingAssetId, primaryAssetId, ruleId });
    }
    await scoped.assetDependencies.createSupportToSupportLinks([
      { id: uuidv7(), providerAssetId: open, dependentAssetId: red },
      { id: uuidv7(), providerAssetId: red, dependentAssetId: openToo },
    ]);
    await db.insert(primaryAssetReach).values([
      { tenantId, organizationId, primaryAssetId, supportingAssetId: red, depth: 0 },
      { tenantId, organizationId, primaryAssetId, supportingAssetId: openToo, depth: 0 },
      { tenantId, organizationId, primaryAssetId, supportingAssetId: open, depth: 1 },
    ]);
    const now = new Date();
    await db.insert(supportingAssetRelations).values({
      id: uuidv7(), tenantId, connectorId, fromAssetId: red, toAssetId: open, kind: 'primary_user_of', source: 'entra_registered_owner', firstSeenAt: now, lastReportedAt: now,
    });
    await db.insert(supportingAssetCriticalityLifts).values({ tenantId, supportingAssetId: open, criticality: 'high', fromAssetId: red });
    await db.insert(organizationAssets).values([red, openToo].map((supportingAssetId) => ({ tenantId, organizationId, supportingAssetId })));
    const groupId = uuidv7();
    await db.insert(assetGroups).values({ id: groupId, tenantId, name: 'Card estate' });
    await db.insert(assetGroupMembers).values({ id: uuidv7(), tenantId, assetGroupId: groupId, supportingAssetId: red, source: 'manual' });
    const rootTagId = uuidv7();
    const mergedTagId = uuidv7();
    await db.insert(tags).values({ id: rootTagId, tenantId, name: 'pci' });
    await db.insert(tags).values({ id: mergedTagId, tenantId, name: 'cardholder', mergedIntoTagId: rootTagId, mergedAt: now });
    await db.insert(supportingAssetTags).values({ id: uuidv7(), tenantId, supportingAssetId: red, tagId: mergedTagId });
    await db.insert(openaevScanMeasurements).values({
      tenantId, connectorId, supportingAssetId: red, scenarioId: 'scan', scenarioName: 'Weekly scan', observationId: 'obs', platformTypes: ['VULNERABILITY_SCANNER'], result: 'findings', evaluatedAt: now,
    });

    const cveRowId = uuidv7();
    await db.insert(cve).values({ id: cveRowId, tenantId, cveId: 'CVE-2026-0001' });
    redFinding = uuidv7();
    await db.insert(assetEvidence).values(await withDefinition({ id: redFinding, supportingAssetId: red, tenantId, cveId: cveRowId, userId: adminId }));
    await db.insert(assetEvidenceHistory).values({ id: uuidv7(), tenantId, assetEvidenceId: redFinding, state: 'dismissed', stateChangedAt: now, origin: 'user' });
    await db.insert(findingScoreHistory).values({ id: uuidv7(), assetEvidenceId: redFinding, tenantId, score: 80, band: 'high', changedAt: now });
    await db.insert(assetPostureHistory).values({ id: uuidv7(), supportingAssetId: red, tenantId, score: 80, changedAt: now, worstAssetEvidenceId: redFinding, worstExploitability: 80, criticalCount: 0, highCount: 1, mediumCount: 0, lowCount: 0 });
    const [technique] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).where(eq(mitreTechniques.externalId, 'T1190'));
    await db.insert(assetTechniqueScores).values({ tenantId, supportingAssetId: red, mitreTechniqueId: technique.id, score: 80, assetEvidenceId: redFinding });
  });

  /** The same read as the administrator and as the member, so a test shows the row is there and hidden. */
  const asBoth = async <T>(read: (origin: EventOrigin) => Promise<T>) => ({ cleared: await read(admin), uncleared: await read(member) });
  const repo = (origin: EventOrigin) => repositoryContextOf(db, origin);

  describe('the dependency links', () => {
    it('should list the links of a primary asset without the hidden supporting asset', async () => {
      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId(primaryAssetId));

      expect(cleared.map((link) => link.supportingAssetId).toSorted()).toEqual([red, openToo].toSorted());
      expect(uncleared.map((link) => link.supportingAssetId)).toEqual([openToo]);
    });

    it('should list no primary asset link of a hidden supporting asset named by its id', async () => {
      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).assetDependencies.getSupportToPrimaryLinksBySupportingAssetId(red));

      expect(cleared).toHaveLength(1);
      expect(uncleared).toEqual([]);
    });

    it('should leave the hidden asset out of the links of a visible one', async () => {
      const { cleared, uncleared } = await asBoth(async (origin) => {
        const scoped = services.withOrigin(origin).assetDependencies;
        return [...await scoped.getSupportToSupportLinks(open), ...await scoped.getSupportToSupportLinks(openToo)];
      });

      expect(cleared.map((link) => link.relatedAssetId)).toEqual([red, red]);
      expect(uncleared).toEqual([]);
    });

    it('should list no link of a hidden asset named by its id', async () => {
      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).assetDependencies.getSupportToSupportLinks(red));

      expect(cleared.map((link) => link.relatedAssetId).toSorted()).toEqual([open, openToo].toSorted());
      expect(uncleared).toEqual([]);
    });

    it('should count a hidden asset in a rule preview without listing it', async () => {
      const otherPrimaryAssetId = uuidv7();
      await services.withOrigin(admin).primaryAssets.createPrimaryAsset({
        id: otherPrimaryAssetId, organizationId, name: 'Payroll', description: null, ownerId: null, businessValueCategoryIds: [],
      });
      await db.insert(supportToPrimaryLinks).values({ id: uuidv7(), tenantId, supportingAssetId: red, primaryAssetId: otherPrimaryAssetId });
      await db.insert(dependencyRuleSuppressions).values({ tenantId, supportingAssetId: red, primaryAssetId: otherPrimaryAssetId });
      const conditions = { categoryId: null, subcategoryId: null, namePattern: 'srv-*', namePatternKind: 'glob' as const, tagId: null, source: null };
      const { cleared, uncleared } = await asBoth(async (origin) => {
        const preview = (target: string) => services.withOrigin(origin).assetDependencies.previewDependencyRule({ ...conditions, primaryAssetId: target });
        return [await preview(primaryAssetId), await preview(otherPrimaryAssetId)]
          .map(({ assets, ...counts }) => ({ ...counts, assets: assets.map((asset) => asset.id) }));
      });

      expect(cleared).toEqual([
        { total: 3, alreadyManual: 0, suppressed: 0, hidden: { total: 0, alreadyManual: 0, suppressed: 0 }, assets: [open, openToo, red] },
        { total: 2, alreadyManual: 1, suppressed: 1, hidden: { total: 0, alreadyManual: 0, suppressed: 0 }, assets: [open, openToo] },
      ]);
      expect(uncleared).toEqual([
        { total: 3, alreadyManual: 0, suppressed: 0, hidden: { total: 1, alreadyManual: 0, suppressed: 0 }, assets: [open, openToo] },
        { total: 2, alreadyManual: 1, suppressed: 1, hidden: { total: 0, alreadyManual: 1, suppressed: 1 }, assets: [open, openToo] },
      ]);
    });

    it('should offer no link of a hidden asset as a dependency candidate', async () => {
      const candidates = (origin: EventOrigin, relation: 'dependsOn' | 'providesTo') => services.withOrigin(origin).supportingAssets.listDependencyCandidates({
        page: 1, limit: 50, search: null, source: null, categoryId: null, dependency: { relation, assetId: red, linkedOnly: true },
      });
      const { cleared, uncleared } = await asBoth(async (origin) => [await candidates(origin, 'dependsOn'), await candidates(origin, 'providesTo')]
        .map((page) => [page.total, ...page.items.map((item) => item.id)]));

      expect(cleared).toEqual([[1, open], [1, openToo]]);
      expect(uncleared).toEqual([[0], [0]]);
    });
  });

  describe('the graphs and the reach of a scenario', () => {
    it('should follow no attack path hop from a hidden asset', async () => {
      const now = new Date();
      await db.insert(supportingAssetRelations).values({
        id: uuidv7(), tenantId, connectorId, fromAssetId: red, toAssetId: open, kind: 'reachable_from', source: 'openaev_attack_path_proven', firstSeenAt: now, lastReportedAt: now,
      });
      const { cleared, uncleared } = await asBoth((origin) => assetDependenciesRepository.findAttackPathHopsFrom(repo(origin), [open], new Date(0)));

      expect(cleared.map((hop) => hop.fromAssetId)).toEqual([red]);
      expect(uncleared).toEqual([]);
    });

    it('should explain no criticality by a hidden identity', async () => {
      const { cleared, uncleared } = await asBoth(async (origin) => (await assetDependenciesRepository.findCriticalityLiftsOf(repo(origin), [open])).lifts);

      expect(cleared).toEqual([{ supportingAssetId: open, criticality: 'high', fromAssetId: red }]);
      expect(uncleared).toEqual([]);
    });

    it('should name no hidden identity as the one lifting an asset\'s criticality', async () => {
      const { cleared, uncleared } = await asBoth(async (origin) => (await supportingAssetsRepository.findCriticalityLiftByAssetId(repo(origin), open))?.fromAssetId);

      expect([cleared, uncleared]).toEqual([red, null]);
    });

    it('should name no hidden asset as the way a scenario\'s finding is reached, and count it among the ways', async () => {
      const read = async (origin: EventOrigin) => (await riskScenariosRepository.findReachWaysIn(repo(origin), [primaryAssetId], [open])).waysIn.dependentWays;
      const hiddenOnly = await asBoth(read);
      await services.withOrigin(admin).assetDependencies.createSupportToSupportLinks([{ id: uuidv7(), providerAssetId: open, dependentAssetId: openToo }]);
      const { cleared, uncleared } = await asBoth(read);

      expect(hiddenOnly).toEqual({
        cleared: [{ providerAssetId: open, count: 1, firstDependentAssetId: red }],
        uncleared: [{ providerAssetId: open, count: 1, firstDependentAssetId: null }],
      });
      expect(cleared).toEqual([{ providerAssetId: open, count: 2, firstDependentAssetId: [red, openToo].toSorted()[0] }]);
      expect(uncleared).toEqual([{ providerAssetId: open, count: 2, firstDependentAssetId: openToo }]);
    });

    it('should give the cross-product lookup no exposure of a hidden asset', async () => {
      const attackOutcomeId = (await services.withOrigin(admin).attackOutcomes.getAttackOutcomes())[0].id;
      await services.withOrigin(admin).riskScenarios.createRiskScenario({
        id: uuidv7(), organizationId, name: 'Card theft', description: null, attackOutcomeId, primaryAssetIds: [primaryAssetId],
      });
      const { cleared, uncleared } = await asBoth((origin) => crqIndicatorsRepository.findXtmAssetExposure(repo(origin), [red]));

      expect(cleared).toHaveLength(1);
      expect(uncleared).toEqual([]);
    });
  });

  describe('the rows behind the figures of an asset or a finding', () => {
    it('should give no state change of a hidden finding behind a posture line', async () => {
      const { cleared, uncleared } = await asBoth((origin) => findingScoreRepository.findEvidenceStateChanges(repo(origin), [redFinding]));

      expect(cleared).toHaveLength(1);
      expect(uncleared).toEqual([]);
    });

    it('should give no line of the journal of an observation of a hidden finding', async () => {
      const observationId = uuidv7();
      const observedAt = new Date();
      await db.insert(assetEvidenceSources).values({ id: observationId, tenantId, assetEvidenceId: redFinding, connectorId, sourceFindingId: 'vuln-red', source: 'openaev', observedAt });
      await db.insert(assetEvidenceSourceEvents).values({ id: uuidv7(), tenantId, assetEvidenceSourceId: observationId, userId: adminId, observedAt });

      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).supportingAssets.listObservationJournal({ observationId, page: 1, limit: 50 }));

      expect(cleared?.items).toHaveLength(1);
      expect(uncleared).toBeNull();
    });

    it('should give no score history of a hidden finding and no posture history of a hidden asset', async () => {
      const { cleared, uncleared } = await asBoth(async (origin) => [
        (await services.withOrigin(origin).findingScore.getFindingScoreHistory(redFinding)).length,
        (await services.withOrigin(origin).findingScore.getAssetPostureHistory(red)).length,
      ]);

      expect(cleared).toEqual([1, 1]);
      expect(uncleared).toEqual([0, 0]);
    });

    it('should name no hidden finding as the worst behind a visible asset\'s posture line', async () => {
      const [cveRow] = await db.select({ id: cve.id }).from(cve);
      const markedFinding = uuidv7();
      await db.insert(assetEvidence).values(await withDefinition({ id: markedFinding, supportingAssetId: open, tenantId, cveId: cveRow.id, userId: adminId, markingRefs: [redMarking] }));
      await db.insert(assetPostureHistory).values({ id: uuidv7(), supportingAssetId: open, tenantId, score: 80, changedAt: new Date(), worstAssetEvidenceId: markedFinding, worstExploitability: 80, criticalCount: 0, highCount: 1, mediumCount: 0, lowCount: 0 });

      const { cleared, uncleared } = await asBoth(async (origin) => (await services.withOrigin(origin).findingScore.getAssetPostureHistory(open))
        .map((line) => [line.score, line.cause?.worstExploitability, line.cause?.worstFinding]));

      expect(cleared).toEqual([[80, 80, { evidenceId: markedFinding, name: 'CVE-2026-0001' }]]);
      expect(uncleared).toEqual([[80, 80, null]]);
      expect((await findingScoreRepository.findAssetPostureHistory(repo(member), open, new Date(0))).map((line) => line.worstEvidenceId)).toEqual([null]);
    });

    it('should give no technique score of a hidden asset, nor a hidden cell to count', async () => {
      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).findingScore.getAssetTechniqueScores(red));

      expect(cleared.techniques.map((technique) => technique.evidenceId)).toEqual([redFinding]);
      expect(uncleared).toEqual({ techniques: [], findings: [], hidden: [] });
    });

    it('should give no last scan of a hidden asset', async () => {
      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).openaevConnector.getLastScan(red));

      expect(cleared?.scenarioName).toBe('Weekly scan');
      expect(uncleared).toBeNull();
    });

    it('should name no harvest scenario whose data a hidden asset carries', async () => {
      await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, primaryAssetId));
      const riskScenarioId = uuidv7();
      await services.withOrigin(admin).riskScenarios.createRiskScenario({
        id: riskScenarioId, organizationId, name: 'Harvest of card data', description: null,
        attackOutcomeId: deriveSeedId(tenantId, AttackOutcome_HarvestNowDecryptLater), primaryAssetIds: [primaryAssetId],
      });
      const { cleared, uncleared } = await asBoth((origin) => crqIndicatorsRepository.findHarvestScenariosCarriedByAssets(repo(origin), [red]));

      expect(cleared.map((row) => row.id)).toEqual([riskScenarioId]);
      expect(uncleared).toEqual([]);
    });
  });

  describe('the figures of a visible asset drawn from a hidden finding', () => {
    let markedFinding: string;

    beforeEach(async () => {
      const [cveRow] = await db.select({ id: cve.id }).from(cve);
      const otherCveRowId = uuidv7();
      await db.insert(cve).values({ id: otherCveRowId, tenantId, cveId: 'CVE-2026-0002' });
      const visibleFinding = uuidv7();
      markedFinding = uuidv7();
      await db.insert(assetEvidence).values(await withDefinitions([
        { id: visibleFinding, supportingAssetId: open, tenantId, cveId: otherCveRowId, userId: adminId },
        { id: markedFinding, supportingAssetId: open, tenantId, cveId: cveRow.id, userId: adminId, markingRefs: [redMarking] },
      ]));
      await db.insert(findingScores).values([
        { assetEvidenceId: visibleFinding, tenantId, score: 0.3, band: 'low', exploitability: 0.3, impact: 1 },
        { assetEvidenceId: markedFinding, tenantId, score: 0.7, band: 'high', exploitability: 0.8, impact: 0.9 },
      ]);
    });

    it('should compute the posture over every finding, naming the worst only to a reader cleared for it', async () => {
      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).findingScore.getAssetPosture(open));

      expect(cleared?.worstFinding).toMatchObject({ evidenceId: markedFinding, name: 'CVE-2026-0001', exploitability: 80 });
      expect(uncleared).toEqual({ ...cleared, worstFinding: { ...cleared?.worstFinding, evidenceId: null, name: null } });
    });

    it('should give no posture of a hidden asset', async () => {
      const [cveRow] = await db.select({ id: cve.id }).from(cve).where(eq(cve.cveId, 'CVE-2026-0002'));
      const applicableRedFinding = uuidv7();
      await db.insert(assetEvidence).values(await withDefinition({ id: applicableRedFinding, supportingAssetId: red, tenantId, cveId: cveRow.id, userId: adminId }));
      await db.insert(findingScores).values({ assetEvidenceId: applicableRedFinding, tenantId, score: 0.5, band: 'medium', exploitability: 0.5, impact: 1 });

      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).findingScore.getAssetPosture(red));

      expect(cleared?.worstFinding.evidenceId).toBe(applicableRedFinding);
      expect(uncleared).toBeNull();
    });

    it('should give the verdict of a cell a hidden finding holds, and the one its row reads without it', async () => {
      const [technique] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).where(eq(mitreTechniques.externalId, 'T1190'));
      await db.insert(assetTechniqueScores).values({ tenantId, supportingAssetId: open, mitreTechniqueId: technique.id, score: 70, assetEvidenceId: markedFinding });

      const { cleared, uncleared } = await asBoth((origin) => services.withOrigin(origin).findingScore.getAssetTechniqueScores(open));

      expect(cleared.techniques.map((cell) => cell.evidenceId)).toEqual([markedFinding]);
      expect(cleared.hidden).toEqual([]);
      expect(uncleared.techniques).toEqual([]);
      expect(uncleared.hidden).toEqual([{ verdict: 'open_untested', shownAs: 'not_assessed' }]);
    });

    describe('on a technique the category of the asset does not carry', () => {
      let outside: string;

      beforeEach(async () => {
        const scoped = services.withOrigin(admin);
        const carried = new Set((await scoped.attackSurfaces.getApplicableTechniques('host')).map(({ id }) => id));
        const { techniques } = await scoped.mitreAttack.getMatrix();
        outside = techniques.find(({ id }) => !carried.has(id) && !techniques.some((sub) => sub.parentTechniqueId === id && carried.has(sub.id)))!.id;
        await db.insert(assetTechniqueScores).values({ tenantId, supportingAssetId: open, mitreTechniqueId: outside, score: 70, assetEvidenceId: markedFinding });
      });

      /** An OpenAEV result on the technique: an open finding until a verdict closes it, a test once one is read. */
      const insertResult = async (id: string) => db.insert(assetEvidence).values(await withDefinition({
        id, supportingAssetId: open, tenantId, mitreTechniqueId: outside, expectationType: 'prevention', securityPlatformType: 'EDR', sourceScenarioId: 'scenario', evaluatedAt: new Date(),
      }));
      const hiddenOf = async (origin: EventOrigin) => (await services.withOrigin(origin).findingScore.getAssetTechniqueScores(open)).hidden;

      it('should list no row for the hidden cell when nothing else names its technique', async () => {
        expect(await hiddenOf(member)).toEqual([{ verdict: 'open_untested', shownAs: null }]);
      });

      it('should list the row an open finding names, as out of category', async () => {
        await insertResult(uuidv7());

        expect(await hiddenOf(member)).toEqual([{ verdict: 'open_untested', shownAs: 'out_of_category' }]);
      });

      it('should list the row a test ran on, as out of category', async () => {
        const testId = uuidv7();
        await insertResult(testId);
        await insertSyncedVerdict(testId, 'dismissed', new Date());

        expect(await hiddenOf(member)).toEqual([{ verdict: 'held', shownAs: 'out_of_category' }]);
      });

      /** The finding's mapping: it lowers DIT and opens T1557, plus the technique given, which DIT does not act on. */
      const legacyProtocolOpens = async (findingId: string, externalId: string): Promise<void> => {
        const [{ definitionId }] = await db.select({ definitionId: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.id, findingId));
        const [dit] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
        await db.insert(findingDefinitionMappings).values([null, 'T1557', externalId].map((techniqueExternalId) => ({
          id: uuidv7(), tenantId, definitionId, capabilityId: dit.id, techniqueExternalId, function: techniqueExternalId === null ? null : 'prevent' as const, origin: 'source' as const, source: 'acme',
        })));
      };

      it('should read the row a misconfiguration opens as its visible row reads it, through the functions kept', async () => {
        const [{ externalId }] = await db.select({ externalId: mitreTechniques.externalId }).from(mitreTechniques).where(eq(mitreTechniques.id, outside));
        const findingId = uuidv7();
        await db.insert(assetEvidence).values(await withDefinition({
          id: findingId, supportingAssetId: open, tenantId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'legacy_protocol',
        }));
        await legacyProtocolOpens(findingId, externalId);

        expect(await hiddenOf(member)).toEqual([{ verdict: 'open_untested', shownAs: 'open_untested' }]);
        expect((await services.withOrigin(member).findingScore.getAssetTechniqueScores(open, ['detect'])).hidden)
          .toEqual([{ verdict: 'open_untested', shownAs: 'out_of_category' }]);
      });

      it('should count a technique a misconfiguration the reader cannot see opens, naming neither the finding nor its technique', async () => {
        await db.delete(assetTechniqueScores).where(eq(assetTechniqueScores.mitreTechniqueId, outside));
        const [{ externalId }] = await db.select({ externalId: mitreTechniques.externalId }).from(mitreTechniques).where(eq(mitreTechniques.id, outside));
        const hiddenMisconfiguration = uuidv7();
        await db.insert(assetEvidence).values(await withDefinition({
          id: hiddenMisconfiguration, supportingAssetId: open, tenantId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'legacy_protocol',
          markingRefs: [redMarking],
        }));
        await legacyProtocolOpens(hiddenMisconfiguration, externalId);

        const read = await services.withOrigin(member).findingScore.getAssetTechniqueScores(open);
        // The mapping's other technique, which the category carries, comes with this one.
        expect(read.hidden).toHaveLength(2);
        expect(read.hidden).toEqual(expect.arrayContaining([{ verdict: 'open_untested', shownAs: 'not_assessed' }, { verdict: 'open_untested', shownAs: null }]));
        expect(JSON.stringify(read)).not.toContain(hiddenMisconfiguration);
        expect(JSON.stringify(read)).not.toContain(outside);
        expect(await services.withOrigin(member).controlPoints.getAssetMisconfigurationTechniques(open)).toEqual([]);
        expect(await hiddenOf(admin)).toEqual([]);
        expect((await services.withOrigin(member).findingScore.getAssetTechniqueScores(open, ['detect'])).hidden).toEqual([]);
      });
    });

    it.each([
      { finding: 'a tls-pqc check, which carries its misconfiguration kind', row: { misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'legacy_protocol' } },
      { finding: 'a technique test whose cell control the mapping does not name, which carries no misconfiguration kind', row: { mitreTechniqueId: 'T1003', expectationType: 'prevention', securityPlatformType: 'EDR' } },
      { finding: 'a technique test naming no control, which carries none', row: { mitreTechniqueId: 'T1003', expectationType: 'prevention', securityPlatformType: null } },
    ] as const)('should open the same techniques through $finding whether the reader sees it or its markings hide it', async ({ row }) => {
      const findingId = uuidv7();
      const [technique] = row.mitreTechniqueId === undefined ? [] : await db.select({ id: mitreTechniques.id }).from(mitreTechniques).where(eq(mitreTechniques.externalId, row.mitreTechniqueId));
      await db.insert(assetEvidence).values(await withDefinition({
        id: findingId, supportingAssetId: open, tenantId, ...row, ...(technique === undefined ? {} : { mitreTechniqueId: technique.id, evaluatedAt: new Date() }),
      }));
      const [{ definitionId }] = await db.select({ definitionId: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.id, findingId));
      const [dit] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
      await db.insert(findingDefinitionMappings).values(([['T1557', 'prevent'], ['T1040', 'detect']] as const).map(([techniqueExternalId, fn]) => ({
        id: uuidv7(), tenantId, definitionId, capabilityId: dit.id, techniqueExternalId, function: fn, origin: 'source' as const, source: 'acme',
      })));
      const opened = (rows: Array<{ mitreTechniqueId: string, function: string }>) => [...new Set(rows.map((opening) => `${opening.mitreTechniqueId} ${opening.function}`))].sort();

      const seen = opened(await services.withOrigin(member).controlPoints.getAssetMisconfigurationTechniques(open));
      await db.update(assetEvidence).set({ markingRefs: [redMarking] }).where(eq(assetEvidence.id, findingId));
      const hidden = opened(await findingScoreRepository.findAssetHiddenMisconfigurationTechniques(repo(member), tenantId, open));

      expect(seen).toHaveLength(2);
      expect(hidden).toEqual(seen);
      expect(await services.withOrigin(member).controlPoints.getAssetMisconfigurationTechniques(open)).toEqual([]);
    });
  });

  describe('the endpoints of a third party', () => {
    let thirdPartyId: string;

    beforeEach(async () => {
      thirdPartyId = uuidv7();
      const scoped = services.withOrigin(admin).thirdParties;
      await scoped.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
      await scoped.setThirdPartyEndpoints(thirdPartyId, [open, red]);
    });

    const endpointIds = async (origin: EventOrigin) =>
      (await services.withOrigin(origin).thirdParties.getThirdPartyEndpoints(thirdPartyId)).map((endpoint) => endpoint.id);

    it('should list the endpoints of a third party without the hidden one, and count it', async () => {
      const read = async (origin: EventOrigin) => ({
        listed: await endpointIds(origin),
        counted: (await services.withOrigin(origin).thirdParties.getThirdParties())[0].endpointCount,
        hidden: (await services.withOrigin(origin).thirdParties.getThirdParty(thirdPartyId))!.hiddenEndpointCount,
      });
      const { cleared, uncleared } = await asBoth(read);

      expect(cleared).toEqual({ listed: [open, red], counted: 2, hidden: 0 });
      expect(uncleared).toEqual({ listed: [open], counted: 2, hidden: 1 });
    });

    it('should keep the hidden endpoint through a member\'s save of the ones it lists', async () => {
      await services.withOrigin(member).thirdParties.setThirdPartyEndpoints(thirdPartyId, [openToo]);

      expect(await endpointIds(admin)).toEqual([openToo, red]);
    });
  });

  describe('the counts and the computed figures, which count a hidden asset', () => {
    const same = <T>(both: { cleared: T, uncleared: T }) => expect(both.uncleared).toEqual(both.cleared);

    it('should count a hidden asset among the links of a rule and the providers of a frontier asset', async () => {
      const counts = await asBoth(async (origin) => [
        (await services.withOrigin(origin).assetDependencies.listDependencyRules())[0].linkCount,
        await assetDependenciesRepository.countProvidersOf(repo(origin), [openToo], []),
      ]);

      expect(counts.cleared).toEqual([2, [{ dependentAssetId: openToo, providerCount: 1 }]]);
      same(counts);
    });

    it('should walk past the depth through a hidden asset, which the graph counts', async () => {
      const now = new Date();
      await db.insert(supportingAssetRelations).values({
        id: uuidv7(), tenantId, connectorId, fromAssetId: openToo, toAssetId: red, kind: 'primary_user_of', source: 'entra_registered_owner', firstSeenAt: now, lastReportedAt: now,
      });
      const walks = await asBoth(async (origin) => [
        await assetDependenciesRepository.findProviderIdsOf(repo(origin), [openToo]),
        await assetDependenciesRepository.findDependentIdsOf(repo(origin), [open]),
        await assetDependenciesRepository.findRelatedIdsOf(repo(origin), [open]),
        await assetDependenciesRepository.findRelatedIdsOf(repo(origin), [openToo]),
      ]);

      expect(walks.cleared).toEqual([
        [{ providerAssetId: red }],
        [{ dependentAssetId: red }],
        [{ assetId: open, relatedId: red }],
        [{ assetId: openToo, relatedId: red }],
      ]);
      same(walks);
    });

    it('should count a hidden asset among those a scope maps, a group holds and a tag carries', async () => {
      const counts = await asBoth(async (origin) => {
        const scoped = services.withOrigin(origin);
        return [
          (await scoped.organizations.getOrganization(organizationId))!.mappedAssetCount,
          (await scoped.organizations.getOrganizations()).find((scope) => scope.id === organizationId)!.mappedAssetCount,
          (await scoped.supportingAssets.listAssetGroups())[0].assetCount,
          ...(await scoped.supportingAssets.listManagedTags()).map((tag) => tag.assetCount),
        ];
      });

      expect(counts.cleared).toEqual([2, 2, 1, 1, 1]);
      same(counts);
    });

    it('should leave a closed scope mapping only hidden assets with an estate to price, and one mapping nothing without', async () => {
      const hiddenOnly = uuidv7();
      const mappingNothing = uuidv7();
      const scoped = services.withOrigin(admin).organizations;
      await scoped.createOrganizations([{ id: hiddenOnly, name: 'Hidden estate' }, { id: mappingNothing, name: 'No estate' }]);
      await scoped.updateOrganization(hiddenOnly, { estateMode: 'closed', mapping: { added: [red], removed: [] } });
      await scoped.updateOrganization(mappingNothing, { estateMode: 'closed', mapping: { added: [], removed: [] } });
      const { cleared, uncleared } = await asBoth(async (origin) => {
        const read = services.withOrigin(origin).organizations;
        const listed = await read.getOrganizations();
        return Promise.all([hiddenOnly, mappingNothing].map(async (id) => [
          (await read.getOrganization(id))!.noMappedAsset,
          listed.find((scope) => scope.id === id)!.noMappedAsset,
        ]));
      });

      expect(cleared).toEqual([[false, false], [true, true]]);
      expect(uncleared).toEqual([[false, false], [true, true]]);
    });
  });
});
