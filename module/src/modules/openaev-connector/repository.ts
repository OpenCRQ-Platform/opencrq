import { newError } from '@app/utils';
import type { SQL } from 'drizzle-orm';
import { and, arrayContains, asc, eq, gte, inArray, isNotNull, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { OpenaevStream, OpenaevSyncStreamName, ScanResult } from './schema';
import type { RepositoryContext } from '../../registry';
import { defineRepository } from '../../registry';
import { VULNERABILITY_SCANNER_PLATFORM_TYPE } from '../controls/capability/scan-reading';
import { viewsByTestRun } from '../supporting-assets/test-runs';
import {
  isOpenaevSnapshotStream,
  OPENAEV_STREAMS,
  openaevAssets,
  openaevAttackObservations,
  openaevCheckRuns,
  openaevPendingLinks,
  openaevScanMeasurements,
  openaevSyncStreams,
  TLS_PQC_STREAM,
} from './schema';

/**
 * Whether a scan measurement counts for patch management: a vulnerability scanner reported it,
 * whatever scenario ran it, and it is no check's expectation. A check such as the post-quantum one
 * registers as a vulnerability scanner too, and its VULNERABILITY expectation says nothing of
 * patching: the inject that raised it is one of the check's runs. A measurement that names no inject
 * is told apart by its run and asset.
 */
const countsForPatch = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  scans: RepositoryContext['views']['openaevScanMeasurements'],
) => {
  const checkRuns = (match: SQL) => db
    .select({ one: sql`1` })
    .from(views.openaevCheckRuns)
    .where(match);
  return and(
    arrayContains(scans.platformTypes, [VULNERABILITY_SCANNER_PLATFORM_TYPE]),
    or(
      and(isNotNull(scans.injectId), notExists(checkRuns(sql`${views.openaevCheckRuns.injectId} = ${scans.injectId}`))),
      and(isNull(scans.injectId), notExists(checkRuns(and(
        sql`${views.openaevCheckRuns.simulationId} = ${scans.simulationId}`,
        sql`${views.openaevCheckRuns.supportingAssetId} = ${scans.supportingAssetId}`,
      )!))),
    ),
  );
};

/**
 * Where the reading of the `tls-pqc` checks of one OpenAEV tenant stands: the cursor of its listing,
 * the runs it left out for naming an asset OpenCRQ did not know (oldest first), the assets still
 * unknown after an inventory, and when it last asked for one on their account.
 */
export interface TlsPqcReadingState {
  cursor: string | null,
  leftOutInjectIds: Array<string>,
  refusedAssetIds: Array<string>,
  inventoryAskedAt: Date | null,
}

export interface StreamKey {
  connectorId: string,
  openaevTenantId: string,
  stream: OpenaevSyncStreamName,
}

/** The columns of an attack observation that OpenAEV serves; the rest of the mirror row is bookkeeping. */
export interface AttackObservationMirror {
  observationId: string,
  sourceAssetId: string,
  scenarioId: string,
  attackPatternExternalId: string,
  expectationType: string,
  simulationStartDate: Date | null,
  simulationStatus: string,
}

export interface ObservationPair {
  sourceAssetId: string,
  scenarioId: string,
}

/** The security platform types the evidence of one mirrored document was written with. */
export interface EvidenceWrittenEntry {
  observationId: string,
  platformTypes: Array<string>,
}

/** One finished vulnerability scan of a supporting asset, as the sync writes it. */
/** One OpenAEV run that tested a check or reported a weakness on an asset (`openaevCheckRuns`). */
export interface CheckRunInput {
  supportingAssetId: string,
  injectId: string | null,
  simulationId: string | null,
}

export interface ScanMeasurementInput {
  supportingAssetId: string,
  scenarioId: string,
  scenarioName: string | null,
  simulationId: string | null,
  /** The inject that raised the expectation, null when OpenAEV no longer names it. */
  injectId: string | null,
  observationId: string,
  platformTypes: Array<string>,
  result: ScanResult,
  evaluatedAt: Date,
}

