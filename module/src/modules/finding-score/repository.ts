import { compareCodePoints } from '@app/utils';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { and, arrayOverlaps, asc, count, countDistinct, desc, eq, exists, gt, gte, ilike, inArray, isNotNull, isNull, lt, max, ne, not, notExists, notInArray, or, sql } from 'drizzle-orm';
import { alias, unionAll } from 'drizzle-orm/pg-core';
import type { EvidenceState, SupportingAssetExposure } from '../supporting-assets/schema';
import type { AssetCategory, EvidenceHistoryOrigin, ExpectationType, FindingDefinitionKind, FindingListState, MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { RepositoryContext } from '../../registry';
import type { SeverityBand } from './bands';
import type { EntryOpeningKey, TechniqueScoreCellKey } from './technique-scores';
import type { VulnerabilityFilter } from './vulnerability-filter';
import type { CheckRef } from '../control-points/check-ref';
import { decidingMappingRow, definitionsDecidingControls, findingsOpeningTechniques, isOneOfDefinitions } from '../control-points/check-runs';
import { definitionIdOfCheckRef, isCheckNameRef, namesADefinition } from '../control-points/check-ref';
import { LATERAL_ON } from '../../db/lateral';
import { foldedLike, orderByFolded } from '../../db/fold-text';
import { escapeLikePattern } from '../../db/like-pattern';
import { inUuids } from '../../db/uuid-array';
import { cisaListedSql } from '../cve/cisa-listing';
import { cveNvdRecordMissing } from '../cve/nvd-record-sql';
import { entryOpenings } from '../entry-openings/schema';
import { isIntegrationSource } from '../integration-settings/schema';
import { defineRepository } from '../../registry';
import { estateFilter, estateOfMappedScope } from '../organizations/estate-filter';
import { assetReadable } from '../supporting-assets/asset-readable';
import { EXPECTATION_TYPE_TO_FUNCTION } from '../control-validation/constants';
import { DEFAULT_EVIDENCE_STATE, isTestFindingKind, NO_SOURCE_NAMES, UNRECOGNISED_LINE_KIND } from '../supporting-assets/constants';
import { assetEvidence } from '../supporting-assets/schema';
import { enabledIdentitiesOf } from '../supporting-assets/enabled-identities';
import { definitionDescriptions } from '../supporting-assets/definition-descriptions';
import { findingAsset } from '../supporting-assets/finding-asset';
import { pushedObservation, pushedSubSourceName, reportedObservation, reportedSourceName } from '../supporting-assets/reported-observation';
import { findingKindOfStored, storedCheckName, storedDefinitionKind } from '../supporting-assets/finding-kind';
import { findingListState, latestEvidenceState, latestVerdictsOf, storedFindingVerdict } from '../supporting-assets/latest-evidence-state';
import { isEntryRow } from '../supporting-assets/finding-state';
import { viewsByTestRun } from '../supporting-assets/test-runs';
import { SEVERITY_BAND_MINIMUMS } from './bands';
import {
  assetPostureHistory,
  assetPostures,
  assetTechniqueScores,
  findingMetricDaily,
  findingScoreHistory,
  findingScores,
  uniqueFindingScoreHistory,
  uniqueFindingScores,
} from './schema';

export interface EvidenceScope {
  evidenceId?: string,
  /** Only ever a bounded list, never the whole estate. */
  evidenceIds?: Array<string>,
}

export const FINDING_SORT_KEYS = [
  'score',
  'name',
  'kind',
  'currentState',
  'assetName',
  'assetCategoryId',
  'lastEvaluatedAt',
  'firstSeenAt',
] as const;

export type FindingSortKey = (typeof FINDING_SORT_KEYS)[number];

/** The findings and their scores, read through the secured views or, for a posture, the raw tables. */
type ScoredFindingTables = Pick<RepositoryContext['views'], 'assetEvidence' | 'findingScores'> | { assetEvidence: typeof assetEvidence, findingScores: typeof findingScores };

/** A row no recompute has filled carries no exploitability, and is left out rather than read as zero. */
const applicableWithExploitability = (tables: ScoredFindingTables) => and(
  eq(tables.assetEvidence.currentState, 'applicable'),
  isNotNull(tables.findingScores.exploitability),
);

/**
 * The band of the exploitability's 0 to 100 figure. The minimums are whole numbers, so comparing
 * the untruncated figure places a row exactly where `partFigure` would.
 */
const exploitabilityBandConditions = (tables: ScoredFindingTables): Record<SeverityBand, SQL> => {
  const figure = sql`(100 * ${tables.findingScores.exploitability})`;
  return {
    critical: sql`${figure} >= ${SEVERITY_BAND_MINIMUMS.critical}`,
    high: sql`${figure} >= ${SEVERITY_BAND_MINIMUMS.high} and ${figure} < ${SEVERITY_BAND_MINIMUMS.critical}`,
    medium: sql`${figure} >= ${SEVERITY_BAND_MINIMUMS.medium} and ${figure} < ${SEVERITY_BAND_MINIMUMS.high}`,
    low: sql`${figure} < ${SEVERITY_BAND_MINIMUMS.medium}`,
  };
};

/**
 * The findings the score reads: those of a vulnerability definition only. An attack is a
 * control's answer to a test, read as the asset's prevention and detection ratios, and scoring it as
 * a vulnerability would count the same verdict twice.
 */
const isScoredFinding = (ctx: Pick<RepositoryContext, 'db' | 'views'>) => findingsOfType(ctx, 'vulnerability');

/**
 * The CVE a finding's definition is: a vulnerability's definition takes the id of its `cve` row, and
 * no other definition shares an id with one.
 */
const cveOfDefinition = (views: RepositoryContext['views']) => eq(views.cve.id, views.assetEvidence.definitionId);

const evidenceScopeWhere = (ctx: Pick<RepositoryContext, 'db' | 'views'>, scope: EvidenceScope) => {
  const { views } = ctx;
  return and(
    isScoredFinding(ctx),
    scope.evidenceId ? eq(views.assetEvidence.id, scope.evidenceId) : undefined,
    scope.evidenceIds ? inArray(views.assetEvidence.id, scope.evidenceIds) : undefined,
  );
};

/** Names no source: a finding attached by hand, whose only row in `asset_evidence_sources` is its `manual` observation. */
const NO_SOURCE = 'user';

/**
 * A finding no source reports. Correlated on the row under test rather than tested against the
 * set of reported ids, because a `NOT IN` over the secured view cannot become an anti-join: the
 * view hides the column's `NOT NULL`, so Postgres keeps a per-row rescan of the whole set.
 */
const findingReportedByNobody = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>) =>
  notExists(
    db.select({ reported: sql`1` })
      .from(views.assetEvidenceSources)
      .where(and(eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id), reportedObservation(views))),
  );

/**
 * The findings one source reports, under any name `reportedSourceName` or `pushedSubSourceName`
 * gives it: a connector's source, a pushing source, or a scanner one names. The list's source
 * filter and its counts share these names. `user` is checked first, since it names no source at all.
 */
const findingsReportedBySource = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  source: string | null,
) => {
  if (source === NO_SOURCE) {
    return findingReportedByNobody({ db, views });
  }
  if (source === null || NO_SOURCE_NAMES.includes(source)) {
    return undefined;
  }
  const pushedAs = and(
    pushedObservation(views),
    or(eq(views.assetEvidenceSources.source, source), eq(views.assetEvidenceSources.subSource, source)),
  );
  const sourceFilterSq = db.select({ assetEvidenceId: views.assetEvidenceSources.assetEvidenceId })
    .from(views.assetEvidenceSources)
    .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
    .where(isIntegrationSource(source) ? or(eq(views.integrationSettings.source, source), pushedAs) : pushedAs);
  return inArray(views.assetEvidence.id, sourceFilterSq);
};

/**
 * The findings at least one open observation tags with any of `tags`. A closed observation's tags
 * no longer describe the finding, as on the finding's own page.
 */
const findingsCarryingTags = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  tags: ReadonlyArray<string> | null | undefined,
) => (tags == null || tags.length === 0
  ? undefined
  : exists(
    db.select({ tagged: sql`1` })
      .from(views.assetEvidenceSources)
      .where(and(
        eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id),
        eq(views.assetEvidenceSources.status, 'open'),
        arrayOverlaps(views.assetEvidenceSources.tags, [...tags]),
      )),
  ));

/** The most tags the filter lists: the busiest ones, so a tenant tagging freely still gets a menu. */
export const FINDING_TAG_COUNTS_LIMIT = 500;

/** A row the recompute wrote with no score. */
const findingPendingVector = (views: RepositoryContext['views']) =>
  sql<boolean>`(${views.findingScores.assetEvidenceId} is not null and ${views.findingScores.score} is null)`;

/** Every scored finding and every technique finding. A CVE finding not scored yet is counted apart, never listed. */
const isListedFinding = (views: RepositoryContext['views']) => or(
  isNotNull(views.findingScores.assetEvidenceId),
  isNotNull(views.assetEvidence.mitreTechniqueId),
);

/** A misconfiguration or a compliance check: a finding no score weighs, which the control it counts for weighs. */
const isMisconfiguration = (views: RepositoryContext['views']) => or(isNotNull(views.assetEvidence.misconfigurationKind), isNotNull(views.assetEvidence.checkName));

/**
 * What the findings list and the unique findings show: the listed findings and the misconfigurations.
 * A misconfiguration stays out of the estate figures and the dashboards, which weigh risk: it carries
 * none of its own, the control its check measures does.
 */
const isOnFindingsList = (views: RepositoryContext['views']) => or(isListedFinding(views), isMisconfiguration(views));

/** What a read over the findings list joins, so `listedState` reads the definition's kind off it. */
const definitionJoin = (views: RepositoryContext['views']) => [views.findingDefinitions, eq(views.findingDefinitions.id, views.assetEvidence.definitionId)] as const;

const listedState = (views: RepositoryContext['views']) => findingListState(views, views.findingDefinitions.kind);

const findingsOfType = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, type: FindingDefinitionKind | null | undefined) => (type == null
  ? undefined
  : inArray(
    views.assetEvidence.definitionId,
    db.select({ id: views.findingDefinitions.id }).from(views.findingDefinitions).where(eq(views.findingDefinitions.kind, type)),
  ));

/**
 * What narrows the findings list. `asset` reads one asset's findings: there, a CVE finding not scored
 * yet is listed too, with no score, since an asset page shows a finding it just had attached.
 */
export interface ListedFindingsFilter {
  state: EvidenceState | null,
  /** Narrows to the findings in any of these list states; null lets every one through. */
  states?: ReadonlyArray<FindingListState> | null,
  source: string | null,
  /** Narrows to the findings carrying any of these tags; null or empty lets every one through. */
  tags?: ReadonlyArray<string> | null,
  mappedToOrganizationId: string | null,
  vulnerability?: VulnerabilityFilter | null,
  type?: FindingDefinitionKind | null,
  /** The assets a way in holds on, by their exposure and their family. No exposure matches nothing. */
  wayIn?: { exposures: Array<SupportingAssetExposure>, setAsideOn: Array<AssetCategory> } | null,
  /** Matches the flaw's id or name, and the asset's name outside one asset's list. */
  search?: string | null,
  /** Narrows to the findings the mapping decides these controls by; none matches nothing, null lets every finding through. */
  countedBy?: ReadonlyArray<CountingControlRef> | null,
  asset?: {
    supportingAssetId: string,
    mitreTechniqueExternalId: string | null,
    expectationType: ExpectationType | null,
    /** Narrows to these findings; null lets every one through. */
    evidenceIds?: ReadonlyArray<string> | null,
  },
}

/** A control or layer, whose findings are those of the definitions the mapping decides it by, on whatever family. */
export interface CountingControlRef {
  capabilityId: string,
}

const findingsCountedBy = (
  context: Pick<RepositoryContext, 'db' | 'views'>,
  controls: ReadonlyArray<CountingControlRef> | null | undefined,
) => {
  if (controls === null || controls === undefined) {
    return undefined;
  }
  return controls.length === 0
    ? sql`false`
    : isOneOfDefinitions(context.views.assetEvidence.definitionId, definitionsDecidingControls(context, controls.map(({ capabilityId }) => capabilityId)));
};

/** A definition the mapping decides a control or layer by, on the asset families that member protects. */
export interface CountingTarget {
  definitionId: string,
  families: ReadonlyArray<AssetCategory>,
}

/**
 * Whether a finding of a definition on an asset of `category` counts for a member: the engine applies
 * a control only on the families it protects. Both columns must be among the grouped ones.
 */
const countsOnFamily = (
  views: RepositoryContext['views'],
  targets: ReadonlyArray<CountingTarget>,
) => {
  const counting = targets.filter((target) => target.families.length > 0);
  return counting.length === 0
    ? sql<boolean>`false`
    : sql<boolean>`(${or(...counting.map((target) => and(
      eq(views.assetEvidence.definitionId, target.definitionId),
      inArray(views.supportingAssets.categoryId, [...target.families]),
    )))})`;
};

/** Subqueries, so a count needs no flaw table joined to every finding it reads. */
const flawsMatchingSearch = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, search: string) => {
  const needle = `%${escapeLikePattern(search)}%`;
  return {
    cves: db.select({ id: views.cve.id }).from(views.cve).where(or(
      ilike(views.cve.cveId, needle),
      foldedLike(views.cve.cveTitleFolded, search, 'contains'),
    )),
    techniques: db.select({ id: views.mitreTechniques.id }).from(views.mitreTechniques).where(or(
      ilike(views.mitreTechniques.externalId, needle),
      foldedLike(views.mitreTechniques.nameFolded, search, 'contains'),
    )),
  };
};

/** The kind is stored as a code whose words the label reads in English, a check's name folded. */
const misconfigurationMatchingSearch = (columns: { check: PgColumn, kind: PgColumn, detail: PgColumn, checkName: PgColumn | SQL }, search: string) => {
  const needle = `%${escapeLikePattern(search)}%`;
  return or(
    and(isNotNull(columns.kind), or(
      ilike(sql`replace(${columns.kind}, '_', ' ')`, needle),
      ilike(columns.check, needle),
      ilike(columns.detail, needle),
    )),
    ilike(columns.checkName, needle),
  );
};

const evidenceMisconfigurationColumns = (views: RepositoryContext['views']) => ({
  check: views.assetEvidence.misconfigurationCheck,
  kind: views.assetEvidence.misconfigurationKind,
  detail: views.assetEvidence.misconfigurationDetail,
  checkName: views.assetEvidence.checkName,
});

const findingsMatchingSearch = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  search: string | null | undefined,
  matchesAssetName: boolean,
) => {
  if (!search) {
    return undefined;
  }
  const { cves, techniques } = flawsMatchingSearch({ db, views }, search);
  return or(
    inArray(views.assetEvidence.cveId, cves),
    inArray(views.assetEvidence.mitreTechniqueId, techniques),
    misconfigurationMatchingSearch(evidenceMisconfigurationColumns(views), search),
    matchesAssetName
      ? inArray(
        views.assetEvidence.supportingAssetId,
        db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(foldedLike(views.supportingAssets.displayNameFolded, search, 'contains')),
      )
      : undefined,
  );
};

const listedFindingsWhere = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  filter: ListedFindingsFilter,
) => {
  const { asset } = filter;
  return and(
    asset ? eq(views.assetEvidence.supportingAssetId, asset.supportingAssetId) : isOnFindingsList(views),
    findingsOfType({ db, views }, filter.type),
    findingsInFilteredState(views, filter),
    findingsInListStates(views, filter.states ?? null),
    findingsReportedBySource({ db, views }, filter.source),
    findingsCarryingTags({ db, views }, filter.tags),
    findingsOnEstate({ db, views }, filter.mappedToOrganizationId),
    findingsOfVulnerability({ db, views }, filter.vulnerability ?? null),
    findingsOnWayIn({ db, views }, filter.wayIn ?? null),
    findingsCountedBy({ db, views }, filter.countedBy),
    asset?.mitreTechniqueExternalId
      ? inArray(
        views.assetEvidence.mitreTechniqueId,
        db.select({ id: views.mitreTechniques.id }).from(views.mitreTechniques).where(eq(views.mitreTechniques.externalId, asset.mitreTechniqueExternalId)),
      )
      : undefined,
    asset?.expectationType ? eq(views.assetEvidence.expectationType, asset.expectationType) : undefined,
    asset?.evidenceIds ? inUuids(views.assetEvidence.id, asset.evidenceIds) : undefined,
    findingsMatchingSearch({ db, views }, filter.search, asset === undefined),
  );
};

/**
 * The ids of a findings page ordered highest score first, in that order: the scored findings
 * first, then, once a page reaches past the last of them, the findings with no score by id, as
 * `score desc nulls last, id` orders them all.
 */
const highestScoredPageIds = async (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  listed: SQL | undefined,
  page: { limit: number, offset: number },
): Promise<Array<string>> => {
  const scored = and(listed, isNotNull(views.findingScores.score));
  const scoredIds = await db
    .select({ assetEvidenceId: views.findingScores.assetEvidenceId })
    .from(views.assetEvidence)
    .innerJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .innerJoin(...definitionJoin(views))
    .where(scored)
    .orderBy(sql`${views.findingScores.score} desc nulls last`, asc(views.findingScores.assetEvidenceId))
    .limit(page.limit)
    .offset(page.offset)
    .then((rows) => rows.map((row) => row.assetEvidenceId));
  if (scoredIds.length === page.limit) {
    return scoredIds;
  }
  // A page holding no scored finding starts past all of them, so their count places it.
  const scoredBefore = scoredIds.length > 0
    ? page.offset + scoredIds.length
    : await db
      .select({ value: count() })
      .from(views.assetEvidence)
      .innerJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...definitionJoin(views))
      .where(scored)
      .then((rows) => rows.at(0)?.value ?? 0);
  const unscoredIds = await db
    .select({ assetEvidenceId: views.assetEvidence.id })
    .from(views.assetEvidence)
    .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .innerJoin(...definitionJoin(views))
    // A finding whose score a recompute cleared since the first statement is already on the page.
    .where(and(listed, isNull(views.findingScores.score), scoredIds.length === 0 ? undefined : notInArray(views.assetEvidence.id, scoredIds)))
    .orderBy(asc(views.assetEvidence.id))
    .limit(page.limit - scoredIds.length)
    .offset(Math.max(0, page.offset - scoredBefore))
    .then((rows) => rows.map((row) => row.assetEvidenceId));
  return [...scoredIds, ...unscoredIds];
};

const findingsInState = (views: RepositoryContext['views'], state: EvidenceState) =>
  eq(views.assetEvidence.currentState, state);

const findingsInFilteredState = (views: RepositoryContext['views'], filter: ListedFindingsFilter) =>
  (filter.state === null ? undefined : findingsInState(views, filter.state));

const findingsInListStates = (views: RepositoryContext['views'], states: ReadonlyArray<FindingListState> | null) => {
  if (states === null) {
    return undefined;
  }
  return states.length === 0 ? sql`false` : inArray(listedState(views), [...states]);
};

/** `null` for a scope measured over the whole tenant estate: the caller resolves the mode. */
const findingsOnEstate = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  mappedToOrganizationId: string | null,
) => estateFilter({ db, views }, estateOfMappedScope(mappedToOrganizationId), views.assetEvidence.supportingAssetId);

const findingsOfVulnerability = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  vulnerability: VulnerabilityFilter | null,
) => {
  if (vulnerability === null) {
    return undefined;
  }
  if (vulnerability.kind === 'cve') {
    return inArray(
      views.assetEvidence.cveId,
      db.select({ id: views.cve.id }).from(views.cve).where(eq(views.cve.cveId, vulnerability.cveId)),
    );
  }
  return and(
    inArray(
      views.assetEvidence.mitreTechniqueId,
      db.select({ id: views.mitreTechniques.id }).from(views.mitreTechniques).where(eq(views.mitreTechniques.externalId, vulnerability.externalId)),
    ),
    eq(views.assetEvidence.expectationType, vulnerability.expectationType),
  );
};

