import { alias } from 'drizzle-orm/pg-core';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { MappingChangeCause, MeasurementRuleTechnique, MeasurementRuleType } from './constants';
import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '../supporting-assets/constants';
import type { MappingRuleCondition } from './mapping-rules';
import { diffRows } from '../../db/row-diff';
import { inUuids } from '../../db/uuid-array';
import { defineRepository } from '../../registry';
import { controlCapabilities } from '../controls/capability/schema';
import { applyMappingRules } from './apply-mapping-rules';
import { findingDefinitionMappingChanges, findingDefinitionMappingRemovals, measurementRules, measurementRuleTechniques } from './schema';

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
const dbNow = () => sql`now()` as unknown as Date;

export interface MeasurementRuleRow {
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
  definitionKind: FindingDefinitionKind,
  namespace: string,
  codePattern: string | null,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
  measures: boolean,
  reach: number | null,
}

/** A value of a definition's mapping one removal masks: a control or layer, or one technique through it. */
export interface MappingValueRef {
  definitionId: string,
  capabilityId: string,
  techniqueExternalId: string | null,
}

type Operand = SQLWrapper | string | null;

/** The definitions a condition targets, as `apply_mapping_rules` matches them. */
const definitionMatches = (
  definition: Record<'kind' | 'namespace' | 'identifier' | 'testsFamily' | 'testsFunction', SQLWrapper>,
  condition: Record<'kind' | 'namespace' | 'codePattern' | 'testsFamily' | 'testsFunction', Operand>,
): SQL => sql`${definition.kind} = ${condition.kind} AND ${definition.namespace} = ${condition.namespace}
  AND (${condition.codePattern}::text IS NULL OR lower(${definition.identifier}) LIKE public.mapping_rule_like(${condition.codePattern}) ESCAPE '\\')
  AND (${condition.testsFamily}::text IS NULL OR ${definition.testsFamily} = ${condition.testsFamily})
  AND (${condition.testsFunction}::text IS NULL OR ${definition.testsFunction} = ${condition.testsFunction})`;

