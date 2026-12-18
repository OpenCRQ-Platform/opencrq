import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { RepositoryContext } from '../../registry';
import type { EvidenceState, FindingListState } from './constants';
import { and, desc, eq, isNotNull, lte, sql } from 'drizzle-orm';
import { findingDefinitionKind, isTestKind } from './finding-kind';
import { verdictScenario } from './test-runs';

/**
 * One finding's latest history row, for a `leftJoinLateral(..., LATERAL_ON)` beside the finding, or
 * an `innerJoinLateral` where a finding without such a row is left out. The state and its date are
 * stored on the finding (`asset_evidence.current_state`), so this is read for what the stored state
 * does not carry (the reason, the origin, the kind of dismissal), and only for the rows of a page.
 *
 * Read per row through `asset_evidence_history_tenant_evidence_idx`, never as a `DISTINCT ON` over the
 * history joined afterwards: Postgres cannot push the join key into that subquery, so it sorts the
 * tenant's whole history on every call, whatever number of findings the caller reads.
 */
export const latestEvidenceState = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  evidenceIdColumn: PgColumn,
) => db
  .select({
    state: views.assetEvidenceHistory.state,
    stateChangedAt: views.assetEvidenceHistory.stateChangedAt,
    reason: views.assetEvidenceHistory.reason,
    origin: views.assetEvidenceHistory.origin,
    dismissalType: views.assetEvidenceHistory.dismissalType,
  })
  .from(views.assetEvidenceHistory)
  .where(eq(views.assetEvidenceHistory.assetEvidenceId, evidenceIdColumn))
  .orderBy(desc(views.assetEvidenceHistory.stateChangedAt), desc(views.assetEvidenceHistory.id))
  .limit(1)
  .as('latest_history');

/**
 * When a history row put its finding in its state, as `current_state_since` stores it: both call
 * `asset_evidence_history_entered_at`, the one definition. A window function: the query must read
 * every history row of the findings it covers.
 */
export const historyRowEnteredAt = ({ views }: Pick<RepositoryContext, 'views'>) => {
  const history = views.assetEvidenceHistory;
  return sql<Date>`asset_evidence_history_entered_at(${history.observedAt}, ${history.stateChangedAt}, lag(${history.stateChangedAt}) over (
    partition by ${history.assetEvidenceId} order by ${history.stateChangedAt}, ${history.id}
  ))`.mapWith(history.stateChangedAt);
};

/** A test verdict as the state it argues for: a test that held is `dismissed`, and a test that could not tell, or no verdict, argues for none. */
export const verdictState = (isExposed: SQLWrapper) =>
  sql<EvidenceState>`case when ${isExposed} then 'applicable' when not ${isExposed} then 'dismissed' end`;

/**
 * The latest test verdict of each test of the findings `findings` keeps, one per finding and
 * scenario, as delivered by `upTo`, to join back on those same findings: a reading of a past instant,
 * which the stored verdict cannot answer. One sorted pass over their verdicts, for a read covering
 * many findings: a probe per finding loses past a few thousand, and a pass over the tenant's whole
 * log slows several times once its rows are not stored in finding order.
 */
export const latestVerdictsOf = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  findings: SQL,
  { upTo }: { upTo: Date },
) => {
  const verdict = views.assetEvidenceVerdicts;
  const verdicts = db
    .select({
      id: verdict.id,
      assetEvidenceId: verdict.assetEvidenceId,
      scenario: verdictScenario({ views }).as('scenario'),
      isExposed: verdict.isExposed,
      observedAt: verdict.observedAt,
      recordedAt: verdict.recordedAt,
    })
    .from(verdict)
    .innerJoin(views.assetEvidence, eq(verdict.assetEvidenceId, views.assetEvidence.id))
    .where(and(lte(verdict.recordedAt, upTo), findings))
    .as('test_verdict');
  // bounded-by: restricted inside to the findings its caller joins it back on
  return db
    .selectDistinctOn([verdicts.assetEvidenceId, verdicts.scenario], {
      assetEvidenceId: verdicts.assetEvidenceId,
      state: verdictState(verdicts.isExposed).as('state'),
      observedAt: verdicts.observedAt,
    })
    .from(verdicts)
    .orderBy(verdicts.assetEvidenceId, verdicts.scenario, desc(verdicts.recordedAt), desc(verdicts.observedAt), desc(verdicts.id))
    .as('latest_verdict');
};

/**
 * A finding's latest test verdict as the finding stores it (`asset_evidence.latest_verdict_*`, kept by
 * `asset_evidence_verdicts_refresh_latest`), read off the finding row itself. `spoken` holds once any
 * line is logged, the one a person's entry logs included.
 */
export const storedFindingVerdict = ({ views }: Pick<RepositoryContext, 'views'>) => ({
  state: verdictState(views.assetEvidence.latestVerdictExposed),
  observedAt: views.assetEvidence.latestVerdictObservedAt,
  spoken: isNotNull(views.assetEvidence.latestVerdictObservedAt),
});

/**
 * `FINDING_LIST_STATES` read off the stored state and cause, and for a finding a test closed, the
 * kind of its definition: a source closing a vulnerability and a test that held store the same
 * cause, and only an expectation passes.
 *
 * `definitionKind` defaults to a probe per row, for a read of a few findings. A read over the list
 * joins the definition and passes its column: the probe, a correlated subquery, keeps Postgres
 * from running the query in parallel, which doubles its time on a large estate.
 */
export const findingListState = (views: RepositoryContext['views'], definitionKind: SQLWrapper = findingDefinitionKind(views)) =>
  listStateOf(views.assetEvidence.currentState, views.assetEvidence.currentStateOrigin, definitionKind);

/** `findingListState` of any state and cause, such as a history row's. */
export const listStateOf = (state: SQLWrapper, origin: SQLWrapper, definitionKind: SQLWrapper) => sql<FindingListState>`case
  when ${state} = 'applicable' then 'applicable'
  when ${origin} = 'undetermined' then 'undetermined'
  when ${origin} = 'not_exposed' and ${isTestKind(definitionKind)} then 'passed'
  when ${origin} in ('not_exposed', 'no_longer_reported') then 'resolved'
  else 'set_aside'
end`;
