import type { SQL, SQLWrapper } from 'drizzle-orm';
import { and, asc, count, desc, eq, exists, gte, inArray, isNotNull, isNull, max, notExists, or, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { DependencyRuleNamePatternKind } from '../asset-dependencies/rule-matching';
import type { MeasurementRuleType } from './constants';
import type { RunVerdict } from './control-point-runs';
import type { OpenaevCheckName } from '../openaev-connector/schema';
import type { MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '../supporting-assets/constants';
import { foldedLike, orderByFolded } from '../../db/fold-text';
import { inUuids } from '../../db/uuid-array';
import { updatedAtOnDataChange, valuesChange } from '../../db/write-guards';
import { defineRepository } from '../../registry';
import { namePatternRegex } from '../asset-dependencies/rule-matching';
import { controlPointAttachments, controlPointSuppressions, measurementRules, openaevControlPoints } from './schema';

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

/**
 * Whether a verdict counts for the control or layer `capabilityExternalId`: one with no OpenAEV
 * scenario is a one-off test and always counts, one from a scenario counts only while that scenario
 * is attached to it.
 */
export const verdictCountsFor = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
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

  findVerdictsOfSimulations: async ({ db, views }, runs: ReadonlyArray<{ connectorId: string, simulationId: string }>): Promise<Array<RunVerdict & { connectorId: string }>> => {
    if (runs.length === 0) {
      return [];
    }
    const verdicts = views.openaevCheckVerdicts;
    // bounded-by: the assets one simulation per control point reached
    const rows = await db
      .select({
        connectorId: verdicts.connectorId,
        simulationId: verdicts.simulationId,
        supportingAssetId: verdicts.supportingAssetId,
        verdict: verdicts.verdict,
        checkedAt: verdicts.checkedAt,
      })
      .from(verdicts)
      .where(or(...runs.map((run) => and(eq(verdicts.connectorId, run.connectorId), eq(verdicts.simulationId, run.simulationId)))));
    return rows.flatMap(({ simulationId, ...row }) => (simulationId === null ? [] : [{ ...row, simulationId }]));
  },

  /**
   * Every verdict the latest `limit` simulations of one control point gave, by when their last check
   * finished, with the asset and what OpenAEV knows of it; none for a control point out of the
   * caller's reach.
   */
  findVerdictsOfControlPoint: async ({ db, views }, controlPointId: string, limit: number) => {
    const verdicts = views.openaevCheckVerdicts;
    const points = views.openaevControlPoints;
    const assets = views.openaevAssets;
    const ofThePoint = and(eq(points.id, controlPointId), isNotNull(verdicts.simulationId));
    const latest = (await db
      .select({ simulationId: verdicts.simulationId })
      .from(verdicts)
      .innerJoin(points, and(eq(points.connectorId, verdicts.connectorId), eq(points.openaevScenarioId, verdicts.openaevScenarioId)))
      .where(ofThePoint)
      .groupBy(verdicts.simulationId)
      .orderBy(desc(max(verdicts.checkedAt)), asc(verdicts.simulationId))
      .limit(limit))
      .flatMap((row) => (row.simulationId === null ? [] : [row.simulationId]));
    if (latest.length === 0) {
      return [];
    }
    // bounded-by: `limit` simulations times the assets each reached
    const rows = await db
      .select({
        simulationId: verdicts.simulationId,
        supportingAssetId: verdicts.supportingAssetId,
        name: views.supportingAssets.name,
        derivedName: views.supportingAssets.derivedName,
        verdict: verdicts.verdict,
        checkedAt: verdicts.checkedAt,
        misconfigurationKinds: verdicts.misconfigurationKinds,
        injectId: verdicts.injectId,
        openaevAssetId: verdicts.openaevAssetId,
        openaevTenantId: assets.openaevTenantId,
        openaevAssetIsEndpoint: assets.isEndpoint,
        injectGoneAt: verdicts.injectGoneAt,
      })
      .from(verdicts)
      .innerJoin(points, and(eq(points.connectorId, verdicts.connectorId), eq(points.openaevScenarioId, verdicts.openaevScenarioId)))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, verdicts.supportingAssetId))
      .leftJoin(assets, and(eq(assets.connectorId, verdicts.connectorId), eq(assets.sourceAssetId, verdicts.openaevAssetId)))
      .where(and(ofThePoint, inArray(verdicts.simulationId, latest)))
      .orderBy(desc(verdicts.checkedAt), asc(verdicts.id));
    return rows.flatMap(({ simulationId, openaevAssetIsEndpoint, injectGoneAt, ...row }) => (simulationId === null ? [] : [{
      ...row,
      simulationId,
      openaevAssetIsEndpoint: openaevAssetIsEndpoint ?? false,
      injectGone: injectGoneAt !== null,
    }]));
  },

  /**
   * The latest one-off tests of the checks, atomic testings with no OpenAEV scenario, whose last
   * check finished at or after `since` when given, at most `limit`, each with every verdict it gave
   * and what OpenAEV knows of the asset.
   */
  findOneOffTests: async ({ db, views }, checkNames: ReadonlyArray<OpenaevCheckName>, since: Date | null, limit: number) => {
    if (checkNames.length === 0) {
      return [];
    }
    const verdicts = views.openaevCheckVerdicts;
    const oneOff = and(isNull(verdicts.openaevScenarioId), inArray(verdicts.checkName, [...checkNames]));
    const latest = await db
      .select({ connectorId: verdicts.connectorId, injectId: verdicts.injectId })
      .from(verdicts)
      .where(oneOff)
      .groupBy(verdicts.connectorId, verdicts.injectId)
      .having(since === null ? undefined : gte(max(verdicts.checkedAt), since))
      .orderBy(desc(max(verdicts.checkedAt)), asc(verdicts.injectId))
      .limit(limit);
    if (latest.length === 0) {
      return [];
    }
    const assets = views.openaevAssets;
    const rows = await db
      .select({
        connectorId: verdicts.connectorId,
        injectId: verdicts.injectId,
        supportingAssetId: verdicts.supportingAssetId,
        verdict: verdicts.verdict,
        checkedAt: verdicts.checkedAt,
        injectGoneAt: verdicts.injectGoneAt,
        openaevAssetId: verdicts.openaevAssetId,
        openaevTenantId: assets.openaevTenantId,
        openaevAssetIsEndpoint: assets.isEndpoint,
      })
      .from(verdicts)
      .leftJoin(assets, and(eq(assets.connectorId, verdicts.connectorId), eq(assets.sourceAssetId, verdicts.openaevAssetId)))
      .where(and(oneOff, or(...latest.map((test) => and(eq(verdicts.connectorId, test.connectorId), eq(verdicts.injectId, test.injectId))))))
      .orderBy(desc(verdicts.checkedAt), asc(verdicts.id));
    return rows.map(({ openaevAssetIsEndpoint, injectGoneAt, ...row }) => ({
      ...row,
      openaevAssetIsEndpoint: openaevAssetIsEndpoint ?? false,
      injectGone: injectGoneAt !== null,
    }));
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
    const [row] = await db.select({ id: views.measurementRules.id, type: views.measurementRules.type, isDefault: views.measurementRules.isDefault })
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
