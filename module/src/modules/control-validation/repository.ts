import { and, asc, count, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, max, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { ResolvedEstate } from '../organizations/estate-filter';
import type { EvidenceState, ExpectationType, FindingListState } from '../supporting-assets/constants';
import type { CapabilityFunction } from '../controls/capability/constants';
import type { EvidenceLineSortKey, TestedAssetSortKey } from './constants';
import type { FleetCoverage, FleetTally } from './asset-protection';
import type { FoldedValidationResults, ProvenVerdict } from './engine';
import type { TimelineObservation, TimelineStanding, TimelineVerdict } from './proven-posture-history';
import type { TechniqueTestCount, TechniqueTestGrain } from './technique-test-results';
import { definitionsVotingFor, findAssetControlObservations, findVotableControlIds, isOneOfDefinitions, votingDefinitionControls } from '../control-points/check-runs';
import { inUuids } from '../../db/uuid-array';
import { defineRepository } from '../../registry';
import { orderByFolded } from '../../db/fold-text';
import { estateFilter } from '../organizations/estate-filter';
import { EXPECTATION_TYPE_VALUES, STANDING_TEST_LIST_STATES } from '../supporting-assets/constants';
import { findingListState, listStateOf, storedFindingVerdict, verdictState } from '../supporting-assets/latest-evidence-state';
import { observationScenario, testRunLink, testRunSeenAt, verdictScenario, viewsByTestRun } from '../supporting-assets/test-runs';
import { isReadEdge, readEdgeFunctionSql } from '../controls/capability/edge-reading';
import { reportedSourceName } from '../supporting-assets/reported-observation';
import { fleetPairSet } from './fleet-pair-set';
import { controlProvenPostureHistory, controlTechniqueTestResults } from './schema';

const WRITE_CHUNK_SIZE = 1000;

/** The population `N` counts and the results are read on: every host of the estate, however long unseen and whoever reports it. */
const isHost = ({ views }: Pick<RepositoryContext, 'views'>): SQL => eq(views.supportingAssets.categoryId, 'host');

/** What the derivation reads of a technique result, apart from its verdict. The read joins `views.supportingAssets`. */
const validationEvidenceColumns = ({ views }: Pick<RepositoryContext, 'views'>) => ({
  definitionId: views.assetEvidence.definitionId,
  supportingAssetId: views.assetEvidence.supportingAssetId,
  mitreTechniqueId: views.mitreTechniques.id,
  parentTechniqueId: views.mitreTechniques.parentTechniqueId,
  expectationType: views.assetEvidence.expectationType,
  securityPlatformType: views.assetEvidence.securityPlatformType,
  sourceScenarioId: views.assetEvidence.sourceScenarioId,
  evaluatedAt: views.assetEvidence.evaluatedAt,
  onHost: sql<boolean>`${isHost({ views })}`,
});

/** Which of an estate's technique results a read keeps; each list given keeps only the results it names. */
export interface ValidationEvidenceNarrowing {
  mitreTechniqueIds?: Array<string>,
  securityPlatformTypes?: Array<string>,
  /** Keeps the results whose definition the mapping makes vote on this control. */
  votingFor?: string,
  /**
   * Keeps a result measured since then, on the date `isFreshMeasurement` ages, and still observed
   * since then.
   */
  measuredSince?: Date,
}

/** A narrowing given an empty list, which no result can pass. */
const keepsNothing = ({ mitreTechniqueIds, securityPlatformTypes }: ValidationEvidenceNarrowing): boolean =>
  mitreTechniqueIds?.length === 0 || securityPlatformTypes?.length === 0;

const estateResults = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  { mitreTechniqueIds, securityPlatformTypes, votingFor }: ValidationEvidenceNarrowing,
): SQL => and(
  // A technique list already excludes null: an `is not null` beside it multiplies its selectivity into
  // the planner's estimate, enough to plan the coverage fold serial and spilling.
  mitreTechniqueIds === undefined
    ? isNotNull(views.assetEvidence.mitreTechniqueId)
    : inUuids(views.assetEvidence.mitreTechniqueId, mitreTechniqueIds),
  estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
  securityPlatformTypes === undefined ? undefined : inArray(views.assetEvidence.securityPlatformType, securityPlatformTypes),
  votingFor === undefined ? undefined : isOneOfDefinitions(views.assetEvidence.definitionId, definitionsVotingFor({ db, views }, votingFor)),
)!;

/** `resolveMeasuredResult`'s date: `greatest` skips a null evaluation, and a result with a verdict carries its own. */
const measuredAt = ({ views }: Pick<RepositoryContext, 'views'>) =>
  sql<Date>`greatest(${views.assetEvidence.evaluatedAt}, ${views.assetEvidence.latestVerdictObservedAt})`;

const measuredSince = (ctx: Pick<RepositoryContext, 'views'>, since: Date | undefined) =>
  (since === undefined ? undefined : sql`${measuredAt(ctx)} >= ${since.toISOString()}::timestamptz`);

/**
 * A technique result still standing in its scenario, the one a vote is cast by: a finding neither
 * resolved nor set aside, read through its open observation reporting a result (`standingRuns`),
 * seen since `since` when the tenant has a window.
 */
const standingVote = ({ views }: Pick<RepositoryContext, 'views'>, since: Date | undefined): SQL => and(
  inArray(findingListState(views, sql`'attack_simulation'`), [...STANDING_TEST_LIST_STATES]),
  since === undefined ? undefined : sql`${testRunSeenAt} >= ${since.toISOString()}::timestamptz`,
)!;

/** The views a vote is read through: one row per scenario's open observation reporting a result. */
const standingRuns = (ctx: Pick<RepositoryContext, 'db' | 'views'>) => ({ db: ctx.db, views: viewsByTestRun(ctx, { openOnly: true }) });

/** The results the folds read: standing votes of a family and an function, fresh, each with its stored latest verdict. */
const freshResults = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  narrowing: ValidationEvidenceNarrowing,
) => {
  const results = estateResults({ db, views }, estate, narrowing);
  const latestRun = storedFindingVerdict({ views });
  return {
    latestRun,
    where: and(
      results,
      latestRun.spoken,
      isNotNull(views.assetEvidence.securityPlatformType),
      isNotNull(views.assetEvidence.expectationType),
      measuredSince({ views }, narrowing.measuredSince),
      standingVote({ views }, narrowing.measuredSince),
    ),
  };
};

/** The techniques one control scores, by the function whose function scores them. */
export type ScoredTechniques = Record<ExpectationType, ReadonlyArray<string>>;

/** An evidence line as the derivation keys it, its function read as the function behind it. */
export interface EvidenceLineKey {
  techniqueId: string,
  expectationType: ExpectationType,
  securityPlatformType: string,
  voteKey: string,
}

/**
 * `resolveCellTechniqueId`: `own` of the result's technique when the control scores it, else `parent`
 * of its parent's, else null.
 */
const cellOf = <T>({ views }: Pick<RepositoryContext, 'views'>, scored: ScoredTechniques, own: SQLWrapper, parent: SQLWrapper) => sql<T | null>`case ${sql.join(
  EXPECTATION_TYPE_VALUES.map((type) => sql`when ${views.assetEvidence.expectationType} = ${type} then case
    when ${inUuids(views.mitreTechniques.id, scored[type])} then ${own}
    when ${inUuids(views.mitreTechniques.parentTechniqueId, scored[type])} then ${parent} end`),
  sql` `,
)} end`;

/**
 * Where a control's evidence lines file a result: `scored` keeps the ones voting in a cell the control
 * scores, as the derivation reads them; `tested` files one in no such cell on its own technique. The
 * narrowing decides which techniques' results are read at all.
 */
export type LineFiling = 'scored' | 'tested';

const filedOn = <T>(filing: LineFiling, cell: SQL<T | null>, own: SQLWrapper): SQL<T | null> =>
  (filing === 'tested' ? sql<T>`coalesce(${cell}, ${own})` : cell);

/** What an evidence line gathers across assets: one scenario's results, every vote it holds. */
const voteKeyOf = ({ views }: Pick<RepositoryContext, 'views'>) =>
  sql<string>`coalesce(${views.assetEvidence.sourceScenarioId}, '')`;

/**
 * The control's fresh results, each placed on its evidence line: the cell `filing` files it in, the
 * function of its function, its family and its vote key. `lines` keeps the results of those
 * lines alone.
 */
