import type { CheckVerdictInput, ControlPointInput, EventOrigin, MisconfigurationKind } from '@app/module';
import { controlCapabilities, controlPointSuppressions, openaevControlPoints } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const OPENAEV_TENANT = 'openaev-tenant';

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);

const scenarioInput = (overrides: Partial<ControlPointInput> = {}): ControlPointInput => ({
  openaevScenarioId: 'scenario-weekly',
  name: 'Weekly post-quantum check',
  tags: [],
  injectorTypes: ['openaev_tls_pqc'],
  recurrence: '0 0 6 * * 1',
  recurrenceStart: null,
  recurrenceEnd: null,
  lastSimulationId: null,
  lastRunAt: null,
  ...overrides,
});

/**
 * A control's Control points tab: the OpenAEV scenarios measuring it and its layers with their last
 * run, the drawer of one of them, the one-off tests that counted and the scenarios left to attach.
 */
describe('the control points of a control', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let ditId: string;
  let layerId: string;

  const scoped = () => services.withOrigin(adminOrigin).controlPoints;

  const recordScenarios = (controlPoints: Array<ControlPointInput>, goneScenarioIds: Array<string> = []) =>
    services.withOrigin(connectorOrigin).controlPoints.recordControlPoints({ connectorId, openaevTenantId: OPENAEV_TENANT, controlPoints, goneScenarioIds });

  const pointIdOf = async (openaevScenarioId: string): Promise<string> =>
    (await db.select({ id: openaevControlPoints.id }).from(openaevControlPoints).where(eq(openaevControlPoints.openaevScenarioId, openaevScenarioId)))[0].id;

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host' });
    return id;
  };

  const verdict = (
    supportingAssetId: string,
    run: { injectId: string, simulationId: string | null, openaevScenarioId: string | null, checkedAt: Date },
    value: CheckVerdictInput['verdict'],
    misconfigurationKinds?: Array<MisconfigurationKind>,
  ): CheckVerdictInput => ({
    ...run,
    supportingAssetId,
    openaevAssetId: `oaev-${supportingAssetId}`,
    checkName: 'tls-pqc',
    verdict: value,
    source: 'trace',
    misconfigurationKinds,
  });

  const record = (verdicts: Array<CheckVerdictInput>) =>
    services.withOrigin(connectorOrigin).openaevConnector.recordCheckVerdicts({ connectorId, verdicts });

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    const capabilities = await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities);
    ditId = capabilities.find((capability) => capability.externalId === 'DIT')!.id;
    layerId = capabilities.find((capability) => capability.externalId === 'DIT-PQC')!.id;
  });

  describe('measured by a weekly scenario run twice and by an atomic testing', () => {
    const lastWeek = daysAgo(9);
    const thisWeek = daysAgo(2);
    const oldRun = { injectId: 'inject-old', simulationId: 'simulation-old', openaevScenarioId: 'scenario-weekly', checkedAt: lastWeek };
    const newRun = { injectId: 'inject-new', simulationId: 'simulation-new', openaevScenarioId: 'scenario-weekly', checkedAt: thisWeek };
    const atomicTesting = { injectId: 'inject-atomic', simulationId: null, openaevScenarioId: null, checkedAt: thisWeek };
    const oldAtomicTesting = { injectId: 'inject-atomic-old', simulationId: null, openaevScenarioId: null, checkedAt: daysAgo(40) };
    let portal: string;
    let gateway: string;
    let archive: string;

    beforeEach(async () => {
      [portal, gateway, archive] = await Promise.all([createAsset('portal'), createAsset('gateway'), createAsset('archive')]);
      await recordScenarios([scenarioInput({ lastSimulationId: 'simulation-new', lastRunAt: thisWeek })]);
      await record([
        verdict(portal, oldRun, 'failed', ['no_hybrid_key_exchange']),
        verdict(portal, newRun, 'passed', []),
        verdict(gateway, newRun, 'failed', ['no_hybrid_key_exchange', 'no_tls13']),
        verdict(archive, newRun, 'skipped'),
        verdict(archive, atomicTesting, 'passed', []),
        verdict(gateway, oldAtomicTesting, 'failed', ['no_hybrid_key_exchange']),
      ]);
    });

    it('lists the layer\'s control point on the control, with its origin, its last run and its next one', async () => {
      const points = await scoped().getControlPointsOfCapability(ditId);

      expect(points).toHaveLength(1);
      const [point] = points;
      expect(point).toMatchObject({
        name: 'Weekly post-quantum check',
        origin: 'rule',
        rule: { name: 'Scenarios running the tls-pqc check' },
        capability: { id: layerId, externalId: 'DIT-PQC' },
        lastRun: { simulationId: 'simulation-new', assets: 3, passed: 1, failed: 1, skipped: 1 },
      });
      expect(point.nextRunAt).not.toBeNull();
      expect(point.nextRunAt?.getUTCDay()).toBe(1);
      expect(point.nextRunAt?.getUTCHours()).toBe(6);
      expect(await scoped().getControlPointsOfCapability(layerId)).toHaveLength(1);
    });

    it('gives the runs of a control point newest first and its last run asset by asset, failing assets first', async () => {
      const runs = await scoped().getControlPointRuns(await pointIdOf('scenario-weekly'), 50);

      expect(runs?.runs).toEqual([
        { simulationId: 'simulation-new', ranAt: thisWeek, assets: 3, passed: 1, failed: 1, skipped: 1 },
        { simulationId: 'simulation-old', ranAt: lastWeek, assets: 1, passed: 0, failed: 1, skipped: 0 },
      ]);
      expect(runs?.lastRunAssets.map(({ name, verdict: value, misconfigurationKinds, injectId, simulationId }) =>
        ({ name, verdict: value, misconfigurationKinds, injectId, simulationId }))).toEqual([
        { name: 'gateway', verdict: 'failed', misconfigurationKinds: ['no_hybrid_key_exchange', 'no_tls13'], injectId: 'inject-new', simulationId: 'simulation-new' },
        { name: 'archive', verdict: 'skipped', misconfigurationKinds: null, injectId: 'inject-new', simulationId: 'simulation-new' },
        { name: 'portal', verdict: 'passed', misconfigurationKinds: [], injectId: 'inject-new', simulationId: 'simulation-new' },
      ]);
    });

    it('lists the atomic testings as one-off tests of the control, never a simulation of a scenario', async () => {
      expect((await scoped().getOneOffTestsOfCapability(ditId, 50)).map((test) => test.injectId)).toEqual(['inject-atomic', 'inject-atomic-old']);
    });

    it('leaves out a one-off test older than the tenant\'s validity of a test result, which no longer counts', async () => {
      await services.withOrigin(adminOrigin).crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });

      expect(await scoped().getOneOffTestsOfCapability(ditId, 50)).toEqual([{
        injectId: 'inject-atomic',
        openaevTenantId: null,
        checkedAt: thisWeek,
        injectGone: false,
        assets: 1,
        passed: 1,
        failed: 0,
        skipped: 0,
        onlyAsset: { openaevAssetId: `oaev-${archive}`, openaevAssetIsEndpoint: false },
      }]);
    });

    it('keeps the control points, their runs and the one-off tests out of another tenant\'s reach', async () => {
      const other = services.withOrigin((await createTenantWithAdmin(services)).origin).controlPoints;

      expect(await other.getControlPointsOfCapability(ditId)).toEqual([]);
      expect(await other.getControlPointRuns(await pointIdOf('scenario-weekly'), 50)).toBeNull();
      expect(await other.getOneOffTestsOfCapability(ditId, 50)).toEqual([]);
      expect(await other.listAttachableControlPoints({ capabilityId: layerId, search: '' }, 50)).toEqual([]);
    });

    it('reads only the latest runs a drawer asks for', async () => {
      const runs = await scoped().getControlPointRuns(await pointIdOf('scenario-weekly'), 1);

      expect(runs?.runs.map((run) => run.simulationId)).toEqual(['simulation-new']);
      expect(runs?.lastRunAssets).toHaveLength(3);
    });
  });

  it('leaves a pair no one attached unsuppressed when it is detached, so a rule can still attach it', async () => {
    await recordScenarios([scenarioInput({ injectorTypes: ['openaev_nmap'] })]);
    const controlPointId = await pointIdOf('scenario-weekly');

    await scoped().detachControlPoint({ controlPointId, capabilityId: layerId });
    expect(await db.select().from(controlPointSuppressions)).toEqual([]);

    await recordScenarios([scenarioInput()]);
    expect((await scoped().getControlPointsOfCapability(layerId)).map((point) => point.origin)).toEqual(['rule']);
  });

  it('offers to attach the scenarios still in OpenAEV that do not measure the target yet, searched by name', async () => {
    await recordScenarios([
      scenarioInput(),
      scenarioInput({ openaevScenarioId: 'scenario-dmz', name: 'Contrôle DMZ', injectorTypes: ['openaev_nmap'] }),
      scenarioInput({ openaevScenarioId: 'scenario-gone', name: 'Retired DMZ check', injectorTypes: ['openaev_nmap'] }),
    ]);
    await recordScenarios([], ['scenario-gone']);

    const attachable = await scoped().listAttachableControlPoints({ capabilityId: layerId, search: '' }, 50);
    expect(attachable.map((scenario) => scenario.name)).toEqual(['Contrôle DMZ']);
    expect(await scoped().listAttachableControlPoints({ capabilityId: layerId, search: 'controle' }, 50)).toHaveLength(1);
    expect(await scoped().listAttachableControlPoints({ capabilityId: layerId, search: 'backup' }, 50)).toEqual([]);

    await scoped().attachControlPoint({ controlPointId: await pointIdOf('scenario-dmz'), capabilityId: layerId });
    expect(await scoped().listAttachableControlPoints({ capabilityId: layerId, search: '' }, 50)).toEqual([]);
    expect((await scoped().getControlPointsOfCapability(ditId)).map((point) => ({ name: point.name, origin: point.origin, lastRun: point.lastRun }))).toEqual([
      { name: 'Contrôle DMZ', origin: 'manual', lastRun: null },
      { name: 'Weekly post-quantum check', origin: 'rule', lastRun: null },
    ]);
  });
});
