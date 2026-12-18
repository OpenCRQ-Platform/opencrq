import {
  assetEvidence, assetEvidenceHistory, assetEvidenceSourceEffects, assetEvidenceSources, assetEvidenceVerdicts, controlCapabilities, cve, defenceFamilyEffects,
  findingDefinitions, mitreTechniques,
} from '@app/module';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { db } from '../setup/db';
import { withDefinition } from './finding-definitions';
import { declaredControls } from './finding-messages';

/**
 * Every evidence row of an asset, as stored: the technique's attributes (platform type, scenario,
 * simulation) and the reason of the latest state change, none of which the findings tab lists.
 * Read straight from the tables so a test sees what a connector sync wrote, not what a screen shows.
 */
export const evidenceRowsOfAsset = async (supportingAssetId: string) => {
  const rows = await db
    .select({
      id: assetEvidence.id,
      cveId: cve.cveId,
      mitreTechniqueExternalId: mitreTechniques.externalId,
      expectationType: assetEvidence.expectationType,
      securityPlatformType: assetEvidence.securityPlatformType,
      evaluatedAt: assetEvidence.evaluatedAt,
      sourceScenarioId: assetEvidence.sourceScenarioId,
      sourceSimulationId: assetEvidence.sourceSimulationId,
      misconfigurationCheck: assetEvidence.misconfigurationCheck,
      misconfigurationDetail: assetEvidence.misconfigurationDetail,
    })
    .from(assetEvidence)
    .leftJoin(cve, eq(assetEvidence.cveId, cve.id))
    .leftJoin(mitreTechniques, eq(assetEvidence.mitreTechniqueId, mitreTechniques.id))
    .where(eq(assetEvidence.supportingAssetId, supportingAssetId));
  if (rows.length === 0) {
    return [];
  }
  const history = await db
    .select({ assetEvidenceId: assetEvidenceHistory.assetEvidenceId, state: assetEvidenceHistory.state, reason: assetEvidenceHistory.reason })
    .from(assetEvidenceHistory)
    .where(inArray(assetEvidenceHistory.assetEvidenceId, rows.map((row) => row.id)))
    .orderBy(desc(assetEvidenceHistory.stateChangedAt), desc(assetEvidenceHistory.id));
  const latest = new Map<string, { state: string, reason: string | null }>();
  for (const entry of history) {
    if (!latest.has(entry.assetEvidenceId)) {
      latest.set(entry.assetEvidenceId, { state: entry.state, reason: entry.reason });
    }
  }
  return rows.map((row) => ({
    ...row,
    currentState: latest.get(row.id)?.state ?? null,
    stateReason: latest.get(row.id)?.reason ?? null,
  }));
};

/**
 * What a sync records when a test moves a finding: the history row of the state it argues for and
 * the verdict behind it, both dated `at`, and on a technique expectation the open observation that
 * reports it, evaluated and last seen at the later of `at` and the finding's evaluation, as a replay
 * refreshes it.
 * A test reading the state and one reading the test results then see the same run. `observed: false`
 * leaves the observations to a test that writes its own, and `scope` files the run under a scenario
 * other than the finding's own. The observation names the scenario, run and inject of `run`, by
 * default the finding's own on its own scenario and none on another.
 */
