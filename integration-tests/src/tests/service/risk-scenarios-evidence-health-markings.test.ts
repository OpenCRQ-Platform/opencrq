import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import { riskScenariosRepository } from '@app/module';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const TLP_RED = 'marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed';

/**
 * The evidence health of a scenario names each reached asset with its markings (CTEM marking
 * parity, G5): XTM One's CTEM loop records these names where other people read them, so it must
 * know which ones are marked. A reader without the clearance never gets the marked asset at all.
 */
describe('Evidence health carries the markings of the assets it names', () => {
  let adminOrigin: EventOrigin;
  let memberOrigin: EventOrigin;
  let scenarioId: string;
  let redId: string;
  let openId: string;
  let adminUserId: string;
  let connectorId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    memberOrigin = (await createTenantUser(services, db, adminOrigin)).origin;

    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    const connectorOrigin: EventOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    const input = (sourceAssetId: string, name: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
      sourceAssetId,
      categoryId: 'host',
      connectorId,
      source: 'openaev',
      name,
      ...(markingRefs ? { markingRefs } : {}),
      properties: { family: 'machine', hostname: `${name}.corp.example`, osVersion: '22.04' },
    });
    const idMap = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([
      input('oaev-red', 'srv-red', [TLP_RED]),
      input('oaev-open', 'srv-open'),
    ]);
    redId = idMap.get('oaev-red')!;
    openId = idMap.get('oaev-open')!;

    const organizationId = uuidv7();
    await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: organizationId, name: 'Test Organization' }]);
    const primaryAssetId = uuidv7();
    await services.withOrigin(adminOrigin).primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Card Transaction Data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    await services.withOrigin(adminOrigin).assetDependencies.createSupportToPrimaryLinks([
      { id: uuidv7(), supportingAssetId: redId, primaryAssetId, roles: ['stores'] },
      { id: uuidv7(), supportingAssetId: openId, primaryAssetId, roles: ['stores'] },
    ]);
    const attackOutcomeId = (await services.withOrigin(adminOrigin).attackOutcomes.getAttackOutcomes())[0].id;
    scenarioId = uuidv7();
    await services.withOrigin(adminOrigin).riskScenarios.createRiskScenario({
      id: scenarioId, organizationId, name: 'Evidence Scenario', description: null, attackOutcomeId, primaryAssetIds: [primaryAssetId],
    });
  });

  it('should name each asset with its markings, and the scenario with its own', async () => {
    const health = await services.withOrigin(adminOrigin).riskScenarios.getEvidenceHealth(scenarioId, 30, 100);

    const markingsOf = new Map(health!.assets.map((asset) => [asset.supportingAssetId, asset.markingRefs]));
    expect(markingsOf.get(redId)).toEqual([TLP_RED]);
    expect(markingsOf.get(openId)).toEqual([]);
    expect(health!.markingRefs).toEqual([]);
  });

  it('should leave the marked asset out for a reader without the clearance', async () => {
    const health = await services.withOrigin(memberOrigin).riskScenarios.getEvidenceHealth(scenarioId, 30, 100);

    const ids = health!.assets.map((asset) => asset.supportingAssetId);
    expect(ids).toContain(openId);
    expect(ids).not.toContain(redId);
  });

  it('should read no source or version of the marked asset for a reader without the clearance, even by its id', async () => {
    const inputs = await riskScenariosRepository.findEvidenceHealthInputs(repositoryContextOf(db, memberOrigin), [redId, openId]);

    expect(inputs.sources.map((source) => source.supportingAssetId)).toEqual([openId]);
    expect(inputs.versions.map((version) => version.supportingAssetId)).toEqual([openId]);
  });

  describe('the newest verdict a tool logged, never the line a person\'s entry logs', () => {
    const lastVerdictAt = async (assetId: string) => (await riskScenariosRepository.findEvidenceHealthInputs(repositoryContextOf(db, adminOrigin), [assetId]))
      .verdicts.find((row) => row.supportingAssetId === assetId)?.lastVerdictAt ?? null;
    const enter = (assetId: string, cve: string) => services.withOrigin(adminOrigin).supportingAssets.createEvidence({
      id: uuidv7(), supportingAssetId: assetId, cve: { publishedId: cve }, userId: adminUserId,
    });
    const report = (assetId: string, cve: string, observedAt: Date) => fileObservations(services.withOrigin(adminOrigin), connectorId, [
      cveMessage({ id: `${assetId}:${cve}`, assetId, observedAt, cve }),
    ]);
    const reportedAt = new Date(Date.now() - 60_000);

    it('should read an asset whose only verdict comes from a person\'s entry as it read before the entry', async () => {
      expect(await lastVerdictAt(openId)).toBeNull();

      await enter(openId, 'CVE-2024-38063');

      expect(await lastVerdictAt(openId)).toBeNull();
    });

    it('should read a tested asset the same with a person\'s entry made before the tool\'s report or after it', async () => {
      await enter(openId, 'CVE-2024-38063');
      await report(openId, 'CVE-2024-38063', reportedAt);
      await report(redId, 'CVE-2024-38063', reportedAt);
      expect(await lastVerdictAt(redId)).toEqual(reportedAt);
      expect(await lastVerdictAt(openId)).toEqual(reportedAt);

      await enter(openId, 'CVE-2024-21413');

      expect(await lastVerdictAt(openId)).toEqual(reportedAt);
    });

    it('should read the same once the author of an entry is removed', async () => {
      await enter(openId, 'CVE-2024-38063');
      await enter(openId, 'CVE-2024-21413');
      await report(openId, 'CVE-2024-38063', reportedAt);
      expect(await lastVerdictAt(openId)).toEqual(reportedAt);

      await db.execute(sql`update asset_evidence set user_id = null where supporting_asset_id = ${openId}`);

      expect(await lastVerdictAt(openId)).toEqual(reportedAt);
    });
  });
});
