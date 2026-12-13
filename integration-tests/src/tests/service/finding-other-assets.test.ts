import type { EventOrigin, MisconfigurationCheck, MisconfigurationKind } from '@app/module';
import { assetEvidence, assetEvidenceHistory, mitreTechniquesData } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { insertSyncedVerdict } from '../../helpers/evidence-rows';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

const TECHNIQUE_ID_BY_EXTERNAL_ID = new Map(mitreTechniquesData.map((technique) => [technique.externalId, technique.id]));

describe('The other assets of a finding\'s definition', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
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
    options: { check?: MisconfigurationCheck, kind?: MisconfigurationKind, port?: number | null, detail?: string } = {},
  ): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values([{
      id,
      supportingAssetId,
      tenantId,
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

  const otherAssetsOf = (evidenceId: string) =>
    services.withOrigin(adminOrigin).findingScore.getOtherAssetsOfFinding({ evidenceId, mappedToOrganizationId: null });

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

  it('should answer nothing for a finding the caller cannot read', async () => {
    expect(await otherAssetsOf(uuidv7())).toBeNull();
  });
});