export const controlPointsRepository = defineRepository({
  findCapabilityExternalId: async ({ db, views }, capabilityId: string): Promise<string | null> => {
    const [row] = await db.select({ externalId: views.controlCapabilities.externalId }).from(views.controlCapabilities)
      .where(eq(views.controlCapabilities.id, capabilityId)).limit(1);
    return row?.externalId ?? null;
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
      misconfigurationCheck: views.measurementRules.misconfigurationCheck,
      misconfigurationKind: views.measurementRules.misconfigurationKind,
      definitionKind: sql<FindingDefinitionKind>`${views.measurementRules.definitionKind}`,
      namespace: sql<string>`${views.measurementRules.namespace}`,
      codePattern: views.measurementRules.codePattern,
      testsFamily: views.measurementRules.testsFamily,
      testsFunction: views.measurementRules.testsFunction,
      measures: views.measurementRules.measures,
      reach: views.measurementRules.reach,
    })
    .from(views.measurementRules)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.measurementRules.capabilityId))
    .orderBy(asc(views.measurementRules.name), asc(views.measurementRules.id)),

  findMeasurementRule: async ({ db, views }, id: string) => {
    const [row] = await db.select({
      id: views.measurementRules.id,
      type: views.measurementRules.type,
      enabled: views.measurementRules.enabled,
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

  /** The ids among `ids` of the rules a person may delete: in reach and not built in. */
  findDeletableRules: async ({ db, views }, ids: ReadonlyArray<string>): Promise<Array<string>> => (ids.length === 0
    ? []
    : (await db.select({ id: views.measurementRules.id }).from(views.measurementRules)
      .where(and(inUuids(views.measurementRules.id, ids), eq(views.measurementRules.isDefault, false)))).map((row) => row.id)),

  deleteMeasurementRules: async ({ db }, ids: ReadonlyArray<string>): Promise<void> => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(measurementRules).where(and(inUuids(measurementRules.id, ids), eq(measurementRules.isDefault, false)));
  },

  applyMappingRules: async ({ rawDb }, target: { tenantId: string, ruleId?: string, cause: MappingChangeCause }): Promise<void> => {
    // eslint-disable-next-line no-restricted-syntax -- a database function writes the mapping, every row it reads or writes scoped to the caller's tenant it is given
    await applyMappingRules(rawDb(), target);
  },

  /** Per rule, the applicable findings filed under a definition its condition targets, enabled or not. */
  countRuleMatches: async ({ db, views }): Promise<Array<{ ruleId: string, findings: number }>> => {
    const rules = views.measurementRules;
    const definitions = views.findingDefinitions;
    const evidence = views.assetEvidence;
    return db
      .select({ ruleId: rules.id, findings: count(evidence.id) })
      .from(rules)
      .innerJoin(definitions, definitionMatches(definitions, {
        kind: rules.definitionKind, namespace: rules.namespace, codePattern: rules.codePattern, testsFamily: rules.testsFamily, testsFunction: rules.testsFunction,
      }))
      .innerJoin(evidence, and(eq(evidence.definitionId, definitions.id), eq(evidence.currentState, 'applicable')))
      .groupBy(rules.id);
  },

  /** The applicable findings a condition targets, the first `limit` by asset, and how many there are. */
  previewMappingRule: async ({ db, views }, condition: MappingRuleCondition, limit: number) => {
    const definitions = views.findingDefinitions;
    const evidence = views.assetEvidence;
    const assets = views.supportingAssets;
    const matching = and(
      definitionMatches(definitions, condition),
      eq(evidence.definitionId, definitions.id),
      eq(evidence.currentState, 'applicable'),
    );
    const [[total], findings] = await Promise.all([
      db.select({ findings: count() }).from(evidence).innerJoin(definitions, matching),
      db
        .select({
          id: evidence.id,
          supportingAssetId: evidence.supportingAssetId,
          assetName: assets.name,
          assetDerivedName: assets.derivedName,
          port: evidence.misconfigurationPort,
          definitionName: definitions.name,
        })
        .from(evidence)
        .innerJoin(definitions, matching)
        .innerJoin(assets, eq(assets.id, evidence.supportingAssetId))
        .orderBy(asc(sql`coalesce(${assets.name}, ${assets.derivedName})`), asc(definitions.name), asc(evidence.misconfigurationPort), asc(evidence.id))
        .limit(limit),
    ]);
    return { total: total?.findings ?? 0, findings };
  },

  /** The definitions the findings of one unique misconfiguration are filed under. */
  findMisconfigurationDefinitionIds: async (
    { db, views }, finding: { check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null },
  ): Promise<Array<string>> => (await db
    .selectDistinct({ id: views.assetEvidence.definitionId })
    .from(views.assetEvidence)
    .where(and(
      eq(views.assetEvidence.misconfigurationCheck, finding.check),
      eq(views.assetEvidence.misconfigurationKind, finding.kind),
      finding.detail === null ? isNull(views.assetEvidence.misconfigurationDetail) : eq(views.assetEvidence.misconfigurationDetail, finding.detail),
    ))).map((row) => row.id),

  /** The OpenAEV expectations testing one technique for one function, one per defence family. */
  findTechniqueDefinitionIds: async ({ db, views }, externalId: string, testsFunction: ExpectationFunction): Promise<Array<string>> => (await db
    .select({ id: views.findingDefinitions.id })
    .from(views.findingDefinitions)
    .where(and(
      eq(views.findingDefinitions.kind, 'expectation'),
      eq(views.findingDefinitions.namespace, 'openaev'),
      sql`${views.findingDefinitions.testsTechniques} = ARRAY[${externalId}]::text[]`,
      eq(views.findingDefinitions.testsFunction, testsFunction),
    ))).map((row) => row.id),

  /** The definitions, each with the assets its findings sit on. */
  findDefinitions: async ({ db, views }, ids: ReadonlyArray<string>) => {
    if (ids.length === 0) {
      return [];
    }
    const definitions = views.findingDefinitions;
    return db
      .select({
        id: definitions.id,
        kind: definitions.kind,
        namespace: definitions.namespace,
        identifier: definitions.identifier,
        code: definitions.code,
        name: definitions.name,
        testsTechniques: definitions.testsTechniques,
        testsFunction: definitions.testsFunction,
        testsFamily: definitions.testsFamily,
        assets: sql<number>`(select count(distinct ${views.assetEvidence.supportingAssetId})::int from ${views.assetEvidence} where ${views.assetEvidence.definitionId} = ${definitions.id})`,
      })
      .from(definitions)
      .where(inArray(definitions.id, [...ids]))
      .orderBy(asc(definitions.testsFamily), asc(definitions.identifier));
  },

  /** Every value of the definitions' mappings, one row per origin asserting it. */
  findMappingValues: async ({ db, views }, definitionIds: ReadonlyArray<string>) => {
    if (definitionIds.length === 0) {
      return [];
    }
    const mappings = views.findingDefinitionMappings;
    const capability = views.controlCapabilities;
    const parent = alias(controlCapabilities, 'parent_capability');
    return db
      .select({
        definitionId: mappings.definitionId,
        capabilityId: mappings.capabilityId,
        capabilityExternalId: capability.externalId,
        capabilityName: capability.name,
        layerOf: parent.externalId,
        techniqueExternalId: mappings.techniqueExternalId,
        techniqueName: views.mitreTechniques.name,
        function: mappings.function,
        measures: mappings.measures,
        reach: mappings.reach,
        origin: mappings.origin,
        ruleId: mappings.ruleId,
        ruleName: views.measurementRules.name,
        lastAssertedAt: mappings.lastAssertedAt,
      })
      .from(mappings)
      .innerJoin(capability, eq(capability.id, mappings.capabilityId))
      .leftJoin(parent, eq(parent.id, capability.parentId))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.externalId, mappings.techniqueExternalId))
      .leftJoin(views.measurementRules, eq(views.measurementRules.id, mappings.ruleId))
      .where(inArray(mappings.definitionId, [...definitionIds]))
      .orderBy(asc(capability.position), asc(capability.externalId), asc(mappings.techniqueExternalId), asc(views.measurementRules.name));
  },

  findMappingRemovals: async ({ db, views }, definitionIds: ReadonlyArray<string>): Promise<Array<MappingValueRef>> => (definitionIds.length === 0
    ? []
    : db
      .select({
        definitionId: views.findingDefinitionMappingRemovals.definitionId,
        capabilityId: views.findingDefinitionMappingRemovals.capabilityId,
        techniqueExternalId: views.findingDefinitionMappingRemovals.techniqueExternalId,
      })
      .from(views.findingDefinitionMappingRemovals)
      .where(inArray(views.findingDefinitionMappingRemovals.definitionId, [...definitionIds]))),

  /** The newest `limit` changes of the definitions' mappings. */
  findMappingChanges: async ({ db, views }, definitionIds: ReadonlyArray<string>, limit: number) => {
    if (definitionIds.length === 0) {
      return [];
    }
    const changes = views.findingDefinitionMappingChanges;
    return db
      .select({
        id: changes.id,
        definitionId: changes.definitionId,
        createdAt: changes.createdAt,
        change: changes.change,
        capabilityExternalId: views.controlCapabilities.externalId,
        techniqueExternalId: changes.techniqueExternalId,
        cause: changes.cause,
        ruleId: changes.ruleId,
        ruleName: changes.ruleName,
        userName: sql<string | null>`coalesce(${views.users.name}, ${views.users.email})`,
      })
      .from(changes)
      .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, changes.capabilityId))
      .leftJoin(views.users, eq(views.users.id, changes.userId))
      .where(inArray(changes.definitionId, [...definitionIds]))
      .orderBy(desc(changes.createdAt), desc(changes.id))
      .limit(limit);
  },

  /** False when the value was already removed. */
  insertMappingRemoval: async ({ db }, value: typeof findingDefinitionMappingRemovals.$inferInsert): Promise<boolean> =>
    (await db.insert(findingDefinitionMappingRemovals).values(value).onConflictDoNothing().returning()).length > 0,

  /** False when the value was not removed. */
  deleteMappingRemoval: async ({ db }, value: MappingValueRef): Promise<boolean> => (await db.delete(findingDefinitionMappingRemovals).where(and(
    eq(findingDefinitionMappingRemovals.definitionId, value.definitionId),
    eq(findingDefinitionMappingRemovals.capabilityId, value.capabilityId),
    value.techniqueExternalId === null
      ? isNull(findingDefinitionMappingRemovals.techniqueExternalId)
      : eq(findingDefinitionMappingRemovals.techniqueExternalId, value.techniqueExternalId),
  )).returning()).length > 0,

  insertMappingChange: async ({ db }, value: typeof findingDefinitionMappingChanges.$inferInsert): Promise<void> => {
    await db.insert(findingDefinitionMappingChanges).values(value);
  },

  /** The tactics of each technique, by external id, in the matrix's order. */
  findTechniqueTactics: async ({ db, views }, externalIds: ReadonlyArray<string>) => (externalIds.length === 0
    ? []
    : db
      .select({ techniqueExternalId: views.mitreTechniques.externalId, tactic: views.mitreTactics.name })
      .from(views.mitreTechniques)
      .innerJoin(views.mitreTechniqueTactics, eq(views.mitreTechniqueTactics.techniqueId, views.mitreTechniques.id))
      .innerJoin(views.mitreTactics, eq(views.mitreTactics.id, views.mitreTechniqueTactics.tacticId))
      .where(inArray(views.mitreTechniques.externalId, [...externalIds]))
      .orderBy(asc(views.mitreTechniques.externalId), asc(views.mitreTactics.order))),

  /** The security platform families and the controls each implements: what an expectation's family reads today. */
  findDefenceFamilies: async ({ db, views }) => db
    .select({ platformTypeKey: views.securityPlatformFamilies.platformTypeKey, name: views.securityPlatformFamilies.name })
    .from(views.securityPlatformFamilies)
    .orderBy(asc(views.securityPlatformFamilies.platformTypeKey)),

  findRuleTechniques: async ({ db, views }) => db
    .select({
      ruleId: views.measurementRuleTechniques.ruleId,
      techniqueExternalId: views.measurementRuleTechniques.techniqueExternalId,
      function: views.measurementRuleTechniques.function,
    })
    .from(views.measurementRuleTechniques)
    .orderBy(asc(views.measurementRuleTechniques.ruleId), asc(views.measurementRuleTechniques.techniqueExternalId), asc(views.measurementRuleTechniques.function)),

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

});
