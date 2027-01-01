import type { EventOrigin } from '@app/module';
import { assetEvidenceHistory, assetEvidenceTransitions, connectorSyncRuleEvents, serviceAccounts, TECHNIQUE_T1003 } from '@app/module';
import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { evidenceRowsOfAsset } from '../../helpers/evidence-rows';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);
const LEFT_OUT = 'Left out by a rule';

describe('connector synchronization rules', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let adminUserId: string;
  let serviceAccountId: string;
  let connectorId: string;
  let otherConnectorId: string;
  let assetId: string;

  const rules = () => services.withOrigin(adminOrigin).connectorSyncRules;
  const assets = () => services.withOrigin(connectorOrigin).supportingAssets;

  const writeTechnique = (connector: string = connectorId, scope = 'scenario-1') => assets().bulkUpsertEvidence([{
    id: uuidv7(),
    evaluatedAt: new Date(),
    supportingAssetId: assetId,
    cveId: null,
    mitreTechniqueId: TECHNIQUE_T1003,
    expectationType: 'detection',
    isExposed: true,
    securityPlatformType: 'EDR',
    connectorId: connector,
    sourceFindingId: `${connector}:${scope}`,
    scope,
  }]);

  const leaveOut = (sourceFindingIds?: Array<string>) =>
    assets().leaveOutConnectorEvidence({ connectorId, family: 'technique', sourceFindingIds, reason: LEFT_OUT });

  const states = async () => (await evidenceRowsOfAsset(assetId)).map((row) => row.currentState);
  const origins = async () => (await db.select({ origin: assetEvidenceHistory.origin }).from(assetEvidenceHistory)
    .orderBy(asc(assetEvidenceHistory.stateChangedAt), asc(assetEvidenceHistory.id))).map((row) => row.origin);

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;

    serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;

    const otherAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: otherAccountId, name: 'Graph Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('microsoft_graph', otherAccountId);
    otherConnectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('microsoft_graph'))!;

    assetId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id: assetId, name: 'endpoint-1', description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
    });
  });

  describe('the rules', () => {
    it('synchronizes every type whole while nobody changed anything', async () => {
      const stored = await services.withOrigin(connectorOrigin).connectorSyncRules.getRulesForSync('openaev');

      expect(stored).toHaveLength(4);
      expect(stored.every((rule) => rule.enabled && rule.scanners === null && rule.changedAt === null)).toBe(true);
    });

    it('saves and journals the rules that change, and nothing for a save repeating them', async () => {
      await rules().saveRules('openaev', [
        { findingType: 'cve', enabled: true, scanners: ['nmap'] },
        { findingType: 'weakness', enabled: true, scanners: null },
      ]);
      const first = await rules().getRules('openaev');
      await rules().saveRules('openaev', [{ findingType: 'cve', enabled: true, scanners: ['nmap'] }]);

      expect(await rules().getRules('openaev')).toEqual(first);
      expect(first.find((rule) => rule.findingType === 'cve')).toMatchObject({ enabled: true, scanners: ['nmap'] });
      expect(await rules().getHistory('openaev')).toEqual([expect.objectContaining({
        findingType: 'cve',
        before: { enabled: true, scanners: null },
        after: { enabled: true, scanners: ['nmap'] },
      })]);
      const [event] = await db.select().from(connectorSyncRuleEvents);
      expect(event).toMatchObject({ userId: adminUserId, serviceAccountId: null });
    });

    it('refuses a condition the type does not offer', async () => {
      await expect(rules().saveRules('openaev', [{ findingType: 'security_result', enabled: true, scanners: ['nmap'] }])).rejects.toThrow();
      expect(await rules().getHistory('openaev')).toEqual([]);
    });

    it('remembers a scanner once, and refuses one on the connector of another tenant', async () => {
      const scanners = [{ findingType: 'cve' as const, scanner: 'nmap' }];
      await services.withOrigin(connectorOrigin).connectorSyncRules.recordScanners({ connectorId, scanners });
      await services.withOrigin(connectorOrigin).connectorSyncRules.recordScanners({ connectorId, scanners });
      const otherTenantId = await createTenant(services, adminUserId);
      const other = services.withOrigin({ type: 'client', userId: adminUserId, tenantId: otherTenantId });

      expect(await rules().getKnownScanners('openaev')).toEqual(scanners);
      await expect(other.connectorSyncRules.recordScanners({ connectorId, scanners })).rejects.toThrow('Access Denied');
    });
  });

  describe('a finding a rule leaves out', () => {
    it('closes as left out, never as fixed, and comes back as it was once written again', async () => {
      await writeTechnique();

      expect(await leaveOut()).toBe(1);
      expect(await states()).toEqual(['dismissed']);
      expect(await leaveOut()).toBe(0);
      await writeTechnique();

      expect(await states()).toEqual(['applicable']);
      expect(await origins()).toEqual(['exposed', 'left_out', 'exposed']);
      expect(await db.select().from(assetEvidenceTransitions)).toEqual([]);
      const { total } = await services.withOrigin(adminOrigin).dashboard.getRemediationPace({ windowDays: 90 });
      expect(total).toMatchObject({ closed: 0, reopened: 0 });
    });

    it('comes back without being written again when the withdrawal is taken back', async () => {
      await writeTechnique();
      await leaveOut();

      await assets().takeBackConnectorEvidence({ connectorId, family: 'technique' });

      expect(await states()).toEqual(['applicable']);
    });

    it('stays open while another connector reports it', async () => {
      await writeTechnique();
      await writeTechnique(otherConnectorId);

      expect(await leaveOut()).toBe(0);
      expect(await states()).toEqual(['applicable']);
    });

    it('is the only one withdrawn when it is named, in its own family', async () => {
      await writeTechnique();

      expect(await leaveOut(['another-finding'])).toBe(0);
      expect(await assets().leaveOutConnectorEvidence({ connectorId, family: 'cve', reason: LEFT_OUT })).toBe(0);
      expect(await states()).toEqual(['applicable']);
      expect(await leaveOut([`${connectorId}:scenario-1`])).toBe(1);
    });

    it('keeps saying no longer reported when its source had already dropped it', async () => {
      await writeTechnique();
      await assets().markAssetsEnumerated({ connectorId, supportingAssetIds: [assetId], scope: 'scenario-1', enumeratedAt: new Date(Date.now() + 1000) });
      await assets().recomputeEvidenceStateForAssets({ supportingAssetIds: [assetId], reason: 'No longer reported' });

      expect(await leaveOut()).toBe(0);
      expect(await origins()).toEqual(['exposed', 'no_longer_reported']);
    });
  });

  it('keeps the journal and its tenant when the service account that wrote it is deleted', async () => {
    await rules().saveRules('openaev', [{ findingType: 'cve', enabled: false, scanners: null }]);
    await db.update(connectorSyncRuleEvents).set({ userId: null, serviceAccountId }).where(eq(connectorSyncRuleEvents.connectorId, connectorId));
    await db.delete(serviceAccounts).where(eq(serviceAccounts.id, serviceAccountId));

    const [event] = await db.select().from(connectorSyncRuleEvents);
    expect(event).toMatchObject({ serviceAccountId: null, connectorId });
  });
});
