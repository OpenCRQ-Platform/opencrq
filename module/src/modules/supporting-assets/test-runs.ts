import type { RepositoryContext } from '../../registry';
import type { SecuredSchema } from '../../security/secured-view';
import type { SQLWrapper } from 'drizzle-orm';
import { and, eq, getTableColumns, inArray, isNotNull, sql } from 'drizzle-orm';
import { assetEvidence } from './schema';

export interface TestRunReading {
  /** Keeps the observations still open, those a vote stands on. */
  openOnly?: boolean,
  /** Keeps the observations whose latest test could not tell, for a reading of the past that votes by the verdicts logged. */
  undecided?: boolean,
}

/**
 * The run an observation joined to its finding reports: its campaign, else, on a check, the scope
 * that tells its ports apart, else the finding's own campaign.
 */
const runOf = (
  observation: { campaignId: SQLWrapper, scope: SQLWrapper },
  finding: RepositoryContext['views']['assetEvidence'],
) => sql<string | null>`case
  when ${observation.campaignId} is not null then ${observation.campaignId}
  when (${finding.misconfigurationCheck} is not null or ${finding.checkName} is not null) and ${observation.scope} <> '' then ${observation.scope}
  else ${finding.sourceScenarioId}
end`;

export const observationScenario = ({ views }: Pick<RepositoryContext, 'views'>) => runOf(views.assetEvidenceSources, views.assetEvidence);

/**
 * The scenario of a logged verdict joined to its finding: that of the observation the verdict came
 * from, else the finding's own. `views.assetEvidenceSources` must not be in the caller's query.
 */
export const verdictScenario = ({ views }: Pick<RepositoryContext, 'views'>) => {
  const observation = views.assetEvidenceSources;
  const verdict = views.assetEvidenceVerdicts;
  return sql<string | null>`coalesce((
    select ${observationScenario({ views })} from ${observation}
    where ${observation.assetEvidenceId} = ${verdict.assetEvidenceId}
      and ${observation.connectorId} is not distinct from ${verdict.connectorId}
      and ${observation.sourceFindingId} is not distinct from ${verdict.sourceFindingId}
      and ${observation.campaignId} is not distinct from ${verdict.campaignId}
    limit 1
  ), ${views.assetEvidence.sourceScenarioId})`;
};

/** When a run's observation was last seen, over the views of `viewsByTestRun` alone. */
export const testRunSeenAt = sql.raw('"asset_evidence"."run_seen_at"');

/** The link of a run's observation, over the views of `viewsByTestRun` alone. */
export const testRunLink = sql.raw('"asset_evidence"."run_link"');

/**
 * `views` with `assetEvidence` read once per observation whose test result is a vote: the observation's
 * scenario, its campaign's name, its link, its verdict and dates in place of its finding's. Every
 * observation is one vote with its latest result, however many of them report one scenario, and one
 * whose latest test could not tell (`warning`) is none, so the pass it replaced stops counting.
 */
export const viewsByTestRun = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  { openOnly = false, undecided = false }: TestRunReading = {},
): SecuredSchema => {
  const finding = views.assetEvidence;
  const observation = views.assetEvidenceSources;
  const columns = Object.fromEntries(Object.keys(getTableColumns(assetEvidence)).map((key) => [key, Reflect.get(finding, key)]));
  const runs = db
    .select({
      ...columns,
      sourceScenarioId: sql<string | null>`${observationScenario({ views })}`.as('source_scenario_id'),
      sourceScenarioName: sql<string | null>`${observation.campaignName}`.as('source_scenario_name'),
      runLink: sql<string | null>`${observation.link}`.as('run_link'),
      evaluatedAt: sql<Date | null>`${observation.evaluatedAt}`.mapWith(observation.evaluatedAt).as('evaluated_at'),
      latestVerdictExposed: sql<boolean | null>`${observation.result} = 'fail'`.as('latest_verdict_exposed'),
      latestVerdictObservedAt: sql<Date | null>`${observation.observedAt}`.mapWith(observation.observedAt).as('latest_verdict_observed_at'),
      runSeenAt: sql<Date>`coalesce(${observation.lastSeenAt}, ${observation.observedAt})`.as('run_seen_at'),
    })
    .from(finding)
    .innerJoin(observation, and(
      eq(observation.assetEvidenceId, finding.id),
      undecided ? isNotNull(observation.result) : inArray(observation.result, ['pass', 'fail']),
      openOnly ? eq(observation.status, 'open') : undefined,
    ))
    .as('asset_evidence');
  return new Proxy(views, {
    get: (target, property, receiver) => (property === 'assetEvidence' ? runs : Reflect.get(target, property, receiver)),
  });
};
