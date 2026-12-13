import { alias } from 'drizzle-orm/pg-core';
import { and, asc, count, countDistinct, desc, eq, exists, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { MappingChangeCause, MappingRuleMode, MappingRuleTextMatch, MeasurementRuleTechnique, MeasurementRuleType } from './constants';
import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind, ObservationSource } from '../supporting-assets/constants';
import type { MappingRuleCondition } from './mapping-rules';
import { diffRows } from '../../db/row-diff';
import { inUuids } from '../../db/uuid-array';
import { isInvalidRegularExpression } from '../../db/pg-errors';
import { defineRepository } from '../../registry';
import { controlCapabilities } from '../controls/capability/schema';
import { findingDefinitionKind } from '../supporting-assets/finding-kind';
import { withMappingCause } from './mapping-cause';
import { findingDefinitionMappingChanges, findingDefinitionMappingRemovals, measurementRules, measurementRuleTechniques } from './schema';

/** Namespaces the advisory lock serializing a tenant's rule writes with the writes of its mapping. */
const MAPPING_RULES_LOCK_CLASS = 1568;
/** While a rule write waits for the lock, every later sync of the tenant waits behind it. */
const MAPPING_RULE_LOCK_TIMEOUT = '5s';
const MAPPING_RULE_WRITE_TIMEOUT = '30s';

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
const dbNow = () => sql`now()` as unknown as Date;

