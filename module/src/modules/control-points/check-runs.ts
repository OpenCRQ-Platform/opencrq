import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { CheckVerdict, OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { MisconfigurationRuleTarget } from './misconfiguration-rules';
import { LATERAL_ON } from '../../db/lateral';
import { inUuids } from '../../db/uuid-array';
import { protectedFamilies } from '../crq-indicators/misconfigured-controls';
import { findingListState } from '../supporting-assets/latest-evidence-state';

type ReadContext = Pick<RepositoryContext, 'db' | 'views'>;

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

/**
 * The findings of one asset its result is read from: those last seen at or after `freshSince`, so a
 * port no run reaches any more never decides the asset, else all of them when none is, which their
 * reader then reads as expired.
 */
export const decidingChecks = <Check extends { observedAt: Date }>(checks: ReadonlyArray<Check>, freshSince: Date | null): Array<Check> => {
  const fresh = freshSince === null ? [...checks] : checks.filter((check) => check.observedAt.getTime() >= freshSince.getTime());
  return fresh.length > 0 ? fresh : [...checks];
};

/** A finding as a findings list shows it, in one of the two states that count: applicable or passed. */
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
 * The applicable and passed findings `where` keeps on the assets `assetFilter` keeps: the rows a
 * findings list shows that count, a resolved or set aside one never counting. A finding no source
 * dated was last seen when it was first.
 */
const findCountingFindings = async (
  { db, views }: ReadContext,
  where: SQL | undefined,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
): Promise<Array<CountedFinding>> => {
  const evidence = views.assetEvidence;
  // bounded-by: the counting findings of the assets `assetFilter` keeps, a few per tested port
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
    .where(and(where, inArray(findingListState(views), ['applicable', 'passed']), assetFilter(evidence.supportingAssetId)));
  return rows.flatMap(({ check, kind, ...row }) => (check === null || kind === null ? [] : [{ ...row, check, kind }]));
};

/**
 * The counting findings (`findCountingFindings`) of the kinds an enabled misconfiguration rule counts
 * against the control or layer `capabilityExternalId`, on the assets of the families it protects: the
 * rows its Findings tab lists that count.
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
  return findCountingFindings(context, and(
    or(...pairs.map(({ check, kind }) => and(eq(evidence.misconfigurationCheck, check), eq(evidence.misconfigurationKind, kind)))),
    inArray(evidence.supportingAssetId, db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).where(inArray(views.supportingAssets.categoryId, [...families]))),
  ), assetFilter);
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

/** The run a finding was last reported by, to open in the source. */
export interface FindingRun {
  injectId: string,
  simulationId: string | null,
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
  const evidence = views.assetEvidence;
  const assets = views.openaevAssets;
  // One probe of `asset_evidence_verdicts_evidence_observed_idx` per finding.
  const run = db
    .select({
      injectId: runs.sourceInjectId,
      simulationId: runs.sourceSimulationId,
      connectorId: runs.connectorId,
      sourceFindingId: runs.sourceFindingId,
    })
    .from(runs)
    .where(and(sql`${runs.assetEvidenceId} = ${evidence.id}`, sql`${runs.sourceInjectId} is not null`))
    .orderBy(desc(runs.observedAt), desc(runs.recordedAt), desc(runs.id))
    .limit(1)
    .as('latest_finding_run');
  const openaevAssetId = openaevAssetIdOf(run.sourceFindingId);
  const rows = await db
    .select({
      evidenceId: evidence.id,
      injectId: run.injectId,
      simulationId: run.simulationId,
      openaevAssetId,
      openaevTenantId: assets.openaevTenantId,
      openaevAssetIsEndpoint: assets.isEndpoint,
    })
    .from(evidence)
    .innerJoinLateral(run, LATERAL_ON)
    .leftJoin(assets, and(sql`${assets.connectorId} = ${run.connectorId}`, sql`${assets.sourceAssetId} = ${openaevAssetId}`))
    .where(inUuids(evidence.id, [...evidenceIds]));
  return new Map(rows.flatMap(({ evidenceId, injectId, openaevAssetIsEndpoint, ...row }) => (injectId === null
    ? []
    : [[evidenceId, { ...row, injectId, openaevAssetIsEndpoint: openaevAssetIsEndpoint ?? false }] as const])));
};

/**
 * Each asset's result for every kind of `checkName`, read from its counting findings
 * (`assetFindingVerdictsOf`), with the run that last reported the deciding one. An asset with no
 * counting finding, or whose deciding finding no run reported, has no row.
 */
export const findAssetCheckVerdicts = async (
  context: ReadContext,
  checkName: OpenaevCheckName,
  assetFilter: (supportingAssetId: PgColumn) => SQL | undefined,
  freshSince: Date | null = null,
): Promise<Array<AssetFindingVerdict & FindingRun>> => {
  const verdicts = assetFindingVerdictsOf(
    await findCountingFindings(context, eq(context.views.assetEvidence.misconfigurationCheck, checkName), assetFilter),
    freshSince,
  );
  const runs = await findLatestRunsOf(context, verdicts.map((verdict) => verdict.finding.evidenceId));
  return verdicts.flatMap((verdict) => {
    const run = runs.get(verdict.finding.evidenceId);
    return run === undefined ? [] : [{ ...verdict, ...run }];
  });
};
