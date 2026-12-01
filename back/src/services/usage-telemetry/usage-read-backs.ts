import type { DrizzleDB } from '@app/module';
import { schema } from '@app/module';
import { sql } from 'drizzle-orm';
import type { DayValue } from './usage-series';
import { EXPORTED_DAYS } from './usage-days';

const { riskScenarios, crqIndicatorRuns } = schema;

/**
 * The first stored run of every scenario, read through `crq_indicator_runs_risk_scenario_created_idx`:
 * one index probe per scenario, whatever the length of its history. A result equal to the latest is
 * never stored, but a first run has none, so it always is.
 */
export const readQuantifiedScenariosByDay = async (db: DrizzleDB): Promise<Array<DayValue>> => {
  const result = await db.execute<{ day: string, value: number }>(sql`
    select to_char((first_run.created_at at time zone 'utc')::date, 'YYYY-MM-DD') as day, count(*)::int as value
    from ${riskScenarios} rs
    cross join lateral (
      select r.created_at
      from ${crqIndicatorRuns} r
      where r.risk_scenario_id = rs.id
      order by r.created_at asc
      limit 1
    ) first_run
    where (first_run.created_at at time zone 'utc')::date > (now() at time zone 'utc')::date - ${EXPORTED_DAYS}::integer
    group by 1
    order by 1
  `);
  return result.rows.map(({ day, value }) => ({ day, value }));
};