const lineResults = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  narrowing: ValidationEvidenceNarrowing,
  scored: ScoredTechniques,
  filing: LineFiling,
  lines?: ReadonlyArray<EvidenceLineKey>,
) => {
  const { where } = freshResults({ db, views }, estate, narrowing);
  // The secured view is already a subquery named after the table, so the parent goes through a second
  // subquery over it rather than alias(), which only takes a table.
  const parents = db
    .select({ id: views.mitreTechniques.id, externalId: views.mitreTechniques.externalId })
    .from(views.mitreTechniques)
    .as('parent_technique');
  const cellTechniqueId = filedOn(filing, cellOf<string>({ views }, scored, views.mitreTechniques.id, views.mitreTechniques.parentTechniqueId), views.mitreTechniques.id);
  const cellExternalId = filedOn(filing, cellOf<string>({ views }, scored, views.mitreTechniques.externalId, parents.externalId), views.mitreTechniques.externalId);
  const voteKey = voteKeyOf({ views });
  const lineTechniqueIds = [...new Set((lines ?? []).map((line) => line.techniqueId))];
  return db
    .select({
      techniqueId: sql<string>`${cellTechniqueId}`.as('cell_technique_id'),
      techniqueExternalId: sql<string>`${cellExternalId}`.as('cell_technique_external_id'),
      expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`.as('expectation_type'),
      securityPlatformType: sql<string>`${views.assetEvidence.securityPlatformType}`.as('security_platform_type'),
      voteKey: voteKey.as('vote_key'),
      supportingAssetId: sql<string>`${views.assetEvidence.supportingAssetId}`.as('supporting_asset_id'),
      exposed: sql<boolean>`${views.assetEvidence.latestVerdictExposed}`.as('exposed'),
      measuredAt: sql<Date>`${measuredAt({ views })}`.as('measured_at'),
      scenarioId: sql<string | null>`${views.assetEvidence.sourceScenarioId}`.as('scenario_id'),
      scenarioName: sql<string | null>`${views.assetEvidence.sourceScenarioName}`.as('scenario_name'),
      link: sql<string | null>`${testRunLink}`.as('link'),
    })
    .from(views.assetEvidence)
    .innerJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
    .leftJoin(parents, eq(parents.id, views.mitreTechniques.parentTechniqueId))
    .where(and(
      where,
      sql`${cellTechniqueId} is not null`,
      // A superset of the lines on plain columns, which an index can serve; the caller keeps the lines themselves.
      ...(lines === undefined ? [] : [
        inArray(views.assetEvidence.securityPlatformType, [...new Set(lines.map((line) => line.securityPlatformType))]),
        sql`${voteKey} = any(${sql.param([...new Set(lines.map((line) => line.voteKey))])}::text[])`,
        or(inUuids(views.mitreTechniques.id, lineTechniqueIds), inUuids(views.mitreTechniques.parentTechniqueId, lineTechniqueIds)),
      ]),
    ))
    .as('line_results');
};

/** The assets of `lines`, one row each, contradicted when any of its results there is. */
const evidenceLineAssets = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  narrowing: ValidationEvidenceNarrowing,
  scored: ScoredTechniques,
  lines: ReadonlyArray<EvidenceLineKey>,
) => {
  const results = lineResults({ db, views }, estate, narrowing, scored, 'scored', lines);
  const grouped = db
    .select({
      techniqueId: results.techniqueId,
      expectationType: results.expectationType,
      securityPlatformType: results.securityPlatformType,
      voteKey: results.voteKey,
      supportingAssetId: results.supportingAssetId,
      contradicted: sql<boolean>`bool_or(${results.exposed})`.as('contradicted'),
    })
    .from(results)
    .groupBy(results.techniqueId, results.expectationType, results.securityPlatformType, results.voteKey, results.supportingAssetId)
    .as('line_result_assets');
  // Joined above the grouping, which the planner cannot drive line by line: below it, it rescanned the
  // whole superset once per line. An `or` of one clause per line is no better, tested on every result.
  const wanted = sql`unnest(
    ${sql.param(lines.map((line) => line.techniqueId))}::uuid[],
    ${sql.param(lines.map((line) => line.expectationType))}::text[],
    ${sql.param(lines.map((line) => line.securityPlatformType))}::text[],
    ${sql.param(lines.map((line) => line.voteKey))}::text[]
  ) as wanted_line(wanted_technique_id, wanted_expectation_type, wanted_security_platform_type, wanted_vote_key)`;
  return db
    .select({
      techniqueId: grouped.techniqueId,
      expectationType: grouped.expectationType,
      securityPlatformType: grouped.securityPlatformType,
      voteKey: grouped.voteKey,
      supportingAssetId: grouped.supportingAssetId,
      contradicted: grouped.contradicted,
    })
    .from(grouped)
    .innerJoin(wanted, sql`wanted_technique_id = ${grouped.techniqueId}
      and wanted_expectation_type = ${grouped.expectationType}
      and wanted_security_platform_type = ${grouped.securityPlatformType}
      and wanted_vote_key = ${grouped.voteKey}`)
    .as('line_assets');
};

type LineResults = ReturnType<typeof lineResults>;

/**
 * `column` of the line's latest result: a line names the replay of its scenario that was measured
 * last, and of two measured at the same instant, the greater name, then the greater link.
 */
const latestOf = <T>(results: LineResults, column: SQL.Aliased<T>) =>
  sql<T>`(array_agg(${column} order by ${results.measuredAt} desc, coalesce(${results.scenarioName}, '') desc, coalesce(${results.link}, '') desc))[1]`;

/**
 * The control's evidence lines, one per (cell, function, family, vote key): contradicted when one of
 * its assets is, dated on its latest result and named after it, with its assets counted. An asset
 * gave way when one of its results did, so it is counted once among the contradicted.
 */
const evidenceLines = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  narrowing: ValidationEvidenceNarrowing,
  scored: ScoredTechniques,
  filing: LineFiling,
) => {
  const results = lineResults({ db, views }, estate, narrowing, scored, filing);
  const contradicted = sql`count(distinct ${results.supportingAssetId}) filter (where ${results.exposed})`;
  return db
    .select({
      techniqueId: results.techniqueId,
      techniqueExternalId: sql<string>`max(${results.techniqueExternalId})`.as('technique_external_id'),
      expectationType: results.expectationType,
      securityPlatformType: results.securityPlatformType,
      voteKey: results.voteKey,
      scenarioId: sql<string | null>`max(${results.scenarioId})`.as('line_scenario_id'),
      link: latestOf<string | null>(results, results.link).as('line_link'),
      scenarioName: latestOf<string | null>(results, results.scenarioName).as('line_scenario_name'),
      evaluatedAt: sql<Date>`max(${results.measuredAt})`.as('line_evaluated_at'),
      validated: sql<number>`count(distinct ${results.supportingAssetId}) - ${contradicted}`.as('validated_assets'),
      contradicted: sql<number>`${contradicted}`.as('contradicted_assets'),
      // Over the grouped lines, before the filters keep some of them.
      unfilteredTotal: sql<number>`count(*) over ()`.as('unfiltered_total'),
    })
    .from(results)
    .groupBy(results.techniqueId, results.expectationType, results.securityPlatformType, results.voteKey)
    .as('evidence_lines');
};

type EvidenceLines = ReturnType<typeof evidenceLines>;

/** How each sort key orders the lines. */
const LINE_ORDERS: Record<EvidenceLineSortKey, (lines: EvidenceLines) => SQL> = {
  technique: (lines) => sql`${lines.techniqueExternalId}`,
  scenario: (lines) => sql`fold_text(${lines.scenarioName})`,
  family: (lines) => sql`${lines.securityPlatformType}`,
  function: (lines) => sql`${lines.expectationType}`,
  // Ascending puts the lines where an asset gave way first.
  verdict: (lines) => sql`${lines.contradicted} = 0`,
  evaluatedAt: (lines) => sql`${lines.evaluatedAt}`,
  assets: (lines) => sql`${lines.validated} + ${lines.contradicted}`,
};

/** Which evidence lines a read keeps; each filter given keeps only the lines it names. */
export interface EvidenceLineFilters {
  /** An ATT&CK external id: the lines filed on that technique and on its sub-techniques. */
  techniqueExternalId?: string,
  expectationType?: ExpectationType,
  /** `contradicted` keeps the lines where an asset gave way. */
  verdict?: ProvenVerdict,
}

export interface EvidenceLinePageQuery extends EvidenceLineFilters {
  filing: LineFiling,
  sortBy?: EvidenceLineSortKey,
  sortDesc: boolean,
  offset: number,
  limit: number,
}

const lineFilter = (
  lines: EvidenceLines,
  { techniqueExternalId, expectationType, verdict }: EvidenceLineFilters,
): SQL | undefined => and(
  techniqueExternalId === undefined
    ? undefined
    : or(eq(lines.techniqueExternalId, techniqueExternalId), sql`starts_with(${lines.techniqueExternalId}, ${`${techniqueExternalId}.`})`),
  expectationType === undefined ? undefined : eq(lines.expectationType, expectationType),
  verdict === undefined ? undefined : sql`${lines.contradicted} ${verdict === 'contradicted' ? sql`>` : sql`=`} 0`,
);

/**
 * The estate's hosts the control's fresh tests of one function reached in the cells it scores, the
 * tests the derivation counts: each host with its tests, those held, its cells and its latest test.
 */
const testedAssets = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  narrowing: ValidationEvidenceNarrowing,
  scored: ScoredTechniques,
  expectationType: ExpectationType,
) => {
  const results = lineResults({ db, views }, estate, narrowing, scored, 'scored');
  return db
    .select({
      supportingAssetId: results.supportingAssetId,
      tests: sql<number>`count(*)`.as('asset_tests'),
      heldTests: sql<number>`count(*) filter (where not ${results.exposed})`.as('asset_held_tests'),
      techniques: sql<number>`count(distinct ${results.techniqueId})`.as('asset_techniques'),
      lastTestAt: sql<Date>`max(${results.measuredAt})`.as('asset_last_test_at'),
    })
    .from(results)
    .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, results.supportingAssetId))
    .where(and(eq(results.expectationType, expectationType), isHost({ views })))
    .groupBy(results.supportingAssetId)
    .as('tested_assets');
};

type TestedAssets = ReturnType<typeof testedAssets>;

/** How each sort key orders the tested hosts. */
const TESTED_ASSET_ORDERS: Record<Exclude<TestedAssetSortKey, 'asset'>, (assets: TestedAssets) => SQL> = {
  tests: (assets) => sql`${assets.tests}`,
  techniques: (assets) => sql`${assets.techniques}`,
  missed: (assets) => sql`${assets.tests} - ${assets.heldTests}`,
  lastTestAt: (assets) => sql`${assets.lastTestAt}`,
};

export interface TestedAssetPageQuery {
  expectationType: ExpectationType,
  sortBy: TestedAssetSortKey,
  sortDesc: boolean,
  offset: number,
  limit: number,
}

/**
 * The control's fresh tests of one function on the estate's hosts, one row per finding: a host and
 * an attack's definition, which a cell of the narrowing's techniques holds whatever the control scores.
 */
const techniqueTestFindings = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  estate: ResolvedEstate,
  narrowing: ValidationEvidenceNarrowing,
  expectationType: ExpectationType,
) => {
  const { latestRun, where } = freshResults({ db, views }, estate, narrowing);
  return db
    .select({
      findingId: sql<string>`${views.assetEvidence.id}`.as('finding_id'),
      supportingAssetId: sql<string>`${views.assetEvidence.supportingAssetId}`.as('supporting_asset_id'),
      definitionId: sql<string>`${views.assetEvidence.definitionId}`.as('definition_id'),
      listState: sql<FindingListState>`${findingListState(views, sql`'attack_simulation'`)}`.as('list_state'),
      tests: sql<number>`count(*)`.as('finding_tests'),
      heldTests: sql<number>`count(*) filter (where ${latestRun.state} <> 'applicable')`.as('finding_held_tests'),
      lastTestAt: sql<Date>`max(${measuredAt({ views })})`.as('finding_last_test_at'),
    })
    .from(views.assetEvidence)
    .innerJoin(views.supportingAssets, eq(views.assetEvidence.supportingAssetId, views.supportingAssets.id))
    .where(and(where, eq(views.assetEvidence.expectationType, expectationType), isHost({ views })))
    .groupBy(
      views.assetEvidence.id,
      views.assetEvidence.supportingAssetId,
      views.assetEvidence.definitionId,
      views.assetEvidence.currentState,
      views.assetEvidence.currentStateOrigin,
    )
    .as('technique_test_findings');
};

/**
 * Every row the derivation reads lives in the supporting-assets, controls and mitre-attack modules.
 * The tables this module owns hold what it derived: the history of what it proved, and OpenAEV's
 * results per control and technique.
 */
export const controlValidationRepository = defineRepository({
  /**
   * Every technique result of the estate the narrowing keeps, with its latest test verdict.
   *
   * A row no test ever spoke about never reaches the derivation: a state a person set is a decision,
   * and reading the finding's state instead of its latest verdict would launder that opinion into a
   * measurement.
   */
  findValidationEvidence: async (findings, estate: ResolvedEstate, narrowing: ValidationEvidenceNarrowing = {}) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const results = estateResults({ db, views }, estate, narrowing);
    const latestRun = storedFindingVerdict({ views });

    return db
      .select({ ...validationEvidenceColumns({ views }), runVerdict: latestRun.state, runAt: latestRun.observedAt })
      .from(views.assetEvidence)
      .innerJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
      .innerJoin(views.supportingAssets, eq(views.assetEvidence.supportingAssetId, views.supportingAssets.id))
      .where(and(results, latestRun.spoken, measuredSince({ views }, narrowing.measuredSince), standingVote({ views }, narrowing.measuredSince)));
  },

  /**
   * {@link findValidationEvidence} folded at the grain of a vote, on the results the narrowing keeps
   * fresh: a control's derivation over them is its derivation over the rows, shipped in a few
   * thousand groups instead of one row per result.
   */
  findFoldedValidationResults: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
  ): Promise<Array<FoldedValidationResults>> => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const { latestRun, where } = freshResults({ db, views }, estate, narrowing);
    const rows = await db
      .select({
        definitionId: views.assetEvidence.definitionId,
        mitreTechniqueId: views.mitreTechniques.id,
        parentTechniqueId: views.mitreTechniques.parentTechniqueId,
        expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        runVerdict: verdictState(sql`bool_or(${views.assetEvidence.latestVerdictExposed})`),
        evaluatedAt: sql<Date | null>`max(${measuredAt({ views })})`.mapWith(views.assetEvidenceSources.evaluatedAt),
        tests: sql<number>`count(*) filter (where ${isHost({ views })})`.mapWith(Number),
        // The rule `countTechniqueTests` counts held tests on.
        heldTests: sql<number>`count(*) filter (where ${isHost({ views })} and ${latestRun.state} <> 'applicable')`.mapWith(Number),
        votes: sql<number>`count(*)`.mapWith(Number),
        heldVotes: sql<number>`count(*) filter (where ${latestRun.state} <> 'applicable')`.mapWith(Number),
      })
      .from(views.assetEvidence)
      .innerJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
      .innerJoin(views.supportingAssets, eq(views.assetEvidence.supportingAssetId, views.supportingAssets.id))
      .where(where)
      .groupBy(
        views.assetEvidence.definitionId,
        views.mitreTechniques.id,
        views.mitreTechniques.parentTechniqueId,
        views.assetEvidence.expectationType,
        views.assetEvidence.securityPlatformType,
      );
    return rows.map((group) => ({ ...group, sourceScenarioId: null, runAt: null }));
  },

  /**
   * One page of the control's evidence lines, in `query`'s order. Each row carries the number of lines
   * `query`'s filters keep and the number of lines there are: none comes back past the last page.
   */
  findEvidenceLinePage: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    scored: ScoredTechniques,
    { filing, sortBy, sortDesc, offset, limit, ...filters }: EvidenceLinePageQuery,
  ) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const lines = evidenceLines({ db, views }, estate, narrowing, scored, filing);
    return db
      .select({
        techniqueId: lines.techniqueId,
        techniqueExternalId: lines.techniqueExternalId,
        expectationType: lines.expectationType,
        securityPlatformType: lines.securityPlatformType,
        voteKey: lines.voteKey,
        scenarioId: lines.scenarioId,
        scenarioName: lines.scenarioName,
        link: lines.link,
        evaluatedAt: sql<Date>`${lines.evaluatedAt}`.mapWith(views.assetEvidenceSources.evaluatedAt),
        validated: sql<number>`${lines.validated}`.mapWith(Number),
        contradicted: sql<number>`${lines.contradicted}`.mapWith(Number),
        total: sql<number>`count(*) over ()`.mapWith(Number),
        unfilteredTotal: sql<number>`${lines.unfilteredTotal}`.mapWith(Number),
      })
      .from(lines)
      .where(lineFilter(lines, filters))
      .orderBy(
        ...(sortBy === undefined ? [] : [sql`${LINE_ORDERS[sortBy](lines)} ${sortDesc ? sql`desc` : sql`asc`} nulls last`]),
        asc(lines.techniqueExternalId),
        asc(lines.expectationType),
        asc(lines.voteKey),
        asc(lines.securityPlatformType),
      )
      .limit(limit)
      .offset(offset);
  },

  /** {@link findEvidenceLinePage}'s two counts, for a page that came back empty. */
  countEvidenceLines: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    scored: ScoredTechniques,
    filing: LineFiling,
    filters: EvidenceLineFilters,
  ) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return { total: 0, unfilteredTotal: 0 };
    }
    const lines = evidenceLines({ db, views }, estate, narrowing, scored, filing);
    const [row] = await db
      .select({
        total: sql<number>`count(*) filter (where ${lineFilter(lines, filters) ?? sql`true`})`.mapWith(Number),
        unfilteredTotal: sql<number>`count(*)`.mapWith(Number),
      })
      .from(lines);
    return row ?? { total: 0, unfilteredTotal: 0 };
  },

  /** The techniques the control's evidence lines are filed on. */
  findEvidenceLineTechniqueIds: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    scored: ScoredTechniques,
    filing: LineFiling,
  ): Promise<Array<string>> => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const results = lineResults({ db, views }, estate, narrowing, scored, filing);
    return (await db.selectDistinct({ techniqueId: results.techniqueId }).from(results)).map((row) => row.techniqueId);
  },

  /** The first `perLine` assets of each of `lines`, the ones that gave way first, then by name. */
  findFirstEvidenceLineAssets: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    scored: ScoredTechniques,
    lines: ReadonlyArray<EvidenceLineKey>,
    perLine: number,
  ) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing) || lines.length === 0) {
      return [];
    }
    const assets = evidenceLineAssets({ db, views }, estate, narrowing, scored, lines);
    // bounded-by: restricted inside to the assets of `lines`, every one of which the caller reads
    const ranked = db
      .select({
        techniqueId: assets.techniqueId,
        expectationType: assets.expectationType,
        securityPlatformType: assets.securityPlatformType,
        voteKey: assets.voteKey,
        id: sql<string>`${views.supportingAssets.id}`.as('asset_id'),
        name: sql<string | null>`${views.supportingAssets.name}`.as('asset_name'),
        derivedName: sql<string | null>`${views.supportingAssets.derivedName}`.as('asset_derived_name'),
        contradicted: assets.contradicted,
        rank: sql<number>`row_number() over (
          partition by ${assets.techniqueId}, ${assets.expectationType}, ${assets.securityPlatformType}, ${assets.voteKey}
          order by ${assets.contradicted} desc, ${sql.join(orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.name, false), sql`, `)}, ${views.supportingAssets.id}
        )`.as('asset_rank'),
      })
      .from(assets)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, assets.supportingAssetId))
      .as('ranked_line_assets');
    return db
      .select({
        techniqueId: ranked.techniqueId,
        expectationType: ranked.expectationType,
        securityPlatformType: ranked.securityPlatformType,
        voteKey: ranked.voteKey,
        id: ranked.id,
        name: ranked.name,
        derivedName: ranked.derivedName,
        contradicted: ranked.contradicted,
      })
      .from(ranked)
      .where(sql`${ranked.rank} <= ${perLine}`)
      .orderBy(ranked.techniqueId, ranked.expectationType, ranked.securityPlatformType, ranked.voteKey, ranked.rank);
  },

  /**
   * The fresh results of the estate the narrowing keeps, per technique, family and function:
   * the fleet's tallies, which add up across whichever of them a control counts.
   */
  findFleetTallies: async (findings, estate: ResolvedEstate, narrowing: ValidationEvidenceNarrowing): Promise<Array<FleetTally>> => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const { latestRun, where } = freshResults({ db, views }, estate, narrowing);
    return db
      .select({
        techniqueId: sql<string>`${views.assetEvidence.mitreTechniqueId}`,
        definitionId: views.assetEvidence.definitionId,
        platformTypeKey: sql<string>`${views.assetEvidence.securityPlatformType}`,
        expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`,
        // `resolveMeasuredResult`'s rule: any verdict but `applicable` held.
        held: sql<number>`count(*) filter (where ${latestRun.state} <> 'applicable')`.mapWith(Number),
        total: count(),
        lastRunAt: sql<Date | null>`max(${measuredAt({ views })})`.mapWith(views.assetEvidenceSources.evaluatedAt),
      })
      .from(views.assetEvidence)
      .where(where)
      .groupBy(views.assetEvidence.mitreTechniqueId, views.assetEvidence.definitionId, views.assetEvidence.securityPlatformType, views.assetEvidence.expectationType);
  },

  /**
   * How many assets of the estate the narrowing keeps were tested, fresh, on each technique by each
   * set of the tallies' definitions, families and functions: one count per set, so an asset a
   * control counts through two of them still counts once.
   */
  findFleetCoverage: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    tallies: ReadonlyArray<FleetTally>,
  ): Promise<Array<FleetCoverage>> => {
    const { db, views } = standingRuns(findings);
    // A result of a family no tally saw has no tally to count in.
    const fleetNarrowing = { ...narrowing, securityPlatformTypes: [...new Set(tallies.map((tally) => tally.platformTypeKey))] };
    if (keepsNothing(fleetNarrowing)) {
      return [];
    }
    const { where } = freshResults({ db, views }, estate, fleetNarrowing);
    const pairs = fleetPairSet(tallies);
    const perAsset = db
      .select({
        techniqueId: views.assetEvidence.mitreTechniqueId,
        pairSet: sql<string>`coalesce(bit_or(${pairs.setOf(
          views.assetEvidence.mitreTechniqueId,
          views.assetEvidence.definitionId,
          views.assetEvidence.securityPlatformType,
          views.assetEvidence.expectationType,
        )}), ${pairs.empty})`.as('pair_set'),
      })
      .from(views.assetEvidence)
      .where(where)
      .groupBy(views.assetEvidence.mitreTechniqueId, views.assetEvidence.supportingAssetId)
      .as('per_asset');
    const groups = await db
      .select({ techniqueId: sql<string>`${perAsset.techniqueId}`, pairSet: perAsset.pairSet, assetCount: count() })
      .from(perAsset)
      .groupBy(perAsset.techniqueId, perAsset.pairSet);
    return groups.map(({ pairSet, ...group }) => ({ ...group, pairs: pairs.pairsIn(group.techniqueId, pairSet) }));
  },

  /**
   * The fresh tests of the estate's hosts, counted per control, function, technique and grain.
   * A test is one open observation reporting a result on a host. It counts whole for every control its definition votes for, under its parent technique, and a
   * test on a sub-technique counts in that sub-technique's own row too. A host counts once per row,
   * however many scenarios or platform types reached it.
   */
  countTechniqueTests: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
  ): Promise<Array<TechniqueTestCount>> => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const { latestRun, where } = freshResults({ db, views }, estate, narrowing);
    const tests = db
      .select({
        supportingAssetId: sql<string>`${views.assetEvidence.supportingAssetId}`.as('supporting_asset_id'),
        definitionId: sql<string>`${views.assetEvidence.definitionId}`.as('definition_id'),
        mitreTechniqueId: sql<string>`${views.mitreTechniques.id}`.as('mitre_technique_id'),
        parentTechniqueId: sql<string | null>`${views.mitreTechniques.parentTechniqueId}`.as('parent_technique_id'),
        expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`.as('expectation_type'),
        held: sql<boolean>`${latestRun.state} <> 'applicable'`.as('held'),
      })
      .from(views.assetEvidence)
      .innerJoin(views.supportingAssets, eq(views.assetEvidence.supportingAssetId, views.supportingAssets.id))
      .innerJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
      .where(and(where, isHost({ views })))
      .as('tests');
    const votes = votingDefinitionControls({ db, views }).as('votes');
    return db
      .select({
        capabilityId: sql<string>`votes.capability_id`,
        expectationType: sql<ExpectationType>`tests.expectation_type`,
        mitreTechniqueId: sql<string>`grains.technique_id`,
        grain: sql<TechniqueTestGrain>`grains.grain`,
        tests: sql<number>`count(*)`.mapWith(Number),
        heldTests: sql<number>`count(*) filter (where tests.held)`.mapWith(Number),
        hostsTested: sql<number>`count(distinct tests.supporting_asset_id)`.mapWith(Number),
      })
      .from(sql`${tests}
        join ${votes} on votes.definition_id = tests.definition_id
        cross join lateral (values
          (coalesce(tests.parent_technique_id, tests.mitre_technique_id), 'technique'),
          (case when tests.parent_technique_id is not null then tests.mitre_technique_id end, 'sub_technique')
        ) as grains (technique_id, grain)`)
      .where(sql`grains.technique_id is not null`)
      .groupBy(sql`votes.capability_id, tests.expectation_type, grains.technique_id, grains.grain`);
  },

  /** `N`: the estate's hosts. */
  countScopeHosts: async ({ db, views }, estate: ResolvedEstate): Promise<number> => {
    const [row] = await db
      .select({ count: count() })
      .from(views.supportingAssets)
      .where(and(estateFilter({ db, views }, estate, views.supportingAssets.id), isHost({ views })));
    return row?.count ?? 0;
  },

  findTechniqueTestResults: async ({ db, views }) => db
    .select()
    .from(views.controlTechniqueTestResults),

  /** The risk scopes holding a stored result. */
  findTechniqueTestResultScopeIds: async ({ db, views }): Promise<Array<string>> => (await db
    .selectDistinct({ organizationId: views.controlTechniqueTestResults.organizationId })
    .from(views.controlTechniqueTestResults)
    .where(isNotNull(views.controlTechniqueTestResults.organizationId)))
    .flatMap((row) => (row.organizationId === null ? [] : [row.organizationId])),

  /** The techniques a control has a stored result on, at any level and on either function. */
  findTechniqueTestResultTechniqueIds: async ({ db, views }, capabilityId: string): Promise<Array<string>> => (await db
    .selectDistinct({ mitreTechniqueId: views.controlTechniqueTestResults.mitreTechniqueId })
    .from(views.controlTechniqueTestResults)
    .where(eq(views.controlTechniqueTestResults.capabilityId, capabilityId)))
    .map((row) => row.mitreTechniqueId),

  /** One level's results of a control on one function, every technique at both grains; null is the tenant level. */
  findTechniqueTestResultsOfControl: async (
    { db, views },
    capabilityId: string,
    capabilityFunction: CapabilityFunction,
    organizationId: string | null,
  ) => {
    const results = views.controlTechniqueTestResults;
    return db
      .select({
        capabilityId: results.capabilityId,
        function: results.function,
        mitreTechniqueId: results.mitreTechniqueId,
        grain: results.grain,
        rate: results.rate,
        tests: results.tests,
        heldTests: results.heldTests,
        hostsTested: results.hostsTested,
        scopeHosts: results.scopeHosts,
      })
      .from(results)
      .where(and(
        eq(results.capabilityId, capabilityId),
        eq(results.function, capabilityFunction),
        organizationId === null ? isNull(results.organizationId) : eq(results.organizationId, organizationId),
      ));
  },

  /** One level's results on the given techniques, a sub-technique's own row included; null is the tenant level. */
  findTechniqueTestResultsOfTechniques: async ({ db, views }, mitreTechniqueIds: Array<string>, organizationId: string | null) => {
    if (mitreTechniqueIds.length === 0) {
      return [];
    }
    const results = views.controlTechniqueTestResults;
    return db
      .select({
        capabilityId: results.capabilityId,
        function: results.function,
        mitreTechniqueId: results.mitreTechniqueId,
        grain: results.grain,
        rate: results.rate,
        tests: results.tests,
        heldTests: results.heldTests,
        hostsTested: results.hostsTested,
        scopeHosts: results.scopeHosts,
      })
      .from(results)
      .where(and(
        inArray(results.mitreTechniqueId, mitreTechniqueIds),
        organizationId === null ? isNull(results.organizationId) : eq(results.organizationId, organizationId),
      ));
  },

  deleteTechniqueTestResults: async ({ db }, ids: Array<string>) => {
    for (let i = 0; i < ids.length; i += WRITE_CHUNK_SIZE) {
      await db.delete(controlTechniqueTestResults).where(inArray(controlTechniqueTestResults.id, ids.slice(i, i + WRITE_CHUNK_SIZE)));
    }
  },

  insertTechniqueTestResults: async ({ db }, rows: Array<typeof controlTechniqueTestResults.$inferInsert>) => {
    for (let i = 0; i < rows.length; i += WRITE_CHUNK_SIZE) {
      await db.insert(controlTechniqueTestResults).values(rows.slice(i, i + WRITE_CHUNK_SIZE));
    }
  },

  /** The given techniques and their sub-techniques, the results a cell on one of them can count. */
  findTechniquesWithSubTechniques: async ({ db, views }, techniqueIds: Array<string>) => {
    if (techniqueIds.length === 0) {
      return [];
    }
    return (await db
      .select({ id: views.mitreTechniques.id })
      .from(views.mitreTechniques)
      .where(or(
        inArray(views.mitreTechniques.id, techniqueIds),
        inArray(views.mitreTechniques.parentTechniqueId, techniqueIds),
      )))
      .map((row) => row.id);
  },

  /** {@link findValidationEvidence} for one asset, kept to the attacks whose definition tests a defence. */
  findAssetValidationEvidence: async (findings, estate: ResolvedEstate, supportingAssetId: string) => {
    const { db } = findings;
    const views = viewsByTestRun(findings);
    const latestRun = storedFindingVerdict({ views });
    return db
      .select({ evidenceId: views.assetEvidence.id, ...validationEvidenceColumns({ views }), runVerdict: latestRun.state, runAt: latestRun.observedAt })
      .from(views.assetEvidence)
      .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.assetEvidence.definitionId))
      .innerJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
      .innerJoin(views.supportingAssets, eq(views.assetEvidence.supportingAssetId, views.supportingAssets.id))
      .where(and(
        eq(views.assetEvidence.supportingAssetId, supportingAssetId),
        latestRun.spoken,
        eq(views.findingDefinitions.kind, 'attack_simulation'),
        isNotNull(views.findingDefinitions.testsFunction),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ));
  },

  /** The asset's counting observations under each control or layer the mapping of their definition decides. */
  findAssetControlObservations: async ({ db, views }, supportingAssetId: string) => findAssetControlObservations({ db, views }, supportingAssetId),

  /** The connectors reporting each finding, by their source slug; a finding nothing reports has none. */
  findEvidenceSources: async ({ db, views }, evidenceIds: ReadonlyArray<string>) => {
    if (evidenceIds.length === 0) {
      return [];
    }
    // bounded-by: the findings given, a source or two each
    return db
      .selectDistinct({ evidenceId: views.assetEvidenceSources.assetEvidenceId, source: views.integrationSettings.source })
      .from(views.assetEvidenceSources)
      .innerJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
      .where(inUuids(views.assetEvidenceSources.assetEvidenceId, evidenceIds));
  },

  /** A technique attack finding with what names its test, none for a finding of another kind. */
  findAttackFinding: async ({ db, views }, evidenceId: string) => {
    const observation = views.assetEvidenceSources;
    return (await db
      .select({
        evidenceId: views.assetEvidence.id,
        definitionId: views.assetEvidence.definitionId,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        mitreTechniqueId: views.mitreTechniques.id,
        parentTechniqueId: views.mitreTechniques.parentTechniqueId,
        expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        sourceScenarioId: views.assetEvidence.sourceScenarioId,
        resultsDisagree: sql<boolean>`(
          select count(distinct ${observation.result}) > 1 from ${observation}
          where ${observation.assetEvidenceId} = ${views.assetEvidence.id} and ${observation.status} = 'open'
        )`,
      })
      .from(views.assetEvidence)
      .innerJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
      .where(and(eq(views.assetEvidence.id, evidenceId), isNotNull(views.assetEvidence.expectationType)))
      .limit(1)).at(0);
  },

  /** The attack results one test left on one asset for one technique: those of its campaign. */
  findAttackTests: async (findings, test: {
    supportingAssetId: string,
    mitreTechniqueId: string,
    sourceScenarioId: string | null,
  }) => {
    const { db } = findings;
    const views = viewsByTestRun(findings);
    const latestRun = storedFindingVerdict({ views });
    return db
      .select({
        evidenceId: views.assetEvidence.id,
        expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        evaluatedAt: views.assetEvidence.evaluatedAt,
        runVerdict: sql<EvidenceState | null>`${latestRun.state}`,
        runAt: latestRun.observedAt,
      })
      .from(views.assetEvidence)
      .where(and(
        eq(views.assetEvidence.supportingAssetId, test.supportingAssetId),
        eq(views.assetEvidence.mitreTechniqueId, test.mitreTechniqueId),
        isNotNull(views.assetEvidence.expectationType),
        test.sourceScenarioId === null
          ? isNull(views.assetEvidence.sourceScenarioId)
          : eq(views.assetEvidence.sourceScenarioId, test.sourceScenarioId),
      ));
  },

  /**
   * How the estate fared with each attack of one technique: every spoken result still standing,
   * of every security platform, whatever its age, held when its latest verdict held.
   */
  findAttackEstateTallies: async (findings, estate: ResolvedEstate, mitreTechniqueId: string) => {
    const { db, views } = standingRuns(findings);
    const latestRun = storedFindingVerdict({ views });
    return db
      .select({
        expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`,
        held: count(sql`case when ${latestRun.state} = 'dismissed' then 1 end`),
        total: count(),
        securityPlatformTypes: sql<Array<string>>`coalesce(array_agg(distinct ${views.assetEvidence.securityPlatformType} order by ${views.assetEvidence.securityPlatformType}) filter (where ${views.assetEvidence.securityPlatformType} is not null), array[]::text[])`,
        // The driver hands an aggregate back as a raw string, which the column's own mapper turns into a Date.
        lastTestAt: sql<Date | null>`max(${measuredAt({ views })})`.mapWith(views.assetEvidenceSources.evaluatedAt),
      })
      .from(views.assetEvidence)
      .where(and(
        eq(views.assetEvidence.mitreTechniqueId, mitreTechniqueId),
        isNotNull(views.assetEvidence.expectationType),
        latestRun.spoken,
        standingVote({ views }, undefined),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ))
      .groupBy(views.assetEvidence.expectationType);
  },

  /** The assets of the estate still missing each attack of one technique, which its unique finding lists. */
  countAssetsMissingAttacks: async ({ db, views }, estate: ResolvedEstate, mitreTechniqueId: string) => db
    .select({
      expectationType: sql<ExpectationType>`${views.assetEvidence.expectationType}`,
      assetCount: sql<number>`count(distinct ${views.assetEvidence.supportingAssetId})`.mapWith(Number),
    })
    .from(views.assetEvidence)
    .where(and(
      eq(views.assetEvidence.mitreTechniqueId, mitreTechniqueId),
      isNotNull(views.assetEvidence.expectationType),
      eq(views.assetEvidence.currentState, 'applicable'),
      estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
    ))
    .groupBy(views.assetEvidence.expectationType),

  findTechniqueByExternalId: async ({ db, views }, externalId: string) => (await db
    .select({ mitreTechniqueId: views.mitreTechniques.id, parentTechniqueId: views.mitreTechniques.parentTechniqueId })
    .from(views.mitreTechniques)
    .where(eq(views.mitreTechniques.externalId, externalId))
    .limit(1)).at(0),

  /**
   * The estate's findings still standing and missing one attack of a technique, by security
   * platform: how many, how many a test let through, and how many of those the count reads, within
   * the validity window from `since`.
   */
  findMissingTestedControls: async (findings, estate: ResolvedEstate, missing: {
    mitreTechniqueId: string,
    expectationType: ExpectationType,
    since: Date | undefined,
  }) => {
    const { db, views } = standingRuns(findings);
    const latestRun = storedFindingVerdict({ views });
    const gotThrough = sql`${latestRun.state} = 'applicable'`;
    const fresh = and(measuredSince({ views }, missing.since), standingVote({ views }, missing.since))!;
    return db
      .select({
        securityPlatformType: views.assetEvidence.securityPlatformType,
        definitionId: views.assetEvidence.definitionId,
        findings: count(),
        gotThrough: count(sql`case when ${gotThrough} then 1 end`),
        freshGotThrough: count(sql`case when ${gotThrough} and ${fresh} then 1 end`),
      })
      .from(views.assetEvidence)
      .where(and(
        eq(views.assetEvidence.mitreTechniqueId, missing.mitreTechniqueId),
        eq(views.assetEvidence.expectationType, missing.expectationType),
        eq(views.assetEvidence.currentState, 'applicable'),
        standingVote({ views }, undefined),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ))
      .groupBy(views.assetEvidence.securityPlatformType, views.assetEvidence.definitionId);
  },

  /**
   * Beside each given finding, the attack results its test left on its asset and technique, as
   * `findAttackFinding` names one finding's test and `findAttackTests` reads its results.
   */
  findAttackTestsOf: async (findings, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return [];
    }
    const { db, views } = findings;
    // A subquery rather than alias(), which only takes a table, not the secured view.
    const own = db
      .select({
        id: views.assetEvidence.id,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        // Named apart from the run's columns, which the join reads unqualified.
        sourceScenarioId: sql<string | null>`${views.assetEvidence.sourceScenarioId}`.as('test_scenario_id'),
      })
      .from(views.assetEvidence)
      .where(and(inUuids(views.assetEvidence.id, evidenceIds), isNotNull(views.assetEvidence.expectationType)))
      .as('own_finding');
    const runs = viewsByTestRun(findings);
    const latestRun = storedFindingVerdict({ views: runs });
    return db
      .select({
        findingId: own.id,
        evidenceId: runs.assetEvidence.id,
        expectationType: sql<ExpectationType>`${runs.assetEvidence.expectationType}`,
        evaluatedAt: runs.assetEvidence.evaluatedAt,
        runVerdict: sql<EvidenceState | null>`${latestRun.state}`,
        runAt: latestRun.observedAt,
      })
      .from(own)
      .innerJoin(runs.assetEvidence, and(
        eq(runs.assetEvidence.supportingAssetId, own.supportingAssetId),
        eq(runs.assetEvidence.mitreTechniqueId, own.mitreTechniqueId),
        isNotNull(runs.assetEvidence.expectationType),
        sql`${runs.assetEvidence.sourceScenarioId} is not distinct from ${own.sourceScenarioId}`,
      ));
  },

  findSupportingAsset: async ({ db, views }, supportingAssetId: string) => (await db
    .select({ id: views.supportingAssets.id, categoryId: views.supportingAssets.categoryId })
    .from(views.supportingAssets)
    .where(eq(views.supportingAssets.id, supportingAssetId))
    .limit(1)).at(0),

  isAssetInEstate: async ({ db, views }, supportingAssetId: string, estate: ResolvedEstate) => (await db
    .select({ id: views.supportingAssets.id })
    .from(views.supportingAssets)
    .where(and(
      eq(views.supportingAssets.id, supportingAssetId),
      estateFilter({ db, views }, estate, views.supportingAssets.id),
    ))
    .limit(1)).length > 0,

  /** What the asset's TTP tab adds to its category's techniques: a technique finding still applicable. */
  findApplicableFindingTechniqueIds: async ({ db, views }, supportingAssetId: string) =>
    (await db
      .selectDistinct({ mitreTechniqueId: views.assetEvidence.mitreTechniqueId })
      .from(views.assetEvidence)
      .where(and(
        eq(views.assetEvidence.supportingAssetId, supportingAssetId),
        isNotNull(views.assetEvidence.mitreTechniqueId),
        eq(views.assetEvidence.currentState, 'applicable'),
      )))
      .flatMap((row) => (row.mitreTechniqueId === null ? [] : [row.mitreTechniqueId])),

  findTechniques: async ({ db, views }, techniqueIds: Array<string>) => {
    if (techniqueIds.length === 0) {
      return [];
    }
    return db
      .select({
        id: views.mitreTechniques.id,
        externalId: views.mitreTechniques.externalId,
        name: views.mitreTechniques.name,
        parentTechniqueId: views.mitreTechniques.parentTechniqueId,
      })
      .from(views.mitreTechniques)
      .where(inArray(views.mitreTechniques.id, techniqueIds));
  },

  findCapabilities: async ({ db, views }, capabilityIds: Array<string>) => {
    if (capabilityIds.length === 0) {
      return [];
    }
    return db
      .select({
        id: views.controlCapabilities.id,
        externalId: views.controlCapabilities.externalId,
        name: views.controlCapabilities.name,
      })
      .from(views.controlCapabilities)
      .where(inArray(views.controlCapabilities.id, capabilityIds));
  },

  /**
   * The controls each definition's technique results vote for, one row per pair: a result speaks for
   * the controls the mapping of its definition names and stays silent on the others.
   */
  findDefinitionControls: async (ctx) => votingDefinitionControls(ctx),

  /** The controls a technique result can vote for, a definition filed or not. */
  findVotableControlIds: async (ctx) => findVotableControlIds(ctx),

  /**
   * The catalogue coverage and the tenant's overlay on the given techniques, plus the external id
   * of each one.
   *
   * The caller passes the tested techniques AND their parents: a result on a sub-technique lands in
   * the parent's cell when only the parent is covered, so the parent's edges have to be read too.
   */
  findEdgesForTechniques: async ({ db, views }, techniqueIds: Array<string>) => {
    if (techniqueIds.length === 0) {
      return { catalogueEdges: [], overrides: [], techniques: [] };
    }
    const [catalogueEdges, overrides, techniques] = await Promise.all([
      db
        .select({
          capabilityId: views.controlCapabilityEdges.capabilityId,
          techniqueId: views.controlCapabilityEdges.mitreTechniqueId,
          function: readEdgeFunctionSql(views.controlCapabilityEdges),
        })
        .from(views.controlCapabilityEdges)
        .where(and(inArray(views.controlCapabilityEdges.mitreTechniqueId, techniqueIds), isReadEdge(views.controlCapabilityEdges))),
      db
        .select({
          capabilityId: views.controlCapabilityTechniqueOverrides.capabilityId,
          techniqueId: views.controlCapabilityTechniqueOverrides.mitreTechniqueId,
          kind: views.controlCapabilityTechniqueOverrides.kind,
          function: views.controlCapabilityTechniqueOverrides.function,
        })
        .from(views.controlCapabilityTechniqueOverrides)
        .where(inArray(views.controlCapabilityTechniqueOverrides.mitreTechniqueId, techniqueIds)),
      db
        .select({
          id: views.mitreTechniques.id,
          externalId: views.mitreTechniques.externalId,
        })
        .from(views.mitreTechniques)
        .where(inArray(views.mitreTechniques.id, techniqueIds)),
    ]);
    return { catalogueEdges, overrides, techniques };
  },

  findCreditedEdges: async ({ db, views }, capabilityIds: Array<string>) => {
    if (capabilityIds.length === 0) {
      return { catalogueEdges: [], overrides: [] };
    }
    const catalogueEdges = await db
      .select({
        capabilityId: views.controlCapabilityEdges.capabilityId,
        techniqueId: views.controlCapabilityEdges.mitreTechniqueId,
        function: readEdgeFunctionSql(views.controlCapabilityEdges),
      })
      .from(views.controlCapabilityEdges)
      .where(and(inArray(views.controlCapabilityEdges.capabilityId, capabilityIds), isReadEdge(views.controlCapabilityEdges)));
    const overrides = await db
      .select({
        capabilityId: views.controlCapabilityTechniqueOverrides.capabilityId,
        techniqueId: views.controlCapabilityTechniqueOverrides.mitreTechniqueId,
        kind: views.controlCapabilityTechniqueOverrides.kind,
        function: views.controlCapabilityTechniqueOverrides.function,
      })
      .from(views.controlCapabilityTechniqueOverrides)
      .where(inArray(views.controlCapabilityTechniqueOverrides.capabilityId, capabilityIds));
    return { catalogueEdges, overrides };
  },

  findRiskScopeIds: async ({ db, views }) => (await db
    .select({ id: views.organizations.id })
    .from(views.organizations))
    .map((row) => row.id),

  /**
   * One level's lines of a control, both functions, from the line each function had in force at
   * `since`, so a window opening then starts on the value it held.
   */
  findProvenPostureHistory: async ({ db, views }, capabilityId: string, organizationId: string | null, since: Date) => {
    const history = views.controlProvenPostureHistory;
    const ofLevel = and(
      eq(history.capabilityId, capabilityId),
      organizationId === null ? isNull(history.organizationId) : eq(history.organizationId, organizationId),
    );
    const inForce = await db
      .select({ function: history.function, changedAt: max(history.changedAt) })
      .from(history)
      .where(and(ofLevel, lt(history.changedAt, since)))
      .groupBy(history.function);
    return db
      .select({
        function: history.function,
        at: history.changedAt,
        credited: history.credited,
        tested: history.tested,
        tests: history.tests,
        heldTests: history.heldTests,
      })
      .from(history)
      .where(and(ofLevel, or(
        gte(history.changedAt, since),
        ...inForce.flatMap((line) => (line.changedAt === null
          ? []
          : [and(eq(history.function, line.function), gte(history.changedAt, line.changedAt))])),
      )))
      .orderBy(asc(history.changedAt), asc(history.id));
  },

  findLatestProvenPostureLines: async ({ db, views }) => {
    const history = views.controlProvenPostureHistory;
    // eslint-disable-next-line app/no-distinct-on-subquery -- grows with the tenant's proven posture history, which the trim caps by age, not count
    return db
      .selectDistinctOn([history.capabilityId, history.organizationId, history.function], {
        capabilityId: history.capabilityId,
        organizationId: history.organizationId,
        function: history.function,
        credited: history.credited,
        tested: history.tested,
        tests: history.tests,
        heldTests: history.heldTests,
      })
      .from(history)
      .orderBy(history.capabilityId, history.organizationId, history.function, desc(history.changedAt), desc(history.id));
  },

  insertProvenPostureHistoryBatch: async ({ db }, rows: Array<typeof controlProvenPostureHistory.$inferInsert>) => {
    for (let i = 0; i < rows.length; i += WRITE_CHUNK_SIZE) {
      await db.insert(controlProvenPostureHistory).values(rows.slice(i, i + WRITE_CHUNK_SIZE));
    }
  },

  /** The line in force at the cut-off survives it, so a window's start is never empty. */
  trimProvenPostureHistory: async ({ db }, before: Date) => {
    await db.delete(controlProvenPostureHistory).where(and(
      lt(controlProvenPostureHistory.changedAt, before),
      exists(sql`(select 1 from ${controlProvenPostureHistory} newer
        where newer.tenant_id = ${controlProvenPostureHistory.tenantId}
          and newer.capability_id = ${controlProvenPostureHistory.capabilityId}
          and newer.organization_id is not distinct from ${controlProvenPostureHistory.organizationId}
          and newer.function = ${controlProvenPostureHistory.function}
          and newer.changed_at > ${controlProvenPostureHistory.changedAt}
          and newer.changed_at < ${before})`),
    ));
  },

  /**
   * The technique results {@link findValidationEvidence} selects, one per finding and scenario, each
   * with every test verdict logged on it, in the order the live read breaks them, its changes of state
   * in order, and its observations reporting a result.
   *
   * A verdict and a change of state belong to the scenario of the observation they came from: a
   * finding merged from several holds each one's past apart. A change of state no observation marks
   * is the whole finding's.
   */
  findValidationEvidenceTimeline: async ({ db, views }, estate: ResolvedEstate) => {
    const runs = viewsByTestRun({ db, views }, { undecided: true });
    const rows = await db
      .select({ id: runs.assetEvidence.id, ...validationEvidenceColumns({ views: runs }) })
      .from(runs.assetEvidence)
      .innerJoin(runs.mitreTechniques, eq(runs.assetEvidence.mitreTechniqueId, runs.mitreTechniques.id))
      .innerJoin(runs.supportingAssets, eq(runs.assetEvidence.supportingAssetId, runs.supportingAssets.id))
      .where(and(
        isNotNull(runs.assetEvidence.mitreTechniqueId),
        estateFilter({ db, views }, estate, runs.assetEvidence.supportingAssetId),
      ));
    const sources = views.assetEvidenceSources;
    const verdict = views.assetEvidenceVerdicts;
    const verdicts = await db
      .select({
        assetEvidenceId: verdict.assetEvidenceId,
        scenario: verdictScenario({ views }),
        id: verdict.id,
        state: verdictState(verdict.isExposed),
        observedAt: verdict.observedAt,
        recordedAt: verdict.recordedAt,
      })
      .from(verdict)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, verdict.assetEvidenceId))
      .where(and(
        isNotNull(views.assetEvidence.mitreTechniqueId),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ))
      .orderBy(verdict.assetEvidenceId, asc(verdict.recordedAt), asc(verdict.observedAt), asc(verdict.id));

    const history = views.assetEvidenceHistory;
    const standing = await db
      .select({
        assetEvidenceId: history.assetEvidenceId,
        marked: sql<boolean>`${sources.id} is not null`,
        scenario: observationScenario({ views }),
        at: history.stateChangedAt,
        standing: sql<boolean>`${inArray(listStateOf(history.state, history.origin, sql`'attack_simulation'`), [...STANDING_TEST_LIST_STATES])}`,
      })
      .from(history)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, history.assetEvidenceId))
      .leftJoin(sources, eq(sources.id, history.assetEvidenceSourceId))
      .where(and(
        isNotNull(views.assetEvidence.mitreTechniqueId),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ))
      .orderBy(history.assetEvidenceId, asc(history.stateChangedAt), asc(history.id));
    const observations = await db
      .select({
        assetEvidenceId: sources.assetEvidenceId,
        scenario: observationScenario({ views }),
        seenAt: sql<Date>`coalesce(${sources.lastSeenAt}, ${sources.observedAt})`.mapWith(sources.observedAt),
        // Closing an observation stamps its `observedAt`, a withdrawal its `withdrawnAt`.
        closedAt: sql<Date | null>`case when ${sources.status} = 'open' then null else coalesce(${sources.withdrawnAt}, ${sources.observedAt}) end`.mapWith(sources.observedAt),
      })
      .from(sources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, sources.assetEvidenceId))
      .where(and(
        isNotNull(views.assetEvidence.mitreTechniqueId),
        isNotNull(sources.result),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ));

    const testOf = (assetEvidenceId: string, scenario: string | null): string => JSON.stringify([assetEvidenceId, scenario]);
    const testsOfFinding = Map.groupBy(rows, (row) => row.id);
    const byTest = <R extends { assetEvidenceId: string, scenario: string | null, marked?: boolean }, T>(
      list: ReadonlyArray<R>,
      entryOf: (row: R) => T,
    ): Map<string, Array<T>> => {
      const grouped = new Map<string, Array<T>>();
      for (const row of list) {
        const tests = row.marked === false
          ? (testsOfFinding.get(row.assetEvidenceId) ?? []).map((test) => testOf(test.id, test.sourceScenarioId))
          : [testOf(row.assetEvidenceId, row.scenario)];
        for (const test of tests) {
          const group = grouped.get(test) ?? [];
          group.push(entryOf(row));
          grouped.set(test, group);
        }
      }
      return grouped;
    };
    const verdictsByTest = byTest(verdicts, ({ id, state, observedAt, recordedAt }): TimelineVerdict => ({ id, state, observedAt, recordedAt }));
    const standingByTest = byTest(standing, ({ at, standing: stands }): TimelineStanding => ({ at, standing: stands }));
    const observationsByTest = byTest(observations, ({ seenAt, closedAt }): TimelineObservation => ({ seenAt, closedAt }));
    return rows.map(({ id, ...row }) => {
      const test = testOf(id, row.sourceScenarioId);
      return {
        ...row,
        verdicts: verdictsByTest.get(test) ?? [],
        standing: standingByTest.get(test) ?? [],
        observations: observationsByTest.get(test) ?? [],
      };
    });
  },
  /**
   * One page of {@link testedAssets}, each host named, in `query`'s order: every row carries how many
   * hosts there are, so none comes back past the last page.
   */
  findTestedAssetPage: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    scored: ScoredTechniques,
    { expectationType, sortBy, sortDesc, offset, limit }: TestedAssetPageQuery,
  ) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const assets = testedAssets({ db, views }, estate, narrowing, scored, expectationType);
    return db
      .select({
        id: views.supportingAssets.id,
        name: views.supportingAssets.name,
        derivedName: views.supportingAssets.derivedName,
        tests: sql<number>`${assets.tests}`.mapWith(Number),
        heldTests: sql<number>`${assets.heldTests}`.mapWith(Number),
        techniques: sql<number>`${assets.techniques}`.mapWith(Number),
        lastTestAt: sql<Date>`${assets.lastTestAt}`.mapWith(views.assetEvidenceSources.evaluatedAt),
        total: sql<number>`count(*) over ()`.mapWith(Number),
      })
      .from(assets)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, assets.supportingAssetId))
      .orderBy(
        ...(sortBy === 'asset'
          ? orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.name, sortDesc)
          : [sql`${TESTED_ASSET_ORDERS[sortBy](assets)} ${sortDesc ? sql`desc` : sql`asc`} nulls last`]),
        asc(views.supportingAssets.id),
      )
      .limit(limit)
      .offset(offset);
  },

  /** {@link findTestedAssetPage}'s count, for a page that came back empty. */
  countTestedAssets: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    scored: ScoredTechniques,
    expectationType: ExpectationType,
  ): Promise<number> => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return 0;
    }
    const [row] = await db.select({ count: count() }).from(testedAssets({ db, views }, estate, narrowing, scored, expectationType));
    return row?.count ?? 0;
  },

  /** {@link techniqueTestFindings} summed per definition, with the hosts each reached. */
  findTechniqueTestProcedures: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    expectationType: ExpectationType,
  ) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const tested = techniqueTestFindings({ db, views }, estate, narrowing, expectationType);
    // bounded-by: the definitions voting for one control on one technique and its sub-techniques
    return db
      .select({
        definitionId: tested.definitionId,
        procedureId: views.findingDefinitions.attackProcedureId,
        procedureName: views.findingDefinitions.attackProcedureName,
        tests: sql<number>`sum(${tested.tests})`.mapWith(Number),
        heldTests: sql<number>`sum(${tested.heldTests})`.mapWith(Number),
        assetsTested: sql<number>`count(distinct ${tested.supportingAssetId})`.mapWith(Number),
        findingCount: sql<number>`count(*)`.mapWith(Number),
        lastTestAt: sql<Date>`max(${tested.lastTestAt})`.mapWith(views.assetEvidenceSources.evaluatedAt),
      })
      .from(tested)
      .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, tested.definitionId))
      .groupBy(tested.definitionId, views.findingDefinitions.attackProcedureId, views.findingDefinitions.attackProcedureName);
  },

  /** How many distinct hosts {@link techniqueTestFindings} reached. */
  countTechniqueTestHosts: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    expectationType: ExpectationType,
  ): Promise<number> => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return 0;
    }
    const tested = techniqueTestFindings({ db, views }, estate, narrowing, expectationType);
    const [row] = await db.select({ count: sql<number>`count(distinct ${tested.supportingAssetId})`.mapWith(Number) }).from(tested);
    return row?.count ?? 0;
  },

  /** The first `limit` rows of {@link techniqueTestFindings}, those where a test got through first, then the latest tested. */
  findTechniqueTestFindings: async (
    findings,
    estate: ResolvedEstate,
    narrowing: ValidationEvidenceNarrowing,
    expectationType: ExpectationType,
    limit: number,
  ) => {
    const { db, views } = standingRuns(findings);
    if (keepsNothing(narrowing)) {
      return [];
    }
    const tested = techniqueTestFindings({ db, views }, estate, narrowing, expectationType);
    return db
      .select({
        findingId: tested.findingId,
        definitionId: tested.definitionId,
        supportingAssetId: views.supportingAssets.id,
        assetName: views.supportingAssets.name,
        assetDerivedName: views.supportingAssets.derivedName,
        listState: tested.listState,
        tests: sql<number>`${tested.tests}`.mapWith(Number),
        heldTests: sql<number>`${tested.heldTests}`.mapWith(Number),
        lastTestAt: sql<Date>`${tested.lastTestAt}`.mapWith(views.assetEvidenceSources.evaluatedAt),
      })
      .from(tested)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, tested.supportingAssetId))
      .orderBy(sql`${tested.heldTests} < ${tested.tests} desc`, desc(tested.lastTestAt), asc(tested.findingId))
      .limit(limit);
  },

  /** The sources reporting the estate's findings of each definition, by name. */
  findDefinitionSources: async ({ db, views }, estate: ResolvedEstate, definitionIds: Array<string>) => {
    if (definitionIds.length === 0) {
      return [];
    }
    const name = reportedSourceName(views);
    // bounded-by: the given definitions, one row each
    return db
      .select({
        definitionId: sql<string>`${views.assetEvidence.definitionId}`,
        sources: sql<Array<string>>`coalesce(array_agg(distinct ${name} order by ${name}) filter (where ${name} is not null), array[]::text[])`,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
      .where(and(
        inUuids(views.assetEvidence.definitionId, definitionIds),
        eq(views.assetEvidenceSources.status, 'open'),
        estateFilter({ db, views }, estate, views.assetEvidence.supportingAssetId),
      ))
      .groupBy(views.assetEvidence.definitionId);
  },
});