const findingsOnWayIn = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  wayIn: ListedFindingsFilter['wayIn'] | null,
) => {
  if (wayIn === null || wayIn === undefined) {
    return undefined;
  }
  if (wayIn.exposures.length === 0) {
    return sql`false`;
  }
  return inArray(
    views.assetEvidence.supportingAssetId,
    db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(and(
      inArray(views.supportingAssets.exposure, wayIn.exposures),
      wayIn.setAsideOn.length === 0 ? undefined : notInArray(views.supportingAssets.categoryId, wayIn.setAsideOn),
    )),
  );
};

/** What the Findings page sorts by: `gain` reads a run's figures, which only a caller naming one has. */
export const UNIQUE_FINDING_PAGE_SORT_KEYS = ['score', 'affectedAssets', 'name', 'age'] as const;

export const UNIQUE_FINDING_SORT_KEYS = ['gain', ...UNIQUE_FINDING_PAGE_SORT_KEYS] as const;

export type UniqueFindingSortKey = (typeof UNIQUE_FINDING_SORT_KEYS)[number];

export interface UniqueFindingScope {
  source: string | null,
  /** Narrows to the unique findings with a member carrying any of these tags. */
  tags?: ReadonlyArray<string> | null,
  mappedToOrganizationId: string | null,
  /** Matches the CVE's id or title, the technique's id or name, or the misconfiguration's kind or check. */
  search?: string | null,
  type?: FindingDefinitionKind | null,
}

const uniqueFindingsMatchingSearch = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, search: string | null | undefined) => {
  if (!search) {
    return undefined;
  }
  const { cves, techniques } = flawsMatchingSearch({ db, views }, search);
  return or(
    inArray(views.uniqueFindingScores.definitionId, cves),
    inArray(views.uniqueFindingScores.mitreTechniqueId, techniques),
    misconfigurationMatchingSearch({
      check: views.uniqueFindingScores.misconfigurationCheck,
      kind: views.uniqueFindingScores.misconfigurationKind,
      detail: views.uniqueFindingScores.misconfigurationDetail,
      checkName: storedCheckName(views, views.uniqueFindingScores),
    }, search),
  );
};

const uniqueFindingsOfType = (views: RepositoryContext['views'], type: FindingDefinitionKind | null | undefined) =>
  (type == null ? undefined : eq(findingKindOfStored(views, views.uniqueFindingScores), type));

export interface UniqueFindingListOptions {
  /** Leaves out the technique groups. */
  cveOnly?: boolean,
  /** The run whose `crq_cve_what_if_results` rows give each CVE group its gain; groups it has no row for read null. */
  gainRunId?: string | null,
}

/**
 * The definitions of the tenant matching `where`, as a subquery: an estate's findings test their
 * definition against it rather than join the definitions, a join the secured views' row estimates
 * plan as a nested loop over every finding.
 */
const definitionsWhere = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, where: SQL | undefined) =>
  db.select({ id: views.findingDefinitions.id }).from(views.findingDefinitions).where(where);

const uniqueFindingMemberWhere = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, mappedToOrganizationId: string | null) => and(
  isOnFindingsList(views),
  findingsInState(views, 'applicable'),
  findingsOnEstate({ db, views }, mappedToOrganizationId),
);

/** A technique's attacks make one unique finding by the technique and the function they test, whatever the control. */
const testsATechnique = (views: RepositoryContext['views']) => isNotNull(views.findingDefinitions.attackTechnique);

const techniqueOfDefinition = (views: RepositoryContext['views']) =>
  eq(views.mitreTechniques.externalId, views.findingDefinitions.attackTechnique);

const expectationTypeOfDefinition = (views: RepositoryContext['views']) => sql<ExpectationType>`(case
  when ${views.findingDefinitions.attackFunction} = 'prevent' then 'prevention'
  when ${views.findingDefinitions.attackFunction} = 'detect' then 'detection'
end)`;

/** The unique findings grouped by technique: each one's definitions, read off the definitions alone. */
const techniqueDefinitions = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, where?: SQL) => db
  .select({
    id: views.findingDefinitions.id,
    // Aliased apart from the findings' own columns, for the selects that join it as a subquery.
    mitreTechniqueRef: sql<string>`${views.mitreTechniques.id}`.as('tested_technique_ref'),
    expectationType: expectationTypeOfDefinition(views).as('tested_expectation_type'),
  })
  .from(views.findingDefinitions)
  .innerJoin(views.mitreTechniques, techniqueOfDefinition(views))
  .where(and(testsATechnique(views), where));

const techniqueGroupKey = (group: { mitreTechniqueRef: string | null, expectationType: string | null }) => `${group.mitreTechniqueRef}:${group.expectationType}`;

/** The stored misconfiguration and compliance check unique findings matching `where`, each with the definition it reads. */
const misconfigurationDefinitionsOf = async ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, where: SQL | undefined) => {
  const stored = views.uniqueFindingScores;
  return db
    .select({ id: stored.id, definitionId: sql<string>`${stored.definitionId}` })
    .from(stored)
    .where(and(isNotNull(stored.definitionId), inArray(storedDefinitionKind(views, stored), ['misconfiguration', 'compliance_check']), where));
};

/** A misconfiguration or compliance check unique finding, in one estate. */
export type UniqueMisconfigurationRef = CheckRef & { mappedToOrganizationId: string | null };

/**
 * A misconfiguration unique finding with the definition it reads, resolved before its findings are:
 * a definition known when the query is planned reads its findings through their index.
 */
type ResolvedMisconfigurationRef = UniqueMisconfigurationRef & { definitionId: string | null, definitionName: string | null };

const resolveMisconfiguration = async <T extends UniqueMisconfigurationRef>({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, ref: T): Promise<T & { definitionId: string | null, definitionName: string | null }> => {
  if (!namesADefinition(ref)) {
    return { ...ref, definitionId: null, definitionName: null };
  }
  const [definition] = await db
    .select({ id: views.findingDefinitions.id, name: views.findingDefinitions.name })
    .from(views.findingDefinitions)
    .where(eq(views.findingDefinitions.id, definitionIdOfCheckRef(views, ref)));
  return { ...ref, definitionId: definition?.id ?? null, definitionName: definition?.name ?? null };
};

const ofDefinition = (views: RepositoryContext['views'], definitionId: string | null) =>
  (definitionId === null ? sql`false` : eq(views.assetEvidence.definitionId, definitionId));

/** A unique technique finding's definitions, resolved before its findings are read, as a misconfiguration's is. */
const techniqueDefinitionIds = async (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  technique: { externalId: string, expectationType: ExpectationType },
): Promise<Array<string>> => (await db
  .select({ id: views.findingDefinitions.id })
  .from(views.findingDefinitions)
  .where(and(
    eq(views.findingDefinitions.attackTechnique, technique.externalId),
    eq(views.findingDefinitions.attackFunction, EXPECTATION_TYPE_TO_FUNCTION[technique.expectationType]),
  ))).map((row) => row.id);

const ofDefinitions = (views: RepositoryContext['views'], definitionIds: ReadonlyArray<string>) =>
  (definitionIds.length === 0 ? sql`false` : inUuids(views.assetEvidence.definitionId, definitionIds));

/** A unique CVE finding's findings: a vulnerability's definition takes the id of its `cve` row. */
const ofCve = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, cveId: string) =>
  inArray(views.assetEvidence.definitionId, db.select({ id: views.cve.id }).from(views.cve).where(eq(views.cve.cveId, cveId)));

export const MISCONFIGURATION_OPERATORS = ['all', 'tenant', 'third-party'] as const;

export type MisconfigurationOperator = (typeof MISCONFIGURATION_OPERATORS)[number];

/**
 * What narrows the Assets tab of a misconfiguration unique finding: the list states of each asset's
 * worst finding (`worstMisconfigurationPerAsset`), null reading every state.
 */
export type UniqueMisconfigurationAssetsFilter = UniqueMisconfigurationRef & {
  states: ReadonlyArray<FindingListState> | null,
  operatedBy: MisconfigurationOperator,
  /** The asset families a control protects, those of the controls a link names; null reads every family. */
  families?: ReadonlyArray<AssetCategory> | null,
};

const uniqueMisconfigurationMemberWhere = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, ref: ResolvedMisconfigurationRef) => and(
  ofDefinition(views, ref.definitionId),
  uniqueFindingMemberWhere({ db, views }, ref.mappedToOrganizationId),
);

/** Every finding of the kind in the estate, whatever its state. Reads `assetEvidence` alone: a misconfiguration has no score row to join. */
const uniqueMisconfigurationAssetsWhere = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, filter: Omit<UniqueMisconfigurationAssetsFilter, 'states'> & { definitionId: string | null }) => {
  const operated = exists(db.select({ one: sql`1` })
    .from(views.thirdPartyAssets)
    .where(eq(views.thirdPartyAssets.supportingAssetId, views.assetEvidence.supportingAssetId)));
  return and(
    ofDefinition(views, filter.definitionId),
    findingsOnEstate({ db, views }, filter.mappedToOrganizationId),
    filter.operatedBy === 'all' ? undefined : filter.operatedBy === 'third-party' ? operated : not(operated),
    filter.families === null || filter.families === undefined
      ? undefined
      : inArray(
        views.assetEvidence.supportingAssetId,
        db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(filter.families.length === 0 ? sql`false` : inArray(views.supportingAssets.categoryId, [...filter.families])),
      ),
  );
};

/**
 * A check's finding, worst first: applicable, then undetermined, then set aside or closed, then
 * passed, which only a compliance check can read, and only when none of its observations still fails
 * under a person's decision.
 */
const MISCONFIGURATION_UNDETERMINED_RANK = 1;
const MISCONFIGURATION_PASSED_RANK = 3;
const misconfigurationStateRank = (views: RepositoryContext['views']) => sql<number>`(case
  when ${views.assetEvidence.currentState} = ${'applicable' satisfies EvidenceState} then 0
  when ${views.assetEvidence.currentStateOrigin} = ${'undetermined' satisfies EvidenceHistoryOrigin} then ${MISCONFIGURATION_UNDETERMINED_RANK}
  when ${views.assetEvidence.latestVerdictExposed} = false
    and ${views.assetEvidence.checkName} is not null
    and not exists (
      select 1 from ${views.assetEvidenceSources}
      where ${views.assetEvidenceSources.assetEvidenceId} = ${views.assetEvidence.id}
        and ${views.assetEvidenceSources.status} = 'open' and ${views.assetEvidenceSources.isExposed}
    ) then ${MISCONFIGURATION_PASSED_RANK}
  else 2 end)`;

/** Each asset carrying a finding of the kind in the estate, in the state of its worst one. */
const worstMisconfigurationPerAsset = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, filter: Omit<UniqueMisconfigurationAssetsFilter, 'states'> & { definitionId: string | null }) => {
  const rank = misconfigurationStateRank(views);
  // bounded-by: restricted inside to the findings of one check and kind in the estate, one per asset and definition
  return db
    .selectDistinctOn([views.assetEvidence.supportingAssetId], {
      evidenceId: views.assetEvidence.id,
      supportingAssetId: views.assetEvidence.supportingAssetId,
      currentState: views.assetEvidence.currentState,
      passed: sql<boolean>`(${rank} = ${MISCONFIGURATION_PASSED_RANK})`.as('passed'),
      undetermined: sql<boolean>`(${rank} = ${MISCONFIGURATION_UNDETERMINED_RANK})`.as('undetermined'),
      // The rank read as a list state, a finding set aside or closed telling a person's decision from a source's.
      listState: sql<FindingListState>`case ${rank}
        when 0 then 'applicable'
        when ${MISCONFIGURATION_UNDETERMINED_RANK} then 'undetermined'
        when ${MISCONFIGURATION_PASSED_RANK} then 'passed'
        else case when ${views.assetEvidence.currentStateOrigin} in ('not_exposed', 'no_longer_reported') then 'resolved' else 'set_aside' end
      end`.as('list_state'),
      stateChangedAt: views.assetEvidence.currentStateChangedAt,
      createdAt: views.assetEvidence.createdAt,
      evaluatedAt: views.assetEvidence.evaluatedAt,
    })
    .from(views.assetEvidence)
    .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
    .where(uniqueMisconfigurationAssetsWhere({ db, views }, filter))
    .orderBy(
      asc(views.assetEvidence.supportingAssetId),
      asc(rank),
      asc(views.assetEvidence.id),
    )
    .as('worst_misconfiguration');
};

/** A CVE group no member of which is scored, while one is pending a vector. */
const uniqueCvePendingVector = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  group: { cveRef: SQLWrapper, uniqueScore: SQLWrapper },
  mappedToOrganizationId: string | null,
) => sql<boolean>`(${group.uniqueScore} is null and exists (${db
  .select({ one: sql`1` })
  .from(views.assetEvidence)
  .innerJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
  .where(and(
    sql`${views.assetEvidence.definitionId} = ${group.cveRef}`,
    isNull(views.findingScores.score),
    uniqueFindingMemberWhere({ db, views }, mappedToOrganizationId),
  ))}))`;

const uniqueFindingInScope = (views: RepositoryContext['views'], mappedToOrganizationId: string | null) => (mappedToOrganizationId === null
  ? isNull(views.uniqueFindingScores.organizationId)
  : eq(views.uniqueFindingScores.organizationId, mappedToOrganizationId));

const uniqueFindingFigures = (views: RepositoryContext['views']) => ({
  scores: sql<Array<number>>`coalesce(array_agg(${views.findingScores.score}) filter (where ${views.findingScores.score} is not null), array[]::double precision[])`,
  affectedAssetCount: countDistinct(views.assetEvidence.supportingAssetId),
  firstSeenAt: sql<Date>`min(${views.assetEvidence.createdAt})`.mapWith((value: string) => new Date(value)),
});

/**
 * Every unique finding of the tenant, or of each closed organization over the assets mapped to it,
 * with its members' scores, empty for a technique group. A misconfiguration's check, kind and
 * wording are the least of its findings' when its definition holds several spellings or sources.
 */
const readUniqueFindingInputs = async ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, byClosedOrganization: boolean) => {
  const techniques = techniqueDefinitions({ db, views }).as('technique_definition');
  const definitionFields = {
    organizationId: byClosedOrganization ? views.organizationAssets.organizationId : sql<string | null>`null::uuid`,
    definitionId: views.assetEvidence.definitionId,
    misconfigurationCheck: sql<MisconfigurationCheck | null>`min(${views.assetEvidence.misconfigurationCheck})`,
    misconfigurationKind: sql<MisconfigurationKind | null>`min(${views.assetEvidence.misconfigurationKind})`,
    misconfigurationDetail: sql<string | null>`min(${views.assetEvidence.misconfigurationDetail})`,
    ...uniqueFindingFigures(views),
  };
  const techniqueFields = {
    organizationId: definitionFields.organizationId,
    mitreTechniqueRef: techniques.mitreTechniqueRef,
    expectationType: techniques.expectationType,
    ...uniqueFindingFigures(views),
  };
  const membersOf = (where: SQL) => and(
    uniqueFindingMemberWhere({ db, views }, null),
    byClosedOrganization ? eq(views.organizations.estateMode, 'closed') : undefined,
    inArray(views.assetEvidence.definitionId, definitionsWhere({ db, views }, where)),
  );
  const definitionsGroup = { where: membersOf(not(testsATechnique(views))), by: views.assetEvidence.definitionId };
  const techniquesGroup = { where: membersOf(testsATechnique(views)), by: [techniques.mitreTechniqueRef, techniques.expectationType] as const };
  const organizationMember = [
    [views.organizationAssets, eq(views.organizationAssets.supportingAssetId, views.assetEvidence.supportingAssetId)],
    [views.organizations, eq(views.organizations.id, views.organizationAssets.organizationId)],
  ] as const;
  const scoreJoin = [views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id)] as const;
  // One after the other: the recompute reads them inside its transaction, on one connection.
  const byDefinition = await (byClosedOrganization
    ? db.select(definitionFields).from(views.assetEvidence).innerJoin(...organizationMember[0]).innerJoin(...organizationMember[1]).leftJoin(...scoreJoin)
      .where(definitionsGroup.where).groupBy(views.organizationAssets.organizationId, definitionsGroup.by)
    : db.select(definitionFields).from(views.assetEvidence).leftJoin(...scoreJoin)
      .where(definitionsGroup.where).groupBy(definitionsGroup.by));
  // Attacks alone, few beside the estate's vulnerabilities, so the join to their definitions stays small.
  const byTechnique = await (byClosedOrganization
    ? db.select(techniqueFields).from(views.assetEvidence).innerJoin(...organizationMember[0]).innerJoin(...organizationMember[1]).leftJoin(...scoreJoin)
      .innerJoin(techniques, eq(techniques.id, views.assetEvidence.definitionId))
      .where(techniquesGroup.where).groupBy(views.organizationAssets.organizationId, ...techniquesGroup.by)
    : db.select(techniqueFields).from(views.assetEvidence).leftJoin(...scoreJoin)
      .innerJoin(techniques, eq(techniques.id, views.assetEvidence.definitionId))
      .where(techniquesGroup.where).groupBy(...techniquesGroup.by));
  const vulnerabilities = await definitionsWhere({ db, views }, eq(views.findingDefinitions.kind, 'vulnerability'));
  const vulnerabilityIds = new Set(vulnerabilities.map((row) => row.id));
  return [
    ...byDefinition.map(({ definitionId, ...row }) => {
      const isVulnerability = vulnerabilityIds.has(definitionId);
      return {
        ...row,
        definitionId,
        cveRef: isVulnerability ? definitionId : null,
        mitreTechniqueRef: null,
        expectationType: null,
        misconfigurationCheck: isVulnerability ? null : row.misconfigurationCheck,
        misconfigurationKind: isVulnerability ? null : row.misconfigurationKind,
        misconfigurationDetail: isVulnerability ? null : row.misconfigurationDetail,
      };
    }),
    ...byTechnique.map((row) => ({ ...row, definitionId: null, cveRef: null, misconfigurationCheck: null, misconfigurationKind: null, misconfigurationDetail: null })),
  ];
};

const uniqueFindingHistoryWhere = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  params: { cveId: string, mappedToOrganizationId: string | null },
) => and(
  inArray(views.uniqueFindingScoreHistory.cveId, db.select({ id: views.cve.id }).from(views.cve).where(eq(views.cve.cveId, params.cveId))),
  params.mappedToOrganizationId === null
    ? isNull(views.uniqueFindingScoreHistory.organizationId)
    : eq(views.uniqueFindingScoreHistory.organizationId, params.mappedToOrganizationId),
);

/** The stored unique findings the source reports, and the tags a member carries, at least one applicable member of, in the estate. */
const uniqueFindingsReportedWhere = async ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, scope: UniqueFindingScope): Promise<SQL | undefined> => {
  const reporting = and(findingsReportedBySource({ db, views }, scope.source), findingsCarryingTags({ db, views }, scope.tags));
  if (reporting === undefined) {
    return undefined;
  }
  const stored = views.uniqueFindingScores;
  const reportedWhere = (where: SQL | undefined) => and(where, uniqueFindingMemberWhere({ db, views }, scope.mappedToOrganizationId), reporting);
  // Distinct, or a large estate's list outgrows the hash a subplan under `or` needs and is rescanned per row.
  // Kinds read apart, told by `cve_id`: a join to the definitions is planned for one row and loops over every finding.
  const reported = (vulnerabilities: boolean) => db
    .selectDistinct({ id: views.assetEvidence.definitionId })
    .from(views.assetEvidence)
    .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .where(reportedWhere(vulnerabilities ? isNotNull(views.assetEvidence.cveId) : isNull(views.assetEvidence.cveId)));
  const techniques = techniqueDefinitions({ db, views }, inArray(views.findingDefinitions.id, reported(false))).as('reported_technique');
  const misconfigurations = await misconfigurationDefinitionsOf({ db, views }, uniqueFindingInScope(views, scope.mappedToOrganizationId));
  const definitionIds = [...new Set(misconfigurations.flatMap((row) => (row.definitionId === null ? [] : [row.definitionId])))];
  const reportedDefinitions = new Set(definitionIds.length === 0 ? [] : (await db
    .selectDistinct({ id: views.assetEvidence.definitionId })
    .from(views.assetEvidence)
    .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .where(reportedWhere(inUuids(views.assetEvidence.definitionId, definitionIds)))).map((row) => row.id));
  const reportedMisconfigurations = misconfigurations.flatMap((row) => (row.definitionId !== null && reportedDefinitions.has(row.definitionId) ? [row.id] : []));
  return or(
    inArray(stored.definitionId, reported(true)),
    sql`(${stored.mitreTechniqueId}, ${stored.expectationType}) in (${db.select({ ref: techniques.mitreTechniqueRef, type: techniques.expectationType }).from(techniques)})`,
    reportedMisconfigurations.length === 0 ? undefined : inUuids(stored.id, reportedMisconfigurations),
  );
};

