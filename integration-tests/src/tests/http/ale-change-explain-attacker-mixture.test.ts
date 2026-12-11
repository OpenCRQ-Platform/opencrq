import type { EventOrigin } from '@app/module';
import { crqIndicatorGroupScores, crqIndicatorRuns, threatAnalyses } from '@app/module';
import { asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeAll, describe, expect, it } from 'vitest';
import { recomputeAttackOutcomeMixtures } from '../../helpers/attack-outcome-mixtures';
import { buildActor, EXPOSED_ESTATE, runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { signInAsFirstAdmin } from '../../helpers/sign-in';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const ADMIN_EMAIL = 'admin@test.com';

/** The techniques the scenario's walk plays, every one of them, as the ransomware crew does. */
const WHOLE_WALK = [
  'T1566', 'T1190', 'T1078', 'T1059', 'T1047', 'T1547', 'T1136', 'T1068', 'T1548', 'T1027', 'T1070',
  'T1562', 'T1553', 'T1003', 'T1110', 'T1018', 'T1082', 'T1021', 'T1570', 'T1071', 'T1105', 'T1486',
];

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
  let nudgedRunId: string;
  let shiftedRunId: string;
  let widenedRunId: string;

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

    // Two more runs over the mixed inputs, whose stored figures are then moved as a step the inputs do not show.
    ({ runId: nudgedRunId } = await runAttackRun(services, origin, riskScenarioId, tenantId));
    ({ runId: shiftedRunId } = await runAttackRun(services, origin, riskScenarioId, tenantId));
    const [mixed] = await db.select({ aleMean: crqIndicatorRuns.aleMean }).from(crqIndicatorRuns).where(eq(crqIndicatorRuns.id, mixedRunId));
    // 0.2%: past the 0.1% step threshold, yet a move the page's compact rounding can swallow.
    await db.update(crqIndicatorRuns).set({ aleMean: mixed.aleMean! * 1.002 }).where(eq(crqIndicatorRuns.id, nudgedRunId));
    await db.update(crqIndicatorRuns).set({
      aleMean: sql`${crqIndicatorRuns.aleMean} * 1.4`,
      vulnerabilityMean: sql`${crqIndicatorRuns.vulnerabilityMean} * 1.5`,
      vulnerabilityP50: sql`${crqIndicatorRuns.vulnerabilityP50} * 1.5`,
    }).where(eq(crqIndicatorRuns.id, shiftedRunId));
    // A third of a point added to one actor's share: a class-share move far too small to carry the step.
    const [moved] = await db.select({ id: crqIndicatorGroupScores.id }).from(crqIndicatorGroupScores)
      .where(eq(crqIndicatorGroupScores.runId, shiftedRunId)).orderBy(asc(crqIndicatorGroupScores.id)).limit(1);
    await db.update(crqIndicatorGroupScores).set({ share: sql`${crqIndicatorGroupScores.share} + 0.003` }).where(eq(crqIndicatorGroupScores.id, moved.id));

    // The state actor, which played every other technique of the walk, learns them all with its class
    // kept: a change inside the mixture that the class shares do not see.
    await services.withOrigin(origin).threatAnalyses.ingestBundle([buildActor('volt', 'State actor', WHOLE_WALK)], tenantId, 'stix-import');
    await recomputeAttackOutcomeMixtures(services, tenantId);
    ({ runId: widenedRunId } = await runAttackRun(services, origin, riskScenarioId, tenantId));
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

  // The acceptance tests of OpenCRQ-Platform/opencrq#704: a deterministic step the resolved inputs do
  // not explain is said as such, its figures hung on the later run, never a Monte Carlo balance.

  it('names the repertoire change of an actor whose class did not move, never a balance alone', async () => {
    const events = await getRunChanges(shiftedRunId, widenedRunId);

    const repertoire = events.filter((event) => event.category === 'attacker-mixture' && event.item.key === 'threat-repertoire');
    expect(repertoire).toHaveLength(1);
    expect(repertoire[0].sentence.key).toBe('threat-repertoire-changed');
    expect(repertoire[0].moment).toEqual({ kind: 'run', runId: widenedRunId });
  });

  it('lists an ALE move under the printed rounding as an unattributed change, not an empty list', async () => {
    const events = await getRunChanges(mixedRunId, nudgedRunId);

    const unattributed = events.filter((event) => event.sentence.key === 'unattributed-change');
    expect(unattributed).toHaveLength(1);
    expect(unattributed[0].moment).toEqual({ kind: 'run', runId: nudgedRunId });
    expect(events.some((event) => event.moment.kind === 'balance')).toBe(false);
  });

  it('lists a large step beside a third-of-a-point class-share move as unattributed, its figures on the later run', async () => {
    const events = await getRunChanges(nudgedRunId, shiftedRunId);

    expect(events.some((event) => event.item.kind === 'actor-class-share')).toBe(true);
    expect(events.some((event) => event.sentence.key === 'unattributed-change')).toBe(true);
    expect(events.some((event) => event.category === 'run-results' && event.moment.kind === 'balance')).toBe(false);
  });

  it('still lists nothing between two runs over unchanged inputs', async () => {
    expect(await getRunChanges(firstRunId, repeatRunId)).toEqual([]);
  });
});
