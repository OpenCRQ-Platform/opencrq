import { schema } from '@app/module';
import { PAGE_BATCH_MAX_OPENS_PER_PAGE } from '@app/utils';
import { usageTelemetryHooks } from '@app/back/src/services/usage-telemetry/usage-hooks';
import { createCount } from '@app/back/src/services/usage-telemetry/create-count';
import { createPostgresUsageStorage } from '@app/back/src/services/usage-telemetry/usage-storage-postgres';
import type { FastifyInstance } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signInAsFirstAdmin } from '../../helpers/sign-in';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { createTestApp } from '../../setup/create-test-app';
import { db } from '../../setup/db';
import { testConnectorsConfig } from '../../setup/mock';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

/**
 * The hooks the features wire (`usageTelemetryHooks`), with the real counters on this database: what
 * the router decides to count, and what lands in the day rows.
 */
describe('usage telemetry counting (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  const errors: Array<unknown> = [];
  const writes: Array<Promise<unknown>> = [];
  let server: FastifyInstance;
  let refusing = false;
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let adminId: string;
  let organizationId: string;
  let attackOutcomeId: string;

  beforeAll(async () => {
    const real = createPostgresUsageStorage(db);
    const count = createCount({
      isEnabled: () => true,
      storage: () => ({
        ...real,
        increment: (series, options) => {
          const write = refusing ? Promise.reject(new Error('refused')) : real.increment(series, options);
          writes.push(write.catch(() => undefined));
          return write;
        },
      }),
      onError: (error) => errors.push(error),
    });
    server = await createTestApp(db, usageTelemetryHooks(count).appRouter);
  });

  afterAll(async () => {
    await server.close();
    delete testConnectorsConfig.microsoft_graph;
  });

  beforeEach(async () => {
    await truncateAllTables(db);
    errors.length = 0;
    writes.length = 0;
    refusing = false;
    client = createTrpcTestClient(server);
    adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: 'admin@test.com' });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: tenantId, name: 'Tenant' }, adminId);
    const origin = { type: 'client' as const, userId: adminId, tenantId };
    organizationId = uuidv7();
    await services.withOrigin(origin).organizations.createOrganizations([{ id: organizationId, name: 'Org' }]);
    attackOutcomeId = (await services.withOrigin(origin).attackOutcomes.getAttackOutcomes())[0].id;

    const serviceAccountId = uuidv7();
    await services.withOrigin(origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Bot' });
    await services.withOrigin(origin).integrationSettings.configureIntegration('microsoft_graph', serviceAccountId);
    testConnectorsConfig.microsoft_graph = { [tenantId]: { azure_tenant_id: 'a', client_id: 'b', client_secret: 'c' } };
  });

  const counted = async (): Promise<Record<string, number>> => {
    // The router does not await its counter but starts the write before it answers: every write the
    // calls above made is in `writes` by now, and a failure has been reported once it settles.
    await Promise.allSettled(writes);
    const rows = await db.select().from(schema.usageTelemetryCounters);
    return Object.fromEntries(rows.map(({ series, label, value }) => [label === '' ? series : `${series}:${label}`, value]));
  };

  const createScenario = async (): Promise<string> => {
    const id = uuidv7();
    const res = await client.mutation('riskScenarios.createRiskScenario', {
      id,
      organizationId,
      name: 'Scenario',
      description: null,
      attackOutcomeId,
      primaryAssetIds: [],
    }, { tenantId });
    expect(res.status).toBe(200);
    return id;
  };

  it('should count a risk scenario creation', async () => {
    await createScenario();

    expect(await counted()).toEqual({ risk_scenarios_created_by_day: 1 });
  });

  it('should count a simulation launch, and leave out the automatic first simulation of the UI', async () => {
    const riskScenarioId = await createScenario();

    await client.mutation('crqIndicators.enqueueSimulation', { riskScenarioId }, { tenantId });
    await client.mutation('crqIndicators.enqueueSimulation', { riskScenarioId, onlyIfNoRun: true }, { tenantId });

    expect(await counted()).toMatchObject({ crq_simulations_launched_by_day: 1 });
  });

  it('should count no simulation launch for a scenario that matches nothing', async () => {
    await createScenario();

    const res = await client.mutation('crqIndicators.enqueueSimulation', { riskScenarioId: uuidv7() }, { tenantId });

    expect(res.status).toBe(404);
    expect(await counted()).toEqual({ risk_scenarios_created_by_day: 1 });
  });

  it('should count every Sync now click, one folded into a run still queued included', async () => {
    const first = await client.mutation('connectors.syncNow', { source: 'microsoft_graph' }, { tenantId });
    const second = await client.mutation('connectors.syncNow', { source: 'microsoft_graph' }, { tenantId });

    expect(second.json.result.data.jobId).toBe(first.json.result.data.jobId);
    expect(await counted()).toEqual({ connector_syncs_launched_by_day: 2 });
  });

  it('should leave the request alone when the database refuses the increment', async () => {
    refusing = true;

    const res = await client.mutation('riskScenarios.createRiskScenario', {
      id: uuidv7(),
      organizationId,
      name: 'Scenario',
      description: null,
      attackOutcomeId,
      primaryAssetIds: [],
    }, { tenantId });
    await counted();

    expect(res.status).toBe(200);
    expect(errors).toHaveLength(1);
  });

  it('should count one edit per request, whichever procedure changes the scenario and however many fields, and none for a refused one', async () => {
    const riskScenarioId = await createScenario();

    await client.mutation('riskScenarios.updateRiskScenario', { id: riskScenarioId, name: 'Renamed', description: 'Edited' }, { tenantId });
    await client.mutation('riskScenarios.updateRiskScenario', { id: riskScenarioId, name: '' }, { tenantId });
    await client.mutation('riskScenarios.setRiskTolerance', { riskScenarioId, tolerance: null }, { tenantId });
    await client.mutation('crqIndicators.setTefMode', { riskScenarioId, tefMode: 'manual' }, { tenantId });

    expect(await counted()).toEqual({ risk_scenarios_created_by_day: 1, risk_scenarios_updated_by_day: 3 });
  });

  it('should count no edit for a scenario that matches nothing, whichever procedure is asked', async () => {
    await createScenario();
    const missing = uuidv7();
    const [lossDriver] = await services.withOrigin({ type: 'client', userId: adminId, tenantId }).lossDrivers.getLossDrivers();

    await client.mutation('riskScenarios.updateRiskScenario', { id: missing, name: 'Renamed' }, { tenantId });
    await client.mutation('riskScenarios.setRiskTolerance', { riskScenarioId: missing, tolerance: null }, { tenantId });
    await client.mutation('crqIndicators.setTefMode', { riskScenarioId: missing, tefMode: 'manual' }, { tenantId });
    await client.mutation('crqIndicators.upsertTefInput', { riskScenarioId: missing, min: 0.2, likely: 0.5, max: 2 }, { tenantId });
    await client.mutation('scenarioLossEstimates.upsertScenarioLossEstimates', {
      riskScenarioId: missing,
      estimates: [{ lossDriverId: lossDriver.id, action: 'set', minValue: 10_000, likelyValue: 20_000, maxValue: 40_000 }],
      updatedAt: null,
      rowCount: 0,
    }, { tenantId });

    expect(await counted()).toEqual({ risk_scenarios_created_by_day: 1 });
  });

  it('should count no edit for a scenario of another tenant, which the policies hide', async () => {
    const otherTenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: otherTenantId, name: 'Other' }, adminId);
    const otherOrigin = { type: 'client' as const, userId: adminId, tenantId: otherTenantId };
    const otherOrganizationId = uuidv7();
    await services.withOrigin(otherOrigin).organizations.createOrganizations([{ id: otherOrganizationId, name: 'Other org' }]);
    const otherScenarioId = uuidv7();
    await services.withOrigin(otherOrigin).riskScenarios.createRiskScenario({
      id: otherScenarioId,
      organizationId: otherOrganizationId,
      name: 'Theirs',
      description: null,
      attackOutcomeId: (await services.withOrigin(otherOrigin).attackOutcomes.getAttackOutcomes())[0].id,
      primaryAssetIds: [],
    });

    await client.mutation('riskScenarios.updateRiskScenario', { id: otherScenarioId, name: 'Taken' }, { tenantId });

    expect(await counted()).toEqual({});
    expect((await services.withOrigin(otherOrigin).riskScenarios.getRiskScenario(otherScenarioId))?.name).toBe('Theirs');
  });

  it('should count the hand-entered frequency and loss estimates of a scenario as edits too', async () => {
    const riskScenarioId = await createScenario();
    const [lossDriver] = await services.withOrigin({ type: 'client', userId: adminId, tenantId }).lossDrivers.getLossDrivers();

    await client.mutation('crqIndicators.upsertTefInput', { riskScenarioId, min: 0.2, likely: 0.5, max: 2 }, { tenantId });
    await client.mutation('scenarioLossEstimates.upsertScenarioLossEstimates', {
      riskScenarioId,
      estimates: [{ lossDriverId: lossDriver.id, action: 'set', minValue: 10_000, likelyValue: 20_000, maxValue: 40_000 }],
      updatedAt: null,
      rowCount: 0,
    }, { tenantId });

    expect(await counted()).toEqual({ risk_scenarios_created_by_day: 1, risk_scenarios_updated_by_day: 2 });
  });

  describe('pages opened', () => {
    const PAGE = '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/overview';

    it('should add each page of a batch to its own row, a page named twice once', async () => {
      const res = await client.mutation('usageTelemetry.recordPageOpens', {
        pages: [{ page: PAGE, count: 3 }, { page: '/platform/security', count: 1 }, { page: PAGE, count: 2 }],
      });

      expect(res.status).toBe(200);
      expect(await counted()).toEqual({ [`pages_opened_by_day:${PAGE}`]: 5, 'pages_opened_by_day:/platform/security': 1 });
    });

    it('should refuse a batch naming a page outside the closed list, and write nothing of it', async () => {
      const res = await client.mutation('usageTelemetry.recordPageOpens', {
        pages: [{ page: PAGE, count: 1 }, { page: '/$tenantId/some-tenant/risk-scenarios/0192-abc', count: 1 }],
      });

      expect(res.status).toBe(400);
      expect(await counted()).toEqual({});
    });

    it('should refuse the pages the browser never sends, outside the signed-in layout', async () => {
      for (const page of ['/login', '/join/$token']) {
        const res = await client.mutation('usageTelemetry.recordPageOpens', { pages: [{ page, count: 1 }] });

        expect(res.status).toBe(400);
      }
      expect(await counted()).toEqual({});
    });

    it('should add at most the cap to a page whatever the count sent', async () => {
      await client.mutation('usageTelemetry.recordPageOpens', { pages: [{ page: PAGE, count: 1_000_000 }] });

      expect(await counted()).toEqual({ [`pages_opened_by_day:${PAGE}`]: PAGE_BATCH_MAX_OPENS_PER_PAGE });
    });

    it('should refuse a call without a session', async () => {
      const anonymous = createTrpcTestClient(server);

      const res = await anonymous.mutation('usageTelemetry.recordPageOpens', { pages: [{ page: PAGE, count: 1 }] });

      expect(res.status).toBe(401);
      expect(await counted()).toEqual({});
    });
  });
});
