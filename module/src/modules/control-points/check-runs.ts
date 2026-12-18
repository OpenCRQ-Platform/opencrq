import type { SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { and, desc, eq, inArray, is, isNotNull, max, ne, notInArray, SQL, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { CheckVerdict, OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import { REPORTED_WEAKNESS, STANDING_TEST_LIST_STATES } from '../supporting-assets/constants';
import { LATERAL_ON } from '../../db/lateral';
import { inUuids } from '../../db/uuid-array';
import { protectedFamilies } from '../crq-indicators/misconfigured-controls';
import { isTestKind } from '../supporting-assets/finding-kind';
import { findingListState } from '../supporting-assets/latest-evidence-state';

type ReadContext = Pick<RepositoryContext, 'db' | 'views'>;

/** The OpenAEV asset a check's source names first in its identity, `<asset>:<check>:<kind>:<port>`. */
const openaevAssetIdOf = (sourceFindingId: SQLWrapper) => sql<string>`split_part(${sourceFindingId}, ':', 1)`;

/**
 * The mapping rows no removal drops: a removal naming no technique drops the control with every
 * technique mapped through it. The removals are kept beside the mapping, never subtracted from it.
 */
const standingMapping = (views: ReadContext['views']): SQL => {
  const mappings = views.findingDefinitionMappings;
  const removals = views.findingDefinitionMappingRemovals;
  return sql`not exists (
    select 1 from ${removals}
    where ${removals.definitionId} = ${mappings.definitionId}
      and ${removals.capabilityId} = ${mappings.capabilityId}
      and (${removals.techniqueExternalId} is null or ${removals.techniqueExternalId} = ${mappings.techniqueExternalId})
  )`;
};

/**
 * An attack votes in tested efficacy on the control its cell tests and on those a rule files it under,
 * and decides no asset alone there; what else its mapping names it decides like a defect.
 */
const decidesAlone = (views: ReadContext['views']): SQL => sql`not (
  ${views.findingDefinitions.kind} = 'attack_simulation'
  and (${views.findingDefinitionMappings.capabilityId} is not distinct from ${views.findingDefinitions.attackCapabilityId} or ${views.findingDefinitionMappings.origin} = 'rule')
)`;

/** A mapping row, with its definition joined, that decides the control it names. */
export const decidingMappingRow = (views: ReadContext['views']): SQL => sql`(${decidesAlone(views)} and ${standingMapping(views)})`;

interface AssetFindingColumns {
  readonly supportingAssetId: PgColumn,
  readonly definitionId: PgColumn,
  readonly currentState: PgColumn,
}

/**
 * The applicable findings of an asset whose definition's mapping opens a technique on it, with
 * `findingDefinitions` joined on `definition` and `findingDefinitionMappings` on `mapping`. The reader
 * who sees a finding and the one whose markings hide it select through it alike, so that a marking
 * never changes what a finding weighs.
 */
export const findingsOpeningTechniques = (views: ReadContext['views'], finding: AssetFindingColumns, supportingAssetId: string) => ({
  definition: eq(views.findingDefinitions.id, finding.definitionId),
  mapping: and(
    eq(views.findingDefinitionMappings.definitionId, finding.definitionId),
    isNotNull(views.findingDefinitionMappings.function),
    decidingMappingRow(views),
  ),
  finding: and(
    eq(finding.supportingAssetId, supportingAssetId),
    ne(views.findingDefinitions.kind, 'vulnerability'),
    eq(finding.currentState, 'applicable'),
  ),
});

/**
 * A mapping row, with its definition joined, through which an expectation testing a defence votes on
 * the tested efficacy of the control it names: `effectOf`'s `votes`.
 */
const votingMappingRow = (views: ReadContext['views']): SQL => sql`(
  not ${decidesAlone(views)}
  and not ${views.findingDefinitionMappings.measures}
  and ${standingMapping(views)}
)`;

/** Each (definition, control) pair a vote goes to, whatever wrote the mapping row. */
export const votingDefinitionControls = ({ db, views }: ReadContext) => db
  .selectDistinct({ definitionId: views.findingDefinitionMappings.definitionId, capabilityId: views.findingDefinitionMappings.capabilityId })
  .from(views.findingDefinitionMappings)
  .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.findingDefinitionMappings.definitionId))
  .where(votingMappingRow(views));

/** The definitions whose findings vote on `capabilityId`. */
export const definitionsVotingFor = ({ db, views }: ReadContext, capabilityId: string) => db
  .select({ id: views.findingDefinitionMappings.definitionId })
  .from(views.findingDefinitionMappings)
  .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.findingDefinitionMappings.definitionId))
  .where(and(eq(views.findingDefinitionMappings.capabilityId, capabilityId), votingMappingRow(views)));