export interface MeasurementRuleRow {
  id: string,
  ruleGroupId: string,
  name: string,
  type: MeasurementRuleType,
  capabilityId: string,
  capabilityExternalId: string,
  enabled: boolean,
  isDefault: boolean,
  /** Set on a `misconfiguration` rule only, both or neither. */
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationDefectKind | null,
  source: ObservationSource | null,
  subSource: string | null,
  definitionKind: FindingDefinitionKind | null,
  codeMatch: MappingRuleTextMatch | null,
  codeValue: string | null,
  nameMatch: MappingRuleTextMatch | null,
  nameValue: string | null,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
  mode: MappingRuleMode,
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

type ConditionOperands = Record<
  'source' | 'subSource' | 'kind' | 'codeMatch' | 'codeValue' | 'nameMatch' | 'nameValue' | 'testsFamily' | 'testsFunction',
  Operand
>;

export const conditionOperands = (condition: MappingRuleCondition): ConditionOperands => ({
  source: condition.source,
  subSource: condition.subSource,
  kind: condition.kind,
  codeMatch: condition.code?.match ?? null,
  codeValue: condition.code?.value ?? null,
  nameMatch: condition.name?.match ?? null,
  nameValue: condition.name?.value ?? null,
  testsFamily: condition.testsFamily,
  testsFunction: condition.testsFunction,
});

/**
 * The definitions a condition targets, as `apply_mapping_rules` matches them. `observedBy` is whether
 * one observation of the definition, closed or not, comes from the condition's source and sub-source.
 */
const definitionMatches = (
  definition: Record<'kind' | 'identifier' | 'name' | 'testsFamily' | 'testsFunction', SQLWrapper>,
  condition: ConditionOperands,
  observedBy: SQL,
): SQL => sql`(${condition.kind}::text IS NULL OR ${definition.kind} = ${condition.kind})
  AND public.mapping_rule_text_matches(${definition.identifier}, ${condition.codeMatch}::text, ${condition.codeValue}::text)
  AND public.mapping_rule_text_matches(${definition.name}, ${condition.nameMatch}::text, ${condition.nameValue}::text)
  AND (${condition.testsFamily}::text IS NULL OR ${definition.testsFamily} = ${condition.testsFamily})
  AND (${condition.testsFunction}::text IS NULL OR ${definition.testsFunction} = ${condition.testsFunction})
  AND ((${condition.source}::text IS NULL AND ${condition.subSource}::text IS NULL) OR ${observedBy})`;

export const controlPointsRepository = defineRepository({
  findCapabilityExternalId: async ({ db, views }, capabilityId: string): Promise<string | null> => {
    const [row] = await db.select({ externalId: views.controlCapabilities.externalId }).from(views.controlCapabilities)
      .where(eq(views.controlCapabilities.id, capabilityId)).limit(1);
    return row?.externalId ?? null;
  },

  listMeasurementRules: async ({ db, views }): Promise<Array<MeasurementRuleRow>> => db
    .select({
      id: views.measurementRules.id,
      ruleGroupId: views.measurementRules.ruleGroupId,
      name: views.measurementRules.name,
      type: views.measurementRules.type,
      capabilityId: views.measurementRules.capabilityId,
      capabilityExternalId: views.controlCapabilities.externalId,
      enabled: views.measurementRules.enabled,
      isDefault: views.measurementRules.isDefault,
      misconfigurationCheck: views.measurementRules.misconfigurationCheck,
      misconfigurationKind: views.measurementRules.misconfigurationKind,
      source: views.measurementRules.source,
      subSource: views.measurementRules.subSource,
      definitionKind: views.measurementRules.definitionKind,
      codeMatch: views.measurementRules.codeMatch,
      codeValue: views.measurementRules.codeValue,
      nameMatch: views.measurementRules.nameMatch,
      nameValue: views.measurementRules.nameValue,
      testsFamily: views.measurementRules.testsFamily,
      testsFunction: views.measurementRules.testsFunction,
      mode: views.measurementRules.mode,
      measures: views.measurementRules.measures,
      reach: views.measurementRules.reach,
    })
    .from(views.measurementRules)
    .innerJoin(views.controlCapabilities, eq(views.controlCapabilities.id, views.measurementRules.capabilityId))
    .orderBy(asc(views.measurementRules.name), asc(views.controlCapabilities.externalId), asc(views.measurementRules.id)),

  /** The rows of one rule, one per control it names. */
  findMeasurementRuleGroup: async ({ db, views }, ruleGroupId: string) => db
    .select({
      id: views.measurementRules.id,
      type: views.measurementRules.type,
      enabled: views.measurementRules.enabled,
      isDefault: views.measurementRules.isDefault,
      capabilityId: views.measurementRules.capabilityId,
    })
    .from(views.measurementRules)
    .where(eq(views.measurementRules.ruleGroupId, ruleGroupId))
    .orderBy(asc(views.measurementRules.id)),

  /** Whether another rule than `ruleGroupId` already holds the name. */
  isRuleNameTaken: async ({ db, views }, name: string, ruleGroupId: string): Promise<boolean> => {
    const [row] = await db.select({ id: views.measurementRules.id }).from(views.measurementRules)
      .where(and(eq(views.measurementRules.name, name), sql`${views.measurementRules.ruleGroupId} <> ${ruleGroupId}`))
      .limit(1);
    return row !== undefined;
  },

  /**
   * Taken first in every transaction writing rules: `apply_mapping_rules` takes the same lock shared
   * before locking any mapping row, so a rule write and a sync on the tenant run one after the other.
   * Fails with `lock_timeout` rather than wait on a sync, and a pattern matched on every definition
   * cannot hold the lock past the statement timeout. A timeout applies from the statement after the
   * one setting it.
   */
  lockTenantMappingRules: async ({ rawDb }, tenantId: string): Promise<void> => {
    // eslint-disable-next-line no-restricted-syntax -- settings of the caller's own transaction, no table data
    await rawDb().execute(sql`select set_config('lock_timeout', ${MAPPING_RULE_LOCK_TIMEOUT}, true), set_config('statement_timeout', ${MAPPING_RULE_WRITE_TIMEOUT}, true)`);
    // eslint-disable-next-line no-restricted-syntax -- an advisory lock of the caller's own transaction, no table data
    await rawDb().execute(sql`select pg_advisory_xact_lock(${MAPPING_RULES_LOCK_CLASS}, hashtext(${tenantId}))`);
  },

  /** Bounds every later statement of the caller's transaction. */
  boundStatements: async ({ rawDb }, timeout: string): Promise<void> => {
    // eslint-disable-next-line no-restricted-syntax -- a setting of the caller's own transaction, no table data
    await rawDb().execute(sql`select set_config('statement_timeout', ${timeout}, true)`);
  },

  /** False when PostgreSQL cannot compile the pattern as `apply_mapping_rules` will match it. */
  isRegularExpressionValid: async ({ rawDb }, pattern: string): Promise<boolean> => {
    try {
      // eslint-disable-next-line no-restricted-syntax -- compiles a pattern against a literal, no table data
      await rawDb().execute(sql`select '' ~* ${pattern}`);
      return true;
    } catch (error) {
      if (isInvalidRegularExpression(error)) {
        return false;
      }
      throw error;
    }
  },

  insertMeasurementRule: async ({ db }, value: typeof measurementRules.$inferInsert): Promise<void> => {
    await db.insert(measurementRules).values(value);
  },

  /** False when the rule is gone or out of the caller's reach. */
  updateMeasurementRule: async (
    { db }, id: string, value: Omit<Partial<typeof measurementRules.$inferInsert>, 'id' | 'tenantId' | 'isDefault' | 'createdAt' | 'updatedAt'>,
  ): Promise<boolean> =>
    (await db.update(measurementRules).set({ ...value, updatedAt: dbNow() }).where(eq(measurementRules.id, id)).returning()).length > 0,

  /** False when the rule is gone or out of the caller's reach. */
  setRuleGroupEnabled: async ({ db }, ruleGroupId: string, enabled: boolean): Promise<boolean> =>
    (await db.update(measurementRules).set({ enabled, updatedAt: dbNow() }).where(eq(measurementRules.ruleGroupId, ruleGroupId)).returning()).length > 0,

  deleteMeasurementRules: async ({ db }, ids: ReadonlyArray<string>): Promise<void> => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(measurementRules).where(and(inUuids(measurementRules.id, ids), eq(measurementRules.isDefault, false)));
  },

  /** The ids of the rows of the rules, default ones included. */
  findRuleGroupRowIds: async ({ db, views }, ruleGroupIds: ReadonlyArray<string>): Promise<Array<{ id: string, isDefault: boolean }>> => (ruleGroupIds.length === 0
    ? []
    : db.select({ id: views.measurementRules.id, isDefault: views.measurementRules.isDefault }).from(views.measurementRules)
      .where(inUuids(views.measurementRules.ruleGroupId, ruleGroupIds))),

  withMappingCause: async ({ rawDb }, cause: MappingChangeCause, write: () => Promise<void>): Promise<void> =>
    // eslint-disable-next-line no-restricted-syntax -- a setting of the caller's own transaction, no table data
    withMappingCause(rawDb(), cause, write),

  /** Per rule row, the applicable findings filed under a definition its condition targets, enabled or not. */
  countRuleMatches: async ({ db, views }): Promise<Array<{ ruleId: string, findings: number }>> => {
    const rules = views.measurementRules;
    const definitions = views.findingDefinitions;
    const evidence = views.assetEvidence;
    const condition: ConditionOperands = {
      source: rules.source,
      subSource: rules.subSource,
      kind: rules.definitionKind,
      codeMatch: rules.codeMatch,
      codeValue: rules.codeValue,
      nameMatch: rules.nameMatch,
      nameValue: rules.nameValue,
      testsFamily: rules.testsFamily,
      testsFunction: rules.testsFunction,
    };
    const observed = db.select({ id: evidence.id, definitionId: evidence.definitionId }).from(evidence).as('observed_evidence');
    const sources = views.assetEvidenceSources;
    const observedBy = exists(db.select({ one: sql`1` }).from(sources).innerJoin(observed, eq(observed.id, sources.assetEvidenceId)).where(and(
      eq(observed.definitionId, definitions.id),
      sql`(${rules.source} IS NULL OR ${sources.source} = ${rules.source})`,
      sql`(${rules.subSource} IS NULL OR ${sources.subSource} = ${rules.subSource})`,
    )));
    return db
      .select({ ruleId: rules.id, findings: count(evidence.id) })
      .from(rules)
      .innerJoin(definitions, and(eq(definitions.tenantId, rules.tenantId), definitionMatches(definitions, condition, observedBy)))
      .innerJoin(evidence, and(eq(evidence.definitionId, definitions.id), eq(evidence.currentState, 'applicable')))
      .groupBy(rules.id);
  },

  /**
   * The applicable findings a condition targets, the first `limit` by asset, how many there are and
   * under how many definitions.
   */
  previewMappingRule: async ({ db, views }, condition: MappingRuleCondition, limit: number) => {
    const definitions = views.findingDefinitions;
    const evidence = views.assetEvidence;
    const assets = views.supportingAssets;
    const operands = conditionOperands(condition);
    const observed = db.select({ id: evidence.id, definitionId: evidence.definitionId }).from(evidence).as('observed_evidence');
    const sources = views.assetEvidenceSources;
    const observedBy = exists(db.select({ one: sql`1` }).from(sources).innerJoin(observed, eq(observed.id, sources.assetEvidenceId)).where(and(
      eq(observed.definitionId, definitions.id),
      condition.source === null ? undefined : eq(sources.source, condition.source),
      condition.subSource === null ? undefined : eq(sources.subSource, condition.subSource),
    )));
    const matching = and(
      definitionMatches(definitions, operands, observedBy),
      eq(evidence.definitionId, definitions.id),
      eq(evidence.currentState, 'applicable'),
    );
    const [total] = await db.select({ findings: count(), definitions: countDistinct(definitions.id) }).from(evidence).innerJoin(definitions, matching);
    const findings = await db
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
      .limit(limit);
    return { total: total?.findings ?? 0, definitions: total?.definitions ?? 0, findings };
  },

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

  /** The expectations testing one technique for one function, one per defence family. */
  findTechniqueDefinitionIds: async ({ db, views }, externalId: string, testsFunction: ExpectationFunction): Promise<Array<string>> => (await db
    .select({ id: views.findingDefinitions.id })
    .from(views.findingDefinitions)
    .where(and(
      eq(views.findingDefinitions.kind, 'expectation'),
      sql`${views.findingDefinitions.testsTechniques} = ARRAY[${externalId}]::text[]`,
      eq(views.findingDefinitions.testsFunction, testsFunction),
    ))).map((row) => row.id),

  findDefinitions: async ({ db, views }, ids: ReadonlyArray<string>) => {
    if (ids.length === 0) {
      return [];
    }
    const definitions = views.findingDefinitions;
    return db
      .select({
        id: definitions.id,
        kind: definitions.kind,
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
        source: mappings.source,
        lastAssertedAt: mappings.lastAssertedAt,
      })
      .from(mappings)
      .innerJoin(capability, eq(capability.id, mappings.capabilityId))
      .leftJoin(parent, eq(parent.id, capability.parentId))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.externalId, mappings.techniqueExternalId))
      .leftJoin(views.measurementRules, eq(views.measurementRules.id, mappings.ruleId))
      .where(inArray(mappings.definitionId, [...definitionIds]))
      .orderBy(asc(capability.position), asc(capability.externalId), asc(mappings.techniqueExternalId), asc(mappings.origin), asc(views.measurementRules.name), asc(mappings.source));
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
        origin: changes.origin,
        ruleId: changes.ruleId,
        ruleName: changes.ruleName,
        source: changes.source,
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

  findTechniqueTactics: async ({ db, views }, externalIds: ReadonlyArray<string>) => (externalIds.length === 0
    ? []
    : db
      .select({ techniqueExternalId: views.mitreTechniques.externalId, tactic: views.mitreTactics.name })
      .from(views.mitreTechniques)
      .innerJoin(views.mitreTechniqueTactics, eq(views.mitreTechniqueTactics.techniqueId, views.mitreTechniques.id))
      .innerJoin(views.mitreTactics, eq(views.mitreTactics.id, views.mitreTechniqueTactics.tacticId))
      .where(inArray(views.mitreTechniques.externalId, [...externalIds]))
      .orderBy(asc(views.mitreTechniques.externalId), asc(views.mitreTactics.order))),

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
        findingKind: sql<Exclude<FindingDefinitionKind, 'vulnerability'>>`${findingDefinitionKind(views)}`,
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
