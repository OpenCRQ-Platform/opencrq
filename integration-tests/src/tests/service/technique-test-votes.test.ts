import type { EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceHistory, assetEvidenceSources, controlCapabilities, controlTechniqueTestResults, mitreTechniquesData } from '@app/module';
import { and, eq, isNull } from 'drizzle-orm';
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

  /** OpenAEV's result of a scenario's EDR prevention test of T1059 on a host, and the finding it filed. */
  const tested = async (
    assetId: string,
    { scenario = 'scenario-a', passed = false, observedAt = daysAgo(1), of = tenant }: { scenario?: string, passed?: boolean, observedAt?: Date, of?: Tenant } = {},
  ): Promise<string> => {
    await fileObservations(services.withOrigin(of.connectorOrigin), of.connectorId, [
      techniqueMessage({ id: uuidv7(), assetId, observedAt, technique: 'T1059', tested: 'prevent', family: 'EDR', scenario, passed }),
    ]);
    const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.assetEvidenceId, assetEvidence.id))
      .where(and(eq(assetEvidence.supportingAssetId, assetId), eq(assetEvidenceSources.scope, scenario)));
    return id;
  };

  const measure = (of: Tenant = tenant) =>
    services.withOrigin(of.origin).controlValidation.measureTechniqueTestResults({ now: new Date(), crossings: [] });

  /** The tenant-level prevent row of each control on T1059, by catalogue id. */
  const votes = async (of: Tenant = tenant): Promise<Record<string, { tests: number, heldTests: number, hostsTested: number }>> => {
    await measure(of);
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

  const ruleIdOf = async (name: string, of: Tenant = tenant): Promise<string> =>
    (await services.withOrigin(of.origin).controlPoints.listMeasurementRulesWithMatches()).find((rule) => rule.name === name)!.id;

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
    const assetId = await host();
    const resolved = await tested(assetId, { scenario: 'scenario-a' });
    const setAside = await tested(assetId, { scenario: 'scenario-b' });
    await tested(assetId, { scenario: 'scenario-c', passed: true });
    await db.insert(assetEvidenceHistory).values([{
      id: uuidv7(), tenantId: tenant.tenantId, assetEvidenceId: resolved, state: 'dismissed', stateChangedAt: new Date(), observedAt: new Date(), origin: 'no_longer_reported',
    }]);
    await services.withOrigin(tenant.origin).supportingAssets.dismissEvidence({
      evidenceId: setAside, dismissalType: 'risk_accepted', reasonCode: 'wont_fix', reason: 'Accepted', changedByUserId: adminUserId,
    });

    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 1, hostsTested: 1 });
  });

  it('should cast no vote from a finding whose only observation is retired, its state left as it was', async () => {
    const assetId = await host();
    const retired = await tested(assetId, { scenario: 'scenario-a' });
    await tested(assetId, { scenario: 'scenario-b', passed: true });
    await db.update(assetEvidenceSources).set({ status: 'retired' }).where(eq(assetEvidenceSources.assetEvidenceId, retired));

    expect((await votes()).EDR).toEqual({ tests: 1, heldTests: 1, hostsTested: 1 });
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

  it('should move the vote with the mapping rules, whichever control they name', async () => {
    await tested(await host());
    const defaultRule = await ruleIdOf('EDR family');
    const rules = services.withOrigin(tenant.origin).controlPoints;

    await rules.setMeasurementRuleEnabled(defaultRule, false);
    expect(await votes()).toEqual({});

    const { id: siemRule } = await rules.createMappingRule(ruleInput('EDR tests vote for SIEM', await capabilityIdOf('SIEM'), { kind: 'expectation', testsFamily: 'EDR' }));
    expect(Object.keys(await votes())).toEqual(['SIEM']);

    await rules.setMeasurementRuleEnabled(siemRule, false);
    expect(await votes()).toEqual({});

    await rules.setMeasurementRuleEnabled(defaultRule, true);
    expect(Object.keys(await votes()).sort()).toEqual(['EDR', 'OSH']);
  });

  it('should count each tenant on its own findings and its own rules', async () => {
    const otherTenantId = await createTenant(services, adminUserId);
    const other = await withConnector(otherTenantId, { type: 'client', userId: adminUserId, tenantId: otherTenantId });
    await tested(await host());
    await tested(await host(other), { of: other, passed: true });
    await tested(await host(other), { of: other, passed: true });

    await services.withOrigin(tenant.origin).controlPoints.setMeasurementRuleEnabled(await ruleIdOf('EDR family'), false);

    expect(await votes()).toEqual({});
    expect(await votes(other)).toEqual({
      EDR: { tests: 2, heldTests: 2, hostsTested: 2 },
      OSH: { tests: 2, heldTests: 2, hostsTested: 2 },
    });
  });
});
