import type { EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceSources, mitreTechniquesData } from '@app/module';
import { eq } from 'drizzle-orm';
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

// ISPM implements IDP, which covers T1110 for prevention, and IGA, which does not.
const ISPM = 'ISPM';

describe('Unique technique finding reading', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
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
    supportingAssetId: string,
    state: 'applicable' | 'dismissed' | null,
    options: {
      technique?: string,
      expectationType?: 'detection' | 'prevention',
      securityPlatformType?: string,
      injectId?: string,
      at?: Date,
    } = {},
  ): Promise<string> => {
    const evidenceId = uuidv7();
    const at = options.at ?? daysAgo(2);
    await db.insert(assetEvidence).values(await withDefinitions([{
      id: evidenceId,
      supportingAssetId,
      tenantId,
      mitreTechniqueId: techniqueId(options.technique ?? 'T1110'),
      expectationType: options.expectationType ?? 'prevention',
      securityPlatformType: options.securityPlatformType ?? ISPM,
      sourceScenarioId: 'scenario-1',
      sourceScenarioName: 'Password spraying drill',
      sourceSimulationId: 'simulation-1',
      sourceInjectId: options.injectId ?? `inject-${supportingAssetId}`,
      evaluatedAt: at,
    }]));
    if (state !== null) {
      await insertSyncedVerdict(evidenceId, state, at);
    }
    return evidenceId;
  };

  const read = (expectationType: 'prevention' | 'detection' = 'prevention', origin: EventOrigin = adminOrigin) =>
    services.withOrigin(origin).controlValidation.getUniqueTechniqueFindingReading({ externalId: 'T1110', expectationType });

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
  });

  it('should read prevention and detection across the estate, every platform and age counted, with the assets still missing each', async () => {
    const [portal, api, treasury] = [await createAsset('Payments portal'), await createAsset('Mobile banking API'), await createAsset('Treasury portal')];
    await insertResult(portal, 'applicable');
    await insertResult(api, 'applicable', { securityPlatformType: 'EDR', at: daysAgo(90) });
    await insertResult(treasury, 'dismissed');
    await insertResult(portal, 'dismissed', { expectationType: 'detection', securityPlatformType: 'SIEM', at: daysAgo(1) });
    await insertResult(api, 'applicable', { technique: 'T1078' });

    const reading = await read('detection');

    expect(reading?.expectations).toEqual([
      {
        expectationType: 'prevention',
        current: false,
        estate: { held: 1, total: 3 },
        missingAssetCount: 2,
        securityPlatformTypes: ['EDR', ISPM],
        lastTestAt: expect.any(Date),
      },
      {
        expectationType: 'detection',
        current: true,
        estate: { held: 1, total: 1 },
        missingAssetCount: 0,
        securityPlatformTypes: ['SIEM'],
        lastTestAt: expect.any(Date),
      },
    ]);
  });

  it('should read a never tested expectation as such', async () => {
    await insertResult(await createAsset('Payments portal'), 'applicable');

    const detection = (await read())?.expectations.find((expectation) => expectation.expectationType === 'detection');
    expect(detection).toMatchObject({ estate: null, missingAssetCount: 0, securityPlatformTypes: [], lastTestAt: null });
  });

  it('should say the missing findings lower the control their platform implements on the technique, and not one off it', async () => {
    await insertResult(await createAsset('Payments portal'), 'applicable');

    const reading = await read();

    expect(reading?.controls.map(({ externalId, effect, securityPlatformTypes }) => ({ externalId, effect, securityPlatformTypes }))).toEqual([
      { externalId: 'IDP', effect: 'lowers', securityPlatformTypes: [ISPM] },
      { externalId: 'IGA', effect: 'not_covered', securityPlatformTypes: [ISPM] },
    ]);
  });

  it('should say a failure older than the validity window has expired rather than lowering the control', async () => {
    await services.withOrigin(adminOrigin).crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
    await insertResult(await createAsset('Payments portal'), 'applicable', { at: daysAgo(60) });

    const idp = (await read())?.controls.find((control) => control.externalId === 'IDP');
    expect(idp?.effect).toBe('expired');
  });

  it('should count a finding whose only observation is retired neither in the estate nor as one that got through', async () => {
    const retired = await insertResult(await createAsset('Payments portal'), 'applicable');
    await insertResult(await createAsset('Treasury portal'), 'dismissed');
    await db.update(assetEvidenceSources).set({ status: 'retired' }).where(eq(assetEvidenceSources.assetEvidenceId, retired));

    const reading = await read();

    expect(reading?.expectations.find((expectation) => expectation.expectationType === 'prevention')?.estate).toEqual({ held: 1, total: 1 });
    expect(reading?.controls).toEqual([]);
  });

  it('should say a failure whose observation was last seen before the validity window has expired', async () => {
    await services.withOrigin(adminOrigin).crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
    const unseen = await insertResult(await createAsset('Payments portal'), 'applicable');
    await db.update(assetEvidenceSources).set({ lastSeenAt: daysAgo(60) }).where(eq(assetEvidenceSources.assetEvidenceId, unseen));

    const idp = (await read())?.controls.find((control) => control.externalId === 'IDP');
    expect(idp?.effect).toBe('expired');
  });

  it('should read nothing for a technique the catalogue does not know', async () => {
    expect(await services.withOrigin(adminOrigin).controlValidation.getUniqueTechniqueFindingReading({ externalId: 'T9999', expectationType: 'prevention' })).toBeNull();
  });

  describe('test expectation results', () => {
    it('should give each finding its own result and the worst its test left for the other expectation', async () => {
      const portal = await createAsset('Payments portal');
      const prevention = await insertResult(portal, 'applicable', { injectId: 'inject-1' });
      await insertResult(portal, 'dismissed', { injectId: 'inject-1', expectationType: 'detection', securityPlatformType: 'SIEM' });
      await insertResult(portal, 'applicable', { injectId: 'inject-1', expectationType: 'detection', securityPlatformType: 'EDR' });
      await insertResult(portal, 'dismissed', { injectId: 'inject-2', expectationType: 'detection' });
      const silent = await insertResult(await createAsset('Treasury portal'), 'applicable', { injectId: 'inject-3' });

      const results = await services.withOrigin(adminOrigin).controlValidation.getTestExpectationResults([prevention, silent]);

      expect(results.toSorted((a, b) => a.evidenceId.localeCompare(b.evidenceId))).toEqual([
        { evidenceId: prevention, prevention: 'got_through', detection: 'got_through' },
        { evidenceId: silent, prevention: 'got_through', detection: null },
      ].toSorted((a, b) => a.evidenceId.localeCompare(b.evidenceId)));
    });
  });

  describe('events', () => {
    it('should list the state changes of the expectation\'s findings newest first, each with the one it followed', async () => {
      const portal = await createAsset('Payments portal');
      const finding = await insertResult(portal, 'applicable', { at: daysAgo(10) });
      await insertSyncedVerdict(finding, 'dismissed', daysAgo(5));
      await insertResult(portal, 'applicable', { expectationType: 'detection', at: daysAgo(3) });
      await insertResult(portal, 'applicable', { technique: 'T1078', at: daysAgo(2) });

      const page = await services.withOrigin(adminOrigin).findingScore.listUniqueTechniqueEvents({
        externalId: 'T1110',
        expectationType: 'prevention',
        mappedToOrganizationId: null,
        page: 1,
        limit: 100,
      });

      expect(page.total).toBe(2);
      expect(page.items.map(({ evidenceId, state, securityPlatformType, previous }) => ({ evidenceId, state, securityPlatformType, previous: previous?.state ?? null }))).toEqual([
        { evidenceId: finding, state: 'dismissed', securityPlatformType: ISPM, previous: 'applicable' },
        { evidenceId: finding, state: 'applicable', securityPlatformType: ISPM, previous: null },
      ]);
    });
  });

  describe('tenant isolation', () => {
    it('should read neither another tenant\'s results nor its findings\' events', async () => {
      const finding = await insertResult(await createAsset('Payments portal'), 'applicable');
      const tenantBId = await createTenant(services, adminUserId);
      const originB: EventOrigin = { type: 'client', userId: adminUserId, tenantId: tenantBId };

      const reading = await read('prevention', originB);
      expect(reading?.expectations.map(({ estate, missingAssetCount }) => ({ estate, missingAssetCount }))).toEqual([
        { estate: null, missingAssetCount: 0 },
        { estate: null, missingAssetCount: 0 },
      ]);
      expect(reading?.controls).toEqual([]);
      expect(await services.withOrigin(originB).controlValidation.getTestExpectationResults([finding])).toEqual([]);
      const events = await services.withOrigin(originB).findingScore.listUniqueTechniqueEvents({
        externalId: 'T1110',
        expectationType: 'prevention',
        mappedToOrganizationId: null,
        page: 1,
        limit: 100,
      });
      expect(events.total).toBe(0);
    });
  });
});
