import type { DrizzleDB, OnboardingSteps } from '@app/module';
import { ONBOARDING_STEPS, schema, STEPS_THAT_CAN_START } from '@app/module';
import { sql } from 'drizzle-orm';
import type { InventoryCount } from './usage-inventory';
import { readWizardStepStatuses } from '../../services/usage-telemetry/usage-wizard-facts';

/**
 * Gauges that split a cross-tenant total by a product dimension (a step, a duration range), never by
 * a tenant, a user or a name.
 */
export interface LabelledGaugeDefinition {
  name: string,
  description: string,
  read: (db: DrizzleDB, reads: LabelledReads) => Promise<Array<{ attributes: Record<string, string>, value: number }>>,
}

/** What several gauges derive from, read once per export however many gauges ask. */
export interface LabelledReads {
  wizards: () => Promise<Array<OnboardingSteps>>,
}

export const labelledReadsOf = (db: DrizzleDB): LabelledReads => {
  let wizards: Promise<Array<OnboardingSteps>> | undefined;
  return { wizards: () => (wizards ??= readWizardStepStatuses(db)) };
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The ranges of the time from a tenant's creation to its first quantified scenario, each an upper bound. */
export const FIRST_SCENARIO_RANGES = [
  { range: 'under_1h', belowMs: HOUR_MS },
  { range: 'under_1d', belowMs: DAY_MS },
  { range: 'under_7d', belowMs: 7 * DAY_MS },
  { range: 'under_30d', belowMs: 30 * DAY_MS },
  { range: 'over_30d', belowMs: Infinity },
] as const;

export const firstScenarioRangeOf = (elapsedMs: number): string =>
  (FIRST_SCENARIO_RANGES.find(({ belowMs }) => elapsedMs < belowMs) ?? FIRST_SCENARIO_RANGES[FIRST_SCENARIO_RANGES.length - 1]).range;

const tally = (keys: Array<string>): Map<string, number> => {
  const tallied = new Map<string, number>();
  for (const key of keys) {
    tallied.set(key, (tallied.get(key) ?? 0) + 1);
  }
  return tallied;
};

const wizardGauges: Array<LabelledGaugeDefinition> = [
  {
    name: 'get_started_wizards_by_step_count',
    description: 'Get started wizards with a step done, or started for the steps made of several answers, by step; the steps are independent, so the counts show which steps are rarely done, not where people stop',
    read: async (_db, reads) => {
      const wizards = await reads.wizards();
      return ONBOARDING_STEPS.flatMap((step) => (STEPS_THAT_CAN_START.some((started) => started === step) ? ['done', 'started'] as const : ['done'] as const).map((status) => ({
        attributes: { step, status },
        value: wizards.filter((steps) => steps[step] === status).length,
      })));
    },
  },
  {
    name: 'get_started_wizards_by_steps_done_count',
    description: 'Get started wizards by the number of steps done, from 0 to 8, in whatever order they were done',
    read: async (_db, reads) => {
      const wizards = await reads.wizards();
      const byDone = tally(wizards.map((steps) => String(Object.values(steps).filter((status) => status === 'done').length)));
      return Array.from({ length: ONBOARDING_STEPS.length + 1 }, (_, done) => ({
        attributes: { steps_done: String(done) },
        value: byDone.get(String(done)) ?? 0,
      }));
    },
  },
];

const timeToFirstScenarioGauge: LabelledGaugeDefinition = {
  name: 'tenants_by_time_to_first_scenario_count',
  description: 'Tenants by the time from their creation to their first quantified scenario, in ranges; the time includes every wait, a synchronisation or the next day',
  read: async (db) => {
    // One scan of the scenarios and one index probe each for its first priced run, then the earliest
    // of a tenant's: no index leads with `risk_scenarios.tenant_id`, so a probe per tenant would scan
    // the table again. A tenant without a creation date or without a priced run is left out.
    const result = await db.execute<{ created_at: Date, first_run_at: Date }>(sql`
      select t.created_at, min(first_run.created_at) as first_run_at
      from ${schema.riskScenarios} rs
      join ${schema.tenants} t on t.id = rs.tenant_id
      cross join lateral (
        select r.created_at
        from ${schema.crqIndicatorRuns} r
        where r.risk_scenario_id = rs.id and r.ale_mean is not null
        order by r.created_at asc
        limit 1
      ) first_run
      where t.created_at is not null
      group by t.id, t.created_at
    `);
    const ranges = tally(result.rows.map(({ created_at: createdAt, first_run_at: firstRunAt }) =>
      firstScenarioRangeOf(Math.max(0, new Date(firstRunAt).getTime() - new Date(createdAt).getTime()))));
    return FIRST_SCENARIO_RANGES.map(({ range }) => ({ attributes: { range }, value: ranges.get(range) ?? 0 }));
  },
};

export const LABELLED_GAUGES: Array<LabelledGaugeDefinition> = [...wizardGauges, timeToFirstScenarioGauge];

/** Every labelled gauge, each guarded alone like the plain counts. */
export const readLabelledInventory = async (
  db: DrizzleDB,
  onError?: (error: unknown, gaugeName: string) => void,
): Promise<Array<InventoryCount>> => {
  const counts: Array<InventoryCount> = [];
  const reads = labelledReadsOf(db);
  for (const { name, description, read } of LABELLED_GAUGES) {
    try {
      for (const { attributes, value } of await read(db, reads)) {
        counts.push({ name, description, value, attributes });
      }
    } catch (error) {
      onError?.(error, name);
    }
  }
  return counts;
};
