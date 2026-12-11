import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, not, or, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { CheckVerdict, OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationKind } from '../supporting-assets/constants';
import type { MisconfigurationRuleTarget } from './misconfiguration-rules';
import { LATERAL_ON } from '../../db/lateral';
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

/** The kinds of `check` an enabled misconfiguration rule counts against one of the controls or layers named. */
const kindsCountedAgainst = async (
  { db, views }: ReadContext,
  check: OpenaevCheckName,
  capabilityExternalIds: ReadonlyArray<string>,
): Promise<Array<MisconfigurationKind>> => {
  if (capabilityExternalIds.length === 0) {
    return [];
  }
  // bounded-by: the tenant's misconfiguration rules, a handful per kind
  const rows = await db
    .selectDistinct({ kind: views.measurementRules.misconfigurationKind })
    .from(views.measurementRules)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.measurementRules.capabilityId))
    .where(and(
      eq(views.measurementRules.type, 'misconfiguration'),
      eq(views.measurementRules.enabled, true),
      eq(views.measurementRules.misconfigurationCheck, check),
      inArray(views.controlCapabilities.externalId, [...capabilityExternalIds]),
    ));
  return rows.flatMap(({ kind }) => (kind === null ? [] : [kind]));
};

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

/** The enabled misconfiguration rules, with the control or layer each counts a kind against. */
export const findMisconfigurationRuleTargets = async (
  { db, views }: ReadContext,
): Promise<Array<MisconfigurationRuleTarget & { capabilityName: string }>> => {
  const rules = views.measurementRules;
  // bounded-by: the tenant's misconfiguration rules, a handful per kind
  const rows = await db
    .select({
      check: rules.misconfigurationCheck,
      kind: rules.misconfigurationKind,
      capabilityId: rules.capabilityId,
      capabilityExternalId: views.controlCapabilities.externalId,
      capabilityName: views.controlCapabilities.name,
    })
    .from(rules)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, rules.capabilityId))
    .where(and(eq(rules.type, 'misconfiguration'), eq(rules.enabled, true)))
    .orderBy(asc(rules.name), asc(rules.id));
  return rows.flatMap(({ check, kind, ...row }) => (check === null || kind === null ? [] : [{ ...row, check, kind }]));
};

/** One check of an asset, on one port, with its latest run that counts for the control or layer read. */
export interface AssetCheckRun {
  evidenceId: string,
  supportingAssetId: string,
  kind: MisconfigurationKind,
  port: number | null,
  isExposed: boolean,
  observedAt: Date,
  injectId: string | null,
  simulationId: string | null,
  openaevScenarioId: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean | null,
  controlPointId: string | null,
  controlPointName: string | null,
}

/**
 * Of each check whose kind a rule counts against the control or layer `measure` names and that no
 * run retired, its latest run that counts for it (`verdictCountsFor`); with no control named, every
 * such check of the asset and its latest run. `assetFilter` narrows the assets on the finding's asset
 * column. A check no counting run tested has no row.
 *
 * `anyScenario` reads the latest run whatever OpenAEV scenario ran it, as the engine counts a
 * misconfiguration against the control its rule names: the rule alone then links the check to it.
 */
