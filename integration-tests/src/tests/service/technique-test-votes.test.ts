import type { EventOrigin } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSources,
  controlCapabilities,
  controlCapabilityEdges,
  controlTechniqueTestResults,
  findingDefinitionMappings,
  mitreTechniquesData,
} from '@app/module';
import { and, eq, isNull, notInArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, techniqueMessage } from '../../helpers/finding-messages';
import { ruleInput } from '../../helpers/mapping-rules';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);
const T1059 = mitreTechniquesData.find((technique) => technique.externalId === 'T1059')!.id;

interface Tenant {
  tenantId: string,
  origin: EventOrigin,
  connectorOrigin: EventOrigin,
  connectorId: string,
}

describe('the votes a technique test casts on tested efficacy', () => {
  let adminUserId: string;
  let tenant: Tenant;

  const withConnector = async (tenantId: string, origin: EventOrigin): Promise<Tenant> => {
    const serviceAccountId = uuidv7();
    await services.withOrigin(origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(origin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorOrigin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
    const connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
    return { tenantId, origin, connectorOrigin, connectorId };
  };

  const host = async (of: Tenant = tenant): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(of.origin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
    });
    return id;
  };

  /** OpenAEV's result of a scenario's prevention test of T1059 on a host, EDR unless told, and the finding it filed. */
  const tested = async (
    assetId: string,
    { messageId = uuidv7(), scenario = 'scenario-a', family = 'EDR', passed = false, observedAt = daysAgo(1), of = tenant }:
      { messageId?: string, scenario?: string, family?: string, passed?: boolean, observedAt?: Date, of?: Tenant } = {},
  ): Promise<string> => {
    await fileObservations(services.withOrigin(of.connectorOrigin), of.connectorId, [
      techniqueMessage({ id: messageId, assetId, observedAt, technique: 'T1059', tested: 'prevent', family, scenario, passed }),
    ]);
    const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.assetEvidenceId, assetEvidence.id))
      .where(and(eq(assetEvidence.supportingAssetId, assetId), eq(assetEvidenceSources.campaignId, scenario)));
    return id;
  };

  const measure = (of: Tenant, now: Date) =>
    services.withOrigin(of.origin).controlValidation.measureTechniqueTestResults({ now, crossings: [] });

  /** The tenant-level prevent row of each control on T1059, by catalogue id. */
  const votes = async (of: Tenant = tenant, now: Date = new Date()): Promise<Record<string, { tests: number, heldTests: number, hostsTested: number }>> => {
    await measure(of, now);
    const rows = await db
      .select({
        externalId: controlCapabilities.externalId,
        tests: controlTechniqueTestResults.tests,
        heldTests: controlTechniqueTestResults.heldTests,
        hostsTested: controlTechniqueTestResults.hostsTested,
      })
      .from(controlTechniqueTestResults)
      .innerJoin(controlCapabilities, eq(controlCapabilities.id, controlTechniqueTestResults.capabilityId))
      .where(and(
        eq(controlTechniqueTestResults.tenantId, of.tenantId),
        isNull(controlTechniqueTestResults.organizationId),
        eq(controlTechniqueTestResults.function, 'prevent'),
        eq(controlTechniqueTestResults.grain, 'technique'),
        eq(controlTechniqueTestResults.mitreTechniqueId, T1059),
      ));
    return Object.fromEntries(rows.map(({ externalId, ...counts }) => [externalId, counts]));
  };

  const capabilityIdOf = async (externalId: string): Promise<string> =>
    (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;

  /** Removes from the mapping of the tenant's EDR tests the controls the connector declares for the family. */
  const removeFamilyControls = async (of: Tenant = tenant): Promise<void> => {
    const definitions = await db.selectDistinct({ id: findingDefinitionMappings.definitionId }).from(findingDefinitionMappings)
      .where(eq(findingDefinitionMappings.tenantId, of.tenantId));
    for (const { id: definitionId } of definitions) {
      for (const control of ['EDR', 'OSH']) {
        await services.withOrigin(of.origin).controlPoints.removeMappingValue({ definitionId, capabilityId: await capabilityIdOf(control), techniqueExternalId: null });
      }
    }
  };

  const setWindow = (measuredValidityDays: number | null) =>
    services.withOrigin(tenant.origin).crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays });

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminUserId = setup.userId;
    tenant = await withConnector(setup.tenantId, setup.origin);
  });

  it('should count a standing finding as one vote for each control the default family rule names', async () => {
    await tested(await host());

    expect(await votes()).toEqual({
      EDR: { tests: 1, heldTests: 0, hostsTested: 1 },
      OSH: { tests: 1, heldTests: 0, hostsTested: 1 },
    });
  });

  it('should cast no vote from a Resolved finding nor from a Set aside one, their observation still open', async () => {
    const resolved = await tested(await host(), { scenario: 'scenario-a' });
    const setAside = await tested(await host(), { scenario: 'scenario-b' });
    await tested(await host(), { scenario: 'scenario-c', passed: true });
    await db.insert(assetEvidenceHistory).values([{
      id: uuidv7(), tenantId: tenant.tenantId, assetEvidenceId: resolved, state: 'dismissed', stateChangedAt: new Date(), observedAt: new Date(), origin: 'no_longer_reported',
    }]);
    await services.withOrigin(tenant.origin).supportingAssets.dismissEvidence({
      evidenceId: setAside, dismissalType: 'risk_accepted', reasonCode: 'wont_fix', reason: 'Accepted', changedByUserId: adminUserId,
    });

    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 1, hostsTested: 1 });
  });

  it('should cast no vote from a finding whose only observation is retired, its state left as it was', async () => {
    const retired = await tested(await host(), { scenario: 'scenario-a' });
    await tested(await host(), { scenario: 'scenario-b', passed: true });
    await db.update(assetEvidenceSources).set({ status: 'retired' }).where(eq(assetEvidenceSources.assetEvidenceId, retired));

    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 1, hostsTested: 1 });
  });

  it('should count one vote from a finding two sources observe', async () => {
    const evidenceId = await tested(await host());
    const [observation] = await db.select().from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, evidenceId));
    await db.insert(assetEvidenceSources).values([{
      ...observation, id: uuidv7(), connectorId: null, origin: 'xtm_one', sourceFindingId: `xtm_one:openaev:${evidenceId}`,
    }]);

    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 0, hostsTested: 1 });
  });

  it('should cast no vote from an open observation that reports no result', async () => {
    const assetId = await host();
    const silent = await tested(assetId, { scenario: 'scenario-a' });
    await tested(assetId, { scenario: 'scenario-b', passed: true });
    await db.update(assetEvidenceSources).set({ result: null })
      .where(and(eq(assetEvidenceSources.assetEvidenceId, silent), eq(assetEvidenceSources.campaignId, 'scenario-a')));

    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 1, hostsTested: 1 });
  });

  it('should keep the vote of a result seen exactly at the window limit, and drop one seen just before', async () => {
    const now = new Date();
    const limit = new Date(now.getTime() - 90 * DAY_MS);
    const assetId = await host();
    await tested(assetId, { scenario: 'scenario-a', observedAt: limit });
    await tested(assetId, { scenario: 'scenario-b', passed: true, observedAt: new Date(limit.getTime() - 1) });
    await setWindow(90);

    expect((await votes(tenant, now)).EDR).toEqual({ tests: 1, heldTests: 0, hostsTested: 1 });
  });

  it('should cast no vote from a definition no mapping row names, and measure the rest', async () => {
    const assetId = await host();
    const unmapped = await tested(assetId, { scenario: 'scenario-a', family: 'XDR' });
    await tested(assetId, { scenario: 'scenario-b', passed: true });
    const [{ definitionId }] = await db.select({ definitionId: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.id, unmapped));
    await db.delete(findingDefinitionMappings).where(eq(findingDefinitionMappings.definitionId, definitionId));

    expect(await votes()).toEqual({
      EDR: { tests: 1, heldTests: 1, hostsTested: 1 },
      OSH: { tests: 1, heldTests: 1, hostsTested: 1 },
    });
  });

  it('should book the vote a mapping row casts for a control that does not cover the technique', async () => {
    const covering = db.selectDistinct({ id: controlCapabilityEdges.capabilityId }).from(controlCapabilityEdges)
      .where(eq(controlCapabilityEdges.mitreTechniqueId, T1059));
    const [elsewhere] = await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities)
      .where(notInArray(controlCapabilities.id, covering)).limit(1);
    await services.withOrigin(tenant.origin).controlPoints.createMappingRule(ruleInput('EDR tests vote elsewhere', elsewhere.id, { kind: 'attack_simulation', testsFamily: 'EDR' }));
    await tested(await host());

    expect(await votes()).toEqual({
      EDR: { tests: 1, heldTests: 0, hostsTested: 1 },
      OSH: { tests: 1, heldTests: 0, hostsTested: 1 },
      [elsewhere.externalId]: { tests: 1, heldTests: 0, hostsTested: 1 },
    });
  });

  it('should count one vote per scenario testing the technique on a host, the host once', async () => {
    const assetId = await host();
    await tested(assetId, { scenario: 'scenario-a' });
    await tested(assetId, { scenario: 'scenario-b', passed: true });

    expect((await votes()).EDR).toEqual({ tests: 2, heldTests: 1, hostsTested: 1 });
  });

  it('should keep the last result of a scenario no longer run voting without a window, and drop it once older than the window', async () => {
    const assetId = await host();
    await tested(assetId, { scenario: 'scenario-a', observedAt: daysAgo(200) });
    await tested(assetId, { scenario: 'scenario-b', passed: true, observedAt: daysAgo(10) });

    await setWindow(null);
    expect((await votes()).EDR).toEqual({ tests: 2, heldTests: 1, hostsTested: 1 });

    await setWindow(90);
    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 1, hostsTested: 1 });
  });

  it('should move the vote with the mapping, whichever control a rule names on the test\'s next result', async () => {
    const assetId = await host();
    const retest = (days: number) => tested(assetId, { messageId: 'edr-test', observedAt: daysAgo(days) });
    await retest(3);
    const rules = services.withOrigin(tenant.origin).controlPoints;
    expect(Object.keys(await votes()).sort()).toEqual(['EDR', 'OSH']);

    const { id: siemRule } = await rules.createMappingRule(ruleInput('EDR tests vote for SIEM', await capabilityIdOf('SIEM'), { kind: 'attack_simulation', testsFamily: 'EDR' }, { mode: 'replace' }));
    expect(Object.keys(await votes()).sort()).toEqual(['EDR', 'OSH']);
    await retest(2);
    expect(Object.keys(await votes())).toEqual(['SIEM']);

    await rules.setMeasurementRuleEnabled(siemRule, false);
    expect(Object.keys(await votes())).toEqual(['SIEM']);
    await retest(1);
    expect(Object.keys(await votes()).sort()).toEqual(['EDR', 'OSH']);

    await removeFamilyControls();
    expect(await votes()).toEqual({});
  });

  it('should count each tenant on its own findings and its own mapping', async () => {
    const otherTenantId = await createTenant(services, adminUserId);
    const other = await withConnector(otherTenantId, { type: 'client', userId: adminUserId, tenantId: otherTenantId });
    await tested(await host());
    await tested(await host(other), { of: other, passed: true });
    await tested(await host(other), { of: other, passed: true });

    await removeFamilyControls();

    expect(await votes()).toEqual({});
    expect(await votes(other)).toEqual({
      EDR: { tests: 2, heldTests: 2, hostsTested: 2 },
      OSH: { tests: 2, heldTests: 2, hostsTested: 2 },
    });
  });
});