/**
 * Each technique finding of an estate with the verdict it carried at `upTo`, which the stored
 * verdict cannot answer, for a read that tallies the whole estate.
 */
const estateRunVerdictsUpTo = (
  ctx: Pick<RepositoryContext, 'db' | 'views'>,
  mappedToOrganizationId: string | null,
  upTo: Date,
) => latestVerdictsOf(
  ctx,
  and(isNotNull(ctx.views.assetEvidence.mitreTechniqueId), findingsOnEstate(ctx, mappedToOrganizationId))!,
  { upTo },
);

/** A name both a source and a scanner behind another one answer to is listed once. */
const uniqueNames = (names: Array<string>): Array<string> => [...new Set(names)];

/** The sources first, each in name order, then the scanners pushed observations name behind them. */
const reportedSourceNames = (views: RepositoryContext['views']) => {
  const name = reportedSourceName(views);
  const subSource = pushedSubSourceName(views);
  return sql<Array<string>>`(coalesce(array_agg(distinct ${name}) filter (where ${name} is not null), array[]::text[])
    || coalesce(array_agg(distinct ${subSource}) filter (where ${subSource} is not null), array[]::text[]))`.mapWith(uniqueNames);
};

/** The sources reporting the findings `where` selects, by name, in order; `where` may read the findings and their scores. */
const reportedSourcesWhere = async ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, where: SQL | undefined): Promise<Array<string>> => {
  const rows = await db
    .selectDistinct({ source: reportedSourceName(views), subSource: pushedSubSourceName(views) })
    .from(views.assetEvidenceSources)
    .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
    .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
    .where(and(where, sql`${reportedSourceName(views)} is not null`));
  return uniqueNames(rows.flatMap((row) => [row.source, row.subSource].filter((name): name is string => name !== null))).sort();
};

/** The tags of the findings `where` admits: those of their open observations, each once, in order. */
const reportedTagsWhere = async ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, where: SQL | undefined): Promise<Array<string>> => {
  const rows = await db
    .selectDistinct({ tag: sql<string>`unnest(${views.assetEvidenceSources.tags})` })
    .from(views.assetEvidenceSources)
    .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
    .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .where(and(where, eq(views.assetEvidenceSources.status, 'open')))
    .orderBy(sql`1`);
  return rows.map(({ tag }) => tag);
};

/**
 * Every source that reports a finding, as an array on the row. One canonical finding can carry
 * several reporting connectors (CAP-3); a scalar subquery avoids grouping the whole projection
 * just to aggregate this one column.
 */
const reportingSources = ({ views }: Pick<RepositoryContext, 'views'>) => sql<Array<string>>`(
  select ${reportedSourceNames(views)}
  from ${views.assetEvidenceSources}
  left join ${views.integrationSettings} on ${views.integrationSettings.id} = ${views.assetEvidenceSources.connectorId}
  where ${views.assetEvidenceSources.assetEvidenceId} = ${views.assetEvidence.id}
)`.mapWith(uniqueNames);

/** Two sources may report different OS families, and neither is preferred. */
const assetPlatforms = ({ views }: Pick<RepositoryContext, 'views'>) => sql<Array<string>>`(
  select coalesce(array_agg(distinct ${views.supportingAssetMachineProperties.platform} order by ${views.supportingAssetMachineProperties.platform}) filter (where ${views.supportingAssetMachineProperties.platform} is not null), array[]::text[])
  from ${views.supportingAssetSources}
  inner join ${views.supportingAssetMachineProperties} on ${views.supportingAssetMachineProperties.supportingAssetSourceId} = ${views.supportingAssetSources.id}
  where ${views.supportingAssetSources.supportingAssetId} = ${views.assetEvidence.supportingAssetId}
)`;

/**
 * The columns the score is computed from, and none of the labels a screen puts beside them.
 *
 * The recompute subscribes to every table its statements touch, so a column joined in here for a
 * surface buys a full-estate recompute on every change of the table it came from.
 */
const scoringColumns = (views: RepositoryContext['views']) => {
  const { asset } = findingAsset(views);
  return {
    evidenceId: views.assetEvidence.id,
    supportingAssetId: views.assetEvidence.supportingAssetId,
    assetExposure: asset.exposure,
    assetCriticality: asset.criticality,
    assetCategoryId: asset.categoryId,
    assetSubcategoryId: asset.subcategoryId,
    evaluatedAt: views.assetEvidence.evaluatedAt,
    evidenceCreatedAt: views.assetEvidence.createdAt,
    cveRowId: views.cve.id,
    cveId: views.cve.cveId,
    cvssVector: views.cve.cvssVector,
    cvssV2UserInteractionRequired: views.cve.cvssV2UserInteractionRequired,
    epss: views.cve.epss,
    kevUpdatedAt: views.cve.kevUpdatedAt,
    currentState: views.assetEvidence.currentState,
    currentStateSince: views.assetEvidence.currentStateSince,
  };
};

const findScoringInputsQuery = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>) =>
  db
    .select(scoringColumns(views))
    .from(views.assetEvidence)
    .innerJoin(...findingAsset(views).join)
    .leftJoin(views.cve, cveOfDefinition(views))
    .$dynamic();

const findScoredEvidenceQuery = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>) => {
  const { asset, join } = findingAsset(views);
  return db
    .select({
      ...scoringColumns(views),
      assetName: asset.name,
      assetDerivedName: asset.derivedName,
      assetLastSeenAt: asset.lastSeenAt,
      assetOwnerName: views.users.name,
      sources: reportingSources({ views }),
      cveTitle: views.cve.cveTitle,
    })
    .from(views.assetEvidence)
    .innerJoin(...join)
    .leftJoin(views.users, eq(asset.ownerId, views.users.id))
    .leftJoin(views.cve, cveOfDefinition(views))
    .$dynamic();
};

/**
 * A page of the state changes of the findings `members` keeps, newest first, each with the change of
 * the same finding it followed, which tells a first report from a reopening.
 */
const memberEventsPage = async (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  members: SQL | undefined,
  slice: { limit: number, offset: number },
) => {
  const history = views.assetEvidenceHistory;
  const changesPage = db
    .select({
      id: history.id,
      evidenceId: history.assetEvidenceId,
      stateChangedAt: history.stateChangedAt,
      observedAt: history.observedAt,
      state: history.state,
      reason: history.reason,
      dismissalType: history.dismissalType,
      dismissalReasonCode: history.dismissalReasonCode,
      changedByUserId: history.changedByUserId,
      origin: history.origin,
      sourceId: history.assetEvidenceSourceId,
    })
    .from(history)
    .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, history.assetEvidenceId))
    .where(members)
    .orderBy(desc(history.stateChangedAt), desc(history.id))
    .limit(slice.limit)
    .offset(slice.offset)
    .as('member_event_page');
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: changesPage.id,
        evidenceId: changesPage.evidenceId,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        assetName: views.supportingAssets.name,
        assetDerivedName: views.supportingAssets.derivedName,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        stateChangedAt: changesPage.stateChangedAt,
        observedAt: changesPage.observedAt,
        state: changesPage.state,
        reason: changesPage.reason,
        dismissalType: changesPage.dismissalType,
        dismissalReasonCode: changesPage.dismissalReasonCode,
        changedByUserId: changesPage.changedByUserId,
        changedByUserName: views.users.name,
        origin: changesPage.origin,
      })
      .from(changesPage)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, changesPage.evidenceId))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
      .leftJoin(views.users, eq(views.users.id, changesPage.changedByUserId))
      .orderBy(desc(changesPage.stateChangedAt), desc(changesPage.id)),
    db
      .select({ value: count() })
      .from(history)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, history.assetEvidenceId))
      .where(members),
  ]);
  // Every change of the page's findings, a read bounded by the page, to give each row the one it followed.
  const evidenceIds = [...new Set(rows.map((row) => row.evidenceId))];
  const changes = evidenceIds.length === 0 ? [] : await db
    .select({
      id: history.id,
      evidenceId: history.assetEvidenceId,
      stateChangedAt: history.stateChangedAt,
      state: history.state,
      origin: history.origin,
    })
    .from(history)
    .where(inUuids(history.assetEvidenceId, evidenceIds))
    .orderBy(asc(history.stateChangedAt), asc(history.id));
  const changesByEvidence = Map.groupBy(changes, (change) => change.evidenceId);
  const enteredByHand = new Set(evidenceIds.length === 0 ? [] : (await db
    .select({ evidenceId: views.assetEvidenceSources.assetEvidenceId })
    .from(views.assetEvidenceSources)
    .where(and(inUuids(views.assetEvidenceSources.assetEvidenceId, evidenceIds), eq(views.assetEvidenceSources.origin, 'manual'))))
    .map((held) => held.evidenceId));
  return {
    rows: rows.map((row) => {
      const ofFinding = (changesByEvidence.get(row.evidenceId) ?? [])
        .map((change, index) => ({ ...change, isEntry: isEntryRow(change, index === 0, enteredByHand.has(row.evidenceId)) }));
      const index = ofFinding.findIndex((change) => change.id === row.id);
      const previous = ofFinding[index - 1] ?? null;
      return {
        ...row,
        isEntry: ofFinding[index]?.isEntry ?? false,
        enteredBefore: ofFinding.slice(0, Math.max(index, 0)).some((change) => change.isEntry),
        previous: previous === null ? null : { state: previous.state, origin: previous.origin, stateChangedAt: previous.stateChangedAt },
      };
    }),
    total: total?.value ?? 0,
  };
};

/**
 * Reads over other modules' views: the finding score owns no table, and every row it scores lives
 * in the supporting-assets, cve and mitre-attack modules.
 */
