import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { and, desc, eq, exists, inArray, isNotNull, isNull, not, or, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { CheckVerdict, OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationKind } from '../supporting-assets/constants';
import { MEASURED_CONTROLS } from '../controls/capability/measured-coverage';

type ReadContext = Pick<RepositoryContext, 'db' | 'views'>;

/**
 * Whether a run counts for the control or layer `capabilityExternalId`: one with no OpenAEV scenario
 * is a one-off test and always counts, one from a scenario counts only while that scenario is
 * attached to it.
 */
export const verdictCountsFor = (
  { db, views }: ReadContext,
  verdict: { connectorId: SQLWrapper, openaevScenarioId: SQLWrapper },
  capabilityExternalId: string,
): SQL => or(
  isNull(verdict.openaevScenarioId),
  exists(db.select({ one: sql`1` })
    .from(views.controlPointAttachments)
    .innerJoin(views.openaevControlPoints, eq(views.openaevControlPoints.id, views.controlPointAttachments.controlPointId))
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.controlPointAttachments.capabilityId))
    .where(and(
      sql`${views.openaevControlPoints.connectorId} = ${verdict.connectorId}`,
      sql`${views.openaevControlPoints.openaevScenarioId} = ${verdict.openaevScenarioId}`,
      eq(views.controlCapabilities.externalId, capabilityExternalId),
    ))),
)!;

/** Whether an enabled misconfiguration rule counts this kind of `check` against one of the controls or layers named. */
const kindCountedAgainst = (
  { db, views }: ReadContext,
  kind: SQLWrapper,
  check: OpenaevCheckName,
  capabilityExternalIds: ReadonlyArray<string>,
): SQL => exists(db.select({ one: sql`1` })
  .from(views.measurementRules)
  .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.measurementRules.capabilityId))
  .where(and(
    eq(views.measurementRules.type, 'misconfiguration'),
    eq(views.measurementRules.enabled, true),
    eq(views.measurementRules.misconfigurationCheck, check),
    sql`${views.measurementRules.misconfigurationKind} = ${kind}`,
    inArray(views.controlCapabilities.externalId, [...capabilityExternalIds]),
  )));

/**
 * Whether a finding's latest history row retires it: no source reports it any more, as a check with
 * no port its asset's first tested port superseded. Its runs are history, never its current result.
 */
const isRetired = ({ db, views }: ReadContext, findingId: SQLWrapper): SQL => {
  const history = views.assetEvidenceHistory;
  const latestOrigin = db.select({ origin: history.origin }).from(history)
    .where(sql`${history.assetEvidenceId} = ${findingId}`)
    .orderBy(desc(history.stateChangedAt), desc(history.id))
    .limit(1);
  return sql`coalesce((${latestOrigin}), '') = 'no_longer_reported'`;
};

/** The OpenAEV asset a check's source names first in its identity, `<asset>:<check>:<kind>:<port>`. */
const openaevAssetIdOf = (sourceFindingId: SQLWrapper) => sql<string>`split_part(${sourceFindingId}, ':', 1)`;

/** An asset's current result for a control or layer, derived from the latest counting run of each of its checks. */
export interface AssetCheckVerdict {
  supportingAssetId: string,
  verdict: Exclude<CheckVerdict, 'skipped'>,
  /** Its latest test. */
  checkedAt: Date,
  /** The run behind the result: the latest that failed a check when one fails, the latest run otherwise. */
  injectId: string,
  simulationId: string | null,
  openaevScenarioId: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
  /** The control point the run's scenario is, null for a one-off test or one no sync recorded as one. */
  controlPoint: { id: string, name: string } | null,
}

/**
 * Each asset's result for the control or layer `measure` names, read from its checks: of each check
 * whose kind a rule counts against it and that no run retired, the latest run that counts for it
 * (`verdictCountsFor`); failed when one of them failed, the worst winning, passed when all passed.
 * With no control named, every such check of the asset and its latest run. `assetFilter` narrows the
 * assets on the finding's asset column. An asset no counting run tested has no row.
 */
