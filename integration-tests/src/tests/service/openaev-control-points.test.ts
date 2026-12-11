import type { EventOrigin } from '@app/module';
import {
  assetEvidenceVerdicts,
  CapabilityNotMeasurableError,
  controlCapabilities,
  controlPointAttachments,
  ControlPointNotFoundError,
  MeasurementRuleNotFoundError,
  MeasurementRuleRefusedError,
  measurementRules,
  openaevControlPoints,
  openaevSyncStreams,
  seedDefaultMeasurementRules,
} from '@app/module';
import type { OpenaevInjectDetail, OpenaevInjectFinding } from '@app/back/src/features/openaev-sync/openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-client';
import type { FakeScenario } from '../../helpers/fake-openaev-scenarios';
import { syncTlsPqcChecks } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-phase';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fakeOpenaevScenarios } from '../../helpers/fake-openaev-scenarios';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const page = <T>(content: Array<T>) => ({ content, last: true, totalElements: content.length, totalPages: 1, number: 0, size: 100 });

const NO_HYBRID = 'portal.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]';

const WEEKLY_CHECK: FakeScenario = { id: 'scenario-weekly', name: 'Weekly post-quantum check', tags: ['post-quantum'], injectorTypes: ['openaev_tls_pqc', 'openaev_nmap'] };

const WEEKLY_CHECK_INPUT = {
  openaevScenarioId: WEEKLY_CHECK.id,
  name: WEEKLY_CHECK.name,
  tags: ['post-quantum'],
  injectorTypes: ['openaev_tls_pqc'],
  recurrence: null,
  recurrenceStart: null,
  recurrenceEnd: null,
  lastSimulationId: null,
  lastRunAt: null,
};

interface FakeInject {
  inject: OpenaevInjectDetail,
  findings: Array<OpenaevInjectFinding>,
}

const inject = (injectId: string, simulationId: string | null, assets: Array<string>, findings: Array<OpenaevInjectFinding> = []): FakeInject => ({
  inject: {
    inject_id: injectId,
    inject_exercise: simulationId,
    inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
    inject_status: { status_name: 'SUCCESS', tracking_end_date: new Date(Date.now() - 3_600_000).toISOString() },
    inject_assets: assets,
    inject_asset_groups: [],
  },
  findings,
});

/**
 * One OpenAEV tenant with a simulation launched from the weekly scenario, which fails the portal and
 * passes the back office, and an atomic testing passing the mail server. `scenarios` are the ones
 * OpenAEV still has.
 */
const fakeOpenaev = (scenarios: ReadonlyArray<FakeScenario>): OpenaevTlsPqcClient => {
  const simulated = inject('inject-simulated', 'simulation-1', ['oaev-portal', 'oaev-backoffice'], [{
    finding_id: uuidv7(), finding_type: 'vulnerability', finding_value: NO_HYBRID, finding_assets: [{ asset_id: 'oaev-portal' }],
  }]);
  const atomic = inject('inject-atomic', null, ['oaev-mail']);
  const byId = (injectId: string) => [simulated, atomic].find((candidate) => candidate.inject.inject_id === injectId)!;
  return {
    ...fakeOpenaevScenarios({ 'simulation-1': WEEKLY_CHECK.id }, scenarios),
    searchAtomicTestings: () => Promise.resolve(page([{ inject_id: 'inject-atomic', inject_type: 'openaev_tls_pqc', inject_updated_at: new Date().toISOString() }])),
    searchFinishedSimulations: () => Promise.resolve(page([{ exercise_id: 'simulation-1', exercise_updated_at: new Date().toISOString() }])),
    searchSimulationInjects: () => Promise.resolve(page([{ inject_id: 'inject-simulated', inject_type: 'openaev_tls_pqc' }])),
    getInject: (_tenantId: string, injectId: string) => Promise.resolve(byId(injectId).inject),
    injectExists: () => Promise.resolve(true),
    searchInjectFindings: (_tenantId: string, injectId: string) => Promise.resolve(page(byId(injectId).findings)),
    getAssetExecutionTraces: () => Promise.resolve([]),
    getInjectStatusAllTraces: (_tenantId: string, injectId: string) => Promise.resolve({
      status_main_traces: [{
        execution_time: new Date().toISOString(),
        execution_structured_output: {
          action_output: JSON.stringify({
            endpoints: (byId(injectId).inject.inject_assets ?? []).map((assetId) => ({
              asset_id: assetId, port: 443, reachable: true, hybrid_pqc: assetId !== 'oaev-portal', accepted_versions: ['TLSv1.3'],
            })),
          }),
        },
      }],
    }),
    listAssetGroups: () => Promise.resolve([]),
  };
};