/** The latest scan of an asset that counts for patch management. */
export interface LastScan {
  evaluatedAt: Date,
  result: ScanResult,
  scenarioId: string,
  scenarioName: string | null,
  platformTypes: Array<string>,
}

/**
 * The tenant's vulnerability scan coverage: the OpenAEV assets the connector knows (`known`), those
 * ever scanned in a way that counts for patch management (`countsForPatch`), those scanned since a given instant, and
 * among the latter those whose latest scan since then came back clean.
 */
export interface ScanCoverageCounts {
  known: number,
  scanned: number,
  recent: number,
  recentClean: number,
}

export interface OpenaevAssetInput {
  sourceAssetId: string,
  openaevTenantId: string,
  needsDescriptionFetch: boolean,
  isEndpoint: boolean,
}

/** The OpenAEV test results of one asset as the sync stored them: findings OpenAEV last proved held, and last proved exposed. */
export interface StoredPostureCounts {
  success: number,
  failed: number,
}

const streamKeyMatches = (key: StreamKey) => and(
  eq(openaevSyncStreams.connectorId, key.connectorId),
  eq(openaevSyncStreams.openaevTenantId, key.openaevTenantId),
  eq(openaevSyncStreams.stream, key.stream),
);

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
const dbNow = () => sql`now()` as unknown as Date;

const UPSERT_CHUNK_SIZE = 1000;
const PAIR_CHUNK_SIZE = 1000;