/** The controls a vote can reach: those a mapping row, written from open observations alone, votes for. */
export const findVotableControlIds = async ({ db, views }: ReadContext): Promise<Array<string>> => {
  // bounded-by: the controls of the catalogue, one row each
  const rows = await db
    .selectDistinct({ capabilityId: views.findingDefinitionMappings.capabilityId })
    .from(views.findingDefinitionMappings)
    .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.findingDefinitionMappings.definitionId))
    .where(votingMappingRow(views));
  return rows.map((row) => row.capabilityId);
};

/**
 * The definition a misconfiguration of this check, kind and detail is filed under, null while none was
 * filed. A reported weakness's detail is its code, else its name, and the definition files a code as
 * sent and a name folded, so its detail is read as a code when no name folded from it was filed.
 */
export const misconfigurationDefinitionId = (
  views: ReadContext['views'],
  ref: { check: SQLWrapper | string, kind: SQLWrapper | string, detail: SQLWrapper | string | null },
) => sql<string | null>`coalesce((
  select ${views.findingDefinitions.id}
  from ${views.findingDefinitions}, (
    select filing.kind as filed_kind, filing.identifier as filed_identifier
    from public.finding_definition_of(
      null::uuid, null::uuid, null::text, null::text, null::text, null::text, null::text, ${ref.check}::text, ${ref.kind}::text, ${ref.detail}::text
    ) filing
  ) filed
  where ${views.findingDefinitions.kind} = filed.filed_kind and ${views.findingDefinitions.identifier} = filed.filed_identifier
), (
  select ${views.findingDefinitions.id}
  from ${views.findingDefinitions}
  where ${ref.check}::text = ${sql.raw(`'${REPORTED_WEAKNESS.check}'`)}
    and ${views.findingDefinitions.kind} = 'misconfiguration'
    and ${views.findingDefinitions.identifier} = public.finding_definition_identifier(${ref.detail}::text, null)
))`;

/**
 * The definitions whose mapping names one of `capabilityIds`, any control when omitted, through any
 * row a removal leaves standing, a vote left out: those whose findings decide an asset's verdict for
 * that control.
 */
export const definitionsDecidingControls = ({ db, views }: ReadContext, capabilityIds?: SQL | ReadonlyArray<string>) => {
  const mappings = views.findingDefinitionMappings;
  const onControls = (ids: SQL | ReadonlyArray<string>) => (is(ids, SQL) ? inArray(mappings.capabilityId, ids) : inUuids(mappings.capabilityId, [...ids]));
  return db
    .select({ id: mappings.definitionId })
    .from(mappings)
    .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, mappings.definitionId))
    .where(and(capabilityIds === undefined ? undefined : onControls(capabilityIds), decidingMappingRow(views)));
};

/**
 * `definitionId` is one of `definitions`, as an array: Postgres plans an `in` over a subquery as a
 * scan of every finding, where the array lets it probe the definition index for the mapped few.
 */
export const isOneOfDefinitions = (definitionId: SQLWrapper, definitions: SQLWrapper): SQL => sql`${definitionId} = any(array(${definitions}))`;

/** A mapping row, with its definition joined, saying its definition measures the control it names. */
const measuringMappingRow = (views: ReadContext['views']): SQL => sql`(
  ${views.findingDefinitionMappings.measures}
  and ${views.findingDefinitionMappings.reach} is not null
  and ${views.findingDefinitionMappings.techniqueExternalId} is null
  and ${decidingMappingRow(views)}
)`;

/** The definitions the mapping says measure a control or layer. */
export const measuringDefinitions = ({ db, views }: ReadContext) => db
  .select({ id: views.findingDefinitionMappings.definitionId })
  .from(views.findingDefinitionMappings)
  .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.findingDefinitionMappings.definitionId))
  .where(measuringMappingRow(views));

/** A control or layer a mapping says an expectation measures, with what one pass proves of an asset. */
export interface MeasuredControl {
  capabilityId: string,
  capabilityExternalId: string,
  reach: number,
}