export const findingScoreRepository = defineRepository({
  /** Every finding in scope with the asset attributes, the flaw signals and the latest state the score reads. */
  findScoredEvidence: async ({ db, views }, scope: EvidenceScope = {}) =>
    findScoredEvidenceQuery({ db, views }).where(evidenceScopeWhere({ db, views }, scope)),

  /** The rows of `findScoredEvidence` cut to the scoring columns: what the recompute runs. */
  findScoringInputs: async ({ db, views }, scope: EvidenceScope = {}) =>
    findScoringInputsQuery({ db, views }).where(evidenceScopeWhere({ db, views }, scope)),

  /** Keyset rather than `offset`, which would re-scan everything already written. Short batch means last. */
  findEvidenceIdBatch: async ({ db, views }, params: { afterEvidenceId: string | null, limit: number }) => {
    const rows = await db
      .select({ id: views.assetEvidence.id })
      .from(views.assetEvidence)
      .where(and(
        isScoredFinding({ db, views }),
        params.afterEvidenceId === null ? undefined : gt(views.assetEvidence.id, params.afterEvidenceId),
      ))
      .orderBy(asc(views.assetEvidence.id))
      .limit(params.limit);
    return rows.map((row) => row.id);
  },

  /** Read as a set rather than folded out of the rows, which would mean holding every row. */
  findScoringKeysInScope: async ({ db, views }, scope: EvidenceScope = {}) => {
    const where = evidenceScopeWhere({ db, views }, scope);
    const { asset, join } = findingAsset(views);
    const [cveRows, categoryRows] = await Promise.all([
      db.selectDistinct({ id: views.assetEvidence.definitionId }).from(views.assetEvidence).where(where),
      db
        .selectDistinct({ categoryId: asset.categoryId })
        .from(views.assetEvidence)
        .innerJoin(...join)
        .where(where),
    ]);
    return {
      cveRowIds: cveRows.map((row) => row.id),
      categoryIds: categoryRows.map((row) => row.categoryId),
    };
  },

  /**
   * The stock of findings as it stood at `before`, replayed from creation and dismissal history.
   *
   * A finding counted at that instant when it already existed and the last state written before it
   * was applicable. A finding with no earlier history row has never left the state it was created
   * in, so it counted too. Every history row counts whatever wrote it: a person's decision and a
   * reset handing control back to automation moved the stock exactly as a connector's verdict did,
   * which is why `origin` is not filtered here.
   *
   * `windowStart` narrows the third figure to the findings born inside the window ending at
   * `before`, on the same applicable-at-`before` set, so it compares with a live new-count taken
   * over applicable findings alone.
   */
  findApplicableStockBefore: async ({ db, views }, before: Date, windowStart: Date) => {
    // eslint-disable-next-line app/no-distinct-on-subquery -- tenant-wide, the stock reads every finding of the tenant
    const stateBefore = db
      .selectDistinctOn([views.assetEvidenceHistory.assetEvidenceId], {
        assetEvidenceId: views.assetEvidenceHistory.assetEvidenceId,
        state: views.assetEvidenceHistory.state,
      })
      .from(views.assetEvidenceHistory)
      .where(lt(views.assetEvidenceHistory.stateChangedAt, before))
      .orderBy(
        views.assetEvidenceHistory.assetEvidenceId,
        desc(views.assetEvidenceHistory.stateChangedAt),
        desc(views.assetEvidenceHistory.id),
      )
      .as('state_before');

    const [row] = await db
      .select({
        findingCount: count(),
        impactedAssetCount: countDistinct(views.assetEvidence.supportingAssetId),
        createdInWindowCount: sql<number>`count(*) filter (where ${gte(views.assetEvidence.createdAt, windowStart)})`,
      })
      .from(views.assetEvidence)
      .leftJoin(stateBefore, eq(stateBefore.assetEvidenceId, views.assetEvidence.id))
      .where(and(
        lt(views.assetEvidence.createdAt, before),
        or(isNull(stateBefore.state), eq(stateBefore.state, 'applicable')),
      ));

    return {
      findingCount: Number(row?.findingCount ?? 0),
      impactedAssetCount: Number(row?.impactedAssetCount ?? 0),
      createdInWindowCount: Number(row?.createdInWindowCount ?? 0),
    };
  },

  /**
   * The key each control's test results are filed under, its external id. It is what scopes a test
   * result: a test speaks for the control its cell names and stays silent on the others.
   */
  findControlsByPlatformType: async ({ db, views }) =>
    db
      .select({
        platformTypeKey: views.controlCapabilities.externalId,
        capabilityId: views.controlCapabilities.id,
      })
      .from(views.controlCapabilities),

  /** The tenant's inventory, by asset family and exposure, which is what weighs each family. */
  findAssetCountsByCategoryAndExposure: async ({ db, views }) =>
    db
      .select({
        categoryId: views.supportingAssets.categoryId,
        exposure: views.supportingAssets.exposure,
        assetCount: count(),
      })
      .from(views.supportingAssets)
      .groupBy(views.supportingAssets.categoryId, views.supportingAssets.exposure),

  /**
   * What the platform's attack runs observed on the given techniques, at one scope.
   *
   * Every row of `asset_evidence` carrying an function is one technique tried on one asset
   * by one platform, and the tally counts those rows, never their verdicts. A source logs a verdict
   * only when it changes, so counting verdicts would report three identical failed runs as one and
   * would move the tally whenever a result flipped rather than whenever the platform ran.
   *
   * The verdict read is the latest test result, never the finding's state, which a person may have
   * decided: a dismissed verdict is the attack holding, which is why `held` counts dismissed.
   *
   * `lastRunAt` is the later of the platform's own evaluation date, which advances on every sync,
   * and the verdict's test date.
   *
   * Passing `supportingAssetId` narrows the reading to one asset; omitting it reads the estate.
   */
  findTechniqueTestRecords: async (
    findings,
    techniqueIds: Array<string>,
    supportingAssetId?: string,
  ) => {
    const { db } = findings;
    const views = viewsByTestRun(findings);
    if (techniqueIds.length === 0) {
      return [];
    }
    const latestVerdict = storedFindingVerdict({ views });

    return db
      .select({
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        expectationType: views.assetEvidence.expectationType,
        held: count(sql`case when ${latestVerdict.state} = 'dismissed' then 1 end`),
        total: count(),
        assetCount: countDistinct(views.assetEvidence.supportingAssetId),
        // The driver hands an aggregate back as a raw string, so the column's own mapper is what
        // makes this a Date rather than something that merely types as one.
        lastRunAt: sql<Date | null>`max(greatest(${views.assetEvidence.evaluatedAt}, ${latestVerdict.observedAt}))`
          .mapWith(views.assetEvidenceSources.evaluatedAt),
      })
      .from(views.assetEvidence)
      .where(and(
        latestVerdict.spoken,
        inArray(views.assetEvidence.mitreTechniqueId, techniqueIds),
        supportingAssetId === undefined
          ? undefined
          : eq(views.assetEvidence.supportingAssetId, supportingAssetId),
      ))
      .groupBy(views.assetEvidence.mitreTechniqueId, views.assetEvidence.expectationType);
  },

  /**
   * How many distinct assets carry an attack on each technique, across every function.
   *
   * Read on its own rather than off `findTechniqueTestRecords`, whose rows are grouped by type: two
   * disjoint sets of assets, one prevention and one detection, are two counts that neither add nor
   * subsume one another, so no arithmetic over those rows yields the fleet the technique is tested on.
   */
  findFleetAssetCountsByTechnique: async ({ db, views }, techniqueIds: Array<string>) => {
    if (techniqueIds.length === 0) {
      return [];
    }
    return db
      .select({
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        assetCount: countDistinct(views.assetEvidence.supportingAssetId),
      })
      .from(views.assetEvidence)
      .where(inArray(views.assetEvidence.mitreTechniqueId, techniqueIds))
      .groupBy(views.assetEvidence.mitreTechniqueId);
  },

  /**
   * Which platform's runs let a technique through on this asset, one row per function.
   *
   * `findTechniqueTestRecords` folds the platform away, and a control is disproved only by a run of
   * a platform that implements it: read without the platform, one product failing would strike
   * through every declaration standing on the technique, including those it never exercised.
   */
  findLetThroughPlatformsByTechnique: async (
    findings,
    techniqueIds: Array<string>,
    supportingAssetId: string,
  ) => {
    if (techniqueIds.length === 0) {
      return [];
    }
    const { db } = findings;
    const views = viewsByTestRun(findings);
    const latestVerdict = storedFindingVerdict({ views });

    return db
      .select({
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        expectationType: views.assetEvidence.expectationType,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        held: count(sql`case when ${latestVerdict.state} = 'dismissed' then 1 end`),
        total: count(),
      })
      .from(views.assetEvidence)
      .where(and(
        latestVerdict.spoken,
        inArray(views.assetEvidence.mitreTechniqueId, techniqueIds),
        eq(views.assetEvidence.supportingAssetId, supportingAssetId),
      ))
      .groupBy(
        views.assetEvidence.mitreTechniqueId,
        views.assetEvidence.expectationType,
        views.assetEvidence.securityPlatformType,
      );
  },

  /** Over every technique the asset was tested on, counted as `findTechniqueTestRecords` counts them. */
  findAssetTechniqueTestRecords: async (findings, supportingAssetId: string) => {
    const { db } = findings;
    const views = viewsByTestRun(findings);
    const latestVerdict = storedFindingVerdict({ views });
    return db
      .select({
        mitreTechniqueId: sql<string>`${views.assetEvidence.mitreTechniqueId}`,
        expectationType: views.assetEvidence.expectationType,
        held: count(sql`case when ${latestVerdict.state} = 'dismissed' then 1 end`),
        total: count(),
      })
      .from(views.assetEvidence)
      .where(and(
        latestVerdict.spoken,
        eq(views.assetEvidence.supportingAssetId, supportingAssetId),
        isNotNull(views.assetEvidence.mitreTechniqueId),
      ))
      .groupBy(views.assetEvidence.mitreTechniqueId, views.assetEvidence.expectationType);
  },

  findTechniqueTestPlatforms: async (findings, mitreTechniqueId: string, supportingAssetId: string) => {
    const { db } = findings;
    const views = viewsByTestRun(findings);
    const latestVerdict = storedFindingVerdict({ views });
    return db
      .select({
        expectationType: views.assetEvidence.expectationType,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        held: count(sql`case when ${latestVerdict.state} = 'dismissed' then 1 end`),
        total: count(),
        lastRunAt: sql<Date | null>`max(greatest(${views.assetEvidence.evaluatedAt}, ${latestVerdict.observedAt}))`
          .mapWith(views.assetEvidenceSources.evaluatedAt),
      })
      .from(views.assetEvidence)
      .where(and(
        latestVerdict.spoken,
        eq(views.assetEvidence.mitreTechniqueId, mitreTechniqueId),
        eq(views.assetEvidence.supportingAssetId, supportingAssetId),
      ))
      .groupBy(views.assetEvidence.expectationType, views.assetEvidence.securityPlatformType);
  },

  /** Names of the given controls, for a surface that lists what stands on a technique. */
  findCapabilityNames: async ({ db, views }, capabilityIds: Array<string>) => {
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
   * How many other assets hold a finding of the definitions the finding's unique finding reads, in the
   * estate: a technique's attacks by the technique and the function they test, any other
   * definition alone. Undefined for a finding the caller cannot read.
   *
   * Set-aside findings split here rather than counting alike: an accepted risk is the flaw standing
   * on an asset the organisation chose to live with, where a false positive says the flaw was never
   * there and a connector's dismissal says it is no longer seen. Only the first is an impacted asset.
   * An asset an attack passes on, and stands impacted on by no finding, is counted apart.
   */
  countOtherAssetsOfDefinition: async (
    { db, views },
    { evidenceId, mappedToOrganizationId }: { evidenceId: string, mappedToOrganizationId: string | null },
  ) => {
    const [finding] = await db
      .select({
        supportingAssetId: views.assetEvidence.supportingAssetId,
        definitionId: views.findingDefinitions.id,
        kind: views.findingDefinitions.kind,
        testedTechnique: views.findingDefinitions.attackTechnique,
        testedFunction: views.findingDefinitions.attackFunction,
      })
      .from(views.assetEvidence)
      .innerJoin(...definitionJoin(views))
      .where(eq(views.assetEvidence.id, evidenceId));
    if (finding === undefined) {
      return undefined;
    }
    const definitions = finding.testedTechnique === null || finding.testedFunction === null
      ? eq(views.assetEvidence.definitionId, finding.definitionId)
      : inArray(views.assetEvidence.definitionId, db.select({ id: views.findingDefinitions.id }).from(views.findingDefinitions).where(and(
        eq(views.findingDefinitions.attackTechnique, finding.testedTechnique),
        eq(views.findingDefinitions.attackFunction, finding.testedFunction),
      )));
    const latest = latestEvidenceState({ db, views }, views.assetEvidence.id);
    const perAsset = db
      .select({
        // A `case`, since Postgres orders the operands of an `or` as it likes: the history is read for a dismissed finding alone.
        impacted: sql<boolean>`bool_or(case
          when ${ne(views.assetEvidence.currentState, 'dismissed')} then true
          else coalesce((select ${latest.dismissalType} from ${latest}) = 'risk_accepted', false)
        end)`.as('impacted'),
        passed: sql<boolean>`bool_or(${listedState(views)} = 'passed')`.as('passed'),
        undetermined: sql<boolean>`bool_or(${listedState(views)} = 'undetermined')`.as('undetermined'),
      })
      .from(views.assetEvidence)
      .innerJoin(...definitionJoin(views))
      .where(and(
        definitions,
        ne(views.assetEvidence.supportingAssetId, finding.supportingAssetId),
        findingsOnEstate({ db, views }, mappedToOrganizationId),
      ))
      .groupBy(views.assetEvidence.supportingAssetId)
      .as('other_asset');
    const [counts] = await db
      .select({
        impacted: sql<number>`count(*) filter (where ${perAsset.impacted})`.mapWith(Number),
        passed: sql<number>`count(*) filter (where ${perAsset.passed} and not ${perAsset.impacted} and not ${perAsset.undetermined})`.mapWith(Number),
      })
      .from(perAsset);
    return {
      impacted: counts?.impacted ?? 0,
      passed: isTestFindingKind(finding.kind) ? counts?.passed ?? 0 : null,
    };
  },

  /** A row is rewritten only when something in it changed, or an untouched estate would be rewritten hourly. */
  upsertFindingScoreBatch: async ({ db }, rows: Array<typeof findingScores.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(findingScores).values(rows).onConflictDoUpdate({
      target: [findingScores.assetEvidenceId],
      set: {
        score: sql`excluded.score`,
        band: sql`excluded.band`,
        exploitability: sql`excluded.exploitability`,
        impact: sql`excluded.impact`,
        potentialImpact: sql`excluded.potential_impact`,
        exploitationLetThrough: sql`excluded.exploitation_let_through`,
        impactLetThrough: sql`excluded.impact_let_through`,
        reachability: sql`excluded.reachability`,
        threat: sql`excluded.threat`,
        weakestTechniqueId: sql`excluded.weakest_technique_id`,
        scoreChangedAt: sql`excluded.score_changed_at`,
      },
      // The timestamp is what the write sets, so including it would make every row differ from itself.
      setWhere: sql`(
        ${findingScores.score}, ${findingScores.band},
        ${findingScores.exploitability}, ${findingScores.impact},
        ${findingScores.potentialImpact}, ${findingScores.exploitationLetThrough},
        ${findingScores.impactLetThrough}, ${findingScores.reachability},
        ${findingScores.threat}, ${findingScores.weakestTechniqueId}
      ) is distinct from (
        excluded.score, excluded.band,
        excluded.exploitability, excluded.impact,
        excluded.potential_impact, excluded.exploitation_let_through,
        excluded.impact_let_through, excluded.reachability,
        excluded.threat, excluded.weakest_technique_id
      )`,
    });
  },

  /**
   * The estates holding a CVE on an applicable finding: one row per estate, a null `organizationId`
   * standing for the whole tenant and a scope id for a closed scope. Reads existence only, never the score.
   */
  findCveEstates: async ({ db, views }, cveRowId: string) =>
    db
      .selectDistinct({ organizationId: views.uniqueFindingScores.organizationId })
      .from(views.uniqueFindingScores)
      .where(eq(views.uniqueFindingScores.definitionId, cveRowId)),

  /** Read inside the run's transaction and before the upsert, while the stored row is still the previous one. */
  findStoredScoreBandings: async ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return [];
    }
    return db
      .select({
        assetEvidenceId: views.findingScores.assetEvidenceId,
        score: views.findingScores.score,
        band: views.findingScores.band,
      })
      .from(views.findingScores)
      .where(inArray(views.findingScores.assetEvidenceId, evidenceIds));
  },

  insertFindingScoreHistoryBatch: async ({ db }, rows: Array<typeof findingScoreHistory.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(findingScoreHistory).values(rows);
  },

  /**
   * A line older than the retention survives while no more recent line of the same finding is
   * itself past it. Deleting on the date alone would drop every line of a finding whose score has
   * not moved in six months, and that finding would then vanish from every count before its next
   * movement: what the window needs is the value in force when it opens.
   */
  trimFindingScoreHistory: async ({ db }, before: Date) => {
    await db.delete(findingScoreHistory).where(and(
      lt(findingScoreHistory.changedAt, before),
      exists(sql`(select 1 from ${findingScoreHistory} newer
        where newer.asset_evidence_id = ${findingScoreHistory.assetEvidenceId}
          and newer.changed_at > ${findingScoreHistory.changedAt}
          and newer.changed_at < ${before})`),
    ));
  },

  /** The same set the panel prints, so a day's recorded figure and its card cannot disagree. */
  countApplicableFindingsByBand: async ({ db, views }) =>
    db
      .select({ band: views.findingScores.band, value: count() })
      .from(views.findingScores)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.findingScores.assetEvidenceId))
      .where(eq(views.assetEvidence.currentState, 'applicable'))
      .groupBy(views.findingScores.band),

  /**
   * The worst applicable finding and the applicable findings counted by band, over every finding of
   * the asset whatever the reader's clearance: a marking hides a finding, never the posture computed
   * from it, and the asset view still gates the read. The counts are window aggregates taken before
   * the `limit`, so both come from one snapshot: a recompute committing between two statements could
   * otherwise pair an old worst finding with new counts.
   */
  findAssetPostureInputs: async ({ db, views, rawDb }, tenantId: string, supportingAssetId: string) => {
    const tables = { assetEvidence, findingScores };
    const bands = exploitabilityBandConditions(tables);
    const inBand = (condition: SQL) => sql<number>`(count(case when ${condition} then 1 end) over ())::int`;
    // eslint-disable-next-line no-restricted-syntax -- the finding view would drop the findings the reader's markings hide, which the posture counts; the tenant is named on the finding, which keys its score
    const rows = await rawDb()
      .select({
        critical: inBand(bands.critical),
        high: inBand(bands.high),
        medium: inBand(bands.medium),
        low: inBand(bands.low),
        evidenceId: findingScores.assetEvidenceId,
        exploitability: findingScores.exploitability,
        impact: findingScores.impact,
        score: findingScores.score,
      })
      .from(findingScores)
      .innerJoin(assetEvidence, eq(assetEvidence.id, findingScores.assetEvidenceId))
      .where(and(
        eq(assetEvidence.tenantId, tenantId),
        eq(assetEvidence.supportingAssetId, supportingAssetId),
        isNotNull(assetEvidence.cveId),
        applicableWithExploitability(tables),
        assetReadable({ db, views }, supportingAssetId),
      ))
      .orderBy(
        desc(findingScores.exploitability),
        desc(findingScores.score),
        asc(findingScores.assetEvidenceId),
      )
      .limit(1);
    return rows.at(0) ?? null;
  },

  /** The CVE a finding names, undefined when the reader's markings hide the finding. */
  findReadableFindingName: async ({ db, views }, evidenceId: string) => {
    const [row] = await db
      .select({ name: views.cve.cveId })
      .from(views.assetEvidence)
      .innerJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .where(eq(views.assetEvidence.id, evidenceId));
    return row?.name;
  },

  /** The worst finding is picked in `findAssetPostureInputs`' order, so the journal names the one the dialog names. */
  findEstatePostureInputs: async ({ db, views }) => {
    const bands = exploitabilityBandConditions(views);
    const inBand = (condition: SQL) => sql<number>`(count(*) filter (where ${condition}))::int`;
    return db
      .select({
        supportingAssetId: views.assetEvidence.supportingAssetId,
        worstEvidenceId: sql<string>`(array_agg(${views.findingScores.assetEvidenceId} order by ${views.findingScores.exploitability} desc, ${views.findingScores.score} desc, ${views.findingScores.assetEvidenceId} asc))[1]`,
        worstExploitability: sql<number>`max(${views.findingScores.exploitability})`.mapWith(Number),
        critical: inBand(bands.critical),
        high: inBand(bands.high),
        medium: inBand(bands.medium),
        low: inBand(bands.low),
      })
      .from(views.findingScores)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.findingScores.assetEvidenceId))
      .where(applicableWithExploitability(views))
      .groupBy(views.assetEvidence.supportingAssetId);
  },

  /** A row whose score did not move is not rewritten, so a settled estate rings no doorbell for the asset list. */
  upsertAssetPostureBatch: async ({ db }, rows: Array<typeof assetPostures.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(assetPostures).values(rows).onConflictDoUpdate({
      target: [assetPostures.supportingAssetId],
      set: { score: sql`excluded.score` },
      setWhere: sql`${assetPostures.score} is distinct from excluded.score`,
    });
  },

  /** Read inside the run's transaction and before the upsert, while the stored row is still the previous one. */
  findStoredAssetPostureScores: async ({ db, views }, supportingAssetIds: Array<string>) => {
    if (supportingAssetIds.length === 0) {
      return [];
    }
    return db
      .select({ supportingAssetId: views.assetPostures.supportingAssetId, score: views.assetPostures.score })
      .from(views.assetPostures)
      .where(inArray(views.assetPostures.supportingAssetId, supportingAssetIds));
  },

  deleteAssetPosturesWithoutApplicableFinding: async ({ db, views }): Promise<Array<string>> => {
    const removed = await db.delete(assetPostures).where(notExists(
      db.select({ one: sql`1` })
        .from(views.findingScores)
        .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.findingScores.assetEvidenceId))
        .where(and(eq(views.assetEvidence.supportingAssetId, assetPostures.supportingAssetId), applicableWithExploitability(views))),
    )).returning();
    return removed.map((row) => row.supportingAssetId);
  },

  insertAssetPostureHistoryBatch: async ({ db }, rows: Array<typeof assetPostureHistory.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(assetPostureHistory).values(rows);
  },

  /** The line in force at the cut-off survives it, so a window's start is never empty. */
  trimAssetPostureHistory: async ({ db }, before: Date) => {
    await db.delete(assetPostureHistory).where(and(
      lt(assetPostureHistory.changedAt, before),
      exists(sql`(select 1 from ${assetPostureHistory} newer
        where newer.supporting_asset_id = ${assetPostureHistory.supportingAssetId}
          and newer.changed_at > ${assetPostureHistory.changedAt}
          and newer.changed_at < ${before})`),
    ));
  },

  /** Every unique finding of the whole tenant, with its members' scores, empty for a technique group. */
  findUniqueFindingInputs: async ({ db, views }) => readUniqueFindingInputs({ db, views }, false),

  /**
   * Every closed organization's unique findings over the assets mapped to it, in one pass over the
   * estate. An open organization reads the tenant's rows, though it keeps its mapping.
   */
  findOrganizationUniqueFindingInputs: async ({ db, views }) => (await readUniqueFindingInputs({ db, views }, true))
    .flatMap(({ organizationId, ...row }) => (organizationId === null ? [] : [{ organizationId, ...row }])),

  findStoredUniqueFindingOrganizationIds: async ({ db, views }): Promise<Array<string>> => (await db
    .selectDistinct({ id: views.uniqueFindingScores.organizationId })
    .from(views.uniqueFindingScores)
    .where(isNotNull(views.uniqueFindingScores.organizationId)))
    .flatMap((row) => (row.id === null ? [] : [row.id])),

  /** Read inside the run's transaction and before the upsert, while the stored rows are still the previous ones. */
  findStoredUniqueFindingScores: async ({ db, views }, mappedToOrganizationId: string | null) => db
    .select({
      id: views.uniqueFindingScores.id,
      definitionId: views.uniqueFindingScores.definitionId,
      cveId: sql<string | null>`(select ${views.findingDefinitions.cveId} from ${views.findingDefinitions} where ${views.findingDefinitions.id} = ${views.uniqueFindingScores.definitionId})`,
      mitreTechniqueId: views.uniqueFindingScores.mitreTechniqueId,
      expectationType: views.uniqueFindingScores.expectationType,
      misconfigurationCheck: views.uniqueFindingScores.misconfigurationCheck,
      misconfigurationKind: views.uniqueFindingScores.misconfigurationKind,
      misconfigurationDetail: views.uniqueFindingScores.misconfigurationDetail,
      score: views.uniqueFindingScores.score,
      band: views.uniqueFindingScores.band,
      affectedAssetCount: views.uniqueFindingScores.affectedAssetCount,
    })
    .from(views.uniqueFindingScores)
    .where(uniqueFindingInScope(views, mappedToOrganizationId)),

  /** A row whose figures did not move is not rewritten, so a settled estate rings no doorbell. */
  upsertUniqueFindingScoreBatch: async ({ db }, rows: Array<typeof uniqueFindingScores.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(uniqueFindingScores).values(rows).onConflictDoUpdate({
      target: [
        uniqueFindingScores.tenantId,
        uniqueFindingScores.organizationId,
        uniqueFindingScores.definitionId,
        uniqueFindingScores.mitreTechniqueId,
        uniqueFindingScores.expectationType,
      ],
      set: {
        misconfigurationCheck: sql`excluded.misconfiguration_check`,
        misconfigurationKind: sql`excluded.misconfiguration_kind`,
        misconfigurationDetail: sql`excluded.misconfiguration_detail`,
        score: sql`excluded.score`,
        band: sql`excluded.band`,
        worstScore: sql`excluded.worst_score`,
        affectedAssetCount: sql`excluded.affected_asset_count`,
        firstSeenAt: sql`excluded.first_seen_at`,
      },
      setWhere: sql`(
        ${uniqueFindingScores.misconfigurationCheck}, ${uniqueFindingScores.misconfigurationKind}, ${uniqueFindingScores.misconfigurationDetail},
        ${uniqueFindingScores.score}, ${uniqueFindingScores.band}, ${uniqueFindingScores.worstScore},
        ${uniqueFindingScores.affectedAssetCount}, ${uniqueFindingScores.firstSeenAt}
      ) is distinct from (
        excluded.misconfiguration_check, excluded.misconfiguration_kind, excluded.misconfiguration_detail,
        excluded.score, excluded.band, excluded.worst_score, excluded.affected_asset_count, excluded.first_seen_at
      )`,
    });
  },

  deleteUniqueFindingScores: async ({ db }, ids: Array<string>) => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(uniqueFindingScores).where(inArray(uniqueFindingScores.id, ids));
  },

  insertUniqueFindingScoreHistoryBatch: async ({ db }, rows: Array<typeof uniqueFindingScoreHistory.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(uniqueFindingScoreHistory).values(rows);
  },

  /** The line in force at the cut-off survives it, so a window's start is never empty. */
  trimUniqueFindingScoreHistory: async ({ db }, before: Date) => {
    await db.delete(uniqueFindingScoreHistory).where(and(
      lt(uniqueFindingScoreHistory.changedAt, before),
      exists(sql`(select 1 from ${uniqueFindingScoreHistory} newer
        where newer.cve_id = ${uniqueFindingScoreHistory.cveId}
          and (newer.organization_id = ${uniqueFindingScoreHistory.organizationId}
            or (newer.organization_id is null and ${uniqueFindingScoreHistory.organizationId} is null))
          and newer.changed_at > ${uniqueFindingScoreHistory.changedAt}
          and newer.changed_at < ${before})`),
    ));
  },

  /** The lines since `since`, led by the one in force at `since`, oldest first. */
  findAssetPostureHistory: async ({ db, views }, supportingAssetId: string, since: Date) => {
    const history = views.assetPostureHistory;
    const inForceAtSince = db
      .select({ changedAt: sql`max(${history.changedAt})` })
      .from(history)
      .where(and(eq(history.supportingAssetId, supportingAssetId), lt(history.changedAt, since)));
    return db
      .select({
        at: history.changedAt,
        score: history.score,
        worstEvidenceId: views.assetEvidence.id,
        worstKept: sql<boolean>`${history.worstAssetEvidenceId} is not null`,
        worstName: views.cve.cveId,
        worstExploitability: history.worstExploitability,
        critical: history.criticalCount,
        high: history.highCount,
        medium: history.mediumCount,
        low: history.lowCount,
      })
      .from(history)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, history.supportingAssetId))
      .leftJoin(views.assetEvidence, eq(views.assetEvidence.id, history.worstAssetEvidenceId))
      .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .where(and(
        eq(history.supportingAssetId, supportingAssetId),
        gte(history.changedAt, sql`coalesce((${inForceAtSince}), ${since})`),
      ))
      .orderBy(asc(history.changedAt));
  },

  /** The lines since `since`, led by the one in force at `since`, oldest first. */
  findFindingScoreHistory: async ({ db, views }, assetEvidenceId: string, since: Date) => {
    const history = views.findingScoreHistory;
    const inForceAtSince = db
      .select({ changedAt: sql`max(${history.changedAt})` })
      .from(history)
      .where(and(eq(history.assetEvidenceId, assetEvidenceId), lt(history.changedAt, since)));
    return db
      .select({ at: history.changedAt, score: history.score, band: history.band })
      .from(history)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, history.assetEvidenceId))
      .where(and(
        eq(history.assetEvidenceId, assetEvidenceId),
        gte(history.changedAt, sql`coalesce((${inForceAtSince}), ${since})`),
      ))
      .orderBy(asc(history.changedAt));
  },

  findEvidenceStateChanges: async ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return [];
    }
    return db
      .select({
        evidenceId: views.assetEvidenceHistory.assetEvidenceId,
        state: views.assetEvidenceHistory.state,
        at: views.assetEvidenceHistory.stateChangedAt,
      })
      .from(views.assetEvidenceHistory)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceHistory.assetEvidenceId))
      .where(inArray(views.assetEvidenceHistory.assetEvidenceId, evidenceIds))
      .orderBy(asc(views.assetEvidenceHistory.stateChangedAt), asc(views.assetEvidenceHistory.id));
  },

  /**
   * A cell that did not move is not rewritten, so a settled estate rings no doorbell. Reading the
   * stored row adds nothing to the read set: the recompute already pages over the table's keys.
   */
  upsertAssetTechniqueScoreBatch: async ({ db }, rows: Array<typeof assetTechniqueScores.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(assetTechniqueScores).values(rows).onConflictDoUpdate({
      target: [
        assetTechniqueScores.tenantId,
        assetTechniqueScores.supportingAssetId,
        assetTechniqueScores.mitreTechniqueId,
      ],
      set: { score: sql`excluded.score`, assetEvidenceId: sql`excluded.asset_evidence_id` },
      setWhere: sql`(${assetTechniqueScores.score}, ${assetTechniqueScores.assetEvidenceId}) is distinct from (excluded.score, excluded.asset_evidence_id)`,
    });
  },

  findAssetTechniqueScoreKeyPage: async (
    { db, views },
    params: { after: TechniqueScoreCellKey | null, limit: number },
  ): Promise<Array<TechniqueScoreCellKey>> => {
    const key = [views.assetTechniqueScores.supportingAssetId, views.assetTechniqueScores.mitreTechniqueId] as const;
    return db
      .select({ supportingAssetId: key[0], mitreTechniqueId: key[1] })
      .from(views.assetTechniqueScores)
      .where(params.after === null
        ? undefined
        : sql`(${key[0]}, ${key[1]}) > (${params.after.supportingAssetId}::uuid, ${params.after.mitreTechniqueId}::uuid)`)
      .orderBy(asc(key[0]), asc(key[1]))
      .limit(params.limit);
  },

  /** The keys travel as parallel arrays so the statement's shape does not vary with their count. */
  deleteAssetTechniqueScores: async ({ db }, keys: Array<TechniqueScoreCellKey>) => {
    if (keys.length === 0) {
      return;
    }
    await db.delete(assetTechniqueScores).where(sql`(
      ${assetTechniqueScores.supportingAssetId}, ${assetTechniqueScores.mitreTechniqueId}
    ) in (
      select * from unnest(
        ${sql.param(keys.map((key) => key.supportingAssetId))}::uuid[],
        ${sql.param(keys.map((key) => key.mitreTechniqueId))}::uuid[]
      )
    )`);
  },

  /** An opening that did not move is not rewritten, so a settled estate rings no doorbell. */
  upsertEntryOpeningBatch: async ({ db }, rows: Array<typeof entryOpenings.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(entryOpenings).values(rows).onConflictDoUpdate({
      target: [entryOpenings.tenantId, entryOpenings.assetEvidenceId, entryOpenings.mitreTechniqueId],
      set: {
        supportingAssetId: sql`excluded.supporting_asset_id`,
        cveId: sql`excluded.cve_id`,
        opening: sql`excluded.opening`,
        threat: sql`excluded.threat`,
      },
      setWhere: sql`(
        ${entryOpenings.supportingAssetId}, ${entryOpenings.cveId}, ${entryOpenings.opening}, ${entryOpenings.threat}
      ) is distinct from (
        excluded.supporting_asset_id, excluded.cve_id, excluded.opening, excluded.threat
      )`,
    });
  },

  /** Pages on the key inside the tenant, so Postgres walks the primary key's `(tenant_id, ...)` prefix. */
  findEntryOpeningKeyPage: async (
    { db, views },
    params: { tenantId: string, after: EntryOpeningKey | null, limit: number },
  ): Promise<Array<EntryOpeningKey>> => {
    const key = [views.entryOpenings.assetEvidenceId, views.entryOpenings.mitreTechniqueId] as const;
    return db
      .select({ assetEvidenceId: key[0], mitreTechniqueId: key[1] })
      .from(views.entryOpenings)
      .where(and(
        eq(views.entryOpenings.tenantId, params.tenantId),
        params.after === null
          ? undefined
          : sql`(${key[0]}, ${key[1]}) > (${params.after.assetEvidenceId}::uuid, ${params.after.mitreTechniqueId}::uuid)`,
      ))
      .orderBy(asc(key[0]), asc(key[1]))
      .limit(params.limit);
  },

  /** The keys travel as parallel arrays so the statement's shape does not vary with their count. */
  deleteEntryOpenings: async ({ db }, tenantId: string, keys: Array<EntryOpeningKey>) => {
    if (keys.length === 0) {
      return;
    }
    await db.delete(entryOpenings).where(and(
      eq(entryOpenings.tenantId, tenantId),
      sql`(
        ${entryOpenings.assetEvidenceId}, ${entryOpenings.mitreTechniqueId}
      ) in (
        select * from unnest(
          ${sql.param(keys.map((key) => key.assetEvidenceId))}::uuid[],
          ${sql.param(keys.map((key) => key.mitreTechniqueId))}::uuid[]
        )
      )`,
    ));
  },

  /** Every cell of a readable asset, `readable: false` on one whose finding the reader's markings hide. */
  findAssetTechniqueScores: async ({ db, views }, supportingAssetId: string) => db
    .select({
      mitreTechniqueId: views.assetTechniqueScores.mitreTechniqueId,
      externalId: views.mitreTechniques.externalId,
      name: views.mitreTechniques.name,
      score: views.assetTechniqueScores.score,
      evidenceId: views.assetTechniqueScores.assetEvidenceId,
      readable: sql<boolean>`${views.assetEvidence.id} is not null`,
    })
    .from(views.assetTechniqueScores)
    .leftJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetTechniqueScores.assetEvidenceId))
    .innerJoin(views.mitreTechniques, eq(views.mitreTechniques.id, views.assetTechniqueScores.mitreTechniqueId))
    .where(and(
      eq(views.assetTechniqueScores.supportingAssetId, supportingAssetId),
      assetReadable({ db, views }, supportingAssetId),
    )),

  /**
   * The techniques the asset's findings the reader's markings hide open, selected as the reader who sees
   * them selects them: a marking hides a finding, never the verdict it moves. Only the technique and the
   * function leave, never the finding.
   */
  findAssetHiddenMisconfigurationTechniques: async ({ db, views, rawDb }, tenantId: string, supportingAssetId: string) => {
    const finding = alias(assetEvidence, 'hidden_finding');
    const mappings = views.findingDefinitionMappings;
    const opening = findingsOpeningTechniques(views, finding, supportingAssetId);
    // eslint-disable-next-line no-restricted-syntax -- the finding view drops the findings the reader's markings hide, which are the ones read here; the tenant is named on the finding and the asset view still gates the read
    const rows: Array<{ mitreTechniqueId: string, function: CatalogueEdgeFunction }> = await rawDb()
      .selectDistinct({ mitreTechniqueId: views.mitreTechniques.id, function: sql<CatalogueEdgeFunction>`${mappings.function}` })
      .from(finding)
      .leftJoin(views.assetEvidence, eq(views.assetEvidence.id, finding.id))
      .innerJoin(views.findingDefinitions, opening.definition)
      .innerJoin(mappings, opening.mapping)
      .innerJoin(views.mitreTechniques, eq(views.mitreTechniques.externalId, mappings.techniqueExternalId))
      .where(and(
        eq(finding.tenantId, tenantId),
        opening.finding,
        isNull(views.assetEvidence.id),
        assetReadable({ db, views }, supportingAssetId),
      ));
    return rows;
  },

  /** The techniques the asset's open findings name, as the TTP tab lists them. */
  findAssetFindingTechniqueIds: async ({ db, views }, supportingAssetId: string) => db
    .selectDistinct({ id: sql<string>`${views.assetEvidence.mitreTechniqueId}` })
    .from(views.assetEvidence)
    .where(and(
      eq(views.assetEvidence.supportingAssetId, supportingAssetId),
      eq(views.assetEvidence.currentState, DEFAULT_EVIDENCE_STATE),
      isNotNull(views.assetEvidence.mitreTechniqueId),
    )),

  /** What the door's applicability rule reads of an asset, its enabled state read as the door reads it. */
  findAssetEntryProfile: async ({ db, views }, supportingAssetId: string) => {
    const { observedEnabled, identityEnabled } = enabledIdentitiesOf({ db, views }, supportingAssetId);
    const [profile] = await db
      .select({
        categoryId: views.supportingAssets.categoryId,
        subcategoryId: views.supportingAssets.subcategoryId,
        exposure: views.supportingAssets.exposure,
        identityEnabled,
      })
      .from(views.supportingAssets)
      .leftJoin(observedEnabled, eq(observedEnabled.supportingAssetId, views.supportingAssets.id))
      .where(eq(views.supportingAssets.id, supportingAssetId));
    return profile;
  },

  findTechniqueByExternalId: async ({ db, views }, externalId: string) => {
    const [technique] = await db
      .select({ id: views.mitreTechniques.id, externalId: views.mitreTechniques.externalId, name: views.mitreTechniques.name })
      .from(views.mitreTechniques)
      .where(eq(views.mitreTechniques.externalId, externalId));
    return technique;
  },

  findTechniqueScoreHolders: async ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return [];
    }
    const { asset, join } = findingAsset(views);
    return db
      .select({
        evidenceId: views.assetEvidence.id,
        cveRowId: views.cve.id,
        cveId: views.cve.cveId,
        cveTitle: views.cve.cveTitle,
        cvssVector: views.cve.cvssVector,
        cvssV2UserInteractionRequired: views.cve.cvssV2UserInteractionRequired,
        epss: views.cve.epss,
        kevUpdatedAt: views.cve.kevUpdatedAt,
        threat: views.findingScores.threat,
        assetExposure: asset.exposure,
      })
      .from(views.assetEvidence)
      .innerJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .innerJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...join)
      .where(inArray(views.assetEvidence.id, evidenceIds));
  },

  upsertFindingMetricDailyBatch: async ({ db }, rows: Array<typeof findingMetricDaily.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(findingMetricDaily).values(rows).onConflictDoOverwrite({
      target: [findingMetricDaily.tenantId, findingMetricDaily.day, findingMetricDaily.metric],
      columns: ['value'],
    });
  },

  countUnscoredFindings: async (
    { db, views },
    mappedToOrganizationId: string | null = null,
    vulnerability: VulnerabilityFilter | null = null,
    search: string | null = null,
  ) => {
    const rows = await db
      .select({ value: count() })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .where(and(
        isScoredFinding({ db, views }),
        isNull(views.findingScores.assetEvidenceId),
        findingsOfVulnerability({ db, views }, vulnerability),
        findingsOnEstate({ db, views }, mappedToOrganizationId),
        findingsMatchingSearch({ db, views }, search, true),
      ));
    return rows.at(0)?.value ?? 0;
  },

  /**
   * Driven from the evidence joined to the projection: the ordering is the score, and starting at
   * the evidence alone would mean scoring the estate to name a page. A technique finding has no
   * score, so it sorts after every scored finding whichever direction was asked.
   *
   * Two statements. The first names the page's rows and carries only what the chosen order needs, so
   * the ordering walk sorts narrow rows and the flaw tables are joined only when the order is the
   * flaw's own name. The second decorates those rows alone, which is what keeps the per-row
   * reporting-sources aggregate off the whole offset: on a scope of forty thousand assets one pass
   * ran that aggregate seventy thousand times to serve fifty rows, and the expression count it came
   * with cost more in JIT than the rest of the query took to run.
   *
   * The default order, highest score first, names its rows from the scored findings alone, joined
   * rather than left joined so that `finding_scores_tenant_score_idx` can be walked and stopped at
   * the page's end; the findings with no score, which follow them all, are read only for a page that
   * reaches past the last scored one.
   */
  findListedFindingsPage: async (
    { db, views },
    params: ListedFindingsFilter & { limit: number, offset: number, sortBy: FindingSortKey, sortDesc: boolean },
  ) => {
    const state = views.assetEvidence.currentState;
    const { asset, join } = findingAsset(views);
    // `name` sorts on whichever column carries it, either being null for half the rows.
    const sortColumns = {
      score: views.findingScores.score,
      name: sql`coalesce(${views.cve.cveId}, ${views.mitreTechniques.externalId}, ${views.assetEvidence.misconfigurationKind}, ${views.assetEvidence.checkName})`,
      kind: views.findingDefinitions.kind,
      currentState: listedState(views),
      assetName: asset.displayName,
      assetCategoryId: asset.categoryId,
      lastEvaluatedAt: views.assetEvidence.evaluatedAt,
      firstSeenAt: views.assetEvidence.createdAt,
    };
    const sortColumn = sortColumns[params.sortBy];
    // Ties broken on the id: equal scores can otherwise swap between requests, serving one row
    // twice and another never. `nulls last` either way: a null is the least informative row
    // whichever direction was asked.
    const ordering: Array<SQL> = [
      ...(params.sortBy === 'assetName'
        ? orderByFolded(asset.displayNameFolded, asset.displayName, params.sortDesc)
        : [params.sortDesc ? sql`${sortColumn} desc nulls last` : sql`${sortColumn} asc nulls last`]),
      asc(views.assetEvidence.id),
    ];

    const narrowed = db
      .select({ assetEvidenceId: views.assetEvidence.id })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...definitionJoin(views))
      .$dynamic();
    const ordered = params.sortBy === 'name'
      ? narrowed
        .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
        .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.id, views.assetEvidence.mitreTechniqueId))
      : params.sortBy === 'assetName' || params.sortBy === 'assetCategoryId'
        ? narrowed.innerJoin(...findingAsset(views, { sortsOnAsset: true }).join)
        : narrowed;
    const listed = listedFindingsWhere({ db, views }, params);
    const pageIds = params.sortBy === 'score' && params.sortDesc
      ? await highestScoredPageIds({ db, views }, listed, params)
      : await ordered
        .where(listed)
        .orderBy(...ordering)
        .limit(params.limit)
        .offset(params.offset)
        .then((rows) => rows.map((row) => row.assetEvidenceId));
    if (pageIds.length === 0) {
      return [];
    }
    // The stored state carries neither the origin nor the kind of dismissal behind it.
    const latest = latestEvidenceState({ db, views }, views.assetEvidence.id);

    return db
      .select({
        evidenceId: views.assetEvidence.id,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        score: views.findingScores.score,
        band: views.findingScores.band,
        pendingVector: findingPendingVector(views),
        nvdRecordMissing: cveNvdRecordMissing({ db, views }),
        currentState: state,
        listState: listedState(views),
        type: views.findingDefinitions.kind,
        reappearanceCount: views.assetEvidence.reappearanceCount,
        stateOrigin: latest.origin,
        dismissalType: latest.dismissalType,
        cveId: views.cve.cveId,
        cveTitle: views.cve.cveTitle,
        mitreTechniqueExternalId: views.mitreTechniques.externalId,
        mitreTechniqueName: views.mitreTechniques.name,
        expectationType: views.assetEvidence.expectationType,
        misconfigurationCheck: views.assetEvidence.misconfigurationCheck,
        misconfigurationKind: views.assetEvidence.misconfigurationKind,
        misconfigurationDetail: views.assetEvidence.misconfigurationDetail,
        checkName: views.assetEvidence.checkName,
        checkTitle: sql<string | null>`case when ${views.assetEvidence.checkName} is not null then ${views.findingDefinitions.name} end`,
        definitionId: views.assetEvidence.definitionId,
        attackControl: sql<string | null>`(
          select ${views.controlCapabilities.externalId}
          from ${views.controlCapabilities}
          where ${views.controlCapabilities.id} = ${views.findingDefinitions.attackCapabilityId}
        )`,
        attackFunction: views.findingDefinitions.attackFunction,
        attackTechnique: views.findingDefinitions.attackTechnique,
        attackProcedure: views.findingDefinitions.attackProcedureName,
        misconfigurationCounted: sql<boolean | null>`case when ${views.assetEvidence.misconfigurationKind} is null and ${views.assetEvidence.checkName} is null then null else exists (
          select 1
          from ${views.findingDefinitionMappings}
          where ${views.findingDefinitionMappings.definitionId} = ${views.assetEvidence.definitionId}
            and ${decidingMappingRow(views)}
        ) end`,
        // The line itself is the only wording an unrecognised one has.
        misconfigurationLine: sql<string | null>`case when ${views.assetEvidence.misconfigurationKind} = ${UNRECOGNISED_LINE_KIND} then (
          select ${views.assetEvidenceSources.reason}
          from ${views.assetEvidenceSources}
          where ${views.assetEvidenceSources.assetEvidenceId} = ${views.assetEvidence.id}
            and ${views.assetEvidenceSources.reason} is not null
          order by ${views.assetEvidenceSources.lastSeenAt} desc nulls last
          limit 1
        ) end`,
        assetName: asset.name,
        assetDerivedName: asset.derivedName,
        assetCategoryId: asset.categoryId,
        assetCriticality: asset.criticality,
        assetPlatforms: assetPlatforms({ views }),
        assetExposure: asset.exposure,
        sources: reportingSources({ views }),
        // Counted rather than read off `sources`, which names live connectors only: a source whose
        // connector was deleted leaves that array empty while the finding is still reported.
        sourceCount: sql<number>`(
          select count(*)::int
          from ${views.assetEvidenceSources}
          where ${views.assetEvidenceSources.assetEvidenceId} = ${views.assetEvidence.id}
            and ${reportedObservation(views)}
        )`,
        hasOpenHandEntry: sql<boolean>`exists (
          select 1
          from ${views.assetEvidenceSources}
          where ${views.assetEvidenceSources.assetEvidenceId} = ${views.assetEvidence.id}
            and ${views.assetEvidenceSources.origin} = 'manual'
            and ${views.assetEvidenceSources.status} = 'open'
        )`,
        lastEvaluatedAt: views.assetEvidence.evaluatedAt,
        firstSeenAt: views.assetEvidence.createdAt,
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...join)
      .innerJoin(...definitionJoin(views))
      .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.id, views.assetEvidence.mitreTechniqueId))
      .leftJoinLateral(latest, LATERAL_ON)
      .where(inArray(views.assetEvidence.id, pageIds))
      .orderBy(...ordering);
  },

  findStoredScoreFigures: async ({ db, views }, scope: EvidenceScope) => db
    .select({
      assetEvidenceId: views.findingScores.assetEvidenceId,
      score: views.findingScores.score,
      band: views.findingScores.band,
      exploitability: views.findingScores.exploitability,
      impact: views.findingScores.impact,
      reachability: views.findingScores.reachability,
      threat: views.findingScores.threat,
      exploitationLetThrough: views.findingScores.exploitationLetThrough,
      potentialImpact: views.findingScores.potentialImpact,
      impactLetThrough: views.findingScores.impactLetThrough,
    })
    .from(views.findingScores)
    .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.findingScores.assetEvidenceId))
    .where(evidenceScopeWhere({ db, views }, scope)),

  /** An unscored finding has no row. */
  findScoredFindingsByEvidenceIds: async ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return [];
    }
    const { asset, join } = findingAsset(views);
    return db
      .select({
        evidenceId: views.findingScores.assetEvidenceId,
        score: views.findingScores.score,
        band: views.findingScores.band,
        assetCategoryId: asset.categoryId,
        sources: reportingSources({ views }),
        lastEvaluatedAt: views.assetEvidence.evaluatedAt,
        firstSeenAt: views.assetEvidence.createdAt,
      })
      .from(views.findingScores)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.findingScores.assetEvidenceId))
      .innerJoin(...join)
      .where(inUuids(views.findingScores.assetEvidenceId, evidenceIds));
  },

  /** The findings the filter lists in each list state, whatever states it narrows to; a state with none is absent. */
  countListedFindingsByState: async ({ db, views }, filter: ListedFindingsFilter) => {
    const listState = listedState(views);
    return db
      .select({ state: listState, value: count() })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...definitionJoin(views))
      .where(listedFindingsWhere({ db, views }, { ...filter, states: null }))
      .groupBy(listState);
  },

  /**
   * The listed misconfigurations grouped by check, kind and wording, each asset read in its worst
   * finding as the unique finding reads it: on how many assets it is applicable, on how many
   * it passed, the sources reporting it and its first sighting. A group is kept when one of its
   * findings stands in one of the filter's states.
   */
  // bounded-by: the misconfiguration definitions the mapping decides `filter.countedBy` by, one row each
  findMisconfigurationKindGroups: async (
    { db, views },
    filter: ListedFindingsFilter & { countedBy: ReadonlyArray<CountingControlRef> },
    counting: ReadonlyArray<CountingTarget>,
  ) => {
    const states = filter.states ?? null;
    const where = and(
      // A group is a kind, so the search reads the kind and never an asset's name.
      listedFindingsWhere({ db, views }, { ...filter, states: null, search: null }),
      filter.search ? misconfigurationMatchingSearch(evidenceMisconfigurationColumns(views), filter.search) : undefined,
    );
    const perAsset = db
      .select({
        check: sql<MisconfigurationCheck>`${views.assetEvidence.misconfigurationCheck}`.as('check'),
        kind: sql<MisconfigurationKind>`${views.assetEvidence.misconfigurationKind}`.as('kind'),
        detail: sql<string | null>`${views.assetEvidence.misconfigurationDetail}`.as('detail'),
        checkName: sql<string | null>`${views.assetEvidence.checkName}`.as('check_name'),
        definitionId: sql<string>`${views.assetEvidence.definitionId}`.as('definition_id'),
        worstRank: sql<number>`min(${misconfigurationStateRank(views)})`.as('worst_rank'),
        inStates: (states === null
          ? sql<boolean>`true`
          : states.length === 0 ? sql<boolean>`false` : sql<boolean>`bool_or(${inArray(listedState(views), [...states])})`).as('in_states'),
        firstSeenAt: sql<Date>`min(${views.assetEvidence.createdAt})`.as('first_seen_at'),
        counted: countsOnFamily(views, counting).as('counted'),
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
      .innerJoin(...definitionJoin(views))
      .where(and(where, isMisconfiguration(views)))
      .groupBy(
        views.assetEvidence.misconfigurationCheck, views.assetEvidence.misconfigurationKind, views.assetEvidence.misconfigurationDetail,
        views.assetEvidence.checkName, views.assetEvidence.definitionId, views.assetEvidence.supportingAssetId, views.supportingAssets.categoryId,
      )
      .as('misconfiguration_per_asset');
    const groups = await db
      .select({
        check: perAsset.check,
        kind: perAsset.kind,
        detail: perAsset.detail,
        checkName: perAsset.checkName,
        checkTitle: sql<string | null>`(select ${views.findingDefinitions.name} from ${views.findingDefinitions} where ${views.findingDefinitions.id} = ${perAsset.definitionId} and ${perAsset.checkName} is not null)`,
        definitionId: perAsset.definitionId,
        affectedAssetCount: sql<number>`count(*) filter (where ${perAsset.worstRank} = 0)`.mapWith(Number),
        passedAssetCount: sql<number>`count(*) filter (where ${perAsset.worstRank} = ${MISCONFIGURATION_PASSED_RANK})`.mapWith(Number),
        countedAssetCount: sql<number>`count(*) filter (where ${perAsset.counted})`.mapWith(Number),
        countedAffectedAssetCount: sql<number>`count(*) filter (where ${perAsset.worstRank} = 0 and ${perAsset.counted})`.mapWith(Number),
        countedPassedAssetCount: sql<number>`count(*) filter (where ${perAsset.worstRank} = ${MISCONFIGURATION_PASSED_RANK} and ${perAsset.counted})`.mapWith(Number),
        firstSeenAt: sql<Date>`min(${perAsset.firstSeenAt})`.mapWith((value: string | Date) => new Date(value)),
      })
      .from(perAsset)
      .groupBy(perAsset.check, perAsset.kind, perAsset.detail, perAsset.checkName, perAsset.definitionId)
      .having(sql`bool_or(${perAsset.inStates})`)
      .orderBy(sql`${perAsset.check} asc nulls first`, asc(perAsset.checkName), asc(perAsset.kind), sql`${perAsset.detail} asc nulls first`);
    if (groups.length === 0) {
      return [];
    }
    const sources = await db
      .select({
        check: views.assetEvidence.misconfigurationCheck,
        kind: views.assetEvidence.misconfigurationKind,
        detail: views.assetEvidence.misconfigurationDetail,
        checkName: views.assetEvidence.checkName,
        sources: reportedSourceNames(views),
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
      .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
      .where(and(where, isMisconfiguration(views)))
      .groupBy(views.assetEvidence.misconfigurationCheck, views.assetEvidence.misconfigurationKind, views.assetEvidence.misconfigurationDetail, views.assetEvidence.checkName);
    const keyOf = (group: { check: string | null, kind: string | null, detail: string | null, checkName: string | null }) => JSON.stringify([group.check, group.kind, group.detail, group.checkName]);
    const sourcesOf = new Map(sources.map((row) => [keyOf(row), row.sources]));
    return groups.map(({ countedAssetCount, countedAffectedAssetCount, countedPassedAssetCount, ...group }) => ({
      ...group,
      // A group none of whose assets is on a family the control protects counts for nothing: its figures then read every asset.
      counts: countedAssetCount > 0,
      ...(countedAssetCount > 0 ? { affectedAssetCount: countedAffectedAssetCount, passedAssetCount: countedPassedAssetCount } : {}),
      sources: sourcesOf.get(keyOf(group)) ?? [],
    }));
  },

  /**
   * The listed findings that are no misconfiguration grouped by definition, a vulnerability being one
   * CVE and an attack one technique and function: on how many assets each is applicable, on how
   * many it passed, the sources reporting it and its first sighting. A group is kept when one of its
   * findings stands in one of the filter's states; a group none of whose assets is on a family the
   * control protects reads every asset and counts for nothing.
   */
  // bounded-by: the vulnerability and attack definitions the mapping decides `filter.countedBy` by, one row each
  findCountedDefinitionGroups: async (
    { db, views },
    filter: ListedFindingsFilter & { countedBy: ReadonlyArray<CountingControlRef> },
    counting: ReadonlyArray<CountingTarget>,
  ) => {
    const states = filter.states ?? null;
    const where = and(
      listedFindingsWhere({ db, views }, { ...filter, states: null, search: null }),
      isNull(views.assetEvidence.misconfigurationKind),
      isNull(views.assetEvidence.checkName),
      findingsMatchingSearch({ db, views }, filter.search, false),
    );
    const state = listedState(views);
    const perAsset = db
      .select({
        definitionId: sql<string>`${views.assetEvidence.definitionId}`.as('definition_id'),
        cveRef: sql<string | null>`max(${views.assetEvidence.cveId}::text)`.as('cve_ref'),
        applicable: sql<boolean>`bool_or(${state} = 'applicable')`.as('applicable'),
        passed: sql<boolean>`bool_or(${state} = 'passed')`.as('passed'),
        undetermined: sql<boolean>`bool_or(${state} = 'undetermined')`.as('undetermined'),
        inStates: (states === null
          ? sql<boolean>`true`
          : states.length === 0 ? sql<boolean>`false` : sql<boolean>`bool_or(${inArray(state, [...states])})`).as('in_states'),
        firstSeenAt: sql<Date>`min(${views.assetEvidence.createdAt})`.as('first_seen_at'),
        counted: countsOnFamily(views, counting).as('counted'),
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
      .innerJoin(...definitionJoin(views))
      .where(where)
      .groupBy(views.assetEvidence.definitionId, views.assetEvidence.supportingAssetId, views.supportingAssets.categoryId)
      .as('definition_per_asset');
    const isApplicable = sql`${perAsset.applicable}`;
    const isPassed = sql`(${perAsset.passed} and not ${perAsset.applicable} and not ${perAsset.undetermined})`;
    const groups = await db
      .select({
        definitionId: perAsset.definitionId,
        cveRef: sql<string | null>`max(${perAsset.cveRef})`,
        affectedAssetCount: sql<number>`count(*) filter (where ${isApplicable})`.mapWith(Number),
        passedAssetCount: sql<number>`count(*) filter (where ${isPassed})`.mapWith(Number),
        countedAssetCount: sql<number>`count(*) filter (where ${perAsset.counted})`.mapWith(Number),
        countedAffectedAssetCount: sql<number>`count(*) filter (where ${isApplicable} and ${perAsset.counted})`.mapWith(Number),
        countedPassedAssetCount: sql<number>`count(*) filter (where ${isPassed} and ${perAsset.counted})`.mapWith(Number),
        firstSeenAt: sql<Date>`min(${perAsset.firstSeenAt})`.mapWith((value: string | Date) => new Date(value)),
      })
      .from(perAsset)
      .groupBy(perAsset.definitionId)
      .having(sql`bool_or(${perAsset.inStates})`);
    if (groups.length === 0) {
      return [];
    }
    const definitionIds = groups.map((group) => group.definitionId);
    const cveRefs = groups.flatMap((group) => (group.cveRef === null ? [] : [group.cveRef]));
    const [cves, techniques, sources] = await Promise.all([
      cveRefs.length === 0
        ? []
        : db.select({ id: views.cve.id, cveId: views.cve.cveId, cveTitle: views.cve.cveTitle }).from(views.cve).where(inUuids(views.cve.id, cveRefs)),
      db
        .select({
          definitionId: views.findingDefinitions.id,
          externalId: views.mitreTechniques.externalId,
          name: views.mitreTechniques.name,
          expectationType: expectationTypeOfDefinition(views),
        })
        .from(views.findingDefinitions)
        .innerJoin(views.mitreTechniques, techniqueOfDefinition(views))
        .where(and(testsATechnique(views), inUuids(views.findingDefinitions.id, definitionIds))),
      db
        .select({ definitionId: views.assetEvidence.definitionId, sources: reportedSourceNames(views) })
        .from(views.assetEvidenceSources)
        .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
        .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
        .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
        .where(and(where, inUuids(views.assetEvidence.definitionId, definitionIds)))
        .groupBy(views.assetEvidence.definitionId),
    ]);
    const cveOf = new Map(cves.map((cve) => [cve.id, cve]));
    const techniqueOf = new Map(techniques.map((technique) => [technique.definitionId, technique]));
    const sourcesOf = new Map(sources.map((row) => [row.definitionId, row.sources]));
    return groups.flatMap(({ cveRef, countedAssetCount, countedAffectedAssetCount, countedPassedAssetCount, ...group }) => {
      const cve = cveRef === null ? undefined : cveOf.get(cveRef);
      const technique = techniqueOf.get(group.definitionId);
      if (cve === undefined && technique === undefined) {
        return [];
      }
      return [{
        ...group,
        ...(countedAssetCount > 0 ? { affectedAssetCount: countedAffectedAssetCount, passedAssetCount: countedPassedAssetCount } : {}),
        type: cve === undefined ? 'attack_simulation' as const : 'vulnerability' as const,
        cveId: cve?.cveId ?? null,
        cveTitle: cve?.cveTitle ?? null,
        mitreTechniqueExternalId: technique?.externalId ?? null,
        mitreTechniqueName: technique?.name ?? null,
        expectationType: cve === undefined ? (technique?.expectationType ?? null) : null,
        counts: countedAssetCount > 0,
        sources: sourcesOf.get(group.definitionId) ?? [],
      }];
    });
  },

  /**
   * Every source that actually reports a listed finding in the estate the caller resolved, with
   * its own count. The list's source filter is built from this rather than from the connector
   * catalogue, so it never offers a source that would return nothing. A finding two sources
   * report counts once for each. `applicableOnly` serves a list that never shows a dismissed
   * finding, which a source reporting only those would leave empty.
   */
  getFindingCountsBySource: async (
    { db, views },
    mappedToOrganizationId: string | null = null,
    applicableOnly = false,
  ) => {
    const onEstate = and(
      findingsOnEstate({ db, views }, mappedToOrganizationId),
      applicableOnly ? findingsInState(views, 'applicable') : undefined,
    );
    const namedBy = (name: SQL<string | null>) => db
      .select({ name: sql<string>`${name}`.as('name'), assetEvidenceId: views.assetEvidenceSources.assetEvidenceId })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
      .where(and(isOnFindingsList(views), onEstate, sql`${name} is not null`));
    const named = unionAll(namedBy(reportedSourceName(views)), namedBy(pushedSubSourceName(views))).as('named_finding');
    const bySource = await db
      .select({ source: named.name, findingCount: countDistinct(named.assetEvidenceId) })
      .from(named)
      .groupBy(named.name)
      .orderBy(asc(named.name));

    const userRows = await db
      .select({ value: count() })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .where(and(
        isOnFindingsList(views),
        findingReportedByNobody({ db, views }),
        onEstate,
      ));
    const userCount = userRows.at(0)?.value ?? 0;

    return [
      ...bySource,
      ...(userCount > 0 ? [{ source: NO_SOURCE, findingCount: userCount }] : []),
    ];
  },

  /**
   * Every tag an open observation puts on a listed finding of the estate, with how many findings
   * carry it (`unique`: how many definitions). The list's tag filter is built from this, so it never
   * offers a tag that would return nothing.
   */
  getFindingCountsByTag: async (
    { db, views },
    params: { mappedToOrganizationId: string | null, applicableOnly: boolean, unique: boolean },
  ) => {
    const tagged = db
      .select({
        tag: sql<string>`unnest(${views.assetEvidenceSources.tags})`.as('tag'),
        assetEvidenceId: views.assetEvidence.id,
        definitionId: views.assetEvidence.definitionId,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .where(and(
        eq(views.assetEvidenceSources.status, 'open'),
        isOnFindingsList(views),
        findingsOnEstate({ db, views }, params.mappedToOrganizationId),
        params.applicableOnly ? findingsInState(views, 'applicable') : undefined,
      ))
      .as('tagged_finding');
    const findingCount = countDistinct(params.unique ? tagged.definitionId : tagged.assetEvidenceId);
    return db
      .select({ tag: tagged.tag, findingCount })
      .from(tagged)
      .groupBy(tagged.tag)
      .orderBy(desc(findingCount), asc(tagged.tag))
      .limit(FINDING_TAG_COUNTS_LIMIT);
  },

  /**
   * The heaviest applicable vulnerabilities of the estate, each grouped over the assets it is found
   * on: a CVE, or a technique with its function. A group weighs as much as its worst finding,
   * and names that finding so a row can open it.
   */
  findTopVulnerabilities: async ({ db, views }, params: { mappedToOrganizationId: string | null, limit: number }) => {
    const worstScore = max(views.findingScores.score);
    const impactedAssetCount = countDistinct(views.assetEvidence.supportingAssetId);
    return db
      .select({
        cveId: views.cve.cveId,
        cveTitle: views.cve.cveTitle,
        mitreTechniqueExternalId: views.mitreTechniques.externalId,
        mitreTechniqueName: views.mitreTechniques.name,
        expectationType: views.assetEvidence.expectationType,
        score: worstScore,
        impactedAssetCount,
        worstEvidenceId: sql<string>`(array_agg(${views.assetEvidence.id} order by ${views.findingScores.score} desc nulls last, ${views.assetEvidence.id}))[1]`,
        sources: reportedSourceNames(views),
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.id, views.assetEvidence.mitreTechniqueId))
      .leftJoin(views.assetEvidenceSources, eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id))
      .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
      .where(and(
        isListedFinding(views),
        findingsInState(views, 'applicable'),
        findingsOnEstate({ db, views }, params.mappedToOrganizationId),
      ))
      .groupBy(
        views.assetEvidence.cveId,
        views.assetEvidence.mitreTechniqueId,
        views.assetEvidence.expectationType,
        views.cve.cveId,
        views.cve.cveTitle,
        views.mitreTechniques.externalId,
        views.mitreTechniques.name,
      )
      .orderBy(
        sql`${worstScore} desc nulls last`,
        desc(impactedAssetCount),
        asc(sql`coalesce(${views.cve.cveId}, ${views.mitreTechniques.externalId})`),
        asc(views.assetEvidence.expectationType),
      )
      .limit(params.limit);
  },

  /**
   * A page of unique findings. Under the score order a technique group, which has no score, comes
   * after every scored group whichever direction was asked. Ties fall to the group's own
   * references, so a page never serves a row twice.
   *
   * The source picks which groups are listed and leaves their figures whole: a stored score spans
   * every source. The reporting sources are read for the page's rows only.
   */
  findUniqueFindingsPage: async (
    { db, views },
    params: UniqueFindingScope & UniqueFindingListOptions & { limit: number, offset: number, sortBy: UniqueFindingSortKey, sortDesc: boolean },
  ) => {
    type OrderingColumn = 'uniqueScore' | 'gainMean' | 'affectedAssetCount' | 'name' | 'firstSeenAt' | 'expectationType' | 'cveRef' | 'mitreTechniqueRef' | 'misconfigurationCheck' | 'misconfigurationKind' | 'misconfigurationDetail' | 'checkName';
    const ordering = (columns: Record<OrderingColumn, SQL>): Array<SQL> => {
      const directed = (expression: SQL) => (params.sortDesc
        ? sql`${expression} desc nulls last`
        : sql`${expression} asc nulls last`);
      const byScore = sql`${columns.uniqueScore} desc nulls last`;
      const byBreadth = sql`${columns.affectedAssetCount} desc`;
      const byName = sql`${columns.name} asc`;
      const leading: Record<UniqueFindingSortKey, Array<SQL>> = {
        gain: [directed(columns.gainMean), byScore, byName],
        score: [directed(columns.uniqueScore), byBreadth, byName],
        affectedAssets: [directed(columns.affectedAssetCount), byScore, byName],
        name: [directed(columns.name)],
        // The oldest group is the one first seen earliest, so a descending age reads the date ascending.
        age: [params.sortDesc ? sql`${columns.firstSeenAt} asc` : sql`${columns.firstSeenAt} desc`, byScore, byName],
      };
      return [
        ...leading[params.sortBy],
        sql`${columns.expectationType} asc nulls first`,
        sql`${columns.cveRef} asc nulls last`,
        sql`${columns.mitreTechniqueRef} asc nulls last`,
        sql`${columns.misconfigurationCheck} asc nulls last`,
        sql`${columns.misconfigurationKind} asc nulls last`,
        sql`${columns.misconfigurationDetail} asc nulls first`,
        sql`${columns.checkName} asc nulls last`,
      ];
    };

    const stored = views.uniqueFindingScores;
    const checks = views.findingDefinitions;
    const name = sql<string | null>`coalesce(${views.cve.cveId}, ${views.mitreTechniques.externalId}, ${checks.name}, ${stored.misconfigurationDetail}, ${stored.misconfigurationKind})`;
    const gains = views.crqCveWhatIfResults;
    const gainRunId = params.gainRunId ?? null;
    const noGain = (column: string) => sql<number | null>`null::double precision`.as(column);
    const reportedBySource = await uniqueFindingsReportedWhere({ db, views }, params);
    const unjoinedPage = db
      .select({
        definitionRef: sql<string | null>`${stored.definitionId}`.as('definition_ref'),
        cveRef: sql<string | null>`${views.cve.id}`.as('cve_ref'),
        mitreTechniqueRef: stored.mitreTechniqueId,
        expectationType: stored.expectationType,
        misconfigurationCheck: stored.misconfigurationCheck,
        misconfigurationKind: stored.misconfigurationKind,
        misconfigurationDetail: stored.misconfigurationDetail,
        checkName: sql<string | null>`${checks.identifier}`.as('check_name'),
        checkTitle: sql<string | null>`${checks.name}`.as('check_title'),
        vulnerabilityName: name.as('vulnerability_name'),
        uniqueScore: stored.score,
        worstScore: stored.worstScore,
        affectedAssetCount: stored.affectedAssetCount,
        firstSeenAt: stored.firstSeenAt,
        gainMean: gainRunId === null ? noGain('gain_mean') : gains.aleReductionMean,
        gainP10: gainRunId === null ? noGain('gain_p10') : gains.aleReductionP10,
        gainP90: gainRunId === null ? noGain('gain_p90') : gains.aleReductionP90,
      })
      .from(stored)
      .leftJoin(views.cve, eq(views.cve.id, stored.definitionId))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.id, stored.mitreTechniqueId))
      .leftJoin(checks, and(eq(checks.id, stored.definitionId), eq(checks.kind, 'compliance_check')))
      .$dynamic();
    const joinedPage = gainRunId === null
      ? unjoinedPage
      : unjoinedPage.leftJoin(gains, and(eq(gains.runId, gainRunId), eq(gains.cveId, stored.definitionId)));
    const page = joinedPage
      .where(and(
        uniqueFindingInScope(views, params.mappedToOrganizationId),
        params.cveOnly ? eq(storedDefinitionKind(views, stored), 'vulnerability') : undefined,
        uniqueFindingsOfType(views, params.type),
        reportedBySource,
        uniqueFindingsMatchingSearch({ db, views }, params.search),
      ))
      .orderBy(...ordering({
        uniqueScore: sql`${stored.score}`,
        gainMean: gainRunId === null ? sql`null` : sql`${gains.aleReductionMean}`,
        affectedAssetCount: sql`${stored.affectedAssetCount}`,
        name,
        firstSeenAt: sql`${stored.firstSeenAt}`,
        expectationType: sql`${stored.expectationType}`,
        cveRef: sql`${views.cve.id}`,
        mitreTechniqueRef: sql`${stored.mitreTechniqueId}`,
        misconfigurationCheck: sql`${stored.misconfigurationCheck}`,
        misconfigurationKind: sql`${stored.misconfigurationKind}`,
        misconfigurationDetail: sql`${stored.misconfigurationDetail}`,
        checkName: sql`${checks.identifier}`,
      }))
      .limit(params.limit)
      .offset(params.offset)
      .as('unique_finding_page');

    const rows = await db
      .select({
        definitionRef: page.definitionRef,
        cveRef: page.cveRef,
        mitreTechniqueRef: page.mitreTechniqueRef,
        expectationType: page.expectationType,
        misconfigurationCheck: page.misconfigurationCheck,
        misconfigurationKind: page.misconfigurationKind,
        misconfigurationDetail: page.misconfigurationDetail,
        checkName: page.checkName,
        checkTitle: page.checkTitle,
        cveId: views.cve.cveId,
        cveTitle: views.cve.cveTitle,
        kevUpdatedAt: views.cve.kevUpdatedAt,
        epss: views.cve.epss,
        mitreTechniqueExternalId: views.mitreTechniques.externalId,
        mitreTechniqueName: views.mitreTechniques.name,
        uniqueScore: page.uniqueScore,
        worstScore: page.worstScore,
        gainMean: page.gainMean,
        gainP10: page.gainP10,
        gainP90: page.gainP90,
        pendingVector: uniqueCvePendingVector({ db, views }, page, params.mappedToOrganizationId),
        nvdRecordMissing: cveNvdRecordMissing({ db, views }),
        affectedAssetCount: page.affectedAssetCount,
        firstSeenAt: page.firstSeenAt,
      })
      .from(page)
      .leftJoin(views.cve, eq(views.cve.id, page.cveRef))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.id, page.mitreTechniqueRef))
      .orderBy(...ordering({
        uniqueScore: sql`${page.uniqueScore}`,
        gainMean: sql`${page.gainMean}`,
        affectedAssetCount: sql`${page.affectedAssetCount}`,
        name: sql`${page.vulnerabilityName}`,
        firstSeenAt: sql`${page.firstSeenAt}`,
        expectationType: sql`${page.expectationType}`,
        cveRef: sql`${page.cveRef}`,
        mitreTechniqueRef: sql`${page.mitreTechniqueRef}`,
        misconfigurationCheck: sql`${page.misconfigurationCheck}`,
        misconfigurationKind: sql`${page.misconfigurationKind}`,
        misconfigurationDetail: sql`${page.misconfigurationDetail}`,
        checkName: sql`${page.checkName}`,
      }));

    // One read for the whole page, not one per row: a subquery per row is planned for a group of
    // average size, and a page of small groups then scans every source once per row.
    const techniqueRows = rows.flatMap((row) => (row.mitreTechniqueExternalId === null || row.expectationType === null
      ? []
      : [and(
        eq(views.findingDefinitions.attackTechnique, row.mitreTechniqueExternalId),
        eq(views.findingDefinitions.attackFunction, EXPECTATION_TYPE_TO_FUNCTION[row.expectationType]),
      )]));
    const techniques = techniqueRows.length === 0 ? [] : await techniqueDefinitions({ db, views }, or(...techniqueRows));
    const definitionIds = [
      ...rows.flatMap((row) => [row.definitionRef].filter((id): id is string => id !== null)),
      ...techniques.map((technique) => technique.id),
    ];
    const definitionSources = definitionIds.length === 0 ? [] : await db
      .select({
        definitionId: views.assetEvidence.definitionId,
        sources: reportedSourceNames(views),
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
      .where(and(inUuids(views.assetEvidence.definitionId, definitionIds), uniqueFindingMemberWhere({ db, views }, params.mappedToOrganizationId)))
      .groupBy(views.assetEvidence.definitionId);
    const sourcesByDefinition = new Map(definitionSources.map((row) => [row.definitionId, row.sources]));
    const definitionsByTechnique = Map.groupBy(techniques, techniqueGroupKey);
    // bounded-by: the attack definitions of the page's technique groups
    const attackCells = techniques.length === 0 ? [] : await db
      .select({
        id: views.findingDefinitions.id,
        control: views.controlCapabilities.externalId,
        procedure: views.findingDefinitions.attackProcedureName,
      })
      .from(views.findingDefinitions)
      .leftJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.findingDefinitions.attackCapabilityId))
      .where(inUuids(views.findingDefinitions.id, techniques.map((technique) => technique.id)));
    const attackCellOf = new Map(attackCells.map((cell) => [cell.id, cell]));
    /** The controls and procedures of a technique group's definitions that have a member in the estate. */
    const attackCellsOf = (row: (typeof rows)[number]) => {
      const cells = (definitionsByTechnique.get(techniqueGroupKey(row)) ?? [])
        .filter((definition) => sourcesByDefinition.has(definition.id))
        .flatMap((definition) => [attackCellOf.get(definition.id)].filter((cell) => cell !== undefined));
      const distinct = (values: Array<string | null>): Array<string> =>
        [...new Set(values.filter((value): value is string => value !== null))].sort(compareCodePoints);
      return {
        attackControls: distinct(cells.map((cell) => cell.control)),
        attackProcedures: distinct(cells.map((cell) => cell.procedure)),
      };
    };
    const sourcesOf = (row: (typeof rows)[number]): Array<string> => {
      const definitionId = row.definitionRef;
      if (definitionId !== null) {
        return sourcesByDefinition.get(definitionId) ?? [];
      }
      const definitions = definitionsByTechnique.get(techniqueGroupKey(row)) ?? [];
      return [...new Set(definitions.flatMap((definition) => sourcesByDefinition.get(definition.id) ?? []))].sort();
    };
    return rows.map((row) => ({ ...row, sources: sourcesOf(row), ...attackCellsOf(row) }));
  },

  countUniqueFindings: async ({ db, views }, scope: UniqueFindingScope & Pick<UniqueFindingListOptions, 'cveOnly'>) => {
    const reportedBySource = await uniqueFindingsReportedWhere({ db, views }, scope);
    const [row] = await db
      .select({ value: count() })
      .from(views.uniqueFindingScores)
      .where(and(
        uniqueFindingInScope(views, scope.mappedToOrganizationId),
        scope.cveOnly ? eq(storedDefinitionKind(views, views.uniqueFindingScores), 'vulnerability') : undefined,
        uniqueFindingsOfType(views, scope.type),
        reportedBySource,
        uniqueFindingsMatchingSearch({ db, views }, scope.search),
      ));
    return row?.value ?? 0;
  },

  /** The CVE groups of one estate whose fix the run `gainRunId` priced above zero. */
  countUniqueCvesWithGain: async ({ db, views }, params: { mappedToOrganizationId: string | null, gainRunId: string }) => {
    const stored = views.uniqueFindingScores;
    const gains = views.crqCveWhatIfResults;
    const [row] = await db
      .select({ value: count() })
      .from(stored)
      .innerJoin(gains, and(eq(gains.runId, params.gainRunId), eq(gains.cveId, stored.definitionId)))
      .where(and(
        uniqueFindingInScope(views, params.mappedToOrganizationId),
        gt(gains.aleReductionMean, 0),
      ));
    return row?.value ?? 0;
  },

  /** A page of the state changes of a technique attack's findings in the estate. */
  findUniqueTechniqueEventsPage: async (
    { db, views },
    params: { externalId: string, expectationType: ExpectationType, mappedToOrganizationId: string | null, limit: number, offset: number },
  ) => memberEventsPage({ db, views }, and(
    ofDefinitions(views, await techniqueDefinitionIds({ db, views }, params)),
    findingsOnEstate({ db, views }, params.mappedToOrganizationId),
  ), params),

  /**
   * Read live under the predicate the run stores the tab's rows by, so the figures match the tab once
   * the run has settled. A known technique with no applicable member comes back empty, not undefined.
   */
  findUniqueTechniqueFinding: async (
    { db, views },
    params: { externalId: string, expectationType: ExpectationType, mappedToOrganizationId: string | null },
  ) => {
    const [technique] = await db
      .select({
        id: views.mitreTechniques.id,
        externalId: views.mitreTechniques.externalId,
        name: views.mitreTechniques.name,
        description: views.mitreTechniques.description,
      })
      .from(views.mitreTechniques)
      .where(eq(views.mitreTechniques.externalId, params.externalId));
    if (technique === undefined) {
      return undefined;
    }

    const memberWhere = and(
      ofDefinitions(views, await techniqueDefinitionIds({ db, views }, { externalId: technique.externalId, expectationType: params.expectationType })),
      uniqueFindingMemberWhere({ db, views }, params.mappedToOrganizationId),
    );
    const [[figures], tactics, platforms, sources, tags] = await Promise.all([
      db
        .select({
          affectedAssetCount: countDistinct(views.assetEvidence.supportingAssetId),
          firstSeenAt: sql<Date | null>`min(${views.assetEvidence.createdAt})`.mapWith((value: string) => new Date(value)),
          lastSeenAt: sql<Date | null>`max(${views.assetEvidence.evaluatedAt})`.mapWith((value: string) => new Date(value)),
        })
        .from(views.assetEvidence)
        .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
        .where(memberWhere),
      db
        .select({ externalId: views.mitreTactics.externalId, name: views.mitreTactics.name })
        .from(views.mitreTechniqueTactics)
        .innerJoin(views.mitreTactics, eq(views.mitreTactics.id, views.mitreTechniqueTactics.tacticId))
        .where(eq(views.mitreTechniqueTactics.techniqueId, technique.id))
        .orderBy(asc(views.mitreTactics.order)),
      db
        .selectDistinct({ platform: views.supportingAssetMachineProperties.platform })
        .from(views.assetEvidence)
        .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
        .innerJoin(views.supportingAssetSources, eq(views.supportingAssetSources.supportingAssetId, views.assetEvidence.supportingAssetId))
        .innerJoin(views.supportingAssetMachineProperties, eq(views.supportingAssetMachineProperties.supportingAssetSourceId, views.supportingAssetSources.id))
        .where(and(memberWhere, isNotNull(views.supportingAssetMachineProperties.platform)))
        .orderBy(asc(views.supportingAssetMachineProperties.platform)),
      reportedSourcesWhere({ db, views }, memberWhere),
      reportedTagsWhere({ db, views }, memberWhere),
    ]);

    return {
      externalId: technique.externalId,
      name: technique.name,
      description: technique.description,
      expectationType: params.expectationType,
      tactics,
      affectedAssetCount: figures?.affectedAssetCount ?? 0,
      platforms: platforms.flatMap((row) => (row.platform === null ? [] : [row.platform])),
      sources,
      tags,
      firstSeenAt: figures?.firstSeenAt ?? null,
      lastSeenAt: figures?.lastSeenAt ?? null,
    };
  },

  /**
   * Read live under the predicate the run stores the list's rows by, so the figures match the list once
   * the run has settled. A kind with no applicable finding comes back with its figures at zero, and one
   * no definition stands for, never filed or purged with its last finding, as null.
   */
  findUniqueMisconfigurationFinding: async (
    { db, views },
    ref: UniqueMisconfigurationRef,
  ) => {
    const params = await resolveMisconfiguration({ db, views }, ref);
    if (params.definitionId === null) {
      return null;
    }
    const memberWhere = uniqueMisconfigurationMemberWhere({ db, views }, params);
    const operated = exists(db.select({ one: sql`1` })
      .from(views.thirdPartyAssets)
      .where(eq(views.thirdPartyAssets.supportingAssetId, views.assetEvidence.supportingAssetId)));
    const perAsset = worstMisconfigurationPerAsset({ db, views }, { ...params, operatedBy: 'all' });
    const [[figures], sources, [passed], descriptions, tags] = await Promise.all([
      db
        .select({
          affectedAssetCount: countDistinct(views.assetEvidence.supportingAssetId),
          thirdPartyAssetCount: sql<number>`count(distinct ${views.assetEvidence.supportingAssetId}) filter (where ${operated})`.mapWith(Number),
          firstSeenAt: sql<Date | null>`min(${views.assetEvidence.createdAt})`.mapWith((value: string) => new Date(value)),
          lastSeenAt: sql<Date | null>`max(${views.assetEvidence.evaluatedAt})`.mapWith((value: string) => new Date(value)),
          latestEvidenceId: sql<string | null>`(array_agg(${views.assetEvidence.id} order by ${views.assetEvidence.evaluatedAt} desc nulls last, ${views.assetEvidence.id}))[1]`,
        })
        .from(views.assetEvidence)
        .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
        .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
        .where(memberWhere),
      reportedSourcesWhere({ db, views }, and(memberWhere, exists(db.select({ one: sql`1` })
        .from(views.supportingAssets)
        .where(eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))))),
      db.select({ value: count() }).from(perAsset).where(eq(perAsset.passed, true)),
      definitionDescriptions({ db, views }, params.definitionId),
      reportedTagsWhere({ db, views }, and(memberWhere, exists(db.select({ one: sql`1` })
        .from(views.supportingAssets)
        .where(eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))))),
    ]);
    return {
      check: isCheckNameRef(params) ? null : params.check,
      kind: isCheckNameRef(params) ? null : params.kind,
      detail: isCheckNameRef(params) ? null : params.detail,
      checkName: isCheckNameRef(params) ? params.checkName : null,
      name: params.definitionName,
      affectedAssetCount: figures?.affectedAssetCount ?? 0,
      /** The assets where every finding of the check passed. */
      passedAssetCount: passed?.value ?? 0,
      thirdPartyAssetCount: figures?.thirdPartyAssetCount ?? 0,
      sources,
      tags,
      descriptions,
      firstSeenAt: figures?.firstSeenAt ?? null,
      lastSeenAt: figures?.lastSeenAt ?? null,
      /** The finding a test reported last, whose test a rerun launches again. */
      latestEvidenceId: figures?.latestEvidenceId ?? null,
    };
  },

  /** The assets carrying an applicable finding of the kind in the estate, for a read pricing every one of them. */
  findUniqueMisconfigurationAssetIds: async ({ db, views }, ref: UniqueMisconfigurationRef): Promise<Array<string>> => (await db
    .selectDistinct({ id: views.assetEvidence.supportingAssetId })
    .from(views.assetEvidence)
    .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
    .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
    .where(uniqueMisconfigurationMemberWhere({ db, views }, await resolveMisconfiguration({ db, views }, ref))))
    .map((row) => row.id),

  /** A page of the assets carrying the kind in the estate, each in the state of its worst finding, by asset name. */
  findUniqueMisconfigurationAssetsPage: async (
    { db, views },
    filter: UniqueMisconfigurationAssetsFilter & { limit: number, offset: number },
  ) => {
    const params = await resolveMisconfiguration({ db, views }, filter);
    const worst = worstMisconfigurationPerAsset({ db, views }, params);
    const where = params.states === null ? undefined : inArray(worst.listState, [...params.states]);
    const [rows, [total]] = await Promise.all([
      db
        .select({
          evidenceId: worst.evidenceId,
          supportingAssetId: worst.supportingAssetId,
          assetName: views.supportingAssets.name,
          assetDerivedName: views.supportingAssets.derivedName,
          assetCategoryId: views.supportingAssets.categoryId,
          currentState: worst.currentState,
          passed: worst.passed,
          undetermined: worst.undetermined,
          stateChangedAt: worst.stateChangedAt,
          createdAt: worst.createdAt,
          evaluatedAt: worst.evaluatedAt,
        })
        .from(worst)
        .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, worst.supportingAssetId))
        .where(where)
        .orderBy(
          ...orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, false),
          asc(worst.supportingAssetId),
        )
        .limit(params.limit)
        .offset(params.offset),
      db.select({ value: count() }).from(worst).where(where),
    ]);
    return { rows, total: total?.value ?? 0 };
  },

  /**
   * The assets a run of the kind tested in each month of the window, in the reader's time zone: an
   * asset counts as failed in a month where any of its runs reported the defect, passed otherwise.
   */
  findUniqueMisconfigurationMonthlyTests: async (
    { db, views },
    ref: UniqueMisconfigurationRef & { timeZone: string, since: Date },
  ) => {
    const params = await resolveMisconfiguration({ db, views }, ref);
    const runs = views.assetEvidenceVerdicts;
    const month = sql<string>`to_char(${runs.observedAt} at time zone ${params.timeZone}, 'YYYY-MM')`;
    const perAssetMonth = db
      .select({
        month: month.as('month'),
        failed: sql<boolean>`bool_or(${runs.isExposed})`.as('failed'),
      })
      .from(runs)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, runs.assetEvidenceId))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.assetEvidence.supportingAssetId))
      .where(and(
        ofDefinition(views, params.definitionId),
        findingsOnEstate({ db, views }, params.mappedToOrganizationId),
        gte(runs.observedAt, params.since),
      ))
      // By position: the time zone is a parameter, so a second spelling of the month would not match the first.
      .groupBy(sql`1`, views.assetEvidence.supportingAssetId)
      .as('asset_month');
    // bounded-by: the months of the window, one row each
    return db
      .select({
        month: perAssetMonth.month,
        failed: sql<number>`count(*) filter (where ${perAssetMonth.failed})`.mapWith(Number),
        passed: sql<number>`count(*) filter (where not ${perAssetMonth.failed})`.mapWith(Number),
      })
      .from(perAssetMonth)
      .groupBy(perAssetMonth.month)
      .orderBy(asc(perAssetMonth.month));
  },

  /** The third parties operating each asset, by name. */
  findThirdPartiesOperatingAssets: async ({ db, views }, supportingAssetIds: Array<string>) => {
    if (supportingAssetIds.length === 0) {
      return [];
    }
    return db
      .select({ supportingAssetId: views.thirdPartyAssets.supportingAssetId, id: views.thirdParties.id, name: views.thirdParties.name })
      .from(views.thirdPartyAssets)
      .innerJoin(views.thirdParties, eq(views.thirdParties.id, views.thirdPartyAssets.thirdPartyId))
      .where(inUuids(views.thirdPartyAssets.supportingAssetId, supportingAssetIds))
      .orderBy(...orderByFolded(views.thirdParties.nameFolded, views.thirdParties.name, false), asc(views.thirdParties.id));
  },

  /** A page of the state changes of the kind's findings in the estate. */
  findUniqueMisconfigurationEventsPage: async (
    { db, views },
    params: UniqueMisconfigurationRef & { limit: number, offset: number },
  ) => memberEventsPage({ db, views }, and(
    ofDefinition(views, (await resolveMisconfiguration({ db, views }, params)).definitionId),
    findingsOnEstate({ db, views }, params.mappedToOrganizationId),
  ), params),

  /** Undefined when the tenant has no such CVE. A CVE with no applicable finding in the estate comes without its stored row. */
  findUniqueCveFinding: async ({ db, views }, params: { cveId: string, mappedToOrganizationId: string | null }) => {
    const stored = views.uniqueFindingScores;
    const [row] = await db
      .select({
        cveRef: views.cve.id,
        cveId: views.cve.cveId,
        cveTitle: views.cve.cveTitle,
        kevUpdatedAt: views.cve.kevUpdatedAt,
        epss: views.cve.epss,
        uniqueScore: stored.score,
        worstScore: stored.worstScore,
        pendingVector: uniqueCvePendingVector(
          { db, views },
          { cveRef: views.cve.id, uniqueScore: stored.score },
          params.mappedToOrganizationId,
        ),
        nvdRecordMissing: cveNvdRecordMissing({ db, views }),
        affectedAssetCount: stored.affectedAssetCount,
        firstSeenAt: stored.firstSeenAt,
      })
      .from(views.cve)
      .leftJoin(stored, and(eq(stored.definitionId, views.cve.id), uniqueFindingInScope(views, params.mappedToOrganizationId)))
      .where(eq(views.cve.cveId, params.cveId))
      .limit(1);
    return row;
  },

  /** What each source last said the CVE's definition, which shares the CVE row's id, is. */
  findUniqueCveFindingDescriptions: ({ db, views }, cveRef: string) => definitionDescriptions({ db, views }, cveRef),

  findUniqueCveFindingSources: async ({ db, views }, params: { cveId: string, mappedToOrganizationId: string | null }): Promise<Array<string>> =>
    reportedSourcesWhere({ db, views }, and(
      uniqueFindingMemberWhere({ db, views }, params.mappedToOrganizationId),
      ofCve({ db, views }, params.cveId),
    )),

  findUniqueCveFindingTags: async ({ db, views }, params: { cveId: string, mappedToOrganizationId: string | null }): Promise<Array<string>> =>
    reportedTagsWhere({ db, views }, and(
      uniqueFindingMemberWhere({ db, views }, params.mappedToOrganizationId),
      ofCve({ db, views }, params.cveId),
    )),

  /** The inputs of the CVE's unique score, a level per truncated figure rather than a row per finding. */
  findUniqueCveFindingLevels: async ({ db, views }, params: { cveId: string, mappedToOrganizationId: string | null }) => {
    const level = sql`trunc(${views.findingScores.score})`;
    return db
      .select({
        scores: sql<Array<number>>`coalesce(array_agg(${views.findingScores.score}) filter (where ${views.findingScores.score} is not null), array[]::double precision[])`,
        assetCount: countDistinct(views.assetEvidence.supportingAssetId),
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .where(and(
        uniqueFindingMemberWhere({ db, views }, params.mappedToOrganizationId),
        ofCve({ db, views }, params.cveId),
      ))
      .groupBy(level);
  },

  /**
   * The catalogue CVEs of the list, each with its stored unique finding in the estate and a summary
   * of its applicable findings there, read for the whole list at once. A finding counts before its
   * first score, which is what tells a CVE whose unique score is still to be computed from one the
   * estate does not carry.
   */
  findUniqueCveFindingsOf: async ({ db, views }, params: { cveIds: Array<string>, mappedToOrganizationId: string | null }) => {
    if (params.cveIds.length === 0) {
      return [];
    }
    const listed = sql`any(${sql.param(params.cveIds)}::text[])`;
    const stored = views.uniqueFindingScores;
    const source = views.integrationSettings.source;
    const scored = isNotNull(views.findingScores.assetEvidenceId);
    const [catalogued, members] = await Promise.all([
      db
        .select({
          cveRef: views.cve.id,
          cveId: views.cve.cveId,
          cveTitle: views.cve.cveTitle,
          kevUpdatedAt: views.cve.kevUpdatedAt,
          epss: views.cve.epss,
          nvdRecordMissing: cveNvdRecordMissing({ db, views }),
          storedId: stored.id,
          uniqueScore: stored.score,
          worstScore: stored.worstScore,
          affectedAssetCount: stored.affectedAssetCount,
          firstSeenAt: stored.firstSeenAt,
        })
        .from(views.cve)
        .leftJoin(stored, and(eq(stored.definitionId, views.cve.id), uniqueFindingInScope(views, params.mappedToOrganizationId)))
        .where(sql`${views.cve.cveId} = ${listed}`),
      db
        .select({
          cveRef: views.assetEvidence.definitionId,
          listedSources: sql<Array<string>>`coalesce(array_agg(distinct ${source}) filter (where ${source} is not null and ${scored}), array[]::text[])`,
          allSources: sql<Array<string>>`coalesce(array_agg(distinct ${source}) filter (where ${source} is not null), array[]::text[])`,
          unscoredMember: sql<boolean>`coalesce(bool_or(${scored} and ${views.findingScores.score} is null), false)`,
        })
        .from(views.assetEvidence)
        .innerJoin(views.cve, cveOfDefinition(views))
        .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
        .leftJoin(views.assetEvidenceSources, eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id))
        .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
        .where(and(
          sql`${views.cve.cveId} = ${listed}`,
          findingsInState(views, 'applicable'),
          findingsOnEstate({ db, views }, params.mappedToOrganizationId),
        ))
        .groupBy(views.assetEvidence.definitionId),
    ]);
    const membersByCve = new Map(members.map((member) => [member.cveRef, member]));
    return catalogued.map((row) => ({ ...row, members: membersByCve.get(row.cveRef) ?? null }));
  },

  findCveRef: async ({ db, views }, cveId: string): Promise<string | undefined> => {
    const [row] = await db.select({ id: views.cve.id }).from(views.cve).where(eq(views.cve.cveId, cveId)).limit(1);
    return row?.id;
  },

  /** The CVE's members by the two asset properties its techniques depend on, so the resolution runs per pair, not per finding. */
  findUniqueCveFindingMemberKinds: async ({ db, views }, params: { cveId: string, mappedToOrganizationId: string | null }) => {
    const { asset, join } = findingAsset(views);
    return db
      .select({
        exposure: asset.exposure,
        categoryId: asset.categoryId,
        assetCount: countDistinct(views.assetEvidence.supportingAssetId),
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...join)
      .where(and(
        uniqueFindingMemberWhere({ db, views }, params.mappedToOrganizationId),
        ofCve({ db, views }, params.cveId),
      ))
      .groupBy(asset.exposure, asset.categoryId);
  },

  /** Newest first, one line more than the page so its oldest event knows the line it moved from. */
  findUniqueFindingHistoryPage: async (
    { db, views },
    params: { cveId: string, mappedToOrganizationId: string | null, limit: number, offset: number },
  ) => {
    const history = views.uniqueFindingScoreHistory;
    return db
      .select({
        id: history.id,
        changedAt: history.changedAt,
        score: history.score,
        band: history.band,
        worstScore: history.worstScore,
        affectedAssetCount: history.affectedAssetCount,
      })
      .from(history)
      .where(uniqueFindingHistoryWhere({ db, views }, params))
      .orderBy(desc(history.changedAt), desc(history.id))
      .limit(params.limit + 1)
      .offset(params.offset);
  },

  /** The lines since `since`, led by the one in force at `since`, oldest first. */
  findUniqueFindingScoreHistory: async (
    { db, views },
    params: { cveId: string, mappedToOrganizationId: string | null, since: Date },
  ) => {
    const history = views.uniqueFindingScoreHistory;
    const lines = () => db
      .select({
        id: history.id,
        changedAt: history.changedAt,
        score: history.score,
        band: history.band,
        worstScore: history.worstScore,
        affectedAssetCount: history.affectedAssetCount,
      })
      .from(history);
    const [inForceAtSince, sinceThen] = await Promise.all([
      lines()
        .where(and(uniqueFindingHistoryWhere({ db, views }, params), lt(history.changedAt, params.since)))
        .orderBy(desc(history.changedAt), desc(history.id))
        .limit(1),
      lines()
        .where(and(uniqueFindingHistoryWhere({ db, views }, params), gte(history.changedAt, params.since)))
        .orderBy(asc(history.changedAt), asc(history.id)),
    ]);
    return [...inForceAtSince, ...sinceThen];
  },

  countUniqueFindingHistory: async ({ db, views }, params: { cveId: string, mappedToOrganizationId: string | null, since: Date }) => {
    const [row] = await db
      .select({ value: count() })
      .from(views.uniqueFindingScoreHistory)
      .where(and(uniqueFindingHistoryWhere({ db, views }, params), gte(views.uniqueFindingScoreHistory.changedAt, params.since)));
    return row?.value ?? 0;
  },

  /**
   * The estate's unique findings by band, as stored now and as journaled when the window opened.
   * A CVE group is present at an instant when the line in force then carries an asset count, so a
   * group lost and regained inside the window was present at its start and is not new.
   */
  findUniqueFindingsPanelCounts: async (
    { db, views },
    params: { mappedToOrganizationId: string | null, windowStart: Date, previousWindowStart: Date },
  ) => {
    const history = views.uniqueFindingScoreHistory;
    const inEstate = params.mappedToOrganizationId === null
      ? isNull(history.organizationId)
      : eq(history.organizationId, params.mappedToOrganizationId);
    // Each alias is unique: Drizzle renders a subquery's `sql` field bare in the outer query.
    // bounded-by: `trimUniqueFindingScoreHistory` keeps the window and the line in force at its start, and the page reads every CVE group
    const lineInForceAt = (at: Date, name: string) => db
      .selectDistinctOn([history.cveId], {
        cveId: history.cveId,
        band: history.band,
        present: sql<boolean>`${history.affectedAssetCount} is not null`.as(`${name}_present`),
      })
      .from(history)
      .where(and(inEstate, lt(history.changedAt, at)))
      .orderBy(history.cveId, desc(history.changedAt), desc(history.id))
      .as(name);

    const stored = views.uniqueFindingScores;
    const atWindowStart = lineInForceAt(params.windowStart, 'line_at_window_start');
    const atPreviousWindowStart = lineInForceAt(params.previousWindowStart, 'line_at_previous_window_start');
    const [current, atStart, [journal]] = await Promise.all([
      db
        .select({
          band: stored.band,
          total: count(),
          techniqueGroups: sql<number>`count(*) filter (where ${stored.mitreTechniqueId} is not null)`.mapWith(Number),
          misconfigurationGroups: sql<number>`count(*) filter (where ${stored.misconfigurationKind} is not null or ${storedDefinitionKind(views, stored)} = 'compliance_check')`.mapWith(Number),
          newInWindow: sql<number>`count(*) filter (where ${storedDefinitionKind(views, stored)} = 'vulnerability' and ${atWindowStart.present} is not true)`.mapWith(Number),
        })
        .from(stored)
        .leftJoin(atWindowStart, eq(atWindowStart.cveId, stored.definitionId))
        .where(uniqueFindingInScope(views, params.mappedToOrganizationId))
        .groupBy(stored.band),
      db
        .select({
          band: atWindowStart.band,
          total: count(),
          newInWindow: sql<number>`count(*) filter (where ${atPreviousWindowStart.present} is not true)`.mapWith(Number),
        })
        .from(atWindowStart)
        .leftJoin(atPreviousWindowStart, eq(atPreviousWindowStart.cveId, atWindowStart.cveId))
        .where(eq(atWindowStart.present, true))
        .groupBy(atWindowStart.band),
      db
        .select({ startsAt: sql<Date | null>`min(${history.changedAt})`.mapWith((value: string) => new Date(value)) })
        .from(history)
        .where(inEstate),
    ]);
    return { current, atWindowStart: atStart, journalStartsAt: journal?.startsAt ?? null };
  },

  findFindingsPanelCounts: async (
    { db, views },
    windowStart: Date,
    mappedToOrganizationId: string | null = null,
    type: FindingDefinitionKind | null = null,
  ) => {
    const estate = estateOfMappedScope(mappedToOrganizationId);
    const onEstate = findingsOnEstate({ db, views }, mappedToOrganizationId);
    const [estateAssets] = await db
      .select({ value: count() })
      .from(views.supportingAssets)
      .where(estateFilter({ db, views }, estate, views.supportingAssets.id));
    // `findings` is the Applicable count of the findings list under the same type; the other volumes leave misconfigurations out.
    const listed = isListedFinding(views);
    const ofType = findingsOfType({ db, views }, type);
    const [totals] = await db
      .select({
        findings: ofType === undefined ? count() : sql<number>`count(*) filter (where ${ofType})`,
        techniqueFindings: sql<number>`count(*) filter (where ${and(isNotNull(views.assetEvidence.mitreTechniqueId), ofType)})`,
        impactedAssets: sql<number>`count(distinct ${views.assetEvidence.supportingAssetId}) filter (where ${listed})`,
        newInWindow: sql<number>`count(*) filter (where ${and(listed, gte(views.assetEvidence.createdAt, windowStart))})`,
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .where(and(isOnFindingsList(views), eq(views.assetEvidence.currentState, 'applicable'), onEstate));

    const bands = await db
      .select({
        band: views.findingScores.band,
        total: count(),
        newInWindow: sql<number>`count(*) filter (where ${gte(views.assetEvidence.createdAt, windowStart)})`,
      })
      .from(views.findingScores)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.findingScores.assetEvidenceId))
      .where(and(eq(views.assetEvidence.currentState, 'applicable'), onEstate))
      .groupBy(views.findingScores.band);

    return {
      findings: Number(totals?.findings ?? 0),
      techniqueFindings: Number(totals?.techniqueFindings ?? 0),
      impactedAssets: Number(totals?.impactedAssets ?? 0),
      newInWindow: Number(totals?.newInWindow ?? 0),
      estateAssetCount: Number(estateAssets?.value ?? 0),
      bands: bands.flatMap((row) => (row.band === null ? [] : [{
        band: row.band,
        total: Number(row.total),
        newInWindow: Number(row.newInWindow),
      }])),
      pendingVector: Number(bands.find((row) => row.band === null)?.total ?? 0),
    };
  },

  /**
   * Present counts only: the known exploited flag and an asset's exposure keep no history. Open is
   * an applicable CVE or technique finding: misconfigurations are not among them.
   */
  findOpenFindingFigures: async (
    { db, views },
    params: { mappedToOrganizationId: string | null, firstSeenBefore: Date },
  ) => {
    const isOpen = eq(views.assetEvidence.currentState, 'applicable');
    const onEstate = findingsOnEstate({ db, views }, params.mappedToOrganizationId);
    const { asset, join } = findingAsset(views);
    const [totals] = await db
      .select({
        open: count(),
        critical: sql<number>`count(*) filter (where ${eq(views.findingScores.band, 'critical')})`,
        internetExposed: sql<number>`count(*) filter (where ${eq(asset.exposure, 'internet_facing')})`,
        knownExploited: sql<number>`count(*) filter (where ${cisaListedSql(views.cve)})`,
        aged: sql<number>`count(*) filter (where ${lt(views.assetEvidence.createdAt, params.firstSeenBefore)})`,
      })
      .from(views.assetEvidence)
      .leftJoin(views.findingScores, eq(views.findingScores.assetEvidenceId, views.assetEvidence.id))
      .innerJoin(...join)
      .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .where(and(isListedFinding(views), isOpen, onEstate));

    return {
      open: Number(totals?.open ?? 0),
      critical: Number(totals?.critical ?? 0),
      internetExposed: Number(totals?.internetExposed ?? 0),
      knownExploited: Number(totals?.knownExploited ?? 0),
      aged: Number(totals?.aged ?? 0),
    };
  },

  /**
   * Counted as `findTechniqueTestRecords` counts them, one per test: a dismissed verdict is the
   * attack holding. A finding whose verdicts no observation reports counts once.
   */
  findTechniqueTestTallies: async (
    { db, views },
    params: { mappedToOrganizationId: string | null, upTo?: Date },
  ) => {
    const onEstate = and(
      isNotNull(views.assetEvidence.mitreTechniqueId),
      findingsOnEstate({ db, views }, params.mappedToOrganizationId),
    );
    if (params.upTo === undefined) {
      const tally = (read: typeof views, unreported?: SQL) => {
        const stored = storedFindingVerdict({ views: read });
        return db
          .select({
            expectationType: read.assetEvidence.expectationType,
            held: count(sql`case when ${stored.state} = 'dismissed' then 1 end`),
            total: count(),
          })
          .from(read.assetEvidence)
          .where(and(
            stored.spoken,
            isNotNull(read.assetEvidence.mitreTechniqueId),
            findingsOnEstate({ db, views: read }, params.mappedToOrganizationId),
            unreported,
          ))
          .groupBy(read.assetEvidence.expectationType);
      };
      const [byTest, unreported] = await Promise.all([
        tally(viewsByTestRun({ db, views })),
        tally(views, notExists(db.select({ one: sql`1` }).from(views.assetEvidenceSources).where(and(
          eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id),
          isNotNull(views.assetEvidenceSources.result),
        )))),
      ]);
      return Object.values(Object.groupBy([...byTest, ...unreported], (row) => String(row.expectationType)))
        .flatMap((rows) => (rows === undefined ? [] : [{
          expectationType: rows[0].expectationType,
          held: rows.reduce((sum, row) => sum + Number(row.held), 0),
          total: rows.reduce((sum, row) => sum + Number(row.total), 0),
        }]));
    }
    const latestVerdict = estateRunVerdictsUpTo({ db, views }, params.mappedToOrganizationId, params.upTo);
    return db
      .select({
        expectationType: views.assetEvidence.expectationType,
        held: count(sql`case when ${latestVerdict.state} = 'dismissed' then 1 end`),
        total: count(),
      })
      .from(views.assetEvidence)
      .innerJoin(latestVerdict, eq(latestVerdict.assetEvidenceId, views.assetEvidence.id))
      .where(onEstate)
      .groupBy(views.assetEvidence.expectationType);
  },

  /** Read apart from the tallies: one asset tested in prevention and in detection is one asset. */
  countTechniqueTestedAssets: async ({ db, views }, mappedToOrganizationId: string | null) => {
    const [row] = await db
      .select({ value: countDistinct(views.assetEvidence.supportingAssetId) })
      .from(views.assetEvidence)
      .where(and(
        storedFindingVerdict({ views }).spoken,
        isNotNull(views.assetEvidence.mitreTechniqueId),
        findingsOnEstate({ db, views }, mappedToOrganizationId),
      ));
    return Number(row?.value ?? 0);
  },
});
