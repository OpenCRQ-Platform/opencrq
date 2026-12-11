import type { SQL } from 'drizzle-orm';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, max, notExists, or, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { DependencyRuleNamePatternKind } from '../asset-dependencies/rule-matching';
import type { MeasurementRuleTechnique, MeasurementRuleType } from './constants';
import type { RunVerdict } from './control-point-runs';
import type { OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '../supporting-assets/constants';
import { foldedLike, orderByFolded } from '../../db/fold-text';
import { diffRows } from '../../db/row-diff';
import { inUuids } from '../../db/uuid-array';
import { updatedAtOnDataChange, valuesChange } from '../../db/write-guards';
import { defineRepository } from '../../registry';
import { namePatternRegex } from '../asset-dependencies/rule-matching';
import { findCheckRunVerdicts } from './check-runs';
import { controlPointAttachments, controlPointSuppressions, measurementRuleTechniques, measurementRules, openaevControlPoints } from './schema';

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
const dbNow = () => sql`now()` as unknown as Date;

/** One OpenAEV scenario as a sync read it. */
export interface ControlPointInput {
  openaevScenarioId: string,
  name: string,
  tags: Array<string>,
  injectorTypes: Array<string>,
  recurrence: string | null,
  recurrenceStart: Date | null,
  recurrenceEnd: Date | null,
  /** The latest finished simulation of the scenario this sync read, if any. */
  lastSimulationId: string | null,
  lastRunAt: Date | null,
}

export interface MeasurementRuleConditions {
  namePattern: string | null,
  namePatternKind: DependencyRuleNamePatternKind | null,
  tag: string | null,
  injectorType: string | null,
}

export interface MeasurementRuleRow extends MeasurementRuleConditions {
  id: string,
  name: string,
  type: MeasurementRuleType,
  capabilityId: string,
  capabilityExternalId: string,
  enabled: boolean,
  isDefault: boolean,
  /** Set on a `misconfiguration` rule only, both or neither. */
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationDefectKind | null,
}

/**
 * What an OpenAEV scenario has to hold for a rule to match it: every condition the rule sets. The
 * pattern and the tag read case aside, as the dependency rules do.
 */
const ruleMatchConditions = (points: RepositoryContext['views']['openaevControlPoints'], conditions: MeasurementRuleConditions): Array<SQL> => {
  const where: Array<SQL> = [];
  const regex = namePatternRegex(conditions.namePattern, conditions.namePatternKind);
  if (regex !== null) {
    where.push(sql`${points.name} ~* ${regex}`);
  }
  if (conditions.tag !== null) {
    where.push(sql`lower(${conditions.tag}) = any(array(select lower(tag) from unnest(${points.tags}) as tag))`);
  }
  if (conditions.injectorType !== null) {
    where.push(sql`${conditions.injectorType} = any(${points.injectorTypes})`);
  }
  return where;
};

export { verdictCountsFor } from './check-runs';

const CONTROL_POINT_CONFLICT_TARGET = [openaevControlPoints.tenantId, openaevControlPoints.connectorId, openaevControlPoints.openaevScenarioId];

export const controlPointsRepository = defineRepository({
  findCapabilityExternalId: async ({ db, views }, capabilityId: string): Promise<string | null> => {
    const [row] = await db.select({ externalId: views.controlCapabilities.externalId }).from(views.controlCapabilities)
      .where(eq(views.controlCapabilities.id, capabilityId)).limit(1);
    return row?.externalId ?? null;
  },

  /** The insert path carries the caller's tenant; this read proves the connector is the caller's own. */
  isConnectorVisible: async ({ db, views }, connectorId: string): Promise<boolean> =>
    (await db.select({ id: views.integrationSettings.id }).from(views.integrationSettings)
      .where(eq(views.integrationSettings.id, connectorId)).limit(1)).length > 0,

  isControlPointVisible: async ({ db, views }, controlPointId: string): Promise<boolean> =>
    (await db.select({ id: views.openaevControlPoints.id }).from(views.openaevControlPoints)
      .where(eq(views.openaevControlPoints.id, controlPointId)).limit(1)).length > 0,

  /**
   * Writes what a sync read of each scenario and clears its `goneAt`. A run is kept only when it
   * ended after the stored one, so a reading of an older simulation never rolls it back. A scenario
   * read the same as before writes nothing.
   */
  upsertControlPoints: async (
    { db }, tenantId: string, connectorId: string, openaevTenantId: string, rows: ReadonlyArray<ControlPointInput & { id: string }>,
  ): Promise<void> => {
    if (rows.length === 0) {
      return;
    }
    const newerRun = sql`excluded.last_run_at is not null and (${openaevControlPoints.lastRunAt} is null or excluded.last_run_at > ${openaevControlPoints.lastRunAt})`;
    const set = {
      openaevTenantId: sql`excluded.openaev_tenant_id`,
      name: sql`excluded.name`,
      tags: sql`excluded.tags`,
      injectorTypes: sql`excluded.injector_types`,
      recurrence: sql`excluded.recurrence`,
      recurrenceStart: sql`excluded.recurrence_start`,
      recurrenceEnd: sql`excluded.recurrence_end`,
      lastSimulationId: sql`case when ${newerRun} then excluded.last_simulation_id else ${openaevControlPoints.lastSimulationId} end`,
      lastRunAt: sql`case when ${newerRun} then excluded.last_run_at else ${openaevControlPoints.lastRunAt} end`,
      goneAt: sql`null`,
    };
    await db.insert(openaevControlPoints)
      .values(rows.map((row) => ({ ...row, tenantId, connectorId, openaevTenantId })))
      .onConflictDoUpdate({
        target: CONTROL_POINT_CONFLICT_TARGET,
        set: { ...set, updatedAt: updatedAtOnDataChange(openaevControlPoints, set) },
        setWhere: valuesChange(openaevControlPoints, set),
      });
  },

  /** The OpenAEV scenarios of one OpenAEV tenant the connector still holds as present. */
  findLiveControlPointScenarioIds: async ({ db, views }, connectorId: string, openaevTenantId: string): Promise<Array<string>> =>
    (await db.select({ openaevScenarioId: views.openaevControlPoints.openaevScenarioId }).from(views.openaevControlPoints)
      .where(and(
        eq(views.openaevControlPoints.connectorId, connectorId),
        eq(views.openaevControlPoints.openaevTenantId, openaevTenantId),
        isNull(views.openaevControlPoints.goneAt),
      )))
      .map((row) => row.openaevScenarioId),

  markControlPointsGone: async ({ db }, connectorId: string, openaevScenarioIds: ReadonlyArray<string>): Promise<void> => {
    if (openaevScenarioIds.length === 0) {
      return;
    }
    await db.update(openaevControlPoints)
      .set({ goneAt: dbNow(), updatedAt: dbNow() })
      .where(and(
        eq(openaevControlPoints.connectorId, connectorId),
        inArray(openaevControlPoints.openaevScenarioId, [...openaevScenarioIds]),
        isNull(openaevControlPoints.goneAt),
      ));
  },

  /** The control points attached to the capabilities, by name, each with the capability and how it came to be. */
  findControlPointsOfCapabilities: async ({ db, views }, capabilityIds: ReadonlyArray<string>) => {
    if (capabilityIds.length === 0) {
      return [];
    }
    const points = views.openaevControlPoints;
    const attachments = views.controlPointAttachments;
    return db
      .select({
        id: points.id,
        connectorId: points.connectorId,
        openaevTenantId: points.openaevTenantId,
        openaevScenarioId: points.openaevScenarioId,
        name: points.name,
        tags: points.tags,
        injectorTypes: points.injectorTypes,
        recurrence: points.recurrence,
        recurrenceStart: points.recurrenceStart,
        recurrenceEnd: points.recurrenceEnd,
        lastSimulationId: points.lastSimulationId,
        lastRunAt: points.lastRunAt,
        goneAt: points.goneAt,
        capabilityId: attachments.capabilityId,
        capabilityExternalId: views.controlCapabilities.externalId,
        capabilityName: views.controlCapabilities.name,
        origin: attachments.origin,
        ruleId: attachments.ruleId,
        ruleName: views.measurementRules.name,
      })
      .from(attachments)
      .innerJoin(points, eq(points.id, attachments.controlPointId))
      .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, attachments.capabilityId))
      .leftJoin(views.measurementRules, eq(views.measurementRules.id, attachments.ruleId))
      .where(inUuids(attachments.capabilityId, [...capabilityIds]))
      .orderBy(...orderByFolded(points.nameFolded, points.name, false), asc(points.id), asc(views.controlCapabilities.externalId));
  },

  /** The control and its layers, the control first; a layer's id gives the layer alone. */
  findControlAndLayers: async ({ db, views }, capabilityId: string) => db
    .select({ id: views.controlCapabilities.id, externalId: views.controlCapabilities.externalId })
    .from(views.controlCapabilities)
    .where(or(eq(views.controlCapabilities.id, capabilityId), eq(views.controlCapabilities.parentId, capabilityId)))
    .orderBy(sql`${views.controlCapabilities.parentId} is not null`, asc(views.controlCapabilities.externalId)),

  findVerdictsOfSimulations: async (context, runs: ReadonlyArray<{ connectorId: string, simulationId: string }>): Promise<Array<RunVerdict & { connectorId: string }>> => {
    if (runs.length === 0) {
      return [];
    }
    const rows = await findCheckRunVerdicts(context, 'tls-pqc', (verdicts) => or(...runs.map((run) => and(
      sql`${verdicts.connectorId} = ${run.connectorId}`,
      eq(verdicts.sourceSimulationId, run.simulationId),
    ))));
    return rows.flatMap(({ connectorId, simulationId, supportingAssetId, verdict, checkedAt }) => (simulationId === null || connectorId === null
      ? []
      : [{ connectorId, simulationId, supportingAssetId, verdict, checkedAt }]));
  },

  /**
   * Every verdict the latest `limit` simulations of one control point gave, by when their last check
   * finished, with the asset and what OpenAEV knows of it; none for a control point out of the
   * caller's reach.
   */
  findVerdictsOfControlPoint: async (context, controlPointId: string, limit: number) => {
    const { db, views } = context;
    const verdicts = views.assetEvidenceVerdicts;
    const points = views.openaevControlPoints;
    const ofThePoint = and(eq(points.id, controlPointId), isNotNull(verdicts.sourceSimulationId), isNotNull(verdicts.sourceInjectId));
    const latest = (await db
      .select({ simulationId: verdicts.sourceSimulationId })
      .from(verdicts)
      .innerJoin(points, and(sql`${points.connectorId} = ${verdicts.connectorId}`, eq(points.openaevScenarioId, verdicts.openaevScenarioId)))
      .where(ofThePoint)
      .groupBy(verdicts.sourceSimulationId)
      .orderBy(desc(max(verdicts.observedAt)), asc(verdicts.sourceSimulationId))
      .limit(limit))
      .flatMap((row) => (row.simulationId === null ? [] : [row.simulationId]));
    if (latest.length === 0) {
      return [];
    }
    const [point] = await db.select({ connectorId: points.connectorId, openaevScenarioId: points.openaevScenarioId }).from(points).where(eq(points.id, controlPointId)).limit(1);
    if (point === undefined) {
      return [];
    }
    const rows = await findCheckRunVerdicts(context, 'tls-pqc', (runs) => and(
      sql`${runs.connectorId} = ${point.connectorId}`,
      eq(runs.openaevScenarioId, point.openaevScenarioId),
      inArray(runs.sourceSimulationId, latest),
    ));
    const names = new Map((await db
      .select({ id: views.supportingAssets.id, name: views.supportingAssets.name, derivedName: views.supportingAssets.derivedName })
      .from(views.supportingAssets)
      .where(inUuids(views.supportingAssets.id, [...new Set(rows.map((row) => row.supportingAssetId))])))
      .map((row) => [row.id, row]));
    return rows
      .flatMap((row) => {
        const asset = names.get(row.supportingAssetId);
        return row.simulationId === null || asset === undefined ? [] : [{
          simulationId: row.simulationId,
          supportingAssetId: row.supportingAssetId,
          name: asset.name,
          derivedName: asset.derivedName,
          verdict: row.verdict,
          checkedAt: row.checkedAt,
          misconfigurationKinds: row.misconfigurationKinds,
          injectId: row.injectId,
          openaevAssetId: row.openaevAssetId,
          openaevTenantId: row.openaevTenantId,
          openaevAssetIsEndpoint: row.openaevAssetIsEndpoint,
          injectGone: false,
        }];
      })
      .sort((one, other) => other.checkedAt.getTime() - one.checkedAt.getTime() || one.supportingAssetId.localeCompare(other.supportingAssetId));
  },

  /**
   * The latest one-off tests of the checks, atomic testings with no OpenAEV scenario, whose last
   * check finished at or after `since` when given, at most `limit`, each with every verdict it gave
   * and what OpenAEV knows of the asset.
   */
  findOneOffTests: async (context, checkNames: ReadonlyArray<OpenaevCheckName>, since: Date | null, limit: number) => {
    const { db, views } = context;
    if (checkNames.length === 0) {
      return [];
    }
    const verdicts = views.assetEvidenceVerdicts;
    const evidence = views.assetEvidence;
    const oneOff = and(isNull(verdicts.openaevScenarioId), isNotNull(verdicts.sourceInjectId), inArray(evidence.misconfigurationCheck, [...checkNames]));
    const latest = await db
      .select({ connectorId: verdicts.connectorId, injectId: verdicts.sourceInjectId })
      .from(verdicts)
      .innerJoin(evidence, eq(evidence.id, verdicts.assetEvidenceId))
      .where(oneOff)
      .groupBy(verdicts.connectorId, verdicts.sourceInjectId)
      .having(since === null ? undefined : gte(max(verdicts.observedAt), since))
      .orderBy(desc(max(verdicts.observedAt)), asc(verdicts.sourceInjectId))
      .limit(limit);
    const tests = latest.flatMap((test) => (test.connectorId === null || test.injectId === null ? [] : [{ connectorId: test.connectorId, injectId: test.injectId }]));
    if (tests.length === 0) {
      return [];
    }
    const rows = (await Promise.all(checkNames.map((checkName) => findCheckRunVerdicts(context, checkName, (runs) => and(
      isNull(runs.openaevScenarioId),
      or(...tests.map((test) => and(sql`${runs.connectorId} = ${test.connectorId}`, eq(runs.sourceInjectId, test.injectId)))),
    ))))).flat();
    return rows
      .flatMap(({ connectorId, ...row }) => (connectorId === null ? [] : [{ ...row, connectorId, injectGone: false }]))
      .sort((one, other) => other.checkedAt.getTime() - one.checkedAt.getTime() || one.injectId.localeCompare(other.injectId));
  },

  /**
   * The OpenAEV scenarios still in OpenAEV a person may attach to the capability: those not already
   * measuring it, whose name holds `search`, by name, at most `limit`.
   */
  findAttachableControlPoints: async ({ db, views }, capabilityId: string, search: string, limit: number) => {
    const points = views.openaevControlPoints;
    const attached = db.select({ one: sql`1` }).from(views.controlPointAttachments).where(and(
      eq(views.controlPointAttachments.controlPointId, points.id),
      eq(views.controlPointAttachments.capabilityId, capabilityId),
    ));
    return db
      .select({ id: points.id, name: points.name, injectorTypes: points.injectorTypes, lastRunAt: points.lastRunAt })
      .from(points)
      .where(and(
        isNull(points.goneAt),
        notExists(attached),
        search.trim() === '' ? undefined : foldedLike(points.nameFolded, search, 'contains'),
      ))
      .orderBy(...orderByFolded(points.nameFolded, points.name, false), asc(points.id))
      .limit(limit);
  },

  /** A person's attachment; it takes over the pair from a rule and lifts a detachment. */
  upsertManualAttachment: async ({ db }, tenantId: string, controlPointId: string, capabilityId: string): Promise<void> => {
    await db.delete(controlPointSuppressions).where(and(
      eq(controlPointSuppressions.controlPointId, controlPointId),
      eq(controlPointSuppressions.capabilityId, capabilityId),
    ));
    await db.insert(controlPointAttachments)
      .values({ tenantId, controlPointId, capabilityId, origin: 'manual', ruleId: null })
      .onConflictDoUpdate({
        target: [controlPointAttachments.controlPointId, controlPointAttachments.capabilityId],
        set: { origin: 'manual', ruleId: null },
        setWhere: eq(controlPointAttachments.origin, 'rule'),
      });
  },

  /**
   * A person's detachment, kept so that no rule attaches the pair again. A pair that was not attached
   * is left alone, so that a stray call never blocks a rule's later match.
   */
  detachControlPoint: async ({ db }, tenantId: string, controlPointId: string, capabilityId: string): Promise<void> => {
    const removed = await db.delete(controlPointAttachments).where(and(
      eq(controlPointAttachments.controlPointId, controlPointId),
      eq(controlPointAttachments.capabilityId, capabilityId),
    )).returning();
    if (removed.length === 0) {
      return;
    }
    await db.insert(controlPointSuppressions).values({ tenantId, controlPointId, capabilityId }).onConflictDoNothing();
  },

  listMeasurementRules: async ({ db, views }): Promise<Array<MeasurementRuleRow>> => db
    .select({
      id: views.measurementRules.id,
      name: views.measurementRules.name,
      type: views.measurementRules.type,
      capabilityId: views.measurementRules.capabilityId,
      capabilityExternalId: views.controlCapabilities.externalId,
      enabled: views.measurementRules.enabled,
      isDefault: views.measurementRules.isDefault,
      namePattern: views.measurementRules.namePattern,
      namePatternKind: views.measurementRules.namePatternKind,
      tag: views.measurementRules.tag,
      injectorType: views.measurementRules.injectorType,
      misconfigurationCheck: views.measurementRules.misconfigurationCheck,
      misconfigurationKind: views.measurementRules.misconfigurationKind,
    })
    .from(views.measurementRules)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.measurementRules.capabilityId))
    .orderBy(asc(views.measurementRules.name), asc(views.measurementRules.id)),

  findMeasurementRule: async ({ db, views }, id: string) => {
    const [row] = await db.select({
      id: views.measurementRules.id,
      type: views.measurementRules.type,
      isDefault: views.measurementRules.isDefault,
      capabilityId: views.measurementRules.capabilityId,
    })
      .from(views.measurementRules).where(eq(views.measurementRules.id, id)).limit(1);
    return row ?? null;
  },

  insertMeasurementRule: async ({ db }, value: typeof measurementRules.$inferInsert): Promise<void> => {
    await db.insert(measurementRules).values(value);
  },

  /** False when the rule is gone or out of the caller's reach. */
  updateMeasurementRule: async (
    { db }, id: string, value: Omit<Partial<typeof measurementRules.$inferInsert>, 'id' | 'tenantId' | 'isDefault' | 'createdAt' | 'updatedAt'>,
  ): Promise<boolean> =>
    (await db.update(measurementRules).set({ ...value, updatedAt: dbNow() }).where(eq(measurementRules.id, id)).returning()).length > 0,

  deleteMeasurementRules: async ({ db }, ids: ReadonlyArray<string>): Promise<void> => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(measurementRules).where(and(inUuids(measurementRules.id, ids), eq(measurementRules.isDefault, false)));
  },

  /** The OpenAEV scenarios a rule's conditions match, gone ones included, by name. */
  findMeasurementRuleMatches: async ({ db, views }, conditions: MeasurementRuleConditions) => {
    const points = views.openaevControlPoints;
    return db
      .select({
        id: points.id,
        name: points.name,
        openaevTenantId: points.openaevTenantId,
        openaevScenarioId: points.openaevScenarioId,
        goneAt: points.goneAt,
      })
      .from(points)
      .where(and(...ruleMatchConditions(points, conditions)))
      .orderBy(...orderByFolded(points.nameFolded, points.name, false), asc(points.id));
  },

  /** Per rule, the OpenAEV scenarios its conditions match, gone ones included, in one pass over the scenarios. */
  countMeasurementRuleMatches: async ({ db, views }, rules: ReadonlyArray<MeasurementRuleConditions & { id: string }>): Promise<Map<string, number>> => {
    if (rules.length === 0) {
      return new Map();
    }
    const points = views.openaevControlPoints;
    const columns = Object.fromEntries(rules.map((rule, index) => [
      `rule${index}`,
      sql<number>`count(*) filter (where ${and(...ruleMatchConditions(points, rule))})`.mapWith(Number),
    ]));
    const [row] = await db.select(columns).from(points);
    return new Map(rules.map((rule, index) => [rule.id, row?.[`rule${index}`] ?? 0]));
  },

  /** The techniques every rule of the tenant names, by rule. */
  findRuleTechniques: async ({ db, views }) => db
    .select({
      ruleId: views.measurementRuleTechniques.ruleId,
      techniqueExternalId: views.measurementRuleTechniques.techniqueExternalId,
      function: views.measurementRuleTechniques.function,
    })
    .from(views.measurementRuleTechniques)
    .orderBy(asc(views.measurementRuleTechniques.ruleId), asc(views.measurementRuleTechniques.techniqueExternalId), asc(views.measurementRuleTechniques.function)),

  /** The catalogue edges of a control or layer, one per technique and function, by technique. */
  findCapabilityEdges: async ({ db, views }, capabilityId: string) => db
    .select({
      mitreTechniqueId: views.controlCapabilityEdges.mitreTechniqueId,
      techniqueExternalId: views.controlCapabilityEdges.techniqueExternalId,
      name: views.mitreTechniques.name,
      function: views.controlCapabilityEdges.function,
    })
    .from(views.controlCapabilityEdges)
    .innerJoin(views.mitreTechniques, eq(views.mitreTechniques.id, views.controlCapabilityEdges.mitreTechniqueId))
    .where(eq(views.controlCapabilityEdges.capabilityId, capabilityId))
    .orderBy(asc(views.controlCapabilityEdges.techniqueExternalId), asc(views.controlCapabilityEdges.function)),

  /** Makes the rule name exactly these techniques, leaving the pairs it keeps untouched. */
  setRuleTechniques: async ({ db, views }, tenantId: string, ruleId: string, techniques: ReadonlyArray<MeasurementRuleTechnique>): Promise<void> => {
    const held = await db
      .select({ techniqueExternalId: views.measurementRuleTechniques.techniqueExternalId, function: views.measurementRuleTechniques.function })
      .from(views.measurementRuleTechniques)
      .where(eq(views.measurementRuleTechniques.ruleId, ruleId));
    const keyOf = (technique: MeasurementRuleTechnique) => `${technique.techniqueExternalId}:${technique.function}`;
    const { stale, missing } = diffRows(held, techniques, keyOf, keyOf);
    if (stale.length > 0) {
      await db.delete(measurementRuleTechniques).where(and(
        eq(measurementRuleTechniques.ruleId, ruleId),
        or(...stale.map((technique) => and(
          eq(measurementRuleTechniques.techniqueExternalId, technique.techniqueExternalId),
          eq(measurementRuleTechniques.function, technique.function),
        ))),
      ));
    }
    if (missing.length > 0) {
      await db.insert(measurementRuleTechniques).values(missing.map((technique) => ({
        tenantId,
        ruleId,
        techniqueExternalId: technique.techniqueExternalId,
        function: technique.function,
      })));
    }
  },

  /**
   * The techniques the asset's applicable misconfigurations open through the enabled rules counting
   * their kind, one row per finding, technique and function however many rules name the pair.
   */
  findAssetMisconfigurationTechniques: async ({ db, views }, supportingAssetId: string) => {
    const evidence = views.assetEvidence;
    const rules = views.measurementRules;
    const named = views.measurementRuleTechniques;
    const techniques = views.mitreTechniques;
    return db
      .selectDistinct({
        evidenceId: evidence.id,
        check: sql<MisconfigurationCheck>`${evidence.misconfigurationCheck}`,
        kind: sql<MisconfigurationKind>`${evidence.misconfigurationKind}`,
        port: evidence.misconfigurationPort,
        sources: sql<Array<string>>`(
          select coalesce(array_agg(distinct ${views.integrationSettings.source}) filter (where ${views.integrationSettings.source} is not null), array[]::text[])
          from ${views.assetEvidenceSources}
          left join ${views.integrationSettings} on ${views.integrationSettings.id} = ${views.assetEvidenceSources.connectorId}
          where ${views.assetEvidenceSources.assetEvidenceId} = ${evidence.id}
        )`,
        mitreTechniqueId: techniques.id,
        techniqueExternalId: named.techniqueExternalId,
        name: techniques.name,
        function: named.function,
      })
      .from(evidence)
      .innerJoin(rules, and(
        eq(rules.type, 'misconfiguration'),
        eq(rules.enabled, true),
        eq(rules.misconfigurationCheck, evidence.misconfigurationCheck),
        eq(rules.misconfigurationKind, evidence.misconfigurationKind),
      ))
      .innerJoin(named, eq(named.ruleId, rules.id))
      .innerJoin(techniques, eq(techniques.externalId, named.techniqueExternalId))
      .where(and(
        eq(evidence.supportingAssetId, supportingAssetId),
        isNotNull(evidence.misconfigurationKind),
        eq(evidence.currentState, 'applicable'),
      ))
      .orderBy(asc(named.techniqueExternalId), asc(named.function), asc(evidence.misconfigurationKind), asc(evidence.misconfigurationPort), asc(evidence.id));
  },

  /** The techniques the enabled rules counting one kind name, once per technique and function. */
  findKindTechniques: async ({ db, views }, check: MisconfigurationCheck, kind: MisconfigurationDefectKind) => {
    const rules = views.measurementRules;
    const named = views.measurementRuleTechniques;
    const techniques = views.mitreTechniques;
    return db
      .selectDistinct({
        mitreTechniqueId: techniques.id,
        techniqueExternalId: named.techniqueExternalId,
        name: techniques.name,
        function: named.function,
      })
      .from(rules)
      .innerJoin(named, eq(named.ruleId, rules.id))
      .innerJoin(techniques, eq(techniques.externalId, named.techniqueExternalId))
      .where(and(
        eq(rules.type, 'misconfiguration'),
        eq(rules.enabled, true),
        eq(rules.misconfigurationCheck, check),
        eq(rules.misconfigurationKind, kind),
      ))
      .orderBy(asc(named.techniqueExternalId), asc(named.function));
  },

  /** Per source and kind, the misconfiguration findings still applicable. */
  countApplicableMisconfigurations: async ({ db, views }) => {
    const evidence = views.assetEvidence;
    const rows = await db
      .select({ check: evidence.misconfigurationCheck, kind: evidence.misconfigurationKind, findings: count() })
      .from(evidence)
      .where(and(isNotNull(evidence.misconfigurationKind), eq(evidence.currentState, 'applicable')))
      .groupBy(evidence.misconfigurationCheck, evidence.misconfigurationKind);
    return rows.flatMap(({ check, kind, findings }) => (check === null || kind === null ? [] : [{ check, kind, findings }]));
  },

  /** The applicable findings of one kind, by asset name, at most `limit`. */
  findApplicableMisconfigurations: async ({ db, views }, check: MisconfigurationCheck, kind: MisconfigurationKind, limit: number) => {
    const evidence = views.assetEvidence;
    const assets = views.supportingAssets;
    return db
      .select({
        id: evidence.id,
        supportingAssetId: evidence.supportingAssetId,
        assetName: assets.name,
        assetDerivedName: assets.derivedName,
        port: evidence.misconfigurationPort,
      })
      .from(evidence)
      .innerJoin(assets, eq(assets.id, evidence.supportingAssetId))
      .where(and(eq(evidence.misconfigurationCheck, check), eq(evidence.misconfigurationKind, kind), eq(evidence.currentState, 'applicable')))
      .orderBy(asc(sql`coalesce(${assets.name}, ${assets.derivedName})`), asc(evidence.misconfigurationPort), asc(evidence.id))
      .limit(limit);
  },

  /** The tags and injector types of every scenario a sync read, one row per scenario. */
  findScenarioTagsAndInjectors: async ({ db, views }) => db
    .select({ tags: views.openaevControlPoints.tags, injectorTypes: views.openaevControlPoints.injectorTypes })
    .from(views.openaevControlPoints),

  /** The catalogue's controls and layers, in its order. */
  findCapabilities: async ({ db, views }) => db
    .select({
      id: views.controlCapabilities.id,
      externalId: views.controlCapabilities.externalId,
      name: views.controlCapabilities.name,
      parentId: views.controlCapabilities.parentId,
    })
    .from(views.controlCapabilities)
    .orderBy(asc(views.controlCapabilities.position), asc(views.controlCapabilities.externalId)),

  /** Every control point a rule's conditions match, gone ones included: their verdicts still count. */
  findMeasurementRuleMatchIds: async ({ db, views }, conditions: MeasurementRuleConditions): Promise<Array<string>> =>
    (await db.select({ id: views.openaevControlPoints.id }).from(views.openaevControlPoints)
      .where(and(...ruleMatchConditions(views.openaevControlPoints, conditions))))
      .map((row) => row.id),

  findAllAttachments: async ({ db, views }) => db
    .select({
      controlPointId: views.controlPointAttachments.controlPointId,
      capabilityId: views.controlPointAttachments.capabilityId,
      origin: views.controlPointAttachments.origin,
      ruleId: views.controlPointAttachments.ruleId,
    })
    .from(views.controlPointAttachments),

  findAllSuppressions: async ({ db, views }) => db
    .select({ controlPointId: views.controlPointSuppressions.controlPointId, capabilityId: views.controlPointSuppressions.capabilityId })
    .from(views.controlPointSuppressions),

  insertRuleAttachments: async ({ db }, rows: ReadonlyArray<{ tenantId: string, controlPointId: string, capabilityId: string, ruleId: string }>): Promise<void> => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(controlPointAttachments).values(rows.map((row) => ({ ...row, origin: 'rule' as const }))).onConflictDoNothing();
  },

  /** Only a rule's attachment moves: one a person took over meanwhile stays as it is. */
  updateRuleAttachment: async ({ db }, controlPointId: string, capabilityId: string, ruleId: string): Promise<void> => {
    await db.update(controlPointAttachments).set({ ruleId }).where(and(
      eq(controlPointAttachments.controlPointId, controlPointId),
      eq(controlPointAttachments.capabilityId, capabilityId),
      isNotNull(controlPointAttachments.ruleId),
    ));
  },

  deleteRuleAttachment: async ({ db }, controlPointId: string, capabilityId: string): Promise<void> => {
    await db.delete(controlPointAttachments).where(and(
      eq(controlPointAttachments.controlPointId, controlPointId),
      eq(controlPointAttachments.capabilityId, capabilityId),
      eq(controlPointAttachments.origin, 'rule'),
    ));
  },
});
