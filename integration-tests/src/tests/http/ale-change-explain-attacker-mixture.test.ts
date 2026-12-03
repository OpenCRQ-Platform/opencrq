import type { EventOrigin } from '@app/module';
import { threatAnalyses } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeAll, describe, expect, it } from 'vitest';
import { recomputeAttackOutcomeMixtures } from '../../helpers/attack-outcome-mixtures';
import { EXPOSED_ESTATE, runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { signInAsFirstAdmin } from '../../helpers/sign-in';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const ADMIN_EMAIL = 'admin@test.com';

interface WireEvent {
  category: string,
  moment: { kind: string, runId?: string },
  item: { kind: string, key: string },
  sentence: { key: string },
  values: { before: number | string | null, after: number | string | null } | null,
}

/**
 * The acceptance test of OpenCRQ-Platform/opencrq#461: the engine is deterministic for fixed inputs,
 * so a move of the attacker mixture between two runs is an input change the explainer attributes,
 * never a Monte Carlo balance; two runs over unchanged inputs list nothing.
 */
describe('What changed across an attacker-mixture change (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let riskScenarioId: string;
  let firstRunId: string;
  let repeatRunId: string;
  let mixedRunId: string;

  const getRunChanges = async (first: string, second: string): Promise<Array<WireEvent>> => {
    const res = await client.query('aleChangeExplain.getRunChanges', { riskScenarioId, firstRunId: first, secondRunId: second, timeZone: 'UTC' }, { tenantId });
    expect(res.status).toBe(200);
    return res.json.result.data.events;
  };

  beforeAll(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    const adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: ADMIN_EMAIL });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: tenantId, name: 'Mixture Tenant' }, adminId);
    const origin: EventOrigin = { type: 'client', userId: adminId, tenantId };

    ({ riskScenarioId } = await seedAttackRunScenario(services, origin, tenantId, EXPOSED_ESTATE));
    await recomputeAttackOutcomeMixtures(services, tenantId);
    ({ runId: firstRunId } = await runAttackRun(services, origin, riskScenarioId, tenantId));
    ({ runId: repeatRunId } = await runAttackRun(services, origin, riskScenarioId, tenantId));

    // The state actor pinned to the ransomware crew's class: the mixture keeps its actors and moves its class shares.
    const [stateActor] = await db.select({ id: threatAnalyses.id }).from(threatAnalyses).where(eq(threatAnalyses.stixId, 'intrusion-set--volt'));
    await services.withOrigin(origin).threatAnalyses.setActorClassOverride(stateActor.id, 'ransomware_operator');
    await recomputeAttackOutcomeMixtures(services, tenantId);
    ({ runId: mixedRunId } = await runAttackRun(services, origin, riskScenarioId, tenantId));
  }, 600_000);

  it('lists nothing between two runs over unchanged inputs', async () => {
    expect(await getRunChanges(firstRunId, repeatRunId)).toEqual([]);
  });

  it('lists the class shares the mixture moved as an input of the later run, with their shares before and after', async () => {
    const events = await getRunChanges(repeatRunId, mixedRunId);

    const shares = events.filter((event) => event.category === 'attacker-mixture' && event.item.kind === 'actor-class-share');
    expect(shares.map((event) => event.item.key).toSorted()).toEqual(['ransomware_operator', 'state_sponsored']);
    for (const event of shares) {
      expect(event.moment).toEqual({ kind: 'run', runId: mixedRunId });
      expect(event.values?.before).not.toEqual(event.values?.after);
    }
    expect(shares.find((event) => event.item.key === 'state_sponsored')?.values?.after).toBeNull();
  });

  it('never says the change is the Monte Carlo balance or an unattributed change', async () => {
    const events = await getRunChanges(repeatRunId, mixedRunId);

    expect(events.some((event) => event.item.kind === 'actor-class-share' && event.moment.kind === 'balance')).toBe(false);
    expect(events.some((event) => event.sentence.key === 'unattributed-change')).toBe(false);
  });
});
