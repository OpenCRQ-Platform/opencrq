import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceSources, attackOutcomes, supportingAssetSources, TECHNIQUE_T1003, threatAnalyses, threatOutcomeScores } from '@app/module';
import { STRONG_OUTCOME_MATCH_SCORE } from '@app/module/client';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinition } from '../../helpers/finding-definitions';

const services = createTestServices(db);

/**
 * A counter counts every record, the ones a reader's markings hide included: a marking hides a
 * record, not a count, so a member cleared for nothing reads the same totals as the administrator.
 */
describe('Counters count the records hidden from their reader', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let uncleared: Awaited<ReturnType<typeof createTenantUser>>['origin'];
  let stixIdOf: (definition: string) => Promise<string>;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    stixIdOf = async (definition) =>
      (await services.withOrigin(adminOrigin).markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!.stixId;
    uncleared = (await createTenantUser(services, db, adminOrigin)).origin;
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

    it('should count every threat for a member with no clearance', async () => {
      expect(await strongMatches(uncleared)).toBe(3);
      expect(await strongMatches(adminOrigin)).toBe(3);
    });

    it('should count a mirrored threat for a reader whose OpenCTI markings do not hold its own', async () => {
      const outcomeId = (await db.select().from(attackOutcomes))[0].id;
      await insertStrongThreat(outcomeId, 'connector', [await stixIdOf('TLP:RED')]);

      expect(await strongMatches({ ...uncleared, markings: [await stixIdOf('TLP:AMBER')] })).toBe(4);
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

    it('should count every asset for a member with no clearance', async () => {
      expect(await countsOf(uncleared)).toEqual({ openaev: 3 });
      expect(await countsOf(adminOrigin)).toEqual({ openaev: 3 });
    });
  });

  describe('the records ingested by the connectors', () => {
    let connectorId: string;
    let assetIds: Map<string, string>;
    const recordsOf = async (origin: EventOrigin) => services.withOrigin(origin).connectors.countIngestedRecords(tenantId);
    const insertFinding = async (sourceAssetId: string, expectationType: 'prevention' | 'detection', markingRefs: Array<string> = []) => {
      const evidenceId = uuidv7();
      await db.insert(assetEvidence).values(await withDefinition({
        id: evidenceId, supportingAssetId: assetIds.get(sourceAssetId)!, tenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType, evaluatedAt: new Date(), markingRefs,
      }));
      await db.insert(assetEvidenceSources).values({ source: 'openaev', id: uuidv7(), tenantId, assetEvidenceId: evidenceId, connectorId });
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

    it('should count every asset and finding for a member with no clearance', async () => {
      expect(await recordsOf(uncleared)).toBe(6);
      expect(await recordsOf(adminOrigin)).toBe(6);
    });

    it('should count a finding marked on its own, on an asset the reader sees', async () => {
      await insertFinding('open', 'detection', [await stixIdOf('TLP:RED')]);

      expect(await recordsOf(uncleared)).toBe(7);
    });
  });
});
