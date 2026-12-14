import type { RepositoryContext } from '../../registry';
import type { SecuredSchema } from '../../security/secured-view';
import { and, eq, getTableColumns, isNotNull, sql } from 'drizzle-orm';
import { assetEvidence } from './schema';

export interface TestRunReading {
  /** Keeps the observations still open, those a vote stands on. */
  openOnly?: boolean,
}

/** When a run's observation was last seen, over the views of `viewsByTestRun` alone. */
export const testRunSeenAt = sql.raw('"asset_evidence"."run_seen_at"');

/**
 * `views` with `assetEvidence` read once per scenario a test result was reported in, through the
 * latest observation reporting it: the observation's scenario, verdict and dates in place of its
 * finding's. A finding holds every scenario that tested its definition on the asset, each one test
 * however many sources report it. The run and the scenario's name are the finding's own, on its own
 * scenario only.
 */
export const viewsByTestRun = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  { openOnly = false }: TestRunReading = {},
): SecuredSchema => {
  const finding = views.assetEvidence;
  const observation = views.assetEvidenceSources;
  const ownScenario = sql`(${observation.scope} = '' or ${observation.scope} = ${finding.sourceScenarioId})`;
  const scenario = sql<string | null>`case when ${observation.scope} <> '' then ${observation.scope} else ${finding.sourceScenarioId} end`;
  // alias() takes a table, not the secured view.
  const newer = db
    .select({ id: observation.id, assetEvidenceId: observation.assetEvidenceId, scope: observation.scope, observedAt: observation.observedAt })
    .from(observation)
    .where(and(isNotNull(observation.result), openOnly ? eq(observation.status, 'open') : undefined))
    .as('newer_observation');
  const newerOfScenario = sql`not exists (
    select 1 from ${newer}
    where ${newer.assetEvidenceId} = ${observation.assetEvidenceId}
      and (case when ${newer.scope} <> '' then ${newer.scope} else ${finding.sourceScenarioId} end) is not distinct from ${scenario}
      and (coalesce(${newer.observedAt}, '-infinity'), ${newer.id}) > (coalesce(${observation.observedAt}, '-infinity'), ${observation.id})
  )`;
  const columns = Object.fromEntries(Object.keys(getTableColumns(assetEvidence)).map((key) => [key, Reflect.get(finding, key)]));
  const runs = db
    .select({
      ...columns,
      sourceScenarioId: sql<string | null>`${scenario}`.as('source_scenario_id'),
      sourceScenarioName: sql<string | null>`case when ${ownScenario} then ${finding.sourceScenarioName} end`.as('source_scenario_name'),
      sourceSimulationId: sql<string | null>`case when ${ownScenario} then ${finding.sourceSimulationId} end`.as('source_simulation_id'),
      sourceInjectId: sql<string | null>`case when ${ownScenario} then ${finding.sourceInjectId} end`.as('source_inject_id'),
      evaluatedAt: sql<Date | null>`${observation.evaluatedAt}`.mapWith(observation.evaluatedAt).as('evaluated_at'),
      latestVerdictExposed: sql<boolean | null>`${observation.isExposed}`.as('latest_verdict_exposed'),
      latestVerdictObservedAt: sql<Date | null>`${observation.observedAt}`.mapWith(observation.observedAt).as('latest_verdict_observed_at'),
      runSeenAt: sql<Date>`coalesce(${observation.lastSeenAt}, ${observation.observedAt})`.as('run_seen_at'),
    })
    .from(finding)
    .innerJoin(observation, and(
      eq(observation.assetEvidenceId, finding.id),
      isNotNull(observation.result),
      openOnly ? eq(observation.status, 'open') : undefined,
      newerOfScenario,
    ))
    .as('asset_evidence');
  return new Proxy(views, {
    get: (target, property, receiver) => (property === 'assetEvidence' ? runs : Reflect.get(target, property, receiver)),
  });
};
