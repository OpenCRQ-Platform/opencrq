import { and, asc, count, eq, isNotNull, or, sql } from 'drizzle-orm';
import type { MeasurementRuleTechnique, MeasurementRuleType } from './constants';
import type { MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '../supporting-assets/constants';
import { diffRows } from '../../db/row-diff';
import { inUuids } from '../../db/uuid-array';
import { defineRepository } from '../../registry';
import { measurementRules, measurementRuleTechniques } from './schema';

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
}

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