/**
 * The controls and layers the tenant's mapping, written from open observations alone, says an
 * expectation measures. One definition's reach is the lowest a rule gives it, else the lowest a
 * source gives, as its Mapping tab reads it; a control's is the largest of its definitions', what a
 * pass by its widest test proves.
 */
export const findMeasuredControls = async ({ db, views }: ReadContext): Promise<Array<MeasuredControl>> => {
  const mappings = views.findingDefinitionMappings;
  // bounded-by: the definitions measuring a control, one row each
  const perDefinition = db
    .select({
      capabilityId: mappings.capabilityId,
      reach: sql<number>`coalesce(min(${mappings.reach}) filter (where ${mappings.origin} = 'rule'), min(${mappings.reach}))`.as('definition_reach'),
    })
    .from(mappings)
    .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, mappings.definitionId))
    .where(measuringMappingRow(views))
    .groupBy(mappings.capabilityId, mappings.definitionId)
    .as('measuring_definition');
  // bounded-by: the controls of the catalogue, one row each
  const rows = await db
    .select({
      capabilityId: perDefinition.capabilityId,
      capabilityExternalId: views.controlCapabilities.externalId,
      reach: max(perDefinition.reach).mapWith(Number),
    })
    .from(perDefinition)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, perDefinition.capabilityId))
    .groupBy(perDefinition.capabilityId, views.controlCapabilities.externalId)
    .orderBy(views.controlCapabilities.externalId);
  return rows.flatMap(({ reach, ...row }) => (reach === null ? [] : [{ ...row, reach }]));
};

/**
 * The observations of one asset its result is read from: an expectation's while seen at or after
 * `freshSince`, so an observation no run reaches any more never decides the asset, and a defect's always,
 * since it stands until its source says it is gone. All of them when none is, which their reader
 * then reads as expired.
 */
export const decidingChecks = <Check extends { observedAt: Date, ages: boolean }>(checks: ReadonlyArray<Check>, freshSince: Date | null): Array<Check> => {
  const fresh = freshSince === null ? [...checks] : checks.filter((check) => !check.ages || check.observedAt.getTime() >= freshSince.getTime());
  return fresh.length > 0 ? fresh : [...checks];
};

/** Whether `decidingChecks` had to fall back on observations all past the validity. */
export const allExpired = (checks: ReadonlyArray<{ observedAt: Date, ages: boolean }>, freshSince: Date | null): boolean =>
  freshSince !== null && checks.length > 0 && checks.every((check) => check.ages && check.observedAt.getTime() < freshSince.getTime());

/**
 * One open observation of a finding in one of the two states that count, applicable or passed, with
 * the result it gives.
 */
export interface CountedFinding {
  evidenceId: string,
  supportingAssetId: string,
  /** The definition's name, what names a finding that carries no misconfiguration kind. */
  name: string,
  check: MisconfigurationCheck | null,
  kind: MisconfigurationKind | null,
  failed: boolean,
  /** The observation's Last seen, which the tenant's validity of a test result applies to. */
  observedAt: Date,
  /** An expectation's result ages against that validity; a defect stands while its observation is open. */
  ages: boolean,
}

/** The finding that decided an asset's result for a control or layer, at the observation that decided it. */
export interface DecidingFinding {
  evidenceId: string,
  name: string,
  check: MisconfigurationCheck | null,
  kind: MisconfigurationKind | null,
}

/** An asset's result for a control or layer, read from the observations of its counted findings. */
export interface AssetFindingVerdict {
  supportingAssetId: string,
  verdict: Exclude<CheckVerdict, 'skipped'>,
  /** The latest Last seen among the observations the result is read from. */
  checkedAt: Date,
  /** Every observation the result is read from is past the tenant's validity of a test result. */
  expired: boolean,
  /** The latest failing one when one fails the asset, the latest passing one otherwise. */
  finding: DecidingFinding,
}

/**
 * Whether one observation of a compliance check credits the control or layer `capabilityId`: each
 * observation credits only what it declares, so two checks filed under one name never credit each
 * other. It declares what its rules added when its message entered, and what its source declared
 * unless a `replace` rule entered on it.
 */
