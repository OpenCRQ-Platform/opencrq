import type { EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceHistory, mitreTechniquesData } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { insertSyncedVerdict } from '../../helpers/evidence-rows';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinitions } from '../../helpers/finding-definitions';

const services = createTestServices(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

const TECHNIQUE_ID_BY_EXTERNAL_ID = new Map(mitreTechniquesData.map((technique) => [technique.externalId, technique.id]));
const techniqueId = (externalId: string): string => TECHNIQUE_ID_BY_EXTERNAL_ID.get(externalId)!;

// ISPM implements IDP, which covers T1110 for prevention.
const ISPM = 'ISPM';

describe('Expectation finding reading', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;
  let assetId: string;

  const createAsset = async (name: string, origin: EventOrigin = adminOrigin): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(origin).supportingAssets.createSupportingAsset({
      id,
      name,
      description: null,
      ownerId: null,
      exposure: 'internet_facing',
      categoryId: 'web_application',
      criticality: 'unknown',
    });
    return id;
  };

  const insertResult = async (
    state: 'applicable' | 'dismissed',
    options: {
      supportingAssetId?: string,
      technique?: string,
      expectationType?: 'detection' | 'prevention',
      securityPlatformType?: string,
      scenarioId?: string,
      injectId?: string | null,
      at?: Date,
    } = {},
  ): Promise<string> => {
    const evidenceId = uuidv7();
    const at = options.at ?? daysAgo(2);
    await db.insert(assetEvidence).values(await withDefinitions([{
      id: evidenceId,
      supportingAssetId: options.supportingAssetId ?? assetId,
      tenantId,
      mitreTechniqueId: techniqueId(options.technique ?? 'T1110'),
      expectationType: options.expectationType ?? 'prevention',
      securityPlatformType: options.securityPlatformType ?? ISPM,
      sourceScenarioId: options.scenarioId ?? 'scenario-1',
      sourceScenarioName: 'Password spraying drill',
      sourceSimulationId: 'simulation-1',
      sourceInjectId: options.injectId === undefined ? 'inject-1' : options.injectId,
      evaluatedAt: at,
    }]));
    await insertSyncedVerdict(evidenceId, state, at);
    return evidenceId;
  };

  const read = (evidenceId: string, origin: EventOrigin = adminOrigin) =>
    services.withOrigin(origin).controlValidation.getExpectationFindingReading(evidenceId);

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    assetId = await createAsset('Card Authorization Engine');
  });

  it('should keep the finding\'s own result when a later run of its scenario named another inject', async () => {
    const prevention = await insertResult('applicable', { at: daysAgo(3) });
    await insertSyncedVerdict(prevention, 'applicable', daysAgo(1), { run: { scenarioName: 'Password spraying drill', runId: 'simulation-2', injectId: 'inject-2' } });

    const reading = await read(prevention);

    expect(reading?.expectations.map(({ evidenceId, current }) => ({ evidenceId, current }))).toEqual([{ evidenceId: prevention, current: true }]);
  });

  it('should list the expectations of the finding\'s inject on its asset and technique, each with the estate\'s tally of its type', async () => {
    const prevention = await insertResult('applicable');
    const detection = await insertResult('dismissed', { expectationType: 'detection', securityPlatformType: 'SIEM' });
    await insertResult('dismissed', { expectationType: 'detection', securityPlatformType: 'EDR', scenarioId: 'scenario-2', injectId: 'inject-2' });
    await insertResult('applicable', { technique: 'T1078' });
    const otherAsset = await createAsset('Payments portal');
    await insertResult('dismissed', { supportingAssetId: otherAsset });

    const reading = await read(prevention);

    expect(reading?.expectations.map(({ evidenceId, expectationType, securityPlatformType, current, result, estate }) => ({
      evidenceId, expectationType, securityPlatformType, current, verdict: result?.verdict, estate,
    }))).toEqual([
      { evidenceId: prevention, expectationType: 'prevention', securityPlatformType: ISPM, current: true, verdict: 'got_through', estate: { held: 1, total: 2 } },
      { evidenceId: detection, expectationType: 'detection', securityPlatformType: 'SIEM', current: false, verdict: 'held', estate: { held: 2, total: 2 } },
    ]);
  });

  it('should say when the scenarios observing the finding disagree, a pass beside a fail', async () => {
    const finding = await insertResult('applicable');
    await insertSyncedVerdict(finding, 'applicable', daysAgo(1), { scope: 'scenario-2' });
    const agreeing = await read(finding);
    await insertSyncedVerdict(finding, 'dismissed', daysAgo(1), { scope: 'scenario-3' });

    expect(agreeing?.resultsDisagree).toBe(false);
    expect((await read(finding))?.resultsDisagree).toBe(true);
  });

  it('should tally across the estate every result of the expectation, whatever its age and its platform, as the CVE controls tab does', async () => {
    await services.withOrigin(adminOrigin).crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
    const finding = await insertResult('applicable');
    await insertResult('dismissed', { supportingAssetId: await createAsset('Payments portal'), securityPlatformType: 'EDR' });
    await insertResult('dismissed', { supportingAssetId: await createAsset('Treasury portal'), at: daysAgo(60) });

    const own = (await read(finding))?.expectations.find((expectation) => expectation.current);
    expect(own?.estate).toEqual({ held: 2, total: 3 });
  });

  it('should count a result as held on its verdict, and leave out a finding a person set aside', async () => {
    const finding = await insertResult('applicable');
    const setAside = await insertResult('applicable', { supportingAssetId: await createAsset('Payments portal') });
    await db.insert(assetEvidenceHistory).values([{
      id: uuidv7(),
      tenantId,
      assetEvidenceId: setAside,
      state: 'dismissed',
      stateChangedAt: daysAgo(1),
      observedAt: null,
      dismissalType: 'risk_accepted',
      reason: 'Compensated by the payment gateway',
      changedByUserId: adminUserId,
      origin: 'user',
    }]);
    await insertResult('dismissed', { supportingAssetId: await createAsset('Treasury portal') });

    const own = (await read(finding))?.expectations.find((expectation) => expectation.current);
    expect(own?.estate).toEqual({ held: 1, total: 2 });
  });

  it('should say the result lowers the tested efficacy of the control its family implements, and not of one off the technique', async () => {
    const reading = await read(await insertResult('applicable'));

    expect(reading?.controls.map(({ externalId, effect }) => ({ externalId, effect }))).toEqual([
      { externalId: 'IDP', effect: 'lowers' },
      { externalId: 'IGA', effect: 'not_covered' },
    ]);
  });

  it('should read into no control a family the platform mapping does not know', async () => {
    const reading = await read(await insertResult('applicable', { securityPlatformType: 'Unknown sandbox' }));

    expect(reading?.controls).toEqual([]);
  });

  it('should group the results of a test naming no inject by their scenario', async () => {
    const prevention = await insertResult('applicable', { injectId: null });
    const detection = await insertResult('applicable', { injectId: null, expectationType: 'detection' });
    await insertResult('applicable', { expectationType: 'detection', securityPlatformType: 'SIEM' });

    expect((await read(prevention))?.expectations.map((expectation) => expectation.evidenceId)).toEqual([prevention, detection]);
  });

  it('should read nothing for a finding that does not exist', async () => {
    expect(await read(uuidv7())).toBeNull();
  });

  describe('tenant isolation', () => {
    it('should not read another tenant\'s finding', async () => {
      const finding = await insertResult('applicable');
      const tenantBId = await createTenant(services, adminUserId);
      const originB: EventOrigin = { type: 'client', userId: adminUserId, tenantId: tenantBId };

      expect(await read(finding, originB)).toBeNull();
    });
  });
});
