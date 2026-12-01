import { schema } from '@app/module';
import { usageTelemetryHooks } from '@app/back/src/features/app-router/usage-telemetry-hooks';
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
  let organizationId: string;
  let attackOutcomeId: string;

  beforeAll(async () => {
    const real = createPostgresUsageStorage(db);
    const count = createCount({
      isEnabled: () => true,
      storage: () => ({
        ...real,
        increment: (series) => {
          const write = refusing ? Promise.reject(new Error('refused')) : real.increment(series);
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
    const adminId = uuidv7();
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
    return Object.fromEntries(rows.map(({ series, value }) => [series, value]));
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
});
