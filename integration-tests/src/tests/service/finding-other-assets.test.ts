import type { EventOrigin, MisconfigurationCheck, MisconfigurationKind } from '@app/module';
import { assetEvidence, assetEvidenceHistory, mitreTechniquesData, supportingAssets } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { insertSyncedVerdict } from '../../helpers/evidence-rows';
import { createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

const TLP_RED = 'marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed';

const TECHNIQUE_ID_BY_EXTERNAL_ID = new Map(mitreTechniquesData.map((technique) => [technique.externalId, technique.id]));

describe('The other assets of a finding\'s definition', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;

  const createAsset = async (name: string, origin: EventOrigin = adminOrigin): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(origin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'web_application', criticality: 'unknown',
    });
    return id;
  };

  /** A person setting the finding aside under `dismissalType`, after the test that found it. */
  const setAside = async (evidenceId: string, dismissalType: 'risk_accepted' | 'false_positive'): Promise<void> => {
    await db.insert(assetEvidenceHistory).values([{
      id: uuidv7(),
      tenantId,
      assetEvidenceId: evidenceId,
      state: 'dismissed',
      stateChangedAt: daysAgo(1),
      observedAt: null,
      dismissalType,
      reason: 'Reviewed',
      changedByUserId: adminUserId,
      origin: 'user',
    }]);
  };

  const misconfiguration = async (
    supportingAssetId: string,
    state: 'applicable' | 'dismissed',
    options: { check?: MisconfigurationCheck, kind?: MisconfigurationKind, port?: number | null, detail?: string, tenantId?: string } = {},
  ): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values([{
      id,
      supportingAssetId,
      tenantId: options.tenantId ?? tenantId,
      misconfigurationCheck: options.check ?? 'tls-pqc',
      misconfigurationKind: options.kind ?? 'weak_certificate',
      misconfigurationPort: options.port === undefined ? 443 : options.port,
      misconfigurationDetail: options.detail ?? null,
      evaluatedAt: daysAgo(2),
    }]);
    await insertSyncedVerdict(id, state, daysAgo(2));
    return id;
  };

  const expectation = async (
    supportingAssetId: string,
    state: 'applicable' | 'dismissed',
    options: { expectationType?: 'prevention' | 'detection', securityPlatformType?: string } = {},
  ): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values([{
      id,
      supportingAssetId,
      tenantId,
      mitreTechniqueId: TECHNIQUE_ID_BY_EXTERNAL_ID.get('T1110')!,
      expectationType: options.expectationType ?? 'prevention',
      securityPlatformType: options.securityPlatformType ?? 'ISPM',
      sourceScenarioId: 'scenario-1',
      evaluatedAt: daysAgo(2),
    }]);
    await insertSyncedVerdict(id, state, daysAgo(2));
    return id;
  };

  const otherAssetsOf = (evidenceId: string, origin: EventOrigin = adminOrigin) =>
    services.withOrigin(origin).findingScore.getOtherAssetsOfFinding({ evidenceId, mappedToOrganizationId: null });

  /** A marking no clearance of a plain member names, which hides the asset from one. */
  const markRed = (supportingAssetId: string) =>
    db.update(supportingAssets).set({ markingRefs: [TLP_RED] }).where(eq(supportingAssets.id, supportingAssetId));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
  });

  it('should count the other assets a check fails or stands on as an accepted risk, and apart those it passes', async () => {
    const ownAsset = await createAsset('Customer API Gateway');
    const failing = await misconfiguration(ownAsset, 'applicable');
    // The finding's own asset counts in neither figure, whatever its other ports read.
    await misconfiguration(ownAsset, 'dismissed', { port: 8443 });
    await misconfiguration(await createAsset('Legacy Partner Portal'), 'applicable');
    await misconfiguration(await createAsset('files.partner.io'), 'dismissed');
    await setAside(await misconfiguration(await createAsset('Archive'), 'applicable'), 'risk_accepted');
    await setAside(await misconfiguration(await createAsset('Staging'), 'applicable'), 'false_positive');
    await misconfiguration(await createAsset('Branch portal'), 'applicable', { kind: 'legacy_protocol' });

    expect(await otherAssetsOf(failing)).toEqual({ impactedAssetCount: 2, passedAssetCount: 1 });
  });

  it('should read a weakness by its definition, whatever the spelling its source gave, with no pass to count', async () => {
    const weakness = (supportingAssetId: string, detail: string) =>
      misconfiguration(supportingAssetId, 'applicable', { check: 'openaev-weakness', kind: 'openaev_weakness', port: null, detail });
    const own = await weakness(await createAsset('Customer API Gateway'), 'TLS 1.0 enabled');
    await weakness(await createAsset('Legacy Partner Portal'), 'tls 1.0  ENABLED');
    await weakness(await createAsset('Archive'), 'Self-signed certificate');

    expect(await otherAssetsOf(own)).toEqual({ impactedAssetCount: 1, passedAssetCount: null });
  });

  it('should count over every expectation testing the technique and function, whatever the defence family', async () => {
    const own = await expectation(await createAsset('Card Authorization Engine'), 'applicable');
    await expectation(await createAsset('Payments portal'), 'applicable', { securityPlatformType: 'EDR' });
    await expectation(await createAsset('Treasury portal'), 'dismissed');
    await expectation(await createAsset('Branch portal'), 'applicable', { expectationType: 'detection' });

    expect(await otherAssetsOf(own)).toEqual({ impactedAssetCount: 1, passedAssetCount: 1 });
  });

  it('should count an expectation set aside as an accepted risk among the failed assets, and drop a false positive', async () => {
    const own = await expectation(await createAsset('Card Authorization Engine'), 'applicable');
    await setAside(await expectation(await createAsset('Archive'), 'applicable'), 'risk_accepted');
    await setAside(await expectation(await createAsset('Staging'), 'applicable'), 'false_positive');

    expect(await otherAssetsOf(own)).toEqual({ impactedAssetCount: 1, passedAssetCount: 0 });
  });

  it('should answer nothing for a finding of another tenant', async () => {
    const other = await createTenantWithAdmin(services);
    const foreign = await misconfiguration(await createAsset('Foreign gateway', other.origin), 'applicable', { tenantId: other.tenantId });
    await misconfiguration(await createAsset('Customer API Gateway'), 'applicable');

    expect(await otherAssetsOf(foreign)).toBeNull();
  });

  it('should answer nothing for a finding whose asset the caller\'s clearance hides', async () => {
    const hidden = await createAsset('Customer API Gateway');
    const own = await misconfiguration(hidden, 'applicable');
    await misconfiguration(await createAsset('Legacy Partner Portal'), 'applicable');
    await markRed(hidden);
    const member = await createTenantUser(services, db, adminOrigin);

    expect(await otherAssetsOf(own, member.origin)).toBeNull();
    expect(await otherAssetsOf(own)).toEqual({ impactedAssetCount: 1, passedAssetCount: 0 });
  });

  it('should leave out of the count an asset the caller\'s clearance hides', async () => {
    const own = await expectation(await createAsset('Card Authorization Engine'), 'applicable');
    await expectation(await createAsset('Payments portal'), 'applicable');
    const hidden = await createAsset('Treasury portal');
    await expectation(hidden, 'applicable');
    await expectation(await createAsset('Branch portal'), 'dismissed');
    const hiddenPassed = await createAsset('Vault portal');
    await expectation(hiddenPassed, 'dismissed');
    await markRed(hidden);
    await markRed(hiddenPassed);
    const member = await createTenantUser(services, db, adminOrigin);

    expect(await otherAssetsOf(own, member.origin)).toEqual({ impactedAssetCount: 1, passedAssetCount: 1 });
    expect(await otherAssetsOf(own)).toEqual({ impactedAssetCount: 2, passedAssetCount: 2 });
  });

  it('should answer nothing for a finding the caller cannot read', async () => {
    expect(await otherAssetsOf(uuidv7())).toBeNull();
  });
});