export const observationCredits = (views: ReadContext['views'], observationId: SQLWrapper, capabilityId: SQLWrapper): SQL => {
  const ruled = views.observationRuleEffects;
  const declared = views.assetEvidenceSourceEffects;
  return sql`(
    exists (select 1 from ${ruled} where ${ruled.assetEvidenceSourceId} = ${observationId} and ${ruled.capabilityId} = ${capabilityId})
    or (
      exists (select 1 from ${declared} where ${declared.assetEvidenceSourceId} = ${observationId} and ${declared.capabilityId} = ${capabilityId})
      and not exists (select 1 from ${ruled} where ${ruled.assetEvidenceSourceId} = ${observationId} and ${ruled.ruleMode} = 'replace')
    )
  )`;
};

/**
 * The open observations, those `observations` keeps, of the applicable and passed findings `where`
 * keeps on the assets `assetFilter` keeps: a resolved or set aside finding never counts, whatever its
 * open observations say. An expectation's observation counts by its result, a defect's fails. With
 * `creditedTo`, a compliance check's observation counts only when it credits that control or layer
 * (`observationCredits`).
 */
const findCountingObservations = async (
  { db, views }: ReadContext,
  where: SQL | undefined,
  observations: SQL | undefined,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  creditedTo?: SQLWrapper,
): Promise<Array<CountedFinding & { definitionId: string, observationId: string }>> => {
  const evidence = views.assetEvidence;
  const definitions = views.findingDefinitions;
  const observation = views.assetEvidenceSources;
  const isExpectation = isTestKind(definitions.kind);
  // bounded-by: the open observations of the assets `assetFilter` keeps, of the findings of a definition the mapping decides a control by or of one check, a few per tested port of an asset
  return db
    .select({
      observationId: observation.id,
      evidenceId: evidence.id,
      supportingAssetId: evidence.supportingAssetId,
      definitionId: definitions.id,
      name: definitions.name,
      check: evidence.misconfigurationCheck,
      kind: evidence.misconfigurationKind,
      failed: sql<boolean>`case when ${isExpectation} then ${observation.result} = 'fail' else true end`,
      observedAt: sql<Date>`coalesce(${observation.lastSeenAt}, ${observation.observedAt})`.mapWith(observation.observedAt),
      ages: sql<boolean>`${isExpectation}`,
    })
    .from(evidence)
    .innerJoin(definitions, eq(definitions.id, evidence.definitionId))
    .innerJoin(observation, and(
      eq(observation.tenantId, evidence.tenantId),
      eq(observation.assetEvidenceId, evidence.id),
      eq(observation.status, 'open'),
      sql`(not ${isExpectation} or ${observation.result} in ('pass', 'fail'))`,
    ))
    .where(and(
      where,
      observations,
      creditedTo === undefined ? undefined : sql`(${definitions.kind} <> 'compliance_check' or ${observationCredits(views, observation.id, creditedTo)})`,
      inArray(findingListState(views, definitions.kind), [...STANDING_TEST_LIST_STATES]),
      assetFilter(evidence.supportingAssetId),
    ));
};

/**
 * The counting observations (`findCountingObservations`) of the findings whose definition the mapping
 * decides the control or layer `capabilityExternalId` by, on the assets of the families it protects:
 * what its Findings tab lists that counts.
 */
export const findCountedFindings = async (
  context: ReadContext,
  capabilityExternalId: string,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
): Promise<Array<CountedFinding>> => {
  const { db, views } = context;
  const families = protectedFamilies(capabilityExternalId);
  if (families.length === 0) {
    return [];
  }
  const evidence = views.assetEvidence;
  const capability = db.select({ id: views.controlCapabilities.id }).from(views.controlCapabilities).where(eq(views.controlCapabilities.externalId, capabilityExternalId));
  return findCountingObservations(context, and(
    isOneOfDefinitions(evidence.definitionId, definitionsDecidingControls(context, sql`(${capability})`)),
    inArray(evidence.supportingAssetId, db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(inArray(views.supportingAssets.categoryId, [...families]))),
  ), undefined, assetFilter, sql`(${capability})`);
};

/**
 * The counting observations of the findings whose definition the mapping decides the control or layer
 * `capabilityExternalId` by, on the assets of a family it does not protect: the engine applies the
 * control nowhere there, so these findings count for nothing.
 */
export const findOffFamilyFindings = async (
  context: ReadContext,
  capabilityExternalId: string,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
): Promise<Array<CountedFinding>> => {
  const { db, views } = context;
  const families = protectedFamilies(capabilityExternalId);
  const evidence = views.assetEvidence;
  const capability = db.select({ id: views.controlCapabilities.id }).from(views.controlCapabilities).where(eq(views.controlCapabilities.externalId, capabilityExternalId));
  return findCountingObservations(context, and(
    isOneOfDefinitions(evidence.definitionId, definitionsDecidingControls(context, sql`(${capability})`)),
    families.length === 0
      ? undefined
      : notInArray(evidence.supportingAssetId, db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(inArray(views.supportingAssets.categoryId, [...families]))),
  ), undefined, assetFilter, sql`(${capability})`);
};

