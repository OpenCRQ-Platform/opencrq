import type { ConnectorAssetInput, EventOrigin } from '@app/module';
import { cve } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-0001';

/**
 * The assets a scenario reaches are listed and counted for a reader only when the reader may see
 * them, in the derived supporting assets and in the CVE exploitation view alike, as the evidence
 * health already does. An asset reached only through a hidden one is out of the reader's walk too.
 */
describe('The reach of a scenario follows the markings of its assets', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let uncleared: EventOrigin;
  let amber: EventOrigin;
  let red: EventOrigin;
  let scenarioId: string;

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
    const scoped = services.withOrigin(adminOrigin);
    uncleared = (await createTenantUser(services, db, adminOrigin)).origin;
    amber = await clearedFor('TLP:AMBER');
    red = await clearedFor('TLP:RED');

    const stixIdOf = async (definition: string) =>
      (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!.stixId;
    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    const connectorOrigin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
    const input = (sourceAssetId: string, name: string, markingRefs?: Array<string>): ConnectorAssetInput => ({
      sourceAssetId,
      categoryId: 'host',
      connectorId,
      source: 'openaev',
      name,
      ...(markingRefs ? { markingRefs } : {}),
      properties: { family: 'machine', hostname: `${name}.corp.example` },
    });
    const ids = await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertAssets([
      input('oaev-open', 'srv-open'),
      input('oaev-green', 'srv-green', [await stixIdOf('TLP:GREEN')]),
      input('oaev-red', 'srv-red', [await stixIdOf('TLP:RED')]),
      input('oaev-behind', 'srv-behind-red'),
      input('oaev-provider', 'srv-hidden-provider', [await stixIdOf('TLP:RED')]),
    ]);

    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Test Organization' }]);
    const primaryAssetId = uuidv7();
    await scoped.primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: 'Card Transaction Data', description: null, ownerId: null, businessValueCategoryIds: [],
    });
    await scoped.assetDependencies.createSupportToPrimaryLinks(['oaev-open', 'oaev-green', 'oaev-red'].map((sourceId) => (
      { id: uuidv7(), supportingAssetId: ids.get(sourceId)!, primaryAssetId, roles: ['stores'] }
    )));
    await scoped.assetDependencies.createSupportToSupportLinks([
      { id: uuidv7(), providerAssetId: ids.get('oaev-behind')!, dependentAssetId: ids.get('oaev-red')! },
      { id: uuidv7(), providerAssetId: ids.get('oaev-provider')!, dependentAssetId: ids.get('oaev-open')! },
    ]);
    await db.insert(cve).values({ id: uuidv7(), tenantId, cveId: CVE_ID });

    const attackOutcomeId = (await scoped.attackOutcomes.getAttackOutcomes())[0].id;
    scenarioId = uuidv7();
    await scoped.riskScenarios.createRiskScenario({
      id: scenarioId, organizationId, name: 'Reach Scenario', description: null, attackOutcomeId, primaryAssetIds: [primaryAssetId],
    });
  });

  const read = async (origin: EventOrigin) => {
    const scoped = services.withOrigin(origin).riskScenarios;
    const derived = (await scoped.getDerivedSupportingAssets(scenarioId))!;
    const page = (await scoped.listDerivedSupportingAssets(scenarioId, { page: 1, limit: 50, sortBy: undefined, sortDesc: false }))!;
    const exploitation = await scoped.getCveExploitation(scenarioId, CVE_ID, 50);
    if (!('answer' in exploitation)) {
      throw new Error(`expected an answer, got ${exploitation.missing}`);
    }
    const names = (rows: Array<{ supportingAssetName: string | null }>) => rows.map((row) => row.supportingAssetName).toSorted();
    return {
      derived: names(derived.assets),
      page: names(page.items),
      pageTotals: [page.total, page.directCount, page.transitiveCount],
      exploitation: names(exploitation.answer.assets),
      exploitationTotal: exploitation.answer.total,
      exploitationByExposure: exploitation.answer.byExposure.reduce((sum, row) => sum + row.assetCount, 0),
      everything: JSON.stringify([derived, page, exploitation]),
    };
  };

  const expectReach = (reach: Awaited<ReturnType<typeof read>>, names: Array<string>, direct: number) => {
    expect(reach.derived).toEqual(names);
    expect(reach.page).toEqual(names);
    expect(reach.exploitation).toEqual(names);
    expect(reach.pageTotals).toEqual([names.length, direct, names.length - direct]);
    expect(reach.exploitationTotal).toBe(names.length);
    expect(reach.exploitationByExposure).toBe(names.length);
  };

  it('should list and count every asset for a reader cleared for all of them', async () => {
    expectReach(await read(red), ['srv-behind-red', 'srv-green', 'srv-hidden-provider', 'srv-open', 'srv-red'], 3);
  });

  it('should leave the TLP:RED asset, and what is reached only through it, out for a member cleared for TLP:AMBER', async () => {
    const reach = await read(amber);

    expectReach(reach, ['srv-green', 'srv-open'], 2);
    expect(reach.everything).not.toContain('srv-red');
    expect(reach.everything).not.toContain('srv-behind-red');
    expect(reach.everything).not.toContain('srv-hidden-provider');
  });

  it('should leave every marked asset out for a member with no clearance', async () => {
    const reach = await read(uncleared);

    expectReach(reach, ['srv-open'], 1);
    expect(reach.everything).not.toMatch(/srv-(green|red|behind-red|hidden-provider)/);
  });
});