export const findAssetCheckRuns = async (
  context: ReadContext,
  measure: { capabilityExternalId: string | null, checkName: OpenaevCheckName },
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  { anyScenario = false }: { anyScenario?: boolean } = {},
): Promise<Array<AssetCheckRun>> => {
  const { db, views } = context;
  const counted = measure.capabilityExternalId === null ? null : await kindsCountedAgainst(context, measure.checkName, [measure.capabilityExternalId]);
  if (counted !== null && counted.length === 0) {
    return [];
  }
  const runs = views.assetEvidenceVerdicts;
  const evidence = views.assetEvidence;
  const assets = views.openaevAssets;
  const points = views.openaevControlPoints;
  // One probe of `asset_evidence_verdicts_evidence_observed_idx` per check.
  const run = db
    .select({
      isExposed: runs.isExposed,
      observedAt: runs.observedAt,
      injectId: runs.sourceInjectId,
      simulationId: runs.sourceSimulationId,
      openaevScenarioId: runs.openaevScenarioId,
      connectorId: runs.connectorId,
      sourceFindingId: runs.sourceFindingId,
    })
    .from(runs)
    .where(and(
      sql`${runs.assetEvidenceId} = ${evidence.id}`,
      isNotNull(runs.sourceInjectId),
      measure.capabilityExternalId === null || anyScenario ? undefined : verdictCountsFor(context, runs, measure.capabilityExternalId),
    ))
    .orderBy(desc(runs.observedAt), desc(runs.recordedAt), desc(runs.id))
    .limit(1)
    .as('latest_check_run');
  const openaevAssetId = openaevAssetIdOf(run.sourceFindingId);
  // bounded-by: the checks of the assets `assetFilter` keeps, six per tested port, each read once
  const rows = await db
    .select({
      evidenceId: evidence.id,
      supportingAssetId: evidence.supportingAssetId,
      kind: evidence.misconfigurationKind,
      port: evidence.misconfigurationPort,
      isExposed: run.isExposed,
      observedAt: run.observedAt,
      injectId: run.injectId,
      simulationId: run.simulationId,
      openaevScenarioId: run.openaevScenarioId,
      openaevAssetId,
      openaevTenantId: assets.openaevTenantId,
      openaevAssetIsEndpoint: assets.isEndpoint,
      controlPointId: points.id,
      controlPointName: points.name,
    })
    .from(evidence)
    .innerJoinLateral(run, LATERAL_ON)
    .leftJoin(assets, and(sql`${assets.connectorId} = ${run.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
    .leftJoin(points, and(sql`${points.connectorId} = ${run.connectorId}`, sql`${points.openaevScenarioId} = ${run.openaevScenarioId}`))
    .where(and(
      eq(evidence.misconfigurationCheck, measure.checkName),
      counted === null ? undefined : inArray(evidence.misconfigurationKind, counted),
      not(isRetired(context, evidence.id)),
      assetFilter(evidence.supportingAssetId),
    ));
  return rows.flatMap(({ kind, ...row }) => (kind === null ? [] : [{ ...row, kind }]));
};

/**
 * The checks of one asset its result is read from: those whose latest counting run is at or after
 * `freshSince`, so a port no run reaches any more never decides the asset, else all of them when none
 * is, which their reader then reads as expired.
 */
export const decidingChecks = <Check extends { observedAt: Date }>(checks: ReadonlyArray<Check>, freshSince: Date | null): Array<Check> => {
  const fresh = freshSince === null ? [...checks] : checks.filter((check) => check.observedAt.getTime() >= freshSince.getTime());
  return fresh.length > 0 ? fresh : [...checks];
};

/** An asset's current result for a control or layer, derived from the latest counting run of each of its checks. */
export interface AssetCheckVerdict {
  supportingAssetId: string,
  verdict: Exclude<CheckVerdict, 'skipped'>,
  /** Its latest test among the checks the result is read from. */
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
 * Each asset's result for the control or layer `measure` names, read from its checks
 * (`findAssetCheckRuns`, `decidingChecks`): failed when one of them failed, the worst winning,
 * passed when all passed. An asset no counting run tested has no row.
 */
export const findAssetCheckVerdicts = async (
  context: ReadContext,
  measure: { capabilityExternalId: string | null, checkName: OpenaevCheckName },
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  freshSince: Date | null = null,
): Promise<Array<AssetCheckVerdict>> => {
  const latest = await findAssetCheckRuns(context, measure, assetFilter);
  return [...Map.groupBy(latest, (row) => row.supportingAssetId)].flatMap(([supportingAssetId, all]) => {
    const checks = decidingChecks(all, freshSince);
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
 * log, each read against the controls the check measures (`MEASURED_CONTROLS`). The filter bounds the
 * read: it names the runs by their simulation, scenario or inject.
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
  const counted = new Set<string>(await kindsCountedAgainst(context, checkName, measured));
  // bounded-by: the runs `runFilter` names, one row per check each run wrote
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
      checkedAt: runs.observedAt,
    })
    .from(runs)
    .innerJoin(evidence, eq(evidence.id, runs.assetEvidenceId))
    .leftJoin(assets, and(sql`${assets.connectorId} = ${runs.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
    .where(and(eq(evidence.misconfigurationCheck, checkName), isNotNull(runs.sourceInjectId), runFilter(runs)));
  const isCounted = (kind: MisconfigurationKind | null) => kind !== null && counted.has(kind);
  const byRun = Map.groupBy(rows, (row) => JSON.stringify([row.connectorId, row.injectId, row.supportingAssetId, row.openaevAssetId]));
  return [...byRun.values()].flatMap((checks): Array<CheckRunVerdict> => {
    const [first] = checks;
    if (first === undefined || first.injectId === null) {
      return [];
    }
    const verdict: CheckVerdict = checks.some((check) => isCounted(check.kind) && check.isExposed)
      ? 'failed'
      : checks.some((check) => isCounted(check.kind)) ? 'passed' : 'skipped';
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