/**
 * One asset's counting observations (`findCountingObservations`), once under each control or layer
 * the mapping of its finding's definition decides, whatever family that control protects.
 */
export const findAssetControlObservations = async (
  context: ReadContext,
  supportingAssetId: string,
): Promise<Array<CountedFinding & { capabilityId: string, capabilityExternalId: string, isCheck: boolean }>> => {
  const { db, views } = context;
  const mappings = views.findingDefinitionMappings;
  const evidence = views.assetEvidence;
  const sources = views.assetEvidenceSources;
  const [observations, deciding, credited] = await Promise.all([
    findCountingObservations(
      context,
      isOneOfDefinitions(views.assetEvidence.definitionId, definitionsDecidingControls(context)),
      undefined,
      (assetId) => eq(assetId, supportingAssetId),
    ),
    // bounded-by: the definitions of one asset's findings, a control or two each
    db
      .selectDistinct({
        definitionId: mappings.definitionId,
        capabilityId: mappings.capabilityId,
        capabilityExternalId: views.controlCapabilities.externalId,
        isCheck: sql<boolean>`${views.findingDefinitions.kind} = 'compliance_check'`,
      })
      .from(mappings)
      .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, mappings.definitionId))
      .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, mappings.capabilityId))
      .where(and(
        inArray(mappings.definitionId, db.select({ id: views.assetEvidence.definitionId }).from(views.assetEvidence).where(eq(views.assetEvidence.supportingAssetId, supportingAssetId))),
        decidingMappingRow(views),
      )),
    // bounded-by: the open observations of one asset's compliance checks, a control or two each
    db
      .selectDistinct({ observationId: sources.id, capabilityId: mappings.capabilityId })
      .from(mappings)
      .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, mappings.definitionId))
      .innerJoin(evidence, and(eq(evidence.definitionId, mappings.definitionId), eq(evidence.supportingAssetId, supportingAssetId)))
      .innerJoin(sources, and(eq(sources.tenantId, evidence.tenantId), eq(sources.assetEvidenceId, evidence.id), eq(sources.status, 'open')))
      .where(and(
        eq(views.findingDefinitions.kind, 'compliance_check'),
        decidingMappingRow(views),
        observationCredits(views, sources.id, mappings.capabilityId),
      )),
  ]);
  const controlsOf = Map.groupBy(deciding, (row) => row.definitionId);
  const credits = new Set(credited.map((row) => `${row.observationId}:${row.capabilityId}`));
  return observations.flatMap(({ definitionId, observationId, ...observation }) => (controlsOf.get(definitionId) ?? [])
    .filter(({ capabilityId, isCheck }) => !isCheck || credits.has(`${observationId}:${capabilityId}`))
    .map(({ capabilityId, capabilityExternalId, isCheck }) => ({ ...observation, capabilityId, capabilityExternalId, isCheck })));
};

/** The latest of `observations`, the smaller finding id first on a tie. */
const latestOf = <Observation extends Pick<CountedFinding, 'evidenceId' | 'observedAt'>>(observations: ReadonlyArray<Observation>): Observation => observations
  .reduce((one, other) => (other.observedAt > one.observedAt || (other.observedAt.getTime() === one.observedAt.getTime() && other.evidenceId < one.evidenceId) ? other : one));

/**
 * One observation per finding, a finding two sources observe being one finding: the latest failing
 * one when one fails, the latest otherwise.
 */
export const oneObservationPerFinding = <Observation extends Pick<CountedFinding, 'evidenceId' | 'observedAt' | 'failed'>>(
  observations: ReadonlyArray<Observation>,
): Array<Observation> => [...Map.groupBy(observations, (observation) => observation.evidenceId).values()].map((all) => {
  const failing = all.filter((observation) => observation.failed);
  return latestOf(failing.length > 0 ? failing : all);
});

/**
 * Each asset's result from the observations of its counted findings, read from those `decidingChecks`
 * keeps: failed when one fails, the worst winning, passed otherwise.
 */
