import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceSources, attackOutcomes, supportingAssetSources, TECHNIQUE_T1003, threatAnalyses, threatOutcomeScores } from '@app/module';
import { STRONG_OUTCOME_MATCH_SCORE } from '@app/module/client';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/**
 * A counter counts what its reader may see: a threat or an asset out of the reader's clearance is in
 * no total, so a figure never reveals that a marked row exists. Ranked clearance applies, so TLP:AMBER
 * counts a TLP:GREEN row and not a TLP:RED one.
 */
describe('Counters follow the markings of what they count', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let uncleared: Awaited<ReturnType<typeof createTenantUser>>['origin'];
  let amber: EventOrigin;
  let red: EventOrigin;
  let stixIdOf: (definition: string) => Promise<string>;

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
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    stixIdOf = async (definition) =>
      (await services.withOrigin(adminOrigin).markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!.stixId;
    uncleared = (await createTenantUser(services, db, adminOrigin)).origin;
    amber = await clearedFor('TLP:AMBER');
    red = await clearedFor('TLP:RED');
  });

  describe('the strong outcome matches of the threat catalog', () => {
    const insertStrongThreat = async (outcomeId: string, kind: 'stix-import' | 'connector', markingRefs: Array<string>) => {
      const id = uuidv7();
      await db.insert(threatAnalyses).values({
        id, tenantId, stixId: `intrusion-set--${id}`, entityType: 'intrusion-set', kind, name: `Threat ${id}`, markingRefs,
      });
      await db.insert(threatOutcomeScores).values({ analysisId: id, attackOutcomeId: outcomeId, tenantId, score: STRONG_OUTCOME_MATCH_SCORE, isTop: true });
    };

    const strongMatches = async (origin: EventOrigin) =>
      (await services.withOrigin(origin).threatAnalyses.getCatalogKpis()).strongOutcomeMatches;

    beforeEach(async () => {
      const outcomeId = uuidv7();
      await db.insert(attackOutcomes).values({ id: outcomeId, tenantId, name: 'Outcome', description: null, referenceDwellDays: 7 });
      await insertStrongThreat(outcomeId, 'stix-import', []);
      await insertStrongThreat(outcomeId, 'stix-import', [await stixIdOf('TLP:GREEN')]);
      await insertStrongThreat(outcomeId, 'stix-import', [await stixIdOf('TLP:RED')]);
    });

    it('should count every threat for a reader cleared for all of them', async () => {
      expect(await strongMatches(red)).toBe(3);
    });

    it('should leave a TLP:RED threat out for a member cleared for TLP:AMBER, which ranks above TLP:GREEN', async () => {
      expect(await strongMatches(amber)).toBe(2);
    });

    it('should count only unmarked threats for a member with no clearance', async () => {
      expect(await strongMatches(uncleared)).toBe(1);
    });

    it('should leave a mirrored threat out for a reader whose OpenCTI markings do not hold its own', async () => {
      const outcomeId = (await db.select().from(attackOutcomes))[0].id;
      await insertStrongThreat(outcomeId, 'connector', [await stixIdOf('TLP:RED')]);
      const asReader = (markings: Array<string>): EventOrigin => ({ ...uncleared, markings });

      expect(await strongMatches(asReader([await stixIdOf('TLP:AMBER')]))).toBe(1);
      expect(await strongMatches(asReader([await stixIdOf('TLP:RED')]))).toBe(2);
    });
  });

  describe('the asset count per source', () => {
    const countsOf = async (origin: EventOrigin) =>
      Object.fromEntries((await services.withOrigin(origin).supportingAssets.getAssetCountsBySource()).map((row) => [row.source, row.assetCount]));

    beforeEach(async () => {
      const scoped = services.withOrigin(adminOrigin);
      const serviceAccountId = uuidv7();
      await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
      await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
      const connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
      const input = (sourceAssetId: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
        sourceAssetId,
        categoryId: 'host',
        connectorId,
        source: 'openaev',
        name: `srv-${sourceAssetId}`,
        ...(markingRefs ? { markingRefs } : {}),
        properties: { family: 'machine', hostname: `${sourceAssetId}.corp.example` },
      });
      await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).supportingAssets.bulkUpsertAssets([
        input('open'),
        input('green', [await stixIdOf('TLP:GREEN')]),
        input('red', [await stixIdOf('TLP:RED')]),
      ]);
    });

    it('should count every asset for a reader cleared for all of them', async () => {
      expect(await countsOf(red)).toEqual({ openaev: 3 });
    });

    it('should leave a TLP:RED asset out for a member cleared for TLP:AMBER, which ranks above TLP:GREEN', async () => {
      expect(await countsOf(amber)).toEqual({ openaev: 2 });
    });

    it('should count only unmarked assets for a member with no clearance', async () => {
      expect(await countsOf(uncleared)).toEqual({ openaev: 1 });
    });
  });

  describe('the records ingested by the connectors', () => {
    let connectorId: string;
    let assetIds: Map<string, string>;
    const recordsOf = async (origin: EventOrigin) => services.withOrigin(origin).connectors.countIngestedRecords(tenantId);
    const insertFinding = async (sourceAssetId: string, expectationType: 'prevention' | 'detection', markingRefs: Array<string> = []) => {
      const evidenceId = uuidv7();
      await db.insert(assetEvidence).values({
        id: evidenceId, supportingAssetId: assetIds.get(sourceAssetId)!, tenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType, evaluatedAt: new Date(), markingRefs,
      });
      await db.insert(assetEvidenceSources).values({ id: uuidv7(), tenantId, assetEvidenceId: evidenceId, connectorId });
    };

    beforeEach(async () => {
      const scoped = services.withOrigin(adminOrigin);
      const serviceAccountId = uuidv7();
      await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
      await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
      connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
      const input = (sourceAssetId: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
        sourceAssetId,
        categoryId: 'host',
        connectorId,
        source: 'openaev',
        name: `srv-${sourceAssetId}`,
        ...(markingRefs ? { markingRefs } : {}),
        properties: { family: 'machine', hostname: `${sourceAssetId}.corp.example` },
      });
      assetIds = await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).supportingAssets.bulkUpsertAssets([
        input('open'),
        input('green', [await stixIdOf('TLP:GREEN')]),
        input('red', [await stixIdOf('TLP:RED')]),
      ]);
      // One finding per asset, each reported by one source.
      for (const sourceAssetId of ['open', 'green', 'red']) {
        await insertFinding(sourceAssetId, 'prevention');
      }
      expect(await db.select().from(supportingAssetSources).where(eq(supportingAssetSources.tenantId, tenantId))).toHaveLength(3);
    });

    it('should count every asset and finding for a reader cleared for all of them', async () => {
      expect(await recordsOf(red)).toBe(6);
    });

    it('should leave out those of a TLP:RED asset for a member cleared for TLP:AMBER, which ranks above TLP:GREEN', async () => {
      expect(await recordsOf(amber)).toBe(4);
    });

    it('should count only the unmarked asset and its finding for a member with no clearance', async () => {
      expect(await recordsOf(uncleared)).toBe(2);
    });

    it('should leave out a finding marked on its own, on an asset the reader sees', async () => {
      await insertFinding('open', 'detection', [await stixIdOf('TLP:RED')]);

      expect(await recordsOf(uncleared)).toBe(2);
      expect(await recordsOf(red)).toBe(7);
    });
  });
});