describe('OpenAEV control points', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let layerId: string;

  const admin = () => services.withOrigin(adminOrigin);

  const sync = async (scenarios: ReadonlyArray<FakeScenario> = [WEEKLY_CHECK]) => {
    await services.withOrigin(connectorOrigin).openaevConnector.upsertAssets({
      connectorId,
      assets: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'].map((sourceAssetId) => ({
        sourceAssetId, openaevTenantId: 'oaev-tenant', needsDescriptionFetch: false, isEndpoint: true,
      })),
    });
    // A full reading each time: the cursor of the previous one would leave the checks out.
    await db.delete(openaevSyncStreams).where(eq(openaevSyncStreams.stream, 'tls-pqc'));
    return syncTlsPqcChecks({
      client: fakeOpenaev(scenarios),
      svc: services.withOrigin(connectorOrigin),
      connectorId,
      openaevTenantId: 'oaev-tenant',
      assetIdMap: assetIds,
      signal: new AbortController().signal,
      now: () => new Date(),
    });
  };

  let assetIds: Map<string, string>;

  /** What the layer's check counts across the tenant's assets: the figure the engine prices on. */
  const counted = async () => {
    const tests = await admin().crqIndicators.getMeasuredControlTests('DIT-PQC');
    return { passed: tests?.passed, failed: tests?.failed, inScope: tests?.inScope };
  };

  const controlPoint = async () => {
    const [point] = await admin().controlPoints.getControlPointsOfCapability(layerId);
    return point;
  };

  const weeklyCheckId = async () => (await db.select({ id: openaevControlPoints.id }).from(openaevControlPoints))[0].id;

  const defaultRule = async () => (await admin().controlPoints.listMeasurementRules())
    .find((rule) => rule.isDefault && rule.type === 'openaev_scenario' && rule.capabilityExternalId === 'DIT-PQC')!;

  const ruleInput = (overrides: Partial<Parameters<ReturnType<typeof admin>['controlPoints']['createMeasurementRule']>[0]> = {}) => ({
    name: 'Tagged post-quantum', capabilityId: layerId, enabled: true, namePattern: null, namePatternKind: null, tag: null, injectorType: null, ...overrides,
  });

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const serviceAccountId = uuidv7();
    await admin().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await admin().integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await admin().integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    assetIds = new Map();
    for (const name of ['portal', 'backoffice', 'mail']) {
      const id = uuidv7();
      await admin().supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host' });
      assetIds.set(`oaev-${name}`, id);
    }
    [{ id: layerId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
  });

  it('gives a new tenant the enabled default rules: the tls-pqc check measures post-quantum key exchange, the Nuclei scanner patch management', async () => {
    expect((await admin().controlPoints.listMeasurementRules()).filter((rule) => rule.type === 'openaev_scenario')).toEqual(expect.arrayContaining([
      expect.objectContaining({ isDefault: true, enabled: true, capabilityExternalId: 'DIT-PQC', injectorType: 'openaev_tls_pqc', namePattern: null, tag: null }),
      expect.objectContaining({ isDefault: true, enabled: true, capabilityExternalId: 'PATCH', injectorType: 'openaev_nuclei', namePattern: null, tag: null }),
    ]));
    expect((await admin().controlPoints.listMeasurementRules()).filter((rule) => rule.type === 'openaev_scenario')).toHaveLength(2);
  });

  it('keeps the scenario a simulation was launched from, attaches it by the default rule, and gives an atomic testing no scenario', async () => {
    await sync();

    expect(await controlPoint()).toMatchObject({
      openaevScenarioId: WEEKLY_CHECK.id,
      name: WEEKLY_CHECK.name,
      tags: ['post-quantum'],
      injectorTypes: ['openaev_nmap', 'openaev_tls_pqc'],
      lastSimulationId: 'simulation-1',
      goneAt: null,
      origin: 'rule',
      rule: { name: (await defaultRule()).name },
    });
    const runs = await db.selectDistinct({ injectId: assetEvidenceVerdicts.sourceInjectId, scenarioId: assetEvidenceVerdicts.openaevScenarioId }).from(assetEvidenceVerdicts);
    expect(runs).toEqual(expect.arrayContaining([
      { injectId: 'inject-simulated', scenarioId: WEEKLY_CHECK.id },
      { injectId: 'inject-atomic', scenarioId: null },
    ]));
    expect(runs).toHaveLength(2);
  });

  it('moves no figure with the default rule on: the counts equal those of the reading that took every verdict', async () => {
    await sync();
    const throughControlPoints = await counted();

    await db.update(assetEvidenceVerdicts).set({ openaevScenarioId: null });

    expect(throughControlPoints).toEqual({ passed: 2, failed: 1, inScope: 3 });
    expect(await counted()).toEqual(throughControlPoints);
  });

  it('counts a verdict only through an attached control point or as a one-off test', async () => {
    await sync();
    const rule = await defaultRule();

    await admin().controlPoints.updateMeasurementRule(rule.id, { ...ruleInput(), enabled: false });
    expect(await controlPoint()).toBeUndefined();
    expect(await counted()).toEqual({ passed: 1, failed: 0, inScope: 1 });

    await admin().controlPoints.attachControlPoint({ controlPointId: await weeklyCheckId(), capabilityId: layerId });
    expect(await controlPoint()).toMatchObject({ origin: 'manual', rule: null });
    expect(await counted()).toEqual({ passed: 2, failed: 1, inScope: 3 });
  });

  it('lets a detachment made by hand win over the rules, until a person attaches the scenario again', async () => {
    await sync();
    const controlPointId = await weeklyCheckId();

    await admin().controlPoints.detachControlPoint({ controlPointId, capabilityId: layerId });
    await sync();
    expect(await controlPoint()).toBeUndefined();
    expect(await counted()).toEqual({ passed: 1, failed: 0, inScope: 1 });

    await admin().controlPoints.attachControlPoint({ controlPointId, capabilityId: layerId });
    await sync();
    expect(await controlPoint()).toMatchObject({ origin: 'manual' });
  });

  it('attaches a scenario matching every condition of a rule, the first rule by name holding the pair', async () => {
    await sync();

    await admin().controlPoints.createMeasurementRule(ruleInput({ name: 'A weekly tagged check', namePattern: 'weekly*', namePatternKind: 'glob', tag: 'POST-QUANTUM' }));
    expect((await controlPoint())?.rule?.name).toBe('A weekly tagged check');

    await admin().controlPoints.createMeasurementRule(ruleInput({ name: 'Aa monthly check', namePattern: '^monthly', namePatternKind: 'regex' }));
    expect((await controlPoint())?.rule?.name).toBe('A weekly tagged check');
  });

  it('refuses a rule or an attachment targeting a control no injector reads, and the default rule cannot be removed', async () => {
    const [{ id: traffic }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
    await sync();

    await expect(admin().controlPoints.createMeasurementRule(ruleInput({ capabilityId: traffic, tag: 'post-quantum' }))).rejects.toThrow(CapabilityNotMeasurableError);
    await expect(admin().controlPoints.attachControlPoint({ controlPointId: await weeklyCheckId(), capabilityId: traffic })).rejects.toThrow(CapabilityNotMeasurableError);
    await expect(admin().controlPoints.createMeasurementRule(ruleInput())).rejects.toThrow(MeasurementRuleRefusedError);
    await expect(admin().controlPoints.createMeasurementRule(ruleInput({ namePattern: '(', namePatternKind: 'regex' }))).rejects.toThrow(MeasurementRuleRefusedError);

    await admin().controlPoints.deleteMeasurementRules([(await defaultRule()).id]);
    expect(await defaultRule()).toBeDefined();
  });

  it('gives a new tenant the enabled default misconfiguration rules, a failed handshake and a port not checked counting against nothing', async () => {
    const rules = (await admin().controlPoints.listMeasurementRules()).filter((rule) => rule.type === 'misconfiguration');
    expect(rules.map(({ misconfigurationKind, capabilityExternalId, enabled, isDefault }) => ({ misconfigurationKind, capabilityExternalId, enabled, isDefault }))
      .sort((one, other) => one.misconfigurationKind!.localeCompare(other.misconfigurationKind!))).toEqual([
      { misconfigurationKind: 'ca_on_p256', capabilityExternalId: 'DIT', enabled: true, isDefault: true },
      { misconfigurationKind: 'key_below_transition_floor', capabilityExternalId: 'DIT', enabled: true, isDefault: true },
      { misconfigurationKind: 'legacy_protocol', capabilityExternalId: 'DIT', enabled: true, isDefault: true },
      { misconfigurationKind: 'no_hybrid_key_exchange', capabilityExternalId: 'DIT-PQC', enabled: true, isDefault: true },
      { misconfigurationKind: 'no_tls13', capabilityExternalId: 'DIT', enabled: true, isDefault: true },
      { misconfigurationKind: 'weak_certificate', capabilityExternalId: 'DIT', enabled: true, isDefault: true },
    ]);
    expect(rules.filter((rule) => rule.enabled)).toHaveLength(6);
  });

  it('gives a tenant created before the weak certificate rule that rule at the next boot, and leaves it disabled once its tenant disabled it', async () => {
    const weakCertificateRule = and(eq(measurementRules.misconfigurationKind, 'weak_certificate'), eq(measurementRules.isDefault, true));
    await db.delete(measurementRules).where(weakCertificateRule);

    await seedDefaultMeasurementRules(db);
    const rule = (await admin().controlPoints.listMeasurementRules()).find((candidate) => candidate.isDefault && candidate.misconfigurationKind === 'weak_certificate');
    expect(rule).toMatchObject({ capabilityExternalId: 'DIT', enabled: true });

    await admin().controlPoints.setMeasurementRuleEnabled(rule!.id, false);
    await seedDefaultMeasurementRules(db);
    expect((await admin().controlPoints.listMeasurementRules()).find((candidate) => candidate.id === rule!.id)).toMatchObject({ enabled: false });
    expect((await admin().controlPoints.listMeasurementRules()).filter((candidate) => candidate.enabled && candidate.misconfigurationKind === 'weak_certificate')).toEqual([]);
  });

  it('measures the layer through the checks a rule counts against it only: none once its rule is disabled, failing again once enabled', async () => {
    await sync();
    const rule = (await admin().controlPoints.listMeasurementRules()).find((candidate) => candidate.misconfigurationKind === 'no_hybrid_key_exchange')!;
    const input = { name: rule.name, capabilityId: rule.capabilityId, check: 'tls-pqc' as const, kind: 'no_hybrid_key_exchange' as const };

    await admin().controlPoints.updateMisconfigurationRule(rule.id, { ...input, enabled: false });
    await sync();
    expect(await counted()).toEqual({ passed: 0, failed: 0, inScope: 0 });

    await admin().controlPoints.updateMisconfigurationRule(rule.id, { ...input, enabled: true });
    await sync();
    expect(await counted()).toEqual({ passed: 2, failed: 1, inScope: 3 });
  });

  it('counts a kind against any control once, keeps the default rules and refuses a rule of another type', async () => {
    const [{ id: certificates }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'PKI'));
    const input = { name: 'Weak certificates', capabilityId: certificates, enabled: true, check: 'tls-pqc' as const, kind: 'weak_certificate' as const };

    const { id } = await admin().controlPoints.createMisconfigurationRule(input);
    expect(await admin().controlPoints.listMeasurementRules()).toContainEqual(expect.objectContaining({ id, misconfigurationKind: 'weak_certificate', capabilityExternalId: 'PKI' }));
    await expect(admin().controlPoints.createMisconfigurationRule({ ...input, name: 'Again' })).rejects.toThrow(MeasurementRuleRefusedError);
    await expect(admin().controlPoints.updateMeasurementRule(id, ruleInput({ tag: 'post-quantum' }))).rejects.toThrow(MeasurementRuleRefusedError);

    const defaults = (await admin().controlPoints.listMeasurementRules()).filter((rule) => rule.isDefault).map((rule) => rule.id);
    await admin().controlPoints.deleteMeasurementRules([id, ...defaults]);
    const left = await admin().controlPoints.listMeasurementRules();
    expect(left.map((rule) => rule.id).sort()).toEqual([...defaults].sort());
  });

  it('keeps a tenant\'s control points out of another tenant\'s reach, its connector included', async () => {
    await sync();
    const controlPointId = await weeklyCheckId();
    const other = services.withOrigin((await createTenantWithAdmin(services)).origin).controlPoints;

    expect(await other.getControlPointsOfCapability(layerId)).toEqual([]);
    const otherRules = await other.listMeasurementRules();
    expect(otherRules).toHaveLength(8);
    expect(otherRules.every((rule) => rule.isDefault)).toBe(true);
    expect(otherRules.map((rule) => rule.id)).not.toContain((await defaultRule()).id);
    expect(await other.listLiveControlPointScenarios({ connectorId, openaevTenantId: 'oaev-tenant' })).toEqual([]);
    await expect(other.attachControlPoint({ controlPointId, capabilityId: layerId })).rejects.toThrow(ControlPointNotFoundError);
    await expect(other.detachControlPoint({ controlPointId, capabilityId: layerId })).rejects.toThrow(ControlPointNotFoundError);
    await expect(other.recordControlPoints({
      connectorId,
      openaevTenantId: 'oaev-tenant',
      controlPoints: [{ ...WEEKLY_CHECK_INPUT, openaevScenarioId: 'scenario-of-the-other-tenant' }],
      goneScenarioIds: [WEEKLY_CHECK.id],
    })).rejects.toThrow('Access Denied');

    expect(await controlPoint()).toMatchObject({ openaevScenarioId: WEEKLY_CHECK.id, goneAt: null, origin: 'rule' });
    expect(await db.select({ openaevScenarioId: openaevControlPoints.openaevScenarioId }).from(openaevControlPoints)).toEqual([{ openaevScenarioId: WEEKLY_CHECK.id }]);
  });

  it('marks gone a scenario deleted in OpenAEV at the next sync, its verdicts still counting', async () => {
    await sync();

    await sync([]);

    expect((await controlPoint())?.goneAt).toBeInstanceOf(Date);
    expect(await db.select({ origin: controlPointAttachments.origin }).from(controlPointAttachments)).toEqual([{ origin: 'rule' }]);
    expect(await counted()).toEqual({ passed: 2, failed: 1, inScope: 3 });
  });

  describe('the measurement rules screen', () => {
    const MONTHLY_CHECK_INPUT = { ...WEEKLY_CHECK_INPUT, openaevScenarioId: 'scenario-monthly', name: 'Monthly post-quantum check', tags: ['dmz'] };

    const recordMonthlyCheck = async () => {
      await services.withOrigin(connectorOrigin).controlPoints.recordControlPoints({
        connectorId, openaevTenantId: 'oaev-tenant', controlPoints: [MONTHLY_CHECK_INPUT], goneScenarioIds: [],
      });
      const [{ id }] = await db.select({ id: openaevControlPoints.id }).from(openaevControlPoints).where(eq(openaevControlPoints.openaevScenarioId, 'scenario-monthly'));
      return id;
    };

    const attachedToLayer = async () => (await admin().controlPoints.getControlPointsOfCapability(layerId))
      .map((point) => ({ name: point.name, origin: point.origin }));

    it('counts what each rule matches: the scenarios its conditions match, or the open findings of its kind', async () => {
      await sync();

      const rules = await admin().controlPoints.listMeasurementRulesWithMatches();

      expect(rules.find((rule) => rule.type === 'openaev_scenario' && rule.capabilityExternalId === 'DIT-PQC')?.matchCount).toBe(1);
      expect(rules.find((rule) => rule.type === 'openaev_scenario' && rule.capabilityExternalId === 'PATCH')?.matchCount).toBe(0);
      expect(rules.find((rule) => rule.misconfigurationKind === 'no_hybrid_key_exchange')?.matchCount).toBe(1);
      expect(rules.find((rule) => rule.misconfigurationKind === 'legacy_protocol')?.matchCount).toBe(0);
    });

    it('offers a scenario rule only what a control point may measure, a misconfiguration rule every control, and the tags and injectors read', async () => {
      await sync();

      const options = await admin().controlPoints.getMeasurementRuleOptions();

      expect(options.targets.openaevScenario).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: layerId, externalId: 'DIT-PQC', parentName: 'Data in Transit Encryption' }),
        expect.objectContaining({ externalId: 'PATCH', parentName: null }),
      ]));
      expect(options.targets.openaevScenario).toHaveLength(2);
      expect(options.targets.misconfiguration.map((target) => target.externalId)).toEqual(expect.arrayContaining(['DIT', 'DIT-PQC', 'PKI']));
      expect(options.tags).toEqual(['post-quantum']);
      expect(options.injectorTypes).toEqual(['openaev_nmap', 'openaev_nuclei', 'openaev_tls_pqc']);
    });

    it('previews the scenarios a rule would attach, apart from those a person attached or detached', async () => {
      await sync();
      const monthlyId = await recordMonthlyCheck();
      const conditions = { namePattern: '*post-quantum check', namePatternKind: 'glob' as const, tag: null, injectorType: null };

      expect(await admin().controlPoints.previewMeasurementRule({ ...conditions, capabilityId: layerId }, 50)).toMatchObject({
        total: 2, alreadyManual: 0, suppressed: 0, scenarios: [{ name: 'Monthly post-quantum check' }, { name: WEEKLY_CHECK.name }],
      });

      await admin().controlPoints.attachControlPoint({ controlPointId: monthlyId, capabilityId: layerId });
      await admin().controlPoints.detachControlPoint({ controlPointId: await weeklyCheckId(), capabilityId: layerId });
      expect(await admin().controlPoints.previewMeasurementRule({ ...conditions, capabilityId: layerId }, 50))
        .toMatchObject({ total: 0, alreadyManual: 1, suppressed: 1, scenarios: [] });
      expect((await admin().controlPoints.previewMeasurementRule({ ...conditions, tag: 'DMZ', capabilityId: null }, 50)).scenarios.map((scenario) => scenario.name))
        .toEqual(['Monthly post-quantum check']);

      await expect(admin().controlPoints.previewMeasurementRule({ ...conditions, namePattern: '(', namePatternKind: 'regex', capabilityId: null }, 50))
        .rejects.toThrow(MeasurementRuleRefusedError);
      await expect(admin().controlPoints.previewMeasurementRule({ namePattern: null, namePatternKind: null, tag: null, injectorType: null, capabilityId: null }, 50))
        .rejects.toThrow(MeasurementRuleRefusedError);
    });

    it('previews the open findings a misconfiguration rule counts, by asset', async () => {
      await sync();

      expect(await admin().controlPoints.previewMisconfigurationRule({ check: 'tls-pqc', kind: 'no_hybrid_key_exchange' }, 50)).toEqual({
        total: 1,
        findings: [expect.objectContaining({ supportingAssetId: assetIds.get('oaev-portal'), assetName: 'portal', port: 443 })],
      });
      expect(await admin().controlPoints.previewMisconfigurationRule({ check: 'tls-pqc', kind: 'legacy_protocol' }, 50)).toEqual({ total: 0, findings: [] });
    });

    it('says what a misconfiguration kind counts against: the layer its check measures with its control, another control, or nothing once disabled', async () => {
      const [{ id: traffic }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
      const { id: weakRuleId } = await admin().controlPoints.createMisconfigurationRule({
        name: 'Weak certificates on the post-quantum layer', capabilityId: layerId, enabled: true, check: 'tls-pqc', kind: 'weak_certificate',
      });
      const [{ id: certificates }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'PKI'));
      await admin().controlPoints.createMisconfigurationRule({
        name: 'Weak certificates', capabilityId: certificates, enabled: true, check: 'tls-pqc', kind: 'weak_certificate',
      });

      expect(await admin().controlPoints.getMisconfigurationTargets({ check: 'tls-pqc', kind: 'no_hybrid_key_exchange' })).toEqual([{
        ruleId: expect.any(String),
        ruleName: expect.any(String),
        capability: { id: layerId, externalId: 'DIT-PQC', name: expect.any(String) },
        control: { id: traffic, externalId: 'DIT', name: 'Data in Transit Encryption' },
        measured: true,
      }]);
      expect((await admin().controlPoints.getMisconfigurationTargets({ check: 'tls-pqc', kind: 'legacy_protocol' })))
        .toEqual([expect.objectContaining({ capability: expect.objectContaining({ externalId: 'DIT' }), control: null, measured: false })]);
      const [measured, ...others] = (await admin().controlPoints.getMisconfigurationTargets({ check: 'tls-pqc', kind: 'weak_certificate' }))
        .map(({ ruleName, measured: isMeasured }) => ({ ruleName, measured: isMeasured }));
      expect(measured).toEqual({ ruleName: 'Weak certificates on the post-quantum layer', measured: true });
      expect(others).toHaveLength(2);
      expect(others).toEqual(expect.arrayContaining([{ ruleName: 'Weak certificates', measured: false }, { ruleName: 'tls-pqc: weak certificate', measured: false }]));
      expect(await admin().controlPoints.getMisconfigurationTargets({ check: 'tls-pqc', kind: 'handshake_failed' })).toEqual([]);

      await admin().controlPoints.setMeasurementRuleEnabled(weakRuleId, false);
      expect((await admin().controlPoints.getMisconfigurationTargets({ check: 'tls-pqc', kind: 'weak_certificate' })).map(({ ruleName }) => ruleName).sort())
        .toEqual(['Weak certificates', 'tls-pqc: weak certificate'].sort());
    });

    it('detaches what a disabled rule attached and keeps what a person attached, then attaches it again once enabled', async () => {
      await sync();
      const monthlyId = await recordMonthlyCheck();
      await admin().controlPoints.attachControlPoint({ controlPointId: monthlyId, capabilityId: layerId });
      const rule = await defaultRule();

      await admin().controlPoints.setMeasurementRuleEnabled(rule.id, false);
      expect(await attachedToLayer()).toEqual([{ name: 'Monthly post-quantum check', origin: 'manual' }]);
      expect((await admin().controlPoints.listMeasurementRulesWithMatches()).find(({ id }) => id === rule.id)).toMatchObject({ enabled: false, matchCount: 2 });

      await admin().controlPoints.setMeasurementRuleEnabled(rule.id, true);
      expect(await attachedToLayer()).toEqual([
        { name: 'Monthly post-quantum check', origin: 'manual' },
        { name: WEEKLY_CHECK.name, origin: 'rule' },
      ]);
      await expect(admin().controlPoints.setMeasurementRuleEnabled(uuidv7(), false)).rejects.toThrow(MeasurementRuleNotFoundError);
    });

    it('keeps the scenarios and findings of another tenant out of the previews and options', async () => {
      await sync();
      const other = services.withOrigin((await createTenantWithAdmin(services)).origin).controlPoints;

      expect(await other.previewMeasurementRule({ namePattern: null, namePatternKind: null, tag: 'post-quantum', injectorType: null, capabilityId: null }, 50))
        .toMatchObject({ total: 0, scenarios: [] });
      expect(await other.previewMisconfigurationRule({ check: 'tls-pqc', kind: 'no_hybrid_key_exchange' }, 50)).toEqual({ total: 0, findings: [] });
      expect((await other.getMeasurementRuleOptions()).tags).toEqual([]);
      await admin().controlPoints.createMisconfigurationRule({ name: 'Weak certificates', capabilityId: layerId, enabled: true, check: 'tls-pqc', kind: 'weak_certificate' });
      expect((await other.getMisconfigurationTargets({ check: 'tls-pqc', kind: 'weak_certificate' })).map(({ ruleName }) => ruleName)).toEqual(['tls-pqc: weak certificate']);
      await expect(other.setMeasurementRuleEnabled((await defaultRule()).id, false)).rejects.toThrow(MeasurementRuleNotFoundError);
      expect((await defaultRule()).enabled).toBe(true);
    });
  });
});