export const findAssetCheckVerdicts = async (
  context: ReadContext,
  measure: { capabilityExternalId: string | null, checkName: OpenaevCheckName },
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
): Promise<Array<AssetCheckVerdict>> => {
  const { db, views } = context;
  const runs = views.assetEvidenceVerdicts;
  const evidence = views.assetEvidence;
  const assets = views.openaevAssets;
  const points = views.openaevControlPoints;
  const openaevAssetId = openaevAssetIdOf(runs.sourceFindingId);
  // bounded-by: one row per check of the assets read, the latest of its runs
  const latest = await db
    .selectDistinctOn([runs.assetEvidenceId], {
      supportingAssetId: evidence.supportingAssetId,
      isExposed: runs.isExposed,
      observedAt: runs.observedAt,
      injectId: runs.sourceInjectId,
      simulationId: runs.sourceSimulationId,
      openaevScenarioId: runs.openaevScenarioId,
      openaevAssetId,
      openaevTenantId: assets.openaevTenantId,
      openaevAssetIsEndpoint: assets.isEndpoint,
      controlPointId: points.id,
      controlPointName: points.name,
    })
    .from(runs)
    .innerJoin(evidence, eq(evidence.id, runs.assetEvidenceId))
    .leftJoin(assets, and(sql`${assets.connectorId} = ${runs.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
    .leftJoin(points, and(sql`${points.connectorId} = ${runs.connectorId}`, eq(points.openaevScenarioId, runs.openaevScenarioId)))
    .where(and(
      eq(evidence.misconfigurationCheck, measure.checkName),
      isNotNull(runs.sourceInjectId),
      not(isRetired(context, evidence.id)),
      measure.capabilityExternalId === null ? undefined : kindCountedAgainst(context, evidence.misconfigurationKind, measure.checkName, [measure.capabilityExternalId]),
      measure.capabilityExternalId === null ? undefined : verdictCountsFor(context, runs, measure.capabilityExternalId),
      assetFilter(evidence.supportingAssetId),
    ))
    .orderBy(runs.assetEvidenceId, desc(runs.observedAt), desc(runs.recordedAt), desc(runs.id));
  return [...Map.groupBy(latest, (row) => row.supportingAssetId)].flatMap(([supportingAssetId, checks]) => {
    const failing = checks.filter((check) => check.isExposed);
    const deciding = (failing.length > 0 ? failing : checks).reduce((one, other) => (other.observedAt > one.observedAt ? other : one));
    if (deciding.injectId === null) {
      return [];
    }
    return [{
      supportingAssetId,
      verdict: failing.length > 0 ? 'failed' : 'passed',
      checkedAt: new Date(Math.max(...checks.map((check) => check.observedAt.getTime()))),
      injectId: deciding.injectId,
      simulationId: deciding.simulationId,
      openaevScenarioId: deciding.openaevScenarioId,
      openaevAssetId: deciding.openaevAssetId,
      openaevTenantId: deciding.openaevTenantId,
      openaevAssetIsEndpoint: deciding.openaevAssetIsEndpoint ?? false,
      controlPoint: deciding.controlPointId === null || deciding.controlPointName === null ? null : { id: deciding.controlPointId, name: deciding.controlPointName },
    }];
  });
};

/** What one run of a check found on one OpenAEV asset. */
export interface CheckRunVerdict {
  connectorId: string | null,
  injectId: string,
  simulationId: string | null,
  openaevScenarioId: string | null,
  supportingAssetId: string,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
  /** Failed when it failed a check the measured controls count, passed when it passed them all, skipped when it tested none of them. */
  verdict: CheckVerdict,
  checkedAt: Date,
  /** The defects it reported. */
  misconfigurationKinds: Array<MisconfigurationKind>,
}

/**
 * The runs of a check, one row per (run, OpenAEV asset), among those `runFilter` keeps on the verdict
 * log, each read against the controls the check measures (`MEASURED_CONTROLS`).
 */
export const findCheckRunVerdicts = async (
  context: ReadContext,
  checkName: OpenaevCheckName,
  runFilter: (runs: ReadContext['views']['assetEvidenceVerdicts']) => SQL | undefined,
): Promise<Array<CheckRunVerdict>> => {
  const { db, views } = context;
  const runs = views.assetEvidenceVerdicts;
  const evidence = views.assetEvidence;
  const assets = views.openaevAssets;
  const openaevAssetId = openaevAssetIdOf(runs.sourceFindingId);
  const measured = MEASURED_CONTROLS.filter((control) => control.checkName === checkName).map((control) => control.capabilityExternalId);
  const counted = measured.length === 0 ? sql`false` : kindCountedAgainst(context, evidence.misconfigurationKind, checkName, measured);
  // bounded-by: the runs `runFilter` keeps, one row per check of each run
  const rows = await db
    .select({
      connectorId: runs.connectorId,
      injectId: runs.sourceInjectId,
      simulationId: runs.sourceSimulationId,
      openaevScenarioId: runs.openaevScenarioId,
      supportingAssetId: evidence.supportingAssetId,
      openaevAssetId,
      openaevTenantId: assets.openaevTenantId,
      openaevAssetIsEndpoint: assets.isEndpoint,
      kind: evidence.misconfigurationKind,
      isExposed: runs.isExposed,
      counted,
      checkedAt: runs.observedAt,
    })
    .from(runs)
    .innerJoin(evidence, eq(evidence.id, runs.assetEvidenceId))
    .leftJoin(assets, and(sql`${assets.connectorId} = ${runs.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
    .where(and(eq(evidence.misconfigurationCheck, checkName), isNotNull(runs.sourceInjectId), runFilter(runs)));
  const byRun = Map.groupBy(rows, (row) => JSON.stringify([row.connectorId, row.injectId, row.supportingAssetId, row.openaevAssetId]));
  return [...byRun.values()].flatMap((checks): Array<CheckRunVerdict> => {
    const [first] = checks;
    if (first === undefined || first.injectId === null) {
      return [];
    }
    const verdict: CheckVerdict = checks.some((check) => check.counted && check.isExposed)
      ? 'failed'
      : checks.some((check) => check.counted) ? 'passed' : 'skipped';
    return [{
      connectorId: first.connectorId,
      injectId: first.injectId,
      simulationId: first.simulationId,
      openaevScenarioId: first.openaevScenarioId,
      supportingAssetId: first.supportingAssetId,
      openaevAssetId: first.openaevAssetId,
      openaevTenantId: first.openaevTenantId,
      openaevAssetIsEndpoint: first.openaevAssetIsEndpoint ?? false,
      verdict,
      checkedAt: new Date(Math.max(...checks.map((check) => check.checkedAt.getTime()))),
      misconfigurationKinds: [...new Set(checks.flatMap((check) => (check.isExposed && check.kind !== null ? [check.kind] : [])))].sort(),
    }];
  });
};
