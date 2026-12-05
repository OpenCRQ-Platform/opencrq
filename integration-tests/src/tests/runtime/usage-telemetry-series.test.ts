import type { EventOrigin } from '@app/module';
import { crqIndicatorRuns, openctiConnectorSettings, schema } from '@app/module';
import { readInventory } from '@app/back/src/features/usage-telemetry-sender/usage-inventory';
import { LABELLED_GAUGES, labelledReadsOf } from '@app/back/src/features/usage-telemetry-sender/usage-labelled-gauges';
import { createPostgresUsageStorage } from '@app/back/src/services/usage-telemetry/usage-storage-postgres';
import { readQuantifiedScenariosByDay } from '@app/back/src/services/usage-telemetry/usage-read-backs';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAdminUser, createTenant } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);
const storage = createPostgresUsageStorage(db);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const utcDay = (date: Date) => date.toISOString().slice(0, 10);

describe('Usage telemetry series (PostgreSQL)', () => {
  let adminId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    adminId = (await createAdminUser(services)).userId;
  });

  const originOf = (tenantId: string): EventOrigin => ({ type: 'client', userId: adminId, tenantId });

  const createScenario = async (tenantId: string): Promise<string> => {
    const origin = originOf(tenantId);
    const organizationId = uuidv7();
    await services.withOrigin(origin).organizations.createOrganizations([{ id: organizationId, name: 'Scope' }]);
    const [attackOutcome] = await services.withOrigin(origin).attackOutcomes.getAttackOutcomes();
    const id = uuidv7();
    await services.withOrigin(origin).riskScenarios.createRiskScenario({
      id, organizationId, name: 'Scenario', description: null, attackOutcomeId: attackOutcome.id, primaryAssetIds: [],
    });
    return id;
  };

  const insertRun = async (riskScenarioId: string, createdAt: Date, { priced = true }: { priced?: boolean } = {}) => {
    await db.insert(crqIndicatorRuns).values({
      id: uuidv7(),
      riskScenarioId,
      createdAt,
      iterations: 1000,
      vulnerabilityP5: 0.1,
      vulnerabilityP50: 0.2,
      vulnerabilityP95: 0.3,
      lefMean: 2,
      aleMean: priced ? 100 : null,
      techniqueCount: 10,
      coveredTechniqueCount: 4,
    });
  };

  describe('labelled counters', () => {
    it('should keep one row per label and read each back with its label', async () => {
      await storage.increment('pages_opened_by_day', { label: '/a', by: 3 });
      await storage.increment('pages_opened_by_day', { label: '/a' });
      await storage.increment('pages_opened_by_day', { label: '/b' });
      await storage.increment('user_sign_ins_by_day');

      expect(await storage.readDays('pages_opened_by_day', 30)).toEqual([
        { day: utcDay(new Date()), value: 4, label: '/a' },
        { day: utcDay(new Date()), value: 1, label: '/b' },
      ]);
      expect(await storage.readDays('user_sign_ins_by_day', 30)).toEqual([{ day: utcDay(new Date()), value: 1 }]);
    });
  });

  describe('risk_scenarios_quantified_by_day', () => {
    it('should count a scenario on the day of its first run only, and leave out a first run older than the export', async () => {
      const tenantId = await createTenant(services, adminId);
      const today = await createScenario(tenantId);
      const earlier = await createScenario(tenantId);
      const old = await createScenario(tenantId);
      await createScenario(tenantId);
      await insertRun(today, daysAgo(0));
      await insertRun(today, daysAgo(0));
      await insertRun(earlier, daysAgo(3));
      await insertRun(earlier, daysAgo(0));
      await insertRun(old, daysAgo(40));
      await insertRun(old, daysAgo(1));

      const days = await readQuantifiedScenariosByDay(db);

      expect(days).toEqual([
        { day: utcDay(daysAgo(3)), value: 1 },
        { day: utcDay(daysAgo(0)), value: 1 },
      ]);
    });
  });

  describe('risk_scenarios_quantified_by_day, runs with no figure', () => {
    it('should count a scenario on the day of its first run that priced it, and not at all while none did', async () => {
      const tenantId = await createTenant(services, adminId);
      const priced = await createScenario(tenantId);
      const never = await createScenario(tenantId);
      await insertRun(priced, daysAgo(3), { priced: false });
      await insertRun(priced, daysAgo(1));
      await insertRun(never, daysAgo(2), { priced: false });

      expect(await readQuantifiedScenariosByDay(db)).toEqual([{ day: utcDay(daysAgo(1)), value: 1 }]);
    });
  });

  describe('tenants_by_time_to_first_scenario_count', () => {
    const gauge = LABELLED_GAUGES.find(({ name }) => name === 'tenants_by_time_to_first_scenario_count');
    // Every range is sent, an empty one at 0, as the wizard gauges send theirs.
    const rangeCounts = (counts: Record<string, number>) =>
      ['under_1h', 'under_1d', 'under_7d', 'under_30d', 'over_30d'].map((range) => ({ attributes: { range }, value: counts[range] ?? 0 }));

    it('should count a tenant once, in the range holding the delay to its first scenario', async () => {
      const tenantId = await createTenant(services, adminId);
      await db.update(schema.tenants).set({ createdAt: daysAgo(10) }).where(eq(schema.tenants.id, tenantId));
      const first = await createScenario(tenantId);
      const second = await createScenario(tenantId);
      await insertRun(first, daysAgo(5));
      await insertRun(second, daysAgo(8));
      await insertRun(second, daysAgo(1));

      expect(await gauge?.read(db, labelledReadsOf(db))).toEqual(rangeCounts({ under_7d: 1 }));
    });

    it('should time a tenant to the first run that priced a scenario, not to an earlier run with no figure', async () => {
      const tenantId = await createTenant(services, adminId);
      await db.update(schema.tenants).set({ createdAt: daysAgo(10) }).where(eq(schema.tenants.id, tenantId));
      const scenario = await createScenario(tenantId);
      await insertRun(scenario, daysAgo(9.5), { priced: false });
      await insertRun(scenario, daysAgo(2));

      expect(await gauge?.read(db, labelledReadsOf(db))).toEqual(rangeCounts({ under_30d: 1 }));
    });

    it('should leave out a tenant with no creation date and one with no quantified scenario', async () => {
      const undated = await createTenant(services, adminId);
      await db.update(schema.tenants).set({ createdAt: null }).where(eq(schema.tenants.id, undated));
      await insertRun(await createScenario(undated), daysAgo(1));
      const idle = await createTenant(services, adminId);
      await db.update(schema.tenants).set({ createdAt: daysAgo(3) }).where(eq(schema.tenants.id, idle));
      await createScenario(idle);

      expect(await gauge?.read(db, labelledReadsOf(db))).toEqual(rangeCounts({}));
    });
  });

  describe('counts', () => {
    const valueOf = async (name: string, workerStaleAfterSeconds = 30) =>
      (await readInventory(db, undefined, { workerStaleAfterSeconds })).find((count) => count.name === name)?.value;

    const insertUser = async (xtmSubject: string | null, lastSignedInAt: Date | null) => {
      const id = uuidv7();
      await db.insert(schema.users).values({ id, email: `${id}@example.com`, xtmSubject, lastSignedInAt });
    };

    it('should count the users who signed in within 7 and 30 days, and no pending account', async () => {
      await insertUser('sub-6', daysAgo(6));
      await insertUser('sub-8', daysAgo(8));
      await insertUser('sub-29', daysAgo(29));
      await insertUser('sub-31', daysAgo(31));
      await insertUser(null, daysAgo(1));
      await insertUser('sub-never', null);

      expect(await valueOf('active_users_7d_count')).toBe(1);
      expect(await valueOf('active_users_30d_count')).toBe(3);
    });

    it('should count a worker with a recent heartbeat and not one that stopped', async () => {
      await db.insert(schema.workers).values([
        { id: uuidv7(), processName: 'worker' },
        { id: uuidv7(), processName: 'worker', heartbeatAt: sql`now() - interval '5 minutes'` },
      ]);

      expect(await valueOf('running_workers_count')).toBe(1);
      expect(await valueOf('running_workers_count', 600)).toBe(2);
    });

    it('should count the tenants whose OpenCTI connection is enabled', async () => {
      const enabledTenant = await createTenant(services, adminId);
      const disabledTenant = await createTenant(services, adminId);
      await db.insert(openctiConnectorSettings).values([
        { id: uuidv7(), tenantId: enabledTenant, enabled: true },
        { id: uuidv7(), tenantId: disabledTenant, enabled: false, authFailedAt: new Date() },
      ]);

      expect(await valueOf('opencti_connections_count')).toBe(1);
    });
  });

  describe('Get started wizards', () => {
    const byStep = LABELLED_GAUGES.find(({ name }) => name === 'get_started_wizards_by_step_count');
    const byStepsDone = LABELLED_GAUGES.find(({ name }) => name === 'get_started_wizards_by_steps_done_count');

    it('should count a wizard with the Company step done once among those with Company done and once among those with one step done', async () => {
      const tenantId = await createTenant(services, adminId, { provisionOnboarding: true });
      const origin = originOf(tenantId);
      const [scope] = await services.withOrigin(origin).organizations.getOrganizations();
      const [sector] = await services.withOrigin(origin).sectors.getSectors();
      const [country] = await services.withOrigin(origin).countries.getCountries();
      await services.withOrigin(origin).organizations.updateOrganization(scope.id, { sectorId: sector.id, countryIds: [country.id] });

      const reads = labelledReadsOf(db);
      const steps = await byStep?.read(db, reads);
      const funnel = await byStepsDone?.read(db, reads);

      expect(steps?.find(({ attributes }) => attributes.step === 'company' && attributes.status === 'done')?.value).toBe(1);
      expect(steps?.filter(({ attributes }) => attributes.step !== 'company').every(({ value }) => value === 0)).toBe(true);
      expect(funnel?.map(({ attributes, value }) => [attributes.steps_done, value])).toEqual([
        ['0', 0], ['1', 1], ['2', 0], ['3', 0], ['4', 0], ['5', 0], ['6', 0], ['7', 0], ['8', 0],
      ]);
    });

    it('should carry only step names, statuses and counts: no tenant, user or name', async () => {
      await createTenant(services, adminId, { provisionOnboarding: true });

      const reads = labelledReadsOf(db);
      const points = [...(await byStep?.read(db, reads) ?? []), ...(await byStepsDone?.read(db, reads) ?? [])];

      for (const { attributes } of points) {
        expect(Object.keys(attributes).every((key) => ['step', 'status', 'steps_done'].includes(key))).toBe(true);
      }
    });
  });
});