export const insertSyncedVerdict = async (
  evidenceId: string,
  state: 'applicable' | 'dismissed',
  at: Date,
  options: {
    reason?: string | null,
    connectorId?: string | null,
    observed?: boolean,
    scope?: string,
    run?: { scenarioName: string | null, runId: string | null, injectId: string | null },
  } = {},
): Promise<void> => {
  const [{ tenantId, expectationType, evaluatedAt, ...own }] = await db
    .select({
      tenantId: assetEvidence.tenantId,
      expectationType: assetEvidence.expectationType,
      evaluatedAt: assetEvidence.evaluatedAt,
      scenarioName: assetEvidence.sourceScenarioName,
      runId: assetEvidence.sourceSimulationId,
      injectId: assetEvidence.sourceInjectId,
    })
    .from(assetEvidence)
    .where(eq(assetEvidence.id, evidenceId));
  await db.insert(assetEvidenceHistory).values([{
    id: uuidv7(),
    tenantId,
    assetEvidenceId: evidenceId,
    state,
    stateChangedAt: at,
    observedAt: at,
    reason: options.reason ?? null,
    changedByUserId: null,
    origin: state === 'applicable' ? 'exposed' : 'not_exposed',
  }]);
  const observed = expectationType !== null && options.observed !== false;
  const sourceFindingId = options.scope ? `openaev:${evidenceId}:${options.scope}` : `openaev:${evidenceId}`;
  await db.insert(assetEvidenceVerdicts).values([{
    id: uuidv7(),
    tenantId,
    assetEvidenceId: evidenceId,
    connectorId: options.connectorId ?? null,
    sourceFindingId: observed ? sourceFindingId : null,
    isExposed: state === 'applicable',
    observedAt: at,
    recordedAt: at,
  }]);
  if (observed) {
    const replayedAt = !options.scope && evaluatedAt !== null && evaluatedAt > at ? evaluatedAt : at;
    const observation = {
      ...(options.run ?? (options.scope ? { scenarioName: null, runId: null, injectId: null } : own)),
      status: 'open' as const,
      result: state === 'applicable' ? 'fail' as const : 'pass' as const,
      isExposed: state === 'applicable',
      observedAt: at,
      lastSeenAt: replayedAt,
      evaluatedAt: replayedAt,
    };
    const isNewer = sql`excluded.observed_at >= ${assetEvidenceSources.observedAt}`;
    const [{ id: sourceId }] = await db.insert(assetEvidenceSources).values([{
      id: uuidv7(),
      tenantId,
      assetEvidenceId: evidenceId,
      connectorId: options.connectorId ?? null,
      source: 'openaev',
      sourceFindingId,
      scope: options.scope ?? '',
      ...observation,
    }]).onConflictDoUpdate({
      target: [assetEvidenceSources.assetEvidenceId, assetEvidenceSources.connectorId, assetEvidenceSources.sourceFindingId],
      // As a sync does: an older verdict written last leaves the newer one, and widens the dates.
      set: {
        status: sql`case when ${isNewer} then excluded.status else ${assetEvidenceSources.status} end`,
        result: sql`case when ${isNewer} then excluded.result else ${assetEvidenceSources.result} end`,
        isExposed: sql`case when ${isNewer} then excluded.is_exposed else ${assetEvidenceSources.isExposed} end`,
        scenarioName: sql`case when ${isNewer} then excluded.scenario_name else ${assetEvidenceSources.scenarioName} end`,
        runId: sql`case when ${isNewer} then excluded.run_id else ${assetEvidenceSources.runId} end`,
        injectId: sql`case when ${isNewer} then excluded.inject_id else ${assetEvidenceSources.injectId} end`,
        observedAt: sql`greatest(${assetEvidenceSources.observedAt}, excluded.observed_at)`,
        lastSeenAt: sql`greatest(${assetEvidenceSources.lastSeenAt}, excluded.last_seen_at)`,
        evaluatedAt: sql`greatest(${assetEvidenceSources.evaluatedAt}, excluded.evaluated_at)`,
      },
    }).returning({ id: assetEvidenceSources.id });
    await declareFamilyEffects(sourceId);
  }
};

/** Writes on OpenAEV observations of one finding the controls the connector declares for the family its definition tests, as its sync does. */
export const declareFamilyEffects = async (...sourceIds: Array<string>): Promise<void> => {
  const [observation] = await db
    .select({ tenantId: assetEvidenceSources.tenantId, family: findingDefinitions.testsFamily })
    .from(assetEvidenceSources)
    .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
    .innerJoin(findingDefinitions, eq(findingDefinitions.id, assetEvidence.definitionId))
    .where(eq(assetEvidenceSources.id, sourceIds[0]));
  const declared = declaredControls(defenceFamilyEffects(observation?.family ?? '')).map((control) => control.id);
  if (observation === undefined || declared.length === 0) {
    return;
  }
  const controls = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(inArray(controlCapabilities.externalId, declared));
  await db.insert(assetEvidenceSourceEffects)
    .values(sourceIds.flatMap((sourceId) => controls.map((control) => ({ id: uuidv7(), tenantId: observation.tenantId, assetEvidenceSourceId: sourceId, capabilityId: control.id }))))
    .onConflictDoNothing();
};

/**
 * A technique result filed as a sync files it: the first scenario testing a definition on an asset
 * makes the finding, and a later one finds it there. `scope` is what `insertSyncedVerdict` takes to
 * record the run: empty on the finding's own scenario, the later one's otherwise.
 */
export const fileTechniqueResult = async (finding: Parameters<typeof withDefinition>[0]): Promise<{ id: string, scope: string }> => {
  const values = await withDefinition(finding);
  const [{ id }] = await db.insert(assetEvidence).values([values]).onConflictDoUpdate({
    target: [assetEvidence.supportingAssetId, assetEvidence.definitionId],
    set: { updatedAt: sql`${assetEvidence.updatedAt}` },
  }).returning({ id: assetEvidence.id });
  return { id, scope: id === values.id ? '' : (values.sourceScenarioId ?? '') };
};
