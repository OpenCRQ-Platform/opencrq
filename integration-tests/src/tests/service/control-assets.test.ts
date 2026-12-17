import type { EventOrigin, MisconfigurationKind, SupportToPrimaryLinkRole } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  BusinessValueCategory_PersonalData,
  controlCapabilities,
  deriveSeedId,
  thirdPartyAssets,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckRunInput } from '../../helpers/check-runs';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { recordCheckRuns } from '../../helpers/check-runs';
import { withDefinition } from '../../helpers/finding-definitions';
import { fileObservations, weaknessMessage } from '../../helpers/finding-messages';
import { ruleInput } from '../../helpers/mapping-rules';

const services = createTestServices(db);

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);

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
    supportingAssetId: string, value: CheckRunInput['verdict'], checkedAt: Date, misconfigurationKinds?: Array<MisconfigurationKind>,
  ): CheckRunInput => ({
    supportingAssetId,
    openaevAssetId: `oaev-${supportingAssetId}`,
    checkName: 'tls-pqc',
    injectId: uuidv7(),
    simulationId: uuidv7(),
    verdict: value,
    checkedAt,
    misconfigurationKinds,
  });

  const record = (verdicts: Array<CheckRunInput>) =>
    recordCheckRuns(services.withOrigin(connectorOrigin), { connectorId, verdicts });

  // A run already holds the checks it failed: the finding is the same one.
  const misconfiguration = async (supportingAssetId: string, kind: MisconfigurationKind) => {
    await db.insert(assetEvidence).values(await withDefinition({
      id: uuidv7(), tenantId, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: kind === 'unrecognised_line' ? null : 443,
    })).onConflictDoNothing();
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
  });

  describe('on a tenant whose layer the post-quantum check measures', () => {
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
        verdict(portal, 'passed', daysAgo(20)),
        verdict(portal, 'failed', daysAgo(2), ['no_hybrid_key_exchange', 'legacy_protocol']),
        verdict(gateway, 'passed', daysAgo(3)),
        verdict(archive, 'passed', daysAgo(40)),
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

    it('reads no failure from a finding a person set aside, as the control\'s Findings tab lists it', async () => {
      const applicable = await db.select({ id: assetEvidence.id }).from(assetEvidence)
        .where(and(eq(assetEvidence.supportingAssetId, portal), eq(assetEvidence.currentState, 'applicable')));
      await db.insert(assetEvidenceHistory).values(applicable.map(({ id }) => ({
        id: uuidv7(), tenantId, assetEvidenceId: id, state: 'dismissed' as const, stateChangedAt: new Date(), origin: 'user' as const,
        dismissalType: 'risk_accepted' as const, dismissalReasonCode: 'wont_fix' as const, reason: 'Accepted',
      })));

      const { assets } = await assetsOf();
      expect(resultsOf(assets).find(([name]) => name === 'portal')).toEqual(['portal', 'untested', 0, 0]);
    });

    it('expires a result whose findings are older than the test result validity, listing none of them', async () => {
      await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
      const { measuredValidityDays, assets } = await assetsOf();
      expect(measuredValidityDays).toBe(30);
      const expired = assets.find((asset) => asset.supportingAssetId === archive)?.findings;
      expect(expired).toMatchObject({ result: 'expired', applicableFindingCount: 0, passedFindingCount: 0 });
      expect(Math.abs((expired?.lastSeenAt?.getTime() ?? 0) - daysAgo(40).getTime())).toBeLessThan(60_000);
    });

    it('lists an asset of a family the control does not protect as not counting, which the engine neither scores nor counts', async () => {
      const directory = await createAsset('directory', 'identity');
      await record([verdict(directory, 'failed', daysAgo(1), ['legacy_protocol'])]);

      const { assets, protectedCount, failedCount } = await assetsOf();
      expect(assets.find((asset) => asset.supportingAssetId === directory)).toMatchObject({ counts: false });
      expect(assets.filter((asset) => asset.counts).map((asset) => asset.name)).not.toContain('directory');
      expect([protectedCount, failedCount]).toEqual([5, 1]);
    });

    it('counts, protected, the estate assets of the families the control and its layers protect, and the failed and untested among them', async () => {
      expect(await assetsOf()).toMatchObject({ protectedCount: 5, failedCount: 1, untestedCount: 2 });
      const protectedAssets = await scoped().crqIndicators.getControlProtectedAssets(ditId, null);
      expect(protectedAssets?.map((asset) => [asset.name, asset.result])).toEqual([
        ['portal', 'failed'],
        ['unrelated', 'untested'],
        ['vault', 'untested'],
        ['archive', 'passed'],
        ['gateway', 'passed'],
      ]);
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
      // No check of its own measures the layer for the other tenant.
      expect(await services.withOrigin((await createTenantWithAdmin(services)).origin).crqIndicators
        .getAssetControlVerdict({ supportingAssetId: portal, capabilityExternalId: 'DIT-PQC' })).toBeNull();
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
        verdict(edge, 'passed', daysAgo(3)),
        verdict(internal, 'failed', daysAgo(3)),
        verdict(ransomwareOnly, 'passed', daysAgo(3)),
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

  describe('on a control no check measures, whose findings a mapping rule counts', () => {
    let edrId: string;
    let failing: string;
    let untested: string;
    let container: string;

    const weakness = (assetId: string, id: string) => ({ ...weaknessMessage({ id, assetId, observedAt: daysAgo(1), name: 'SMB signing not required' }) });

    beforeEach(async () => {
      [{ id: edrId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'EDR'));
      failing = await createAsset('failing host');
      untested = await createAsset('untested host');
      container = uuidv7();
      await scoped().supportingAssets.createSupportingAsset({ id: container, name: 'worker', description: null, ownerId: null, exposure: 'internal', categoryId: 'container_workload' });
      await scoped().controlPoints.createMappingRule(ruleInput('SMB is an EDR matter', edrId, { source: 'openaev', name: { match: 'exact', value: 'SMB signing not required' } }));
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness(failing, 'smb-failing'), weakness(container, 'smb-container')]);
    });

    it('lists the assets a counted finding is on, each with its result, and reads the control as not measured', async () => {
      const { measured, protectedCount, failedCount, untestedCount, assets } = await assetsOf(adminOrigin, edrId);
      expect(measured).toBe(false);
      expect([protectedCount, failedCount, untestedCount]).toEqual([2, 1, 1]);
      expect(assets.map((asset) => [asset.name, asset.counts, asset.findings?.result, asset.findings?.applicableFindingCount])).toEqual([
        ['failing host', true, 'failed', 1],
        ['worker', false, 'failed', 1],
      ]);
      expect(assets.every((asset) => asset.scenarios.length === 0 && asset.toComplete === null)).toBe(true);
    });

    it('reads every protected asset, the untested one included, only on demand', async () => {
      const protectedAssets = await scoped().crqIndicators.getControlProtectedAssets(edrId, null);
      expect(protectedAssets?.map((asset) => [asset.name, asset.result])).toEqual([['failing host', 'failed'], ['untested host', 'untested']]);
      expect(untested).toBeDefined();
    });

    it('lists nothing and protects none for a control no rule reaches, the estate still counting what it protects', async () => {
      const [dar] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DAR'));
      expect(await assetsOf(adminOrigin, dar.id)).toMatchObject({ measured: false, failedCount: 0, assets: [] });
    });
  });

  it('answers null for a control that does not exist', async () => {
    expect(await scoped().crqIndicators.getControlAssets(uuidv7(), null)).toBeNull();
  });
});