export const assetFindingVerdictsOf = (findings: ReadonlyArray<CountedFinding>, freshSince: Date | null): Array<AssetFindingVerdict> =>
  [...Map.groupBy(findings, (row) => row.supportingAssetId)].map(([supportingAssetId, all]) => {
    const deciding = decidingChecks(all, freshSince);
    const failing = deciding.filter((finding) => finding.failed);
    const decider = latestOf(failing.length > 0 ? failing : deciding);
    return {
      supportingAssetId,
      verdict: failing.length > 0 ? 'failed' : 'passed',
      checkedAt: new Date(Math.max(...deciding.map((finding) => finding.observedAt.getTime()))),
      expired: allExpired(all, freshSince),
      finding: { evidenceId: decider.evidenceId, name: decider.name, check: decider.check, kind: decider.kind },
    };
  });

/** `findCountedFindings` read as one result per asset (`assetFindingVerdictsOf`). An asset with none has no row. */
export const findAssetFindingVerdicts = async (
  context: ReadContext,
  capabilityExternalId: string,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  freshSince: Date | null = null,
): Promise<Array<AssetFindingVerdict>> => assetFindingVerdictsOf(await findCountedFindings(context, capabilityExternalId, assetFilter), freshSince);

/** The run a finding was last reported by, to open in the source. */
export interface FindingRun {
  /** Where the source shows the run's result, as its observation carries it; null when it carries none. */
  link: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
}

/** The latest run of each finding a run reported, by finding id; a finding no run reported has none. */
const findLatestRunsOf = async ({ db, views }: ReadContext, evidenceIds: ReadonlyArray<string>): Promise<Map<string, FindingRun>> => {
  if (evidenceIds.length === 0) {
    return new Map();
  }
  const runs = views.assetEvidenceVerdicts;
  const observation = views.assetEvidenceSources;
  const evidence = views.assetEvidence;
  const assets = views.openaevAssets;
  // One probe of `asset_evidence_verdicts_evidence_observed_idx` per finding.
  const run = db
    .select({
      link: observation.link,
      connectorId: runs.connectorId,
      sourceFindingId: runs.sourceFindingId,
    })
    .from(runs)
    .leftJoin(observation, and(
      sql`${observation.assetEvidenceId} = ${runs.assetEvidenceId}`,
      sql`${observation.connectorId} is not distinct from ${runs.connectorId}`,
      sql`${observation.sourceFindingId} is not distinct from ${runs.sourceFindingId}`,
      sql`${observation.campaignId} is not distinct from ${runs.campaignId}`,
    ))
    .where(sql`${runs.assetEvidenceId} = ${evidence.id}`)
    .orderBy(desc(runs.observedAt), desc(runs.recordedAt), desc(runs.id))
    .limit(1)
    .as('latest_finding_run');
  const openaevAssetId = openaevAssetIdOf(run.sourceFindingId);
  const rows = await db
    .select({
      evidenceId: evidence.id,
      link: run.link,
      openaevAssetId,
      openaevTenantId: assets.openaevTenantId,
      openaevAssetIsEndpoint: assets.isEndpoint,
    })
    .from(evidence)
    .innerJoinLateral(run, LATERAL_ON)
    .leftJoin(assets, and(sql`${assets.connectorId} = ${run.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
    .where(inUuids(evidence.id, [...evidenceIds]));
  return new Map(rows.map(({ evidenceId, openaevAssetIsEndpoint, ...row }) => [evidenceId, { ...row, openaevAssetIsEndpoint: openaevAssetIsEndpoint ?? false }] as const));
};

/**
 * Each asset's result for the check `checkName`, read from the counting observations it made
 * (`assetFindingVerdictsOf`), with the run that last reported the deciding finding. An asset with
 * no counting observation, or whose deciding finding no run reported, has no row.
 */
export const findAssetCheckVerdicts = async (
  context: ReadContext,
  checkName: OpenaevCheckName,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  freshSince: Date | null = null,
): Promise<Array<AssetFindingVerdict & FindingRun>> => {
  const verdicts = assetFindingVerdictsOf(
    await findCountingObservations(context, undefined, eq(context.views.assetEvidenceSources.subSource, checkName), assetFilter),
    freshSince,
  );
  const runs = await findLatestRunsOf(context, verdicts.map((verdict) => verdict.finding.evidenceId));
  return verdicts.flatMap((verdict) => {
    const run = runs.get(verdict.finding.evidenceId);
    return run === undefined ? [] : [{ ...verdict, ...run }];
  });
};
