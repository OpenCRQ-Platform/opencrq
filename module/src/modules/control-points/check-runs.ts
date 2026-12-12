import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, inArray, isNotNull, not, or, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { CheckVerdict, OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { MisconfigurationRuleTarget } from './misconfiguration-rules';
import { LATERAL_ON } from '../../db/lateral';
import { protectedFamilies } from '../crq-indicators/misconfigured-controls';
import { findingListState } from '../supporting-assets/latest-evidence-state';

type ReadContext = Pick<RepositoryContext, 'db' | 'views'>;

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

/** One check of an asset, on one port, with its latest run. */
export interface AssetCheckRun {
  evidenceId: string,
  supportingAssetId: string,
  kind: MisconfigurationKind,
  port: number | null,
  isExposed: boolean,
  observedAt: Date,
  injectId: string | null,
  simulationId: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean | null,
}

/**
 * Of each check whose kind a rule counts against the control or layer `measure` names and that no
 * run retired, its latest run, whatever produced it; with no control named, every such check of the
 * asset and its latest run. `assetFilter` narrows the assets on the finding's asset column. A check
 * no run tested has no row.
 */
export const findAssetCheckRuns = async (
  context: ReadContext,
  measure: { capabilityExternalId: string | null, checkName: OpenaevCheckName },
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
): Promise<Array<AssetCheckRun>> => {
  const { db, views } = context;
  const counted = measure.capabilityExternalId === null ? null : await kindsCountedAgainst(context, measure.checkName, [measure.capabilityExternalId]);
  if (counted !== null && counted.length === 0) {
    return [];
  }
  const runs = views.assetEvidenceVerdicts;
  const evidence = views.assetEvidence;
  const assets = views.openaevAssets;
  // One probe of `asset_evidence_verdicts_evidence_observed_idx` per check.
  const run = db
    .select({
      isExposed: runs.isExposed,
      observedAt: runs.observedAt,
      injectId: runs.sourceInjectId,
      simulationId: runs.sourceSimulationId,
      connectorId: runs.connectorId,
      sourceFindingId: runs.sourceFindingId,
    })
    .from(runs)
    .where(and(sql`${runs.assetEvidenceId} = ${evidence.id}`, isNotNull(runs.sourceInjectId)))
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
      openaevAssetId,
      openaevTenantId: assets.openaevTenantId,
      openaevAssetIsEndpoint: assets.isEndpoint,
    })
    .from(evidence)
    .innerJoinLateral(run, LATERAL_ON)
    .leftJoin(assets, and(sql`${assets.connectorId} = ${run.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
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

/** An asset's current result for every check of one name, derived from the latest run of each. */
export interface AssetCheckVerdict {
  supportingAssetId: string,
  verdict: Exclude<CheckVerdict, 'skipped'>,
  /** Its latest test among the checks the result is read from. */
  checkedAt: Date,
  /** The run behind the result: the latest that failed a check when one fails, the latest run otherwise. */
  injectId: string,
  simulationId: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
}

/**
 * Each asset's result for every check of `checkName`, read from its checks (`findAssetCheckRuns`,
 * `decidingChecks`): failed when one of them failed, passed when all passed. An asset no run tested
 * has no row.
 */
export const findAssetCheckVerdicts = async (
  context: ReadContext,
  checkName: OpenaevCheckName,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  freshSince: Date | null = null,
): Promise<Array<AssetCheckVerdict>> => {
  const latest = await findAssetCheckRuns(context, { capabilityExternalId: null, checkName }, assetFilter);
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
      openaevAssetId: deciding.openaevAssetId,
      openaevTenantId: deciding.openaevTenantId,
      openaevAssetIsEndpoint: deciding.openaevAssetIsEndpoint ?? false,
    }];
  });
};

/**
 * A finding a measurement rule counts against a control or layer, as the control's Findings tab lists
 * it, in one of the two states that count: applicable or passed.
 */
export interface CountedFinding {
  evidenceId: string,
  supportingAssetId: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  port: number | null,
  failed: boolean,
  /** Its Last seen, which the tenant's validity of a test result applies to. */
  observedAt: Date,
}

/** The finding that decided an asset's result for a measured control or layer. */
export interface DecidingFinding {
  evidenceId: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  port: number | null,
}

/** An asset's result for a measured control or layer, read from the findings its Findings tab lists. */
export interface AssetFindingVerdict {
  supportingAssetId: string,
  verdict: Exclude<CheckVerdict, 'skipped'>,
  /** The latest Last seen among the findings the result is read from. */
  checkedAt: Date,
  /** The latest applicable one when one fails the asset, the latest passed one otherwise. */
  finding: DecidingFinding,
}

/**
 * The applicable and passed findings of the kinds an enabled misconfiguration rule counts against the
 * control or layer `capabilityExternalId`, on the assets of the families it protects that
 * `assetFilter` keeps: the rows its Findings tab lists that count, a resolved or set aside one never
 * counting. A finding no source dated was last seen when it was first.
 */
export const findCountedFindings = async (
  { db, views }: ReadContext,
  capabilityExternalId: string,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
): Promise<Array<CountedFinding>> => {
  const families = protectedFamilies(capabilityExternalId);
  if (families.length === 0) {
    return [];
  }
  const rules = views.measurementRules;
  // bounded-by: the tenant's misconfiguration rules, a handful per kind
  const kinds = await db
    .selectDistinct({ check: rules.misconfigurationCheck, kind: rules.misconfigurationKind })
    .from(rules)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, rules.capabilityId))
    .where(and(
      eq(rules.type, 'misconfiguration'),
      eq(rules.enabled, true),
      eq(views.controlCapabilities.externalId, capabilityExternalId),
    ));
  const pairs = kinds.flatMap(({ check, kind }) => (check === null || kind === null ? [] : [{ check, kind }]));
  if (pairs.length === 0) {
    return [];
  }
  const evidence = views.assetEvidence;
  // bounded-by: the counted findings of the assets `assetFilter` keeps, a few per tested port
  const rows = await db
    .select({
      evidenceId: evidence.id,
      supportingAssetId: evidence.supportingAssetId,
      check: evidence.misconfigurationCheck,
      kind: evidence.misconfigurationKind,
      port: evidence.misconfigurationPort,
      failed: sql<boolean>`${evidence.currentState} = 'applicable'`,
      observedAt: sql<Date>`coalesce(${evidence.evaluatedAt}, ${evidence.createdAt})`.mapWith(evidence.createdAt),
    })
    .from(evidence)
    .where(and(
      or(...pairs.map(({ check, kind }) => and(eq(evidence.misconfigurationCheck, check), eq(evidence.misconfigurationKind, kind)))),
      inArray(findingListState(views), ['applicable', 'passed']),
      inArray(evidence.supportingAssetId, db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(inArray(views.supportingAssets.categoryId, [...families]))),
      assetFilter(evidence.supportingAssetId),
    ));
  return rows.flatMap(({ check, kind, ...row }) => (check === null || kind === null ? [] : [{ ...row, check, kind }]));
};

/**
 * Each asset's result from its counted findings, read from those `decidingChecks` keeps: failed when
 * one is applicable, passed otherwise.
 */
export const assetFindingVerdictsOf = (findings: ReadonlyArray<CountedFinding>, freshSince: Date | null): Array<AssetFindingVerdict> =>
  [...Map.groupBy(findings, (row) => row.supportingAssetId)].map(([supportingAssetId, all]) => {
    const deciding = decidingChecks(all, freshSince);
    const failing = deciding.filter((finding) => finding.failed);
    const decider = (failing.length > 0 ? failing : deciding)
      .reduce((one, other) => (other.observedAt > one.observedAt || (other.observedAt.getTime() === one.observedAt.getTime() && other.evidenceId < one.evidenceId) ? other : one));
    return {
      supportingAssetId,
      verdict: failing.length > 0 ? 'failed' : 'passed',
      checkedAt: new Date(Math.max(...deciding.map((finding) => finding.observedAt.getTime()))),
      finding: { evidenceId: decider.evidenceId, check: decider.check, kind: decider.kind, port: decider.port },
    };
  });

/** `findCountedFindings` read as one result per asset (`assetFindingVerdictsOf`). An asset with none has no row. */
export const findAssetFindingVerdicts = async (
  context: ReadContext,
  capabilityExternalId: string,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  freshSince: Date | null = null,
): Promise<Array<AssetFindingVerdict>> => assetFindingVerdictsOf(await findCountedFindings(context, capabilityExternalId, assetFilter), freshSince);