const chunked = <T>(items: ReadonlyArray<T>, size: number): Array<Array<T>> => {
  const chunks: Array<Array<T>> = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const STREAM_CONFLICT_TARGET = [openaevSyncStreams.connectorId, openaevSyncStreams.openaevTenantId, openaevSyncStreams.stream];

export const openaevConnectorRepository = defineRepository({
  findStreamStates: async ({ db, views }, connectorId: string) =>
    (await db.select().from(views.openaevSyncStreams)
      .where(eq(views.openaevSyncStreams.connectorId, connectorId)))
      .filter((row): row is typeof row & { stream: OpenaevStream } => isOpenaevSnapshotStream(row.stream)),

  findTlsPqcState: async ({ db, views }, connectorId: string, openaevTenantId: string): Promise<TlsPqcReadingState | null> => {
    const [row] = await db.select({
      cursor: views.openaevSyncStreams.cursor,
      leftOutInjectIds: views.openaevSyncStreams.leftOutInjectIds,
      refusedAssetIds: views.openaevSyncStreams.refusedAssetIds,
      inventoryAskedAt: views.openaevSyncStreams.inventoryAskedAt,
    }).from(views.openaevSyncStreams)
      .where(and(
        eq(views.openaevSyncStreams.connectorId, connectorId),
        eq(views.openaevSyncStreams.openaevTenantId, openaevTenantId),
        eq(views.openaevSyncStreams.stream, TLS_PQC_STREAM),
      ))
      .limit(1);
    return row ?? null;
  },

  upsertTlsPqcState: async (
    { db }, id: string, tenantId: string, key: Omit<StreamKey, 'stream'>, state: TlsPqcReadingState,
  ): Promise<void> => {
    const updatedAt = dbNow();
    await db.insert(openaevSyncStreams)
      .values([{ id, tenantId, ...key, stream: TLS_PQC_STREAM, ...state, updatedAt }])
      .onConflictDoUpdate({ target: STREAM_CONFLICT_TARGET, set: { ...state, updatedAt } });
  },

  /**
   * The insert path of the stream upserts carries the caller's tenant, but the foreign key only sees
   * the connector id: without this read, a tenant could create a row against another tenant's
   * connector and, through the unique index, shadow that tenant's own stream.
   */
  assertConnectorVisible: async ({ db, views }, connectorId: string): Promise<void> => {
    const found = await db.select({ id: views.integrationSettings.id }).from(views.integrationSettings)
      .where(eq(views.integrationSettings.id, connectorId)).limit(1);
    if (found.length === 0) {
      throw newError('Access Denied');
    }
  },

  upsertStreamCursor: async (
    { db }, id: string, tenantId: string, key: StreamKey, cursor: string | null,
  ): Promise<void> => {
    const updatedAt = dbNow();
    await db.insert(openaevSyncStreams)
      .values([{ id, tenantId, ...key, cursor, updatedAt }])
      .onConflictDoUpdate({ target: STREAM_CONFLICT_TARGET, set: { cursor, updatedAt } });
  },

  upsertFullWalkStart: async (
    { db }, id: string, tenantId: string, key: StreamKey, startedAt: Date,
  ): Promise<void> => {
    const updatedAt = dbNow();
    await db.insert(openaevSyncStreams)
      .values([{ id, tenantId, ...key, cursor: null, fullWalkStartedAt: startedAt, updatedAt }])
      .onConflictDoUpdate({ target: STREAM_CONFLICT_TARGET, set: { cursor: null, fullWalkStartedAt: startedAt, updatedAt } });
  },

  updateFullWalkEnd: async (
    { db }, key: StreamKey, completedAt: Date, ready: boolean,
  ): Promise<void> => {
    await db.update(openaevSyncStreams)
      .set({
        fullWalkStartedAt: null,
        lastFullWalkAttemptedAt: completedAt,
        ...(ready ? { lastFullWalkCompletedAt: completedAt } : {}),
        updatedAt: dbNow(),
      })
      .where(streamKeyMatches(key));
  },

  /** Keeps the earlier instant when the stream already has one: only the oldest unreconciled read matters. */
  upsertStreamUnreconciledSince: async (
    { db }, id: string, tenantId: string, key: StreamKey, since: Date,
  ): Promise<void> => {
    const updatedAt = dbNow();
    await db.insert(openaevSyncStreams)
      .values([{ id, tenantId, ...key, cursor: null, unreconciledSince: since, updatedAt }])
      .onConflictDoUpdate({
        target: STREAM_CONFLICT_TARGET,
        set: { unreconciledSince: since, updatedAt },
        setWhere: isNull(openaevSyncStreams.unreconciledSince),
      });
  },

  clearStreamUnreconciledSince: async ({ db }, key: StreamKey): Promise<void> => {
    await db.update(openaevSyncStreams)
      .set({ unreconciledSince: null, updatedAt: dbNow() })
      .where(and(streamKeyMatches(key), isNotNull(openaevSyncStreams.unreconciledSince)));
  },

  upsertObservationRows: async (
    { db }, tenantId: string, connectorId: string, openaevTenantId: string,
    observations: Array<AttackObservationMirror>, reportedAt: Date,
  ): Promise<void> => {
    // A statement cannot touch the same conflict key twice: the last occurrence wins.
    const byObservation = new Map(observations.map((observation) => [observation.observationId, observation]));
    for (const rows of chunked([...byObservation.values()], UPSERT_CHUNK_SIZE)) {
      await db.insert(openaevAttackObservations)
        .values(rows.map((row) => ({ ...row, tenantId, connectorId, openaevTenantId, lastReportedAt: reportedAt })))
        .onConflictDoUpdate({
          target: [openaevAttackObservations.connectorId, openaevAttackObservations.observationId],
          set: {
            openaevTenantId,
            sourceAssetId: sql`excluded.source_asset_id`,
            scenarioId: sql`excluded.scenario_id`,
            attackPatternExternalId: sql`excluded.attack_pattern_external_id`,
            expectationType: sql`excluded.expectation_type`,
            simulationStartDate: sql`excluded.simulation_start_date`,
            simulationStatus: sql`excluded.simulation_status`,
            lastReportedAt: reportedAt,
          },
        });
    }
  },

  stampEvidenceWritten: async (
    { db }, connectorId: string, entries: Array<EvidenceWrittenEntry>, writtenAt: Date,
  ): Promise<void> => {
    // Documents sharing a set of platform types go in one statement: there are few distinct sets.
    const idsByPlatformTypes = new Map<string, { platformTypes: Array<string>, observationIds: Array<string> }>();
    for (const { observationId, platformTypes } of entries) {
      const sorted = [...new Set(platformTypes)].sort();
      const group = idsByPlatformTypes.get(JSON.stringify(sorted));
      if (group === undefined) {
        idsByPlatformTypes.set(JSON.stringify(sorted), { platformTypes: sorted, observationIds: [observationId] });
      } else {
        group.observationIds.push(observationId);
      }
    }
    for (const { platformTypes, observationIds } of idsByPlatformTypes.values()) {
      for (const ids of chunked(observationIds, UPSERT_CHUNK_SIZE)) {
        await db.update(openaevAttackObservations)
          .set({ evidenceWrittenAt: writtenAt, evidencePlatformTypes: platformTypes })
          .where(and(
            eq(openaevAttackObservations.connectorId, connectorId),
            inArray(openaevAttackObservations.observationId, ids),
          ));
      }
    }
  },

  /**
   * A document is superseded when the latest `FINISHED` start date of its (asset, scenario) is
   * strictly later than its own, or when it has none and a dated `FINISHED` document exists. The
   * window is computed over every row of the pair, so a pair is never split across chunks.
   */
  findCurrentObservationRows: async (
    { db, views }, connectorId: string, pairs: Array<ObservationPair>,
  ): Promise<Array<typeof openaevAttackObservations.$inferSelect>> => {
    const mirror = views.openaevAttackObservations;
    const rows: Array<typeof openaevAttackObservations.$inferSelect> = [];
    for (const batch of chunked(pairs, PAIR_CHUNK_SIZE)) {
      const withLatestFinished = db
        .select({
          tenantId: mirror.tenantId,
          connectorId: mirror.connectorId,
          openaevTenantId: mirror.openaevTenantId,
          observationId: mirror.observationId,
          sourceAssetId: mirror.sourceAssetId,
          scenarioId: mirror.scenarioId,
          attackPatternExternalId: mirror.attackPatternExternalId,
          expectationType: mirror.expectationType,
          simulationStartDate: mirror.simulationStartDate,
          simulationStatus: mirror.simulationStatus,
          lastReportedAt: mirror.lastReportedAt,
          evidenceWrittenAt: mirror.evidenceWrittenAt,
          evidencePlatformTypes: mirror.evidencePlatformTypes,
          latestFinishedStart: sql<Date | null>`max(case when ${mirror.simulationStatus} = 'FINISHED' then ${mirror.simulationStartDate} end)
            over (partition by ${mirror.sourceAssetId}, ${mirror.scenarioId})`.as('latest_finished_start'),
        })
        .from(mirror)
        .where(and(
          eq(mirror.connectorId, connectorId),
          sql`(${mirror.sourceAssetId}, ${mirror.scenarioId}) in (
            select * from unnest(
              ${sql.param(batch.map((pair) => pair.sourceAssetId))}::text[],
              ${sql.param(batch.map((pair) => pair.scenarioId))}::text[]
            )
          )`,
        ))
        .as('with_latest_finished');
      const current = await db
        .select({
          tenantId: withLatestFinished.tenantId,
          connectorId: withLatestFinished.connectorId,
          openaevTenantId: withLatestFinished.openaevTenantId,
          observationId: withLatestFinished.observationId,
          sourceAssetId: withLatestFinished.sourceAssetId,
          scenarioId: withLatestFinished.scenarioId,
          attackPatternExternalId: withLatestFinished.attackPatternExternalId,
          expectationType: withLatestFinished.expectationType,
          simulationStartDate: withLatestFinished.simulationStartDate,
          simulationStatus: withLatestFinished.simulationStatus,
          lastReportedAt: withLatestFinished.lastReportedAt,
          evidenceWrittenAt: withLatestFinished.evidenceWrittenAt,
          evidencePlatformTypes: withLatestFinished.evidencePlatformTypes,
        })
        .from(withLatestFinished)
        .where(sql`${withLatestFinished.latestFinishedStart} is null
          or ${withLatestFinished.simulationStartDate} >= ${withLatestFinished.latestFinishedStart}`);
      rows.push(...current);
    }
    return rows;
  },

  findObservationPairs: async (
    { db, views }, connectorId: string,
  ): Promise<Array<ObservationPair>> => db
    .selectDistinct({
      sourceAssetId: views.openaevAttackObservations.sourceAssetId,
      scenarioId: views.openaevAttackObservations.scenarioId,
    })
    .from(views.openaevAttackObservations)
    .where(eq(views.openaevAttackObservations.connectorId, connectorId)),

  findObservationPairsReportedSince: async (
    { db, views }, connectorId: string, openaevTenantId: string, since: Date,
  ): Promise<Array<ObservationPair>> => db
    .selectDistinct({
      sourceAssetId: views.openaevAttackObservations.sourceAssetId,
      scenarioId: views.openaevAttackObservations.scenarioId,
    })
    .from(views.openaevAttackObservations)
    .where(and(
      eq(views.openaevAttackObservations.connectorId, connectorId),
      eq(views.openaevAttackObservations.openaevTenantId, openaevTenantId),
      gte(views.openaevAttackObservations.lastReportedAt, since),
    )),

  deleteObservationRowsNotReportedSince: async (
    { db }, connectorId: string, openaevTenantId: string, since: Date,
  ): Promise<Array<ObservationPair>> => {
    const deleted = await db.delete(openaevAttackObservations)
      .where(and(
        eq(openaevAttackObservations.connectorId, connectorId),
        eq(openaevAttackObservations.openaevTenantId, openaevTenantId),
        lt(openaevAttackObservations.lastReportedAt, since),
      ))
      .returning();
    const distinct = new Map(deleted.map(({ sourceAssetId, scenarioId }) => [
      `${sourceAssetId}\u0000${scenarioId}`, { sourceAssetId, scenarioId },
    ]));
    return [...distinct.values()];
  },

  /**
   * `setWhere` is what keeps an unchanged inventory free: an asset already registered with the same
   * OpenAEV tenant and description route is not rewritten. `description_fetched_at` is never in the
   * `set`, so a changed asset keeps it.
   */
  upsertAssetRows: async (
    { db }, tenantId: string, connectorId: string, assets: Array<OpenaevAssetInput>,
  ): Promise<void> => {
    // A statement cannot touch the same conflict key twice: the last occurrence wins.
    const bySourceAsset = new Map(assets.map((asset) => [asset.sourceAssetId, asset]));
    for (const rows of chunked([...bySourceAsset.values()], UPSERT_CHUNK_SIZE)) {
      await db.insert(openaevAssets)
        .values(rows.map((row) => ({ ...row, tenantId, connectorId })))
        .onConflictDoUpdate({
          target: [openaevAssets.connectorId, openaevAssets.sourceAssetId],
          set: {
            openaevTenantId: sql`excluded.openaev_tenant_id`,
            needsDescriptionFetch: sql`excluded.needs_description_fetch`,
            isEndpoint: sql`excluded.is_endpoint`,
          },
          setWhere: sql`(${openaevAssets.openaevTenantId}, ${openaevAssets.needsDescriptionFetch}, ${openaevAssets.isEndpoint})
            is distinct from (excluded.openaev_tenant_id, excluded.needs_description_fetch, excluded.is_endpoint)`,
        });
    }
  },

  findSourceAssetIds: async (
    { db, views }, connectorId: string, openaevTenantId: string,
  ): Promise<Array<string>> => db
    .select({ sourceAssetId: views.openaevAssets.sourceAssetId })
    .from(views.openaevAssets)
    .where(and(
      eq(views.openaevAssets.connectorId, connectorId),
      eq(views.openaevAssets.openaevTenantId, openaevTenantId),
    ))
    .then((rows) => rows.map((row) => row.sourceAssetId)),

  /** The OpenAEV tenant of every asset the connector has registered. */
  findAssetTenants: async (
    { db, views }, connectorId: string,
  ): Promise<Array<{ sourceAssetId: string, openaevTenantId: string }>> => db
    .select({
      sourceAssetId: views.openaevAssets.sourceAssetId,
      openaevTenantId: views.openaevAssets.openaevTenantId,
    })
    .from(views.openaevAssets)
    .where(eq(views.openaevAssets.connectorId, connectorId)),

  deleteAssetRows: async (
    { db }, connectorId: string, openaevTenantId: string, sourceAssetIds: Array<string>,
  ): Promise<void> => {
    for (const ids of chunked(sourceAssetIds, UPSERT_CHUNK_SIZE)) {
      await db.delete(openaevAssets).where(and(
        eq(openaevAssets.connectorId, connectorId),
        eq(openaevAssets.openaevTenantId, openaevTenantId),
        inArray(openaevAssets.sourceAssetId, ids),
      ));
    }
  },

  findDescriptionCandidates: async (
    { db, views }, connectorId: string, openaevTenantId: string, fetchedBefore: Date, limit: number,
  ): Promise<Array<string>> => db
    .select({ sourceAssetId: views.openaevAssets.sourceAssetId })
    .from(views.openaevAssets)
    .where(and(
      eq(views.openaevAssets.connectorId, connectorId),
      eq(views.openaevAssets.openaevTenantId, openaevTenantId),
      eq(views.openaevAssets.needsDescriptionFetch, true),
      or(isNull(views.openaevAssets.descriptionFetchedAt), lt(views.openaevAssets.descriptionFetchedAt, fetchedBefore)),
    ))
    .orderBy(sql`${views.openaevAssets.descriptionFetchedAt} asc nulls first`, asc(views.openaevAssets.sourceAssetId))
    .limit(limit)
    .then((rows) => rows.map((row) => row.sourceAssetId)),

  /**
   * One row per (connector, attack stream document); a delivery older than the stored scan leaves it
   * alone, so a full walk replaying an old document never rolls the measurement back.
   */
  upsertScanMeasurementRows: async (
    { db }, tenantId: string, connectorId: string, rows: Array<ScanMeasurementInput>,
  ): Promise<void> => {
    // A statement cannot touch the same conflict key twice: the newest delivery of a document wins.
    const byKey = new Map<string, ScanMeasurementInput>();
    for (const row of rows) {
      const key = row.observationId;
      const kept = byKey.get(key);
      if (kept === undefined || kept.evaluatedAt.getTime() <= row.evaluatedAt.getTime()) {
        byKey.set(key, row);
      }
    }
    for (const chunk of chunked([...byKey.values()], UPSERT_CHUNK_SIZE)) {
      await db.insert(openaevScanMeasurements)
        .values(chunk.map((row) => ({ ...row, tenantId, connectorId, updatedAt: dbNow() })))
        .onConflictDoUpdate({
          target: [openaevScanMeasurements.connectorId, openaevScanMeasurements.observationId],
          set: {
            scenarioName: sql`excluded.scenario_name`,
            simulationId: sql`excluded.simulation_id`,
            injectId: sql`excluded.inject_id`,
            platformTypes: sql`excluded.platform_types`,
            result: sql`excluded.result`,
            evaluatedAt: sql`excluded.evaluated_at`,
            updatedAt: dbNow(),
          },
          setWhere: sql`excluded.evaluated_at >= ${openaevScanMeasurements.evaluatedAt}`,
        });
    }
  },

  findLastScan: async (
    { db, views }, supportingAssetId: string,
  ): Promise<LastScan | null> => {
    const scans = views.openaevScanMeasurements;
    const [row] = await db
      .select({
        evaluatedAt: scans.evaluatedAt,
        result: scans.result,
        scenarioId: scans.scenarioId,
        scenarioName: scans.scenarioName,
        platformTypes: scans.platformTypes,
      })
      .from(scans)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, scans.supportingAssetId))
      .where(and(eq(scans.supportingAssetId, supportingAssetId), countsForPatch({ db, views }, scans)))
      .orderBy(sql`${scans.evaluatedAt} desc`, asc(scans.scenarioId))
      .limit(1);
    return row ?? null;
  },

  countScanCoverage: async (
    { db, views }, recentSince: Date,
  ): Promise<ScanCoverageCounts> => {
    const scans = views.openaevScanMeasurements;
    const sources = views.assetEvidenceSources;
    // Any source that reads installed versions (a scanner, an EDR, a code scanner XTM One reads,
    // opencrq #713) looked at the asset too: its latest verdict on any of the asset's findings is a
    // scan, clean when it no longer reports the finding exposed.
    // bounded-by: the tenant view, the version-reading sources of the caller's tenant
    const versionReads = db.select({
      supportingAssetId: sql<string>`${views.assetEvidence.supportingAssetId}`.as('supporting_asset_id'),
      evaluatedAt: sql<Date>`coalesce(${sources.evaluatedAt}, ${sources.lastReportedAt})`.as('evaluated_at'),
      result: sql<string>`case when ${sources.isExposed} then 'findings' else 'clean' end`.as('result'),
    })
      .from(sources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, sources.assetEvidenceId))
      .where(and(eq(sources.readsVersion, true), isNull(sources.withdrawnAt)));
    // bounded-by: the tenant view, one row per (connector, asset, scenario) of the caller's tenant
    const scanReads = db.select({
      supportingAssetId: sql<string>`${scans.supportingAssetId}`.as('supporting_asset_id'),
      evaluatedAt: sql<Date>`${scans.evaluatedAt}`.as('evaluated_at'),
      result: sql<string>`${scans.result}`.as('result'),
    }).from(scans).where(countsForPatch({ db, views }, scans));
    const reads = unionAll(scanReads, versionReads).as('reads');
    // The latest read of each asset across its scans and sources decides whether it is clean. Counted
    // whole, never joined on a key: the aggregate reads every row of the subquery anyway.
    // bounded-by: the tenant views of both reads above
    const latest = db.selectDistinctOn([reads.supportingAssetId], {
      supportingAssetId: reads.supportingAssetId,
      evaluatedAt: reads.evaluatedAt,
      result: reads.result,
    })
      .from(reads)
      .orderBy(reads.supportingAssetId, sql`${reads.evaluatedAt} desc`)
      .as('latest_scan');
    const [counts] = await db
      .select({
        scanned: sql<number>`count(*)`.mapWith(Number),
        recent: sql<number>`count(*) filter (where ${latest.evaluatedAt} >= ${recentSince})`.mapWith(Number),
        recentClean: sql<number>`count(*) filter (where ${latest.evaluatedAt} >= ${recentSince} and ${latest.result} = 'clean')`.mapWith(Number),
      })
      .from(latest);
    const [known] = await db
      .select({ known: sql<number>`count(*)`.mapWith(Number) })
      .from(views.openaevAssets);
    return {
      known: known?.known ?? 0,
      scanned: counts?.scanned ?? 0,
      recent: counts?.recent ?? 0,
      recentClean: counts?.recentClean ?? 0,
    };
  },

  /** A test counts once per scenario it ran in, a finding no test reported on once. */
  findStoredPosture: async (
    findings, supportingAssetId: string,
  ): Promise<StoredPostureCounts | null> => {
    const { db, views } = findings;
    const fromOpenaev = db.select({ assetEvidenceId: views.assetEvidenceSources.assetEvidenceId })
      .from(views.assetEvidenceSources)
      .innerJoin(views.integrationSettings, and(
        eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId),
        eq(views.integrationSettings.source, 'openaev'),
      ));
    const tally = async (counted: RepositoryContext['views'], untested?: SQL) => {
      const exposed = counted.assetEvidence.latestVerdictExposed;
      const [row] = await db
        .select({
          success: sql<number>`count(*) filter (where ${exposed} = false)`.mapWith(Number),
          failed: sql<number>`count(*) filter (where ${exposed} = true)`.mapWith(Number),
        })
        .from(counted.assetEvidence)
        .where(and(
          eq(counted.assetEvidence.supportingAssetId, supportingAssetId),
          isNotNull(exposed),
          inArray(counted.assetEvidence.id, fromOpenaev),
          untested,
        ));
      return { success: row?.success ?? 0, failed: row?.failed ?? 0 };
    };
    const tested = await tally(viewsByTestRun(findings));
    const untested = await tally(views, notExists(db.select({ id: views.assetEvidenceSources.id }).from(views.assetEvidenceSources).where(and(
      eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id),
      isNotNull(views.assetEvidenceSources.result),
    ))));
    const row = { success: tested.success + untested.success, failed: tested.failed + untested.failed };
    return row.success + row.failed > 0 ? row : null;
  },

  stampDescriptionsFetched: async (
    { db }, connectorId: string, sourceAssetIds: Array<string>, fetchedAt: Date,
  ): Promise<void> => {
    for (const ids of chunked(sourceAssetIds, UPSERT_CHUNK_SIZE)) {
      await db.update(openaevAssets)
        .set({ descriptionFetchedAt: fetchedAt })
        .where(and(
          eq(openaevAssets.connectorId, connectorId),
          inArray(openaevAssets.sourceAssetId, ids),
        ));
    }
  },

  deleteSnapshotState: async ({ db }, connectorId: string): Promise<void> => {
    await db.delete(openaevSyncStreams).where(and(eq(openaevSyncStreams.connectorId, connectorId), inArray(openaevSyncStreams.stream, [...OPENAEV_STREAMS])));
    await db.delete(openaevAttackObservations).where(eq(openaevAttackObservations.connectorId, connectorId));
  },

  /** A page of the observations of this connector still waiting for their link, oldest key first. */
  findPendingLinks: ({ db, views }, connectorId: string, limit: number) =>
    db.select({
      assetEvidenceSourceId: views.openaevPendingLinks.assetEvidenceSourceId,
      openaevTenantId: views.openaevPendingLinks.openaevTenantId,
      injectId: views.openaevPendingLinks.injectId,
      simulationId: views.openaevPendingLinks.simulationId,
      findingId: views.openaevPendingLinks.findingId,
      findingsTab: views.openaevPendingLinks.findingsTab,
    })
      .from(views.openaevPendingLinks)
      .where(eq(views.openaevPendingLinks.connectorId, connectorId))
      .orderBy(asc(views.openaevPendingLinks.assetEvidenceSourceId))
      .limit(limit),

  deletePendingLinks: async ({ db }, connectorId: string, assetEvidenceSourceIds: ReadonlyArray<string>): Promise<void> => {
    if (assetEvidenceSourceIds.length === 0) {
      return;
    }
    await db.delete(openaevPendingLinks).where(and(
      eq(openaevPendingLinks.connectorId, connectorId),
      inArray(openaevPendingLinks.assetEvidenceSourceId, [...assetEvidenceSourceIds]),
    ));
  },

  /** Records each run once; a run already recorded is left as it is. */
  insertCheckRuns: async ({ db }, tenantId: string, connectorId: string, runs: ReadonlyArray<CheckRunInput>): Promise<void> => {
    const named = runs.filter((run) => run.injectId !== null || run.simulationId !== null);
    for (const chunk of chunked(named, UPSERT_CHUNK_SIZE)) {
      await db.insert(openaevCheckRuns)
        .values(chunk.map((run) => ({ ...run, tenantId, connectorId })))
        .onConflictDoNothing();
    }
  },

  deleteConnectorState: async ({ db }, connectorId: string): Promise<void> => {
    await db.delete(openaevCheckRuns).where(eq(openaevCheckRuns.connectorId, connectorId));
    await db.delete(openaevPendingLinks).where(eq(openaevPendingLinks.connectorId, connectorId));
    await db.delete(openaevSyncStreams).where(eq(openaevSyncStreams.connectorId, connectorId));
    await db.delete(openaevAttackObservations).where(eq(openaevAttackObservations.connectorId, connectorId));
    await db.delete(openaevAssets).where(eq(openaevAssets.connectorId, connectorId));
    await db.delete(openaevScanMeasurements).where(eq(openaevScanMeasurements.connectorId, connectorId));
  },
});
