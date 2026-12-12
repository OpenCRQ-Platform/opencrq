import type { EventOrigin, MisconfigurationKind, SupportToPrimaryLinkRole } from '@app/module';
import {
  assetEvidence,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  BusinessValueCategory_PersonalData,
  controlCapabilities,
  deriveSeedId,
  thirdPartyAssets,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckRunInput } from '../../helpers/check-runs';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { recordCheckRuns } from '../../helpers/check-runs';

const services = createTestServices(db);

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);

const OPENAEV_TENANT = 'openaev-tenant';
const WEEKLY_SCENARIO = 'scenario-weekly';

/**
 * A control's Assets tab: every asset a finding counted against the control or its layers is on, and
 * the untested assets carrying a harvest scenario's data, each with the result its findings give, the
 * worst winning, how many of them are applicable and passed, and the scenarios whose data it carries.
 */
describe('the assets a control covers', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let tenantId: string;
  let connectorId: string;
  let organizationId: string;
  let ditId: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const createAsset = async (name: string, categoryId: 'host' | 'identity' = 'host'): Promise<string> => {
    const id = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId });
    return id;
  };

  const createHarvestScenario = async (name: string, carriers: Array<[string, Array<SupportToPrimaryLinkRole>]>, outcome = AttackOutcome_HarvestNowDecryptLater) => {
    const primaryAssetId = uuidv7();
    await scoped().primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name: `${name} data`, description: null, ownerId: null,
      businessValueCategoryIds: [deriveSeedId(tenantId, BusinessValueCategory_PersonalData)],
    });
    const id = uuidv7();
    await scoped().riskScenarios.createRiskScenario({
      id, organizationId, name, description: null, attackOutcomeId: deriveSeedId(tenantId, outcome), primaryAssetIds: [primaryAssetId],
    });
    await scoped().assetDependencies.createSupportToPrimaryLinks(carriers.map(([supportingAssetId, roles]) => ({ id: uuidv7(), supportingAssetId, primaryAssetId, roles })));
    return id;
  };

  const verdict = (
    supportingAssetId: string, value: CheckRunInput['verdict'], checkedAt: Date, openaevScenarioId: string | null, misconfigurationKinds?: Array<MisconfigurationKind>,
  ): CheckRunInput => ({
    supportingAssetId,
    openaevAssetId: `oaev-${supportingAssetId}`,
    checkName: 'tls-pqc',
    injectId: uuidv7(),
    simulationId: openaevScenarioId === null ? null : uuidv7(),
    openaevScenarioId,
    verdict: value,
    checkedAt,
    misconfigurationKinds,
  });

  const record = (verdicts: Array<CheckRunInput>) =>
    recordCheckRuns(services.withOrigin(connectorOrigin), { connectorId, verdicts });

  // A run already holds the checks it failed: the finding is the same one.
  const misconfiguration = async (supportingAssetId: string, kind: MisconfigurationKind) => {
    await db.insert(assetEvidence).values({
      id: uuidv7(), tenantId, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: kind === 'unrecognised_line' ? null : 443,
    }).onConflictDoNothing();
  };

  const assetsOf = async (origin: EventOrigin = adminOrigin, capabilityId = ditId, scope: string | null = null) => {
    const assets = await services.withOrigin(origin).crqIndicators.getControlAssets(capabilityId, scope);
    if (assets === null) {
      throw new Error('the control is not readable');
    }
    return assets;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped().integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    organizationId = uuidv7();
    await scoped().organizations.createOrganizations([{ id: organizationId, name: 'Acme Industries' }]);
    const [dit] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
    ditId = dit.id;
    await services.withOrigin(connectorOrigin).controlPoints.recordControlPoints({
      connectorId,
      openaevTenantId: OPENAEV_TENANT,
      controlPoints: [{
        openaevScenarioId: WEEKLY_SCENARIO,
        name: 'Weekly post-quantum check',
        tags: [],
        injectorTypes: ['openaev_tls_pqc'],
        recurrence: null,
        recurrenceStart: null,
        recurrenceEnd: null,
        lastSimulationId: null,
        lastRunAt: null,
      }],
      goneScenarioIds: [],
    });
  });

  describe('on a tenant whose layer a control point and a one-off test measure', () => {
    let portal: string;
    let gateway: string;
    let archive: string;
    let untestedCarrier: string;
    let scenarioId: string;

    beforeEach(async () => {
      portal = await createAsset('portal');
      gateway = await createAsset('gateway');
      archive = await createAsset('archive');
      untestedCarrier = await createAsset('vault');
      await createAsset('unrelated');
      scenarioId = await createHarvestScenario('Customer records harvest', [[portal, ['transmits']], [untestedCarrier, ['stores']]]);
      await createHarvestScenario('Payroll ransomware', [[archive, ['stores']]], AttackOutcome_Ransomware);
      await record([
        verdict(portal, 'passed', daysAgo(20), WEEKLY_SCENARIO),
        verdict(portal, 'failed', daysAgo(2), WEEKLY_SCENARIO, ['no_hybrid_key_exchange', 'legacy_protocol']),
        verdict(gateway, 'passed', daysAgo(3), null),
        verdict(archive, 'passed', daysAgo(40), WEEKLY_SCENARIO),
      ]);
      await misconfiguration(portal, 'no_hybrid_key_exchange');
      await misconfiguration(portal, 'legacy_protocol');
      await misconfiguration(portal, 'unrecognised_line');
    });

    const resultsOf = (assets: Awaited<ReturnType<typeof assetsOf>>['assets']) =>
      assets.map((asset) => [asset.name, asset.findings?.result, asset.findings?.applicableFindingCount, asset.findings?.passedFindingCount]);

    it('lists the assets of the counted findings and the untested carriers, failing first, each with the result its findings give', async () => {
      const { measured, assets } = await assetsOf();
      expect(measured).toBe(true);
      expect(resultsOf(assets)).toEqual([
        ['portal', 'failed', 2, 0],
        ['vault', 'untested', 0, 0],
        ['archive', 'passed', 0, 1],
        ['gateway', 'passed', 0, 1],
      ]);
      const [failing, untested] = assets;
      expect(failing.findings?.sources).toEqual(['openaev']);
      expect(Math.abs((failing.findings?.lastSeenAt?.getTime() ?? 0) - daysAgo(2).getTime())).toBeLessThan(60_000);
      expect(failing.scenarios).toEqual([{ id: scenarioId, name: 'Customer records harvest', organizationId }]);
      expect(untested.supportingAssetId).toBe(untestedCarrier);
      expect(untested.findings).toEqual({ result: 'untested', lastSeenAt: null, applicableFindingCount: 0, passedFindingCount: 0, sources: [] });
    });

    it('counts as many findings as the asset\'s findings list shows filtered on the control and its layers', async () => {
      const { assets } = await assetsOf();
      for (const asset of assets) {
        const listed = await scoped().findingScore.listAssetFindings({
          supportingAssetId: asset.supportingAssetId,
          page: 1,
          limit: 50,
          state: null,
          mitreTechniqueExternalId: null,
          expectationType: null,
          evidenceIds: await scoped().controlValidation.getAssetControlFindingIds({ supportingAssetId: asset.supportingAssetId, capabilityExternalIds: ['DIT', 'DIT-PQC'] }),
          search: null,
          sortBy: 'score',
          sortDesc: true,
        });
        expect([asset.name, listed.stateCounts.applicable, listed.stateCounts.passed])
          .toEqual([asset.name, asset.findings?.applicableFindingCount, asset.findings?.passedFindingCount]);
      }
    });

    it('expires a result whose findings are older than the test result validity, listing none of them', async () => {
      await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
      const { measuredValidityDays, assets } = await assetsOf();
      expect(measuredValidityDays).toBe(30);
      const expired = assets.find((asset) => asset.supportingAssetId === archive)?.findings;
      expect(expired).toMatchObject({ result: 'expired', applicableFindingCount: 0, passedFindingCount: 0 });
      expect(Math.abs((expired?.lastSeenAt?.getTime() ?? 0) - daysAgo(40).getTime())).toBeLessThan(60_000);
    });

    it('counts no finding on an asset of a family the control does not protect, which the engine never applies it to', async () => {
      const directory = await createAsset('directory', 'identity');
      await record([verdict(directory, 'failed', daysAgo(1), null, ['legacy_protocol'])]);

      const { assets } = await assetsOf();
      // Tested and internet-facing, it stays listed for the link to the data it misses, which the scenarios count.
      expect(assets.find((asset) => asset.supportingAssetId === directory)).toMatchObject({
        findings: { result: 'untested', applicableFindingCount: 0, passedFindingCount: 0 },
        toComplete: { action: 'link' },
      });
    });

    it('reads the findings whatever scenario produced them, a detached one included', async () => {
      const [layer] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
      const [point] = await scoped().controlPoints.getControlPointsOfCapability(layer.id);
      const before = resultsOf((await assetsOf()).assets);
      await scoped().controlPoints.detachControlPoint({ controlPointId: point.id, capabilityId: layer.id });
      expect(resultsOf((await assetsOf()).assets)).toEqual(before);
    });

    it('keeps, for a scope with a closed estate, only the assets it maps and its scenarios\' carriers', async () => {
      await scoped().organizations.updateOrganization(organizationId, { estateMode: 'closed', mapping: { added: [portal, untestedCarrier], removed: [] } });
      const { assets } = await assetsOf(adminOrigin, ditId, organizationId);
      expect(assets.map((asset) => asset.name)).toEqual(['portal', 'vault']);
      const other = uuidv7();
      await scoped().organizations.createOrganizations([{ id: other, name: 'Another scope' }]);
      expect((await assetsOf(adminOrigin, ditId, other)).assets.map((asset) => asset.name)).toEqual(['portal', 'archive', 'gateway']);
    });

    it('gives one asset the verdict of the layer a finding page names', async () => {
      await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
      const verdictOf = (supportingAssetId: string, capabilityExternalId = 'DIT-PQC') =>
        scoped().crqIndicators.getAssetControlVerdict({ supportingAssetId, capabilityExternalId });

      expect(await verdictOf(portal)).toBe('failed');
      expect(await verdictOf(gateway)).toBe('passed');
      expect(await verdictOf(archive)).toBe('expired');
      expect(await verdictOf(untestedCarrier)).toBe('untested');
      expect(await verdictOf(portal, 'DIT')).toBeNull();
      expect(await services.withOrigin((await createTenantWithAdmin(services)).origin).crqIndicators
        .getAssetControlVerdict({ supportingAssetId: portal, capabilityExternalId: 'DIT-PQC' })).toBe('untested');
    });

    it('answers null for a scope that does not exist', async () => {
      expect(await scoped().crqIndicators.getControlAssets(ditId, uuidv7())).toBeNull();
    });

    it('shows another tenant none of these assets', async () => {
      const other = await createTenantWithAdmin(services);
      const { assets } = await assetsOf(other.origin);
      expect(assets).toEqual([]);
    });
  });

  describe('on a tenant whose harvest scenarios leave tested or linked assets out of their figure', () => {
    let primaryAssetId: string;
    let edge: string;
    let relay: string;
    let vault: string;
    let relayLink: string;

    const createPrimaryAsset = async (name: string): Promise<string> => {
      const id = uuidv7();
      await scoped().primaryAssets.createPrimaryAsset({
        id, organizationId, name, description: null, ownerId: null,
        businessValueCategoryIds: [deriveSeedId(tenantId, BusinessValueCategory_PersonalData)],
      });
      return id;
    };

    const link = async (supportingAssetId: string, target: string, roles: Array<SupportToPrimaryLinkRole>): Promise<string> => {
      const id = uuidv7();
      await scoped().assetDependencies.createSupportToPrimaryLinks([{ id, supportingAssetId, primaryAssetId: target, roles }]);
      return id;
    };

    const toCompleteByName = async () => Object.fromEntries((await assetsOf()).assets.map((asset) => [asset.name, asset.toComplete]));

    beforeEach(async () => {
      primaryAssetId = await createPrimaryAsset('Customer records');
      await scoped().riskScenarios.createRiskScenario({
        id: uuidv7(), organizationId, name: 'Customer records harvest', description: null,
        attackOutcomeId: deriveSeedId(tenantId, AttackOutcome_HarvestNowDecryptLater), primaryAssetIds: [primaryAssetId],
      });
      const payroll = await createPrimaryAsset('Payroll');
      await scoped().riskScenarios.createRiskScenario({
        id: uuidv7(), organizationId, name: 'Payroll ransomware', description: null,
        attackOutcomeId: deriveSeedId(tenantId, AttackOutcome_Ransomware), primaryAssetIds: [payroll],
      });
      edge = await createAsset('edge');
      relay = await createAsset('relay');
      vault = uuidv7();
      await scoped().supportingAssets.createSupportingAsset({ id: vault, name: 'vault', description: null, ownerId: null, exposure: 'unknown', categoryId: 'host' });
      const internal = uuidv7();
      await scoped().supportingAssets.createSupportingAsset({ id: internal, name: 'internal', description: null, ownerId: null, exposure: 'internal', categoryId: 'host' });
      const ransomwareOnly = await createAsset('archive');
      relayLink = await link(relay, primaryAssetId, ['unknown']);
      await link(vault, primaryAssetId, ['stores']);
      await link(ransomwareOnly, payroll, ['unknown']);
      await record([
        verdict(edge, 'passed', daysAgo(3), null),
        verdict(internal, 'failed', daysAgo(3), null),
        verdict(ransomwareOnly, 'passed', daysAgo(3), null),
      ]);
    });

    it('says what each asset misses: a link for a tested internet-facing one, a role for a link with none, an exposure for a carrier', async () => {
      expect(await toCompleteByName()).toEqual({
        edge: { action: 'link' },
        relay: { action: 'role', links: [{ id: relayLink, primaryAssetName: 'Customer records' }] },
        vault: { action: 'exposure' },
        internal: null,
        archive: null,
      });
    });

    it('leaves out a third party\'s endpoint of unknown exposure, which is not the tenant\'s to set', async () => {
      const thirdPartyId = uuidv7();
      await scoped().thirdParties.createThirdParty({
        id: thirdPartyId, name: 'Hosting provider', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null,
      });
      // The service takes OpenAEV assets only, and this one comes from no connector.
      await db.insert(thirdPartyAssets).values({ tenantId, thirdPartyId, supportingAssetId: vault });
      expect((await toCompleteByName()).vault).toBeNull();
    });

    it('drops an asset once its link, role or exposure is set', async () => {
      await link(edge, primaryAssetId, ['transmits']);
      await scoped().assetDependencies.updateSupportToPrimaryLinks([{ id: relayLink, roles: ['transmits'] }]);
      await scoped().supportingAssets.updateSupportingAsset(vault, { exposure: 'internal' });
      expect(Object.values(await toCompleteByName())).toEqual([null, null, null, null, null]);
    });
  });

  it('reads a control no injector reads as not measured', async () => {
    const [edr] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'EDR'));
    expect(await assetsOf(adminOrigin, edr.id)).toEqual({ measured: false, measuredValidityDays: null, assets: [] });
  });

  it('answers null for a control that does not exist', async () => {
    expect(await scoped().crqIndicators.getControlAssets(uuidv7(), null)).toBeNull();
  });
});
