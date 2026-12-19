import { newError, StructuredError } from '@app/utils';
import { uuidv7 } from 'uuidv7';
import type {
  AiTargetModality,
  AiTargetProvider,
  AssetCategory,
  AssetCriticality,
  assetEvidenceVerdicts,
  AssetManualAttribute,
  AssetSortKey,
  AssetSourceOrigin,
  AssetSubcategory,
  CloudProvider,
  EndpointArch,
  ExpectationType,
  supportingAssetAiTargetProperties,
  SupportingAssetExposure,
  supportingAssetIdentityProperties,
  supportingAssetMachineProperties,
  supportingAssetSources,
} from './schema';
import type { AffectedAssetsFlaw, AffectedAssetSortKey, AssetCriticalityRule, AssetIdentityProvider, AssetRelationKind, AssetRelationSource, DismissalReasonCode, DismissalType, EvidenceActivityScope, EvidenceHistoryOrigin, EvidenceSourceOrigin, FindingSourcePushIdentity, MisconfigurationCheck, MisconfigurationKind, ObservationSource, OutsideSourceType } from './constants';
import type { EvidenceActivityDay } from './evidence-activity';
import type { ExtractPublicFromDef, InferRepository, ServiceContext } from '../../registry';
import type { AssetManualValue, AssetObservation, AssetObservationProperties, ConnectorAssetInput, ConnectorAssetProperties, ManualAssetProperties, PushedAssetInput, PushedEvidenceInput, ReportedSoftware } from './types';
import type { IdentityFamily } from './identity-families';
import type { FindingStateRow, HandEntryStanding, SourceStanding } from './finding-state';
import type { DependencyCandidateScope } from './repository';
import type { DisplayedTag, TagMergeRefusal } from './tag-merge';
import type { AssetOwnerSource, OwnerDecision } from './owner-resolution';
import type { PushedAssetGroup } from './asset-group-resolution';
import type { DedupeAsset } from './dedupe-plan';
import type { ObservationAnswer, ObservationMessage, SentAsset, ValidObservationClosing, ValidObservationMessage } from './observation-message';
import type { AssetHintMatch, NormalizedAssetHints } from './asset-hints';
import type { FindingColumns } from './observation-finding';
import type { ObservationActor, ObservationJournalValue } from './observation-journal';
import type { StoredMetadataEntry } from './observation-metadata';
import type { ObservationEffectRow, ObservationRuleEffectRow, ObservationStandardRow, ObservationTechniqueRow } from './observation-effects';
import type { EventOrigin } from '../../security';
import { isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { originServiceAccountId, originUserId, requireTenantId } from '../../security';
import { cveService } from '../cve/service';
import { findingSourcesService } from '../finding-sources/service';
import { organizationsService } from '../organizations/service';
import { techniqueMappingService } from '../technique-mapping/service';
import { identityFamilyOf } from './identity-families';
import { planAssetDedupe } from './dedupe-plan';
import { normalizeApplicationName, normalizeApplicationUrl } from './matchers/application';
import { DISMISSAL_REASON_CODES_BY_TYPE, EVIDENCE_ACTIVITY_DAYS, NO_SOURCE_NAMES, REPORTED_WEAKNESS, SUBCATEGORY_TO_CATEGORY, UNPUSHED_SOURCE_TYPES, UNRECOGNISED_LINE_KIND } from './constants';
import { calendarDayIn, countSpansByDay, daysEndingOn } from './evidence-activity';
import { supportingAssetsRepository } from './repository';
import { ASSET_EVIDENCE_KEY, ASSET_EVIDENCE_UNIQUE, MANUAL_OBSERVATION_UNIQUE, TAG_NAME_UNIQUE } from './schema';
import { normalizeAiTargetProperties, normalizeEndpointUrl, normalizeHostname, normalizeIdentifier, normalizeIdentityProperties, normalizeMachineProperties, normalizeMacs, normalizeSid } from './normalization';
import { buildAssetIdentityIndex } from './asset-identity';
import { assetHintIdentities, matchAssetHints, readAssetHints } from './asset-hints';
import { compareFindingKeys } from './finding-lock-order';
import { deriveFindingRow, isEntryRow, standingOfObservation } from './finding-state';
import { observationScope } from './observation-reading';
import { exposureOf, findingIsTest, observationResult, observationStatus } from './observation-status';
import { isClosingStatus, isObservationClosing, observationClosingSchema, parseObservationMessage } from './observation-message';
import { latestObservation, observationEffect } from './observation-ordering';
import { decodeObservationJournalValue, journalOfMessage, observationActorOf, personActor } from './observation-journal';
import { sourceWordsOf } from './observation-wording';
import { storedMetadataOf } from './observation-metadata';
import { loggedVerdicts, supersedes } from './verdict-history';
import { effectIdsOf, hasIgnoredEffects, observationEffectsOf, observationStandardsOf } from './observation-effects';
import { fitObservationMessage } from './message-bounds';
import { manualClosingMessages, manualEntryMessages } from './manual-entry';
import { isPlatformSeedRunning } from './seed-replay';
import { attackReferenceIdsOf, findingColumnsOf } from './observation-finding';
import { XTM_ONE_REGISTRATION } from './finding-source-registration';
import { definitionTestsDiffer, findingDefinitionOfMessage, mappingSubjectOfMessage } from './finding-definition';
import { XTM_ONE_SOURCE, xtmOneFindingId, xtmOnePushAnswers, xtmOnePushMessages, xtmOneReason, xtmOneWithdrawalAnswers, xtmOneWithdrawalMessages } from './xtm-one-adapter';
import { resolveAssetAttributes, resolveDerivedName, resolveObservationProperties } from './attribute-resolution';
import { computeCriticalityLifts, diffCriticalityLifts, toReprojectionBatches } from './criticality-lift';
import { assembleManagedTags, checkTagMerge, displayAssetTags, resolveTagRoot, subtreeAssetCounts } from './tag-merge';
import { normalizeManualTagNames, resolveTagOrigin } from './tag-resolution';
import { decideOwnerWrite, resolveOwner } from './owner-resolution';
import { diffMemberships, matchPushedGroup, normalizePushedGroups } from './asset-group-resolution';

// PostgreSQL limit: 65535 params per query. With ~10 cols per row, 1000 rows stays safe.
const BATCH_CHUNK_SIZE = 1000;

/** Findings or definitions the purge reads, locks and deletes in one transaction. */
const PURGE_PAGE_SIZE = 1000;

/**
 * Takes what failed when a push's call was recorded, after its observations committed: the push
 * stands, since an error would have XTM One retry what already applied.
 */
export type RecordingFailureHandler = (error: unknown) => void;

const ignoreRecordingFailure: RecordingFailureHandler = () => undefined;

export class EvidenceAlreadyExistsError extends StructuredError {
  override readonly name: string = 'EvidenceAlreadyExistsError';

  override readonly reason: string = 'EVIDENCE_ALREADY_EXISTS';

  constructor() {
    super('This evidence already exists', { data: {} });
  }
}

/** A statement a source may not send: it closes its observations itself, or is not registered. */
export class StatementRefusedError extends StructuredError {
  override readonly name: string = 'StatementRefusedError';

  constructor(reason: 'closes_itself' | 'unregistered') {
    super('This source may not send a statement', { data: { reason } });
  }
}

/** Only an open observation entered by hand is closed by hand. */
export class NoOpenHandEntryError extends StructuredError {
  override readonly name: string = 'NoOpenHandEntryError';

  override readonly reason: string = 'NO_OPEN_HAND_ENTRY';

  constructor() {
    super('This finding holds no open observation entered by hand', { data: {} });
  }
}

// A finding the caller cannot read answers as one that names nothing. It is locked, so its own
// markings cannot change before the row is written.
const refusingUnreadableEvidence = async (
  lock: () => PromiseLike<ReadonlyArray<unknown>>,
  write: () => PromiseLike<unknown>,
): Promise<void> => {
  if ((await lock()).length === 0) {
    throw newError('Evidence not found');
  }
  await write();
};

// Enforces the mutual-exclusivity invariant backed by the `asset_evidence_fk_exclusive_chk`
// DB constraint: exactly one of cveId, a test (its technique or its cell's control), misconfigurationKind
// or checkName is set, expectationType goes with a technique alone, and a misconfiguration names its
// check. A misconfiguration is also one `finding_definition_of` can file, which the database refuses
// otherwise.
const assertValidEvidenceFinding = (row: {
  cveId: string | null,
  mitreTechniqueId: string | null,
  expectationType: ExpectationType | null,
  attackCapabilityId?: string | null,
  misconfigurationCheck?: MisconfigurationCheck | null,
  misconfigurationKind?: MisconfigurationKind | null,
  misconfigurationDetail?: string | null,
  checkName?: string | null,
}) => {
  const misconfigured = Boolean(row.misconfigurationKind);
  const tested = Boolean(row.mitreTechniqueId) || Boolean(row.attackCapabilityId);
  if ([Boolean(row.cveId), tested, misconfigured, Boolean(row.checkName)].filter(Boolean).length !== 1) {
    throw newError('assetEvidence: exactly one of cveId, a test, misconfigurationKind or checkName must be set');
  }
  if (!row.mitreTechniqueId && row.expectationType !== null) {
    throw newError('assetEvidence: expectationType must be null unless mitreTechniqueId is set');
  }
  if (row.mitreTechniqueId && !row.expectationType) {
    throw newError('assetEvidence: expectationType must be set when mitreTechniqueId is set');
  }
  if (misconfigured !== Boolean(row.misconfigurationCheck)
    || (!misconfigured && (row.misconfigurationDetail ?? null) !== null)) {
    throw newError('assetEvidence: a misconfiguration carries its check, and only a misconfiguration carries a check or a detail');
  }
  if (row.misconfigurationCheck === 'tls-pqc' && row.misconfigurationKind !== UNRECOGNISED_LINE_KIND) {
    throw newError('assetEvidence: a tls-pqc misconfiguration is a line its check does not recognise');
  }
  if (row.misconfigurationCheck === REPORTED_WEAKNESS.check && !row.misconfigurationDetail?.trim()) {
    throw newError('assetEvidence: a weakness finding names its weakness in its detail');
  }
};

// Mirrors the `asset_evidence_uq` DB unique constraint.
const evidenceUniqueKey = (row: { supportingAssetId: string, definitionId: string }): string =>
  JSON.stringify(ASSET_EVIDENCE_KEY.map(({ column }) => row[column]));

/**
 * One re-report of an observation message, filed on its finding: the finding's columns, read from
 * the message, and the message itself, which holds what the observation stores.
 */
type BulkEvidenceRow = FindingColumns & {
  id: string,
  supportingAssetId: string,
  /** Null for a test that ran and could not tell (`exposureOf`). */
  isExposed: boolean | null,
  /** When the source observed it. Required, or the verdict log and the source would date it differently. */
  evaluatedAt: Date,
  /** Null on an XTM One push, which names no connector of this instance (`origin` `xtm_one`), and on an outside source. */
  connectorId: string | null,
  sourceFindingId: string,
  /** The campaign the message names, which with the source and its id keys the observation. */
  campaignId: string | null,
  origin: EvidenceSourceOrigin,
  /** The source of a row no connector names: an outside source, or `manual` for a person. */
  source?: OutsideSourceType,
  createdBy?: string,
  reason: string | null,
  message: ValidObservationMessage,
  /**
   * What the message's `software`, `metadata` and `effects` write on its observation, a key it does
   * not send read as an empty list. Absent for a message older than the one held, which leaves the held ones.
   */
  software?: ReadonlyArray<ReportedSoftware>,
  metadata?: ReadonlyArray<StoredMetadataEntry>,
  effects?: ReadonlyArray<ObservationEffectRow>,
  techniques?: ReadonlyArray<ObservationTechniqueRow>,
  standards?: ReadonlyArray<ObservationStandardRow>,
  /** Older than the message its observation holds: it dates the observation and changes nothing it carries. */
  older?: boolean,
};

/** A re-report with the definition its batch filed it under, which with its asset names its finding. */
type FiledEvidenceRow = BulkEvidenceRow & { definitionId: string, ruleEffects: ReadonlyArray<ObservationRuleEffectRow> | undefined };

type UpsertedEvidenceRow = {
  id: string,
  isNew: boolean,
  supportingAssetId: string,
  definitionId: string,
  cveId: string | null,
};

type EvidenceSourceRefs = {
  sourceScenarioId: string | null,
  sourceScenarioName: string | null,
};

const evidenceSourceRefsOf = ({ message, sourceScenarioId }: BulkEvidenceRow): EvidenceSourceRefs => ({
  sourceScenarioId: sourceScenarioId ?? null,
  sourceScenarioName: message.provenance?.campaign?.name ?? null,
});

const sameEvidenceSourceRefs = (a: EvidenceSourceRefs, b: EvidenceSourceRefs): boolean =>
  a.sourceScenarioId === b.sourceScenarioId && a.sourceScenarioName === b.sourceScenarioName;

const dedupeEvidenceByMostRecent = (evidences: Array<FiledEvidenceRow>): Array<FiledEvidenceRow> => {
  const mostRecentByKey = new Map<string, FiledEvidenceRow>();
  for (const evidence of evidences) {
    const key = evidenceUniqueKey(evidence);
    const current = mostRecentByKey.get(key);
    if (!current || supersedes(evidence, current)) {
      mostRecentByKey.set(key, evidence);
    }
  }
  return [...mostRecentByKey.values()];
};

// One source row per (finding, connector, source finding id, campaign), the key the source upsert
// conflicts on: two sources of one connector reporting the same finding, such as two of its assets
// folded onto one, each keep their own row.
const dedupeSourcesByMostRecent = (evidences: Array<FiledEvidenceRow>): Array<FiledEvidenceRow> => {
  const mostRecentByKey = new Map<string, FiledEvidenceRow>();
  for (const evidence of evidences) {
    const key = JSON.stringify([evidenceUniqueKey(evidence), evidence.connectorId, evidence.sourceFindingId, evidence.campaignId]);
    const current = mostRecentByKey.get(key);
    if (!current || supersedes(evidence, current)) {
      mostRecentByKey.set(key, evidence);
    }
  }
  return [...mostRecentByKey.values()];
};

const sourceKey = (assetEvidenceId: string, connectorId: string | null, sourceFindingId: string | null, campaignId: string | null) =>
  JSON.stringify([assetEvidenceId, connectorId, sourceFindingId, campaignId]);

/** The exposure an observation agreeing with a finding's sync cause reports. */
const exposureOfOrigin = (origin: EvidenceHistoryOrigin): boolean | null => {
  if (origin === 'undetermined') {
    return null;
  }
  return origin === 'exposed' || origin === 'entered';
};

type SourceStandingRow = { id: string, isExposed: boolean | null, evaluatedAt: Date | null };

const buildVerdictChanges = (params: {
  evidences: Array<FiledEvidenceRow>,
  upsertedByKey: ReadonlyMap<string, UpsertedEvidenceRow>,
  standings: ReadonlyMap<string, SourceStandingRow>,
  tenantId: string,
  now: Date,
}): Array<typeof assetEvidenceVerdicts.$inferInsert> => {
  const observationsBySource = new Map<string, { assetEvidenceId: string, rows: Array<BulkEvidenceRow> }>();
  for (const evidence of params.evidences) {
    const upserted = params.upsertedByKey.get(evidenceUniqueKey(evidence));
    if (!upserted) {
      continue;
    }
    const key = sourceKey(upserted.id, evidence.connectorId, evidence.sourceFindingId, evidence.campaignId);
    const entry = observationsBySource.get(key) ?? { assetEvidenceId: upserted.id, rows: [] };
    entry.rows.push(evidence);
    observationsBySource.set(key, entry);
  }

  return [...observationsBySource].flatMap(([key, { assetEvidenceId, rows }]) => loggedVerdicts(rows, params.standings.get(key)).map((row) => ({
    id: uuidv7(),
    tenantId: params.tenantId,
    assetEvidenceId,
    connectorId: row.connectorId,
    sourceFindingId: row.sourceFindingId,
    isExposed: row.isExposed,
    observedAt: row.evaluatedAt,
    recordedAt: params.now,
    campaignId: row.campaignId,
  })));
};

type SupportingAssetsRepo = InferRepository<typeof supportingAssetsRepository>;

/**
 * A write the platform seed dates in the past: it reads as received at `at`, the finding's creation,
 * its history, its verdicts and its observations' last report included. Nobody else writes a
 * platform being seeded, so the seed's steps may share its one transaction, which a live writer's
 * may not (`claimFindingLocks`).
 */
interface SeedReplay {
  readonly at: Date,
}

/** Refuses a dated write outside the platform seed (`runAsPlatformSeed`), the only writer it is safe for. */
const seedReplayOf = (replay: SeedReplay | undefined): SeedReplay | undefined => {
  if (replay !== undefined && !isPlatformSeedRunning()) {
    throw newError('Only the platform seed dates a finding write in the past');
  }
  return replay;
};

/**
 * Refuses a step locking findings in a transaction that already locked or wrote one: each
 * step takes its set in the one order (`compareFindingKeys`), but a set taken while the transaction
 * holds another finding is out of that order, so the transaction can deadlock with another writer.
 * `atomic` joins an outer transaction, so this would otherwise go unnoticed until it deadlocks under
 * concurrency.
 */
const claimFindingLocks = async (repo: SupportingAssetsRepo, replay: SeedReplay | undefined): Promise<void> => {
  if (replay === undefined && await repo.holdsFindingLocks()) {
    throw newError('A transaction locks findings in one step, and this one already holds some');
  }
};

/**
 * Appends, dated `now`, the history row each finding's observations call for (`deriveFindingRow`,
 * read from their stored status), over the given findings, or over the findings of the given assets
 * the caller holds locked. A finding left with no observation at all is retired. Returns the rows
 * written, each with the state its finding held before.
 */
const rederiveFindings = async (
  repo: SupportingAssetsRepo,
  tenantId: string,
  scope: { assetIds: Array<string>, lockedIds: ReadonlySet<string> } | { evidenceIds: Array<string> },
  retirementReason: string | null,
  now: Date,
) => {
  const ids = 'assetIds' in scope ? scope.assetIds : scope.evidenceIds;
  const sourcesByEvidenceId = new Map<string, Array<SourceStanding>>();
  const handEntryByEvidenceId = new Map<string, HandEntryStanding>();
  for (let i = 0; i < ids.length; i += BATCH_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + BATCH_CHUNK_SIZE);
    for (const source of await repo.findEvidenceSourceVerdicts('assetIds' in scope ? { assetIds: chunk } : { evidenceIds: chunk })) {
      // A finding a sync created after the lock is not held, and its sync derived it already.
      if ('lockedIds' in scope && !scope.lockedIds.has(source.assetEvidenceId)) {
        continue;
      }
      const sources = sourcesByEvidenceId.get(source.assetEvidenceId) ?? [];
      if (source.origin === 'manual') {
        handEntryByEvidenceId.set(source.assetEvidenceId, { open: source.status === 'open', by: source.createdBy });
      } else {
        sources.push(standingOfObservation(source));
      }
      sourcesByEvidenceId.set(source.assetEvidenceId, sources);
    }
  }
  const unobserved = ('lockedIds' in scope ? [...scope.lockedIds] : scope.evidenceIds).filter((id) => !sourcesByEvidenceId.has(id));

  const evidenceIds = [...sourcesByEvidenceId.keys(), ...unobserved];
  const latestByEvidenceId = new Map<string, FindingStateRow & { id: string }>();
  const handedBackAtByEvidenceId = new Map<string, Date>();
  for (let i = 0; i < evidenceIds.length; i += BATCH_CHUNK_SIZE) {
    const chunk = evidenceIds.slice(i, i + BATCH_CHUNK_SIZE);
    for (const row of await repo.findLatestStatesByEvidenceIds(chunk)) {
      latestByEvidenceId.set(row.assetEvidenceId, row);
    }
    for (const row of await repo.findLatestResetsByEvidenceIds(chunk)) {
      handedBackAtByEvidenceId.set(row.assetEvidenceId, row.stateChangedAt);
    }
  }
  const personRowIds = evidenceIds.filter((id) => latestByEvidenceId.get(id)?.origin === 'user' && handEntryByEvidenceId.has(id));
  const firstRowIdByEvidenceId = new Map<string, string>();
  for (let i = 0; i < personRowIds.length; i += BATCH_CHUNK_SIZE) {
    for (const row of await repo.findFirstHistoryRows(personRowIds.slice(i, i + BATCH_CHUNK_SIZE))) {
      firstRowIdByEvidenceId.set(row.assetEvidenceId, row.id);
    }
  }

  const written = evidenceIds.flatMap((assetEvidenceId) => {
    const latest = latestByEvidenceId.get(assetEvidenceId) ?? null;
    const derived = deriveFindingRow({
      sources: sourcesByEvidenceId.get(assetEvidenceId) ?? [],
      latest,
      latestIsFirstRow: latest !== null && firstRowIdByEvidenceId.get(assetEvidenceId) === latest.id,
      handEntry: handEntryByEvidenceId.get(assetEvidenceId) ?? null,
      handedBackAt: handedBackAtByEvidenceId.get(assetEvidenceId) ?? null,
      retirementReason,
      now,
    });
    return derived === null ? [] : [{
      row: {
        id: uuidv7(),
        tenantId,
        assetEvidenceId,
        stateChangedAt: now,
        observedAt: derived.observedAt,
        state: derived.state,
        reason: derived.reason,
        changedByUserId: derived.changedByUserId ?? null,
        origin: derived.origin,
      },
      previousState: latest?.state ?? null,
    }];
  });
  for (let i = 0; i < written.length; i += BATCH_CHUNK_SIZE) {
    await repo.insertEvidenceHistoryBatch(written.slice(i, i + BATCH_CHUNK_SIZE).map(({ row }) => row));
  }
  return written;
};

type EvidenceWriteContext = Omit<
  ServiceContext<
    InferRepository<typeof supportingAssetsRepository>,
    { techniqueMapping: ExtractPublicFromDef<typeof techniqueMappingService> }
  >,
  'atomic'
>;

/** Files the re-reports, and returns the ids of those whose `tests` differ from what their definition already holds. */
const upsertEvidenceBatch = async (
  { repo, deps, eventOrigin }: EvidenceWriteContext,
  evidences: Array<BulkEvidenceRow>,
  replay: SeedReplay | undefined,
  actor: ObservationActor,
): Promise<Set<string>> => {
  if (!('tenantId' in eventOrigin)) {
    throw newError('Tenant context required');
  }
  for (const row of evidences) {
    assertValidEvidenceFinding(row);
  }
  await claimFindingLocks(repo, replay);
  const connectorSources = await repo.findConnectorSources([...new Set(evidences.flatMap((e) => (e.connectorId === null ? [] : [e.connectorId])))]);
  const sourceOf = (e: BulkEvidenceRow): ObservationSource =>
    e.source ?? (e.origin === 'xtm_one' ? 'xtm_one' as const : connectorSources.get(e.connectorId ?? '') ?? 'unknown');
  // Before anything is written, so no reader sees a definition, a finding or an observation without
  // what the rules add to it.
  const entering = evidences.filter((e) => e.older !== true);
  const ruleEffects = await repo.matchMappingRules(
    eventOrigin.tenantId,
    entering.map((e) => ({ ...mappingSubjectOfMessage(e.message), source: sourceOf(e) })),
  );
  const ruleEffectsOf = new Map(entering.map((e, index) => [e, ruleEffects.get(index) ?? []]));
  const techniqueNames = await repo.findTechniqueNamesByExternalIds(attackReferenceIdsOf(evidences.map((e) => e.message)).techniques);
  const filings = evidences.flatMap((e) => {
    const definition = findingDefinitionOfMessage(e.message, e, techniqueNames);
    return definition === null ? [] : [{ findingId: e.id, definition }];
  });
  const definitions = await repo.fileFindingDefinitions(eventOrigin.tenantId, filings);
  const testsDiffer = new Set(filings.flatMap(({ findingId, definition }) => {
    const held = definitions.get(findingId);
    return held !== undefined && definitionTestsDiffer(held, definition) ? [findingId] : [];
  }));
  const filed: Array<FiledEvidenceRow> = evidences.map((e) => {
    const definitionId = definitions.get(e.id)?.id;
    if (definitionId === undefined) {
      throw newError('assetEvidence: a finding is filed under a definition');
    }
    return { ...e, definitionId, ruleEffects: ruleEffectsOf.get(e) };
  });
  // Collapse duplicates targeting the same DB row before the upsert: Postgres rejects a
  // batch INSERT ... ON CONFLICT that targets the same row twice. Keep the most recent
  // evaluatedAt among duplicates. The upsert locks its rows in batch order, so the batch is sorted
  // into the one order findings are locked in (`compareFindingKeys`).
  const dedupedForUpsert = dedupeEvidenceByMostRecent(filed).toSorted(compareFindingKeys);

  const upsertResults: Array<UpsertedEvidenceRow> = [];
  for (let i = 0; i < dedupedForUpsert.length; i += BATCH_CHUNK_SIZE) {
    const chunk = dedupedForUpsert.slice(i, i + BATCH_CHUNK_SIZE);
    const results = await repo.upsertAssetEvidenceBatch(chunk.map((e) => ({
      id: e.id,
      supportingAssetId: e.supportingAssetId,
      tenantId: eventOrigin.tenantId,
      cveId: e.cveId,
      mitreTechniqueId: e.mitreTechniqueId,
      expectationType: e.expectationType,
      securityPlatformType: e.securityPlatformType,
      misconfigurationCheck: e.misconfigurationCheck,
      misconfigurationKind: e.misconfigurationKind,
      misconfigurationDetail: e.misconfigurationDetail,
      attackCapabilityId: e.attackCapabilityId,
      attackFunction: e.attackFunction,
      attackTechnique: e.attackTechnique,
      attackProcedureId: e.attackProcedureId,
      checkName: e.checkName,
      evaluatedAt: e.evaluatedAt,
      ...evidenceSourceRefsOf(e),
      userId: e.createdBy ?? null,
      definitionId: e.definitionId,
      createdAt: replay?.at,
    })));
    upsertResults.push(...results);
  }
  // Resolves every original evidence row (including duplicates collapsed above) to its
  // real DB id, which on conflict differs from the id we attempted to insert.
  const upsertedByKey = new Map(upsertResults.map((r) => [evidenceUniqueKey(r), r]));
  const evidenceIds = upsertResults.map((r) => r.id);

  const standings = new Map<string, Awaited<ReturnType<SupportingAssetsRepo['findEvidenceSourceStandings']>>[number]>();
  for (let i = 0; i < evidenceIds.length; i += BATCH_CHUNK_SIZE) {
    for (const row of await repo.findEvidenceSourceStandings(evidenceIds.slice(i, i + BATCH_CHUNK_SIZE))) {
      standings.set(sourceKey(row.assetEvidenceId, row.connectorId, row.sourceFindingId, row.campaignId), row);
    }
  }
  const now = replay?.at ?? new Date();
  const verdictRows = buildVerdictChanges({ evidences: filed, upsertedByKey, standings, tenantId: eventOrigin.tenantId, now });

  // Per-source observation: one row per canonical finding for this connector's own sync,
  // carrying its own first/last seen and reported severity (CAP-4/CAP-5).
  const sourceReports = dedupeSourcesByMostRecent(filed).flatMap((e) => {
    const upserted = upsertedByKey.get(evidenceUniqueKey(e));
    if (!upserted) {
      return [];
    }
    const { origin, message } = e;
    const test = findingIsTest(e);
    return [{ software: e.software, metadata: e.metadata, standards: e.standards, effects: e.effects, techniques: e.techniques, ruleEffects: e.ruleEffects, older: e.older === true, definitionId: e.definitionId, row: {
      id: uuidv7(),
      tenantId: eventOrigin.tenantId,
      assetEvidenceId: upserted.id,
      connectorId: e.connectorId,
      sourceFindingId: e.sourceFindingId,
      campaignId: e.campaignId,
      origin,
      source: sourceOf(e),
      status: observationStatus({ test, withdrawn: false, exposed: e.isExposed === true, reporting: true }),
      result: observationResult(test, e.isExposed),
      observedAt: e.evaluatedAt,
      subSource: message.subSource ?? null,
      // A source reads versions when it sends the installed one.
      readsVersion: message.versions?.read ?? (message.versions?.installed !== undefined && message.versions.installed !== null),
      createdBy: e.createdBy ?? null,
      withdrawnAt: null,
      scope: message.scope ?? '',
      isExposed: e.isExposed === true,
      reason: e.reason,
      link: message.provenance?.link ?? null,
      campaignName: message.provenance?.campaign?.name ?? null,
      reportedDescription: message.subject.description ?? null,
      reportedSeverity: message.severity?.reported ?? null,
      severityLevel: message.severity?.level ?? null,
      cvssScore: message.severity?.cvss ?? null,
      remediation: message.remediation ?? null,
      tags: message.tags?.length ? [...message.tags] : null,
      reportedCweIds: message.subject.cwe?.length ? [...message.subject.cwe] : null,
      installedVersion: message.versions?.installed ?? null,
      fixedVersion: message.versions?.fixed ?? null,
      fixAvailable: message.versions?.fixAvailable ?? null,
      firstSeenAt: e.evaluatedAt,
      lastSeenAt: e.evaluatedAt,
      // The sync clock, never the connector's evaluation time: this is what the derived state
      // compares against the mark of the run that walked the asset.
      lastReportedAt: now,
      evaluatedAt: e.evaluatedAt,
    } }];
  });
  const heldOf = ({ row }: (typeof sourceReports)[number]) => standings.get(sourceKey(row.assetEvidenceId, row.connectorId, row.sourceFindingId, row.campaignId));
  // An observation's first message is journaled by its sender line alone, what it carries included.
  const observationOf = (report: (typeof sourceReports)[number]) => ({
    assetEvidenceId: report.row.assetEvidenceId,
    connectorId: report.row.connectorId,
    sourceFindingId: report.row.sourceFindingId,
    campaignId: report.row.campaignId,
    journalAt: heldOf(report) === undefined ? null : report.row.observedAt,
  });
  const effectWrites = (reports: typeof sourceReports) => ({
    rules: reports.flatMap((report) => (report.older || report.ruleEffects === undefined ? [] : [{ ...observationOf(report), effects: report.ruleEffects }])),
    sources: reports.flatMap((report) => (report.older || report.effects === undefined ? [] : [{ ...observationOf(report), effects: report.effects, techniques: report.techniques }])),
  });
  // The rules' first: a `replace` rule then sets aside what the source declares before it is written.
  const writeEffects = async ({ rules, sources }: ReturnType<typeof effectWrites>) => {
    await repo.writeObservationRuleEffects(eventOrigin.tenantId, rules);
    await repo.writeEvidenceSourceEffects(eventOrigin.tenantId, sources, actor);
  };
  // A held observation carries what its message says before its status moves. A new one has no row to
  // carry them until it is written. The mapping is derived once, from what the call's observations
  // carried before and carry after, whatever order its statements wrote them in.
  const heldWrites = effectWrites(sourceReports.filter((report) => heldOf(report) !== undefined));
  const freshWrites = effectWrites(sourceReports.filter((report) => heldOf(report) === undefined));
  const heldIds = [...new Set(sourceReports.flatMap((report) => heldOf(report)?.id ?? []))];
  // An observation that carries nothing before and after its write moves no count.
  const derives = [heldWrites, freshWrites].some(({ rules, sources }) => rules.some(({ effects }) => effects.length > 0) || sources.some(({ effects }) => effects.length > 0))
    || await repo.observationsCarryEffects(heldIds);
  if (derives) {
    await repo.beginMappingCall(eventOrigin.tenantId, [...new Set(sourceReports.map((report) => heldOf(report)?.id ?? report.row.id))]);
  }
  await repo.ensureSources(eventOrigin.tenantId, sourceReports.flatMap(({ row }) => {
    const pushed = row.connectorId === null && !UNPUSHED_SOURCE_TYPES.includes(row.source);
    return [row.source, ...(pushed && row.subSource !== null ? [row.subSource] : [])]
      .filter((name) => !NO_SOURCE_NAMES.includes(name));
  }));
  await writeEffects(heldWrites);
  for (let i = 0; i < sourceReports.length; i += BATCH_CHUNK_SIZE) {
    const chunk = sourceReports.slice(i, i + BATCH_CHUNK_SIZE);
    await repo.upsertAssetEvidenceSourceBatch(chunk.map(({ row }) => row), {
      actor,
      entries: chunk.flatMap((report) => {
        const held = heldOf(report);
        return journalOfMessage(held, report.row).map((line) => ({
          ...line,
          tenantId: report.row.tenantId,
          assetEvidenceSourceId: held?.id ?? report.row.id,
          observedAt: report.row.observedAt,
        }));
      }),
    });
  }
  await writeEffects(freshWrites);
  if (derives) {
    await repo.deriveMappingCall(eventOrigin.tenantId);
  }
  // The latest message of each source and tool states the definition, whichever asset it came from.
  const descriptions = new Map<string, Parameters<SupportingAssetsRepo['upsertFindingDefinitionDescriptions']>[1][number]>();
  for (const { row, definitionId, older } of sourceReports.toSorted((a, b) => (a.row.observedAt?.getTime() ?? 0) - (b.row.observedAt?.getTime() ?? 0))) {
    if (!older && row.reportedDescription) {
      descriptions.set(JSON.stringify([definitionId, row.source, row.subSource ?? null]), {
        definitionId, source: row.source, subSource: row.subSource ?? null, description: row.reportedDescription,
      });
    }
  }
  await repo.upsertFindingDefinitionDescriptions(eventOrigin.tenantId, [...descriptions.values()]);
  const softwareReports = sourceReports.flatMap((report) => (report.software === undefined || report.older ? [] : [{ ...observationOf(report), software: report.software }]));
  for (let i = 0; i < softwareReports.length; i += BATCH_CHUNK_SIZE) {
    await repo.writeEvidenceSourceSoftware(eventOrigin.tenantId, softwareReports.slice(i, i + BATCH_CHUNK_SIZE), actor);
  }
  const metadataReports = sourceReports.flatMap((report) => (report.metadata === undefined || report.older ? [] : [{ ...observationOf(report), metadata: report.metadata }]));
  for (let i = 0; i < metadataReports.length; i += BATCH_CHUNK_SIZE) {
    await repo.writeEvidenceSourceMetadata(eventOrigin.tenantId, metadataReports.slice(i, i + BATCH_CHUNK_SIZE), actor);
  }
  const standardsReports = sourceReports.flatMap((report) => (report.standards === undefined || report.older ? [] : [{ ...observationOf(report), standards: report.standards }]));
  for (let i = 0; i < standardsReports.length; i += BATCH_CHUNK_SIZE) {
    await repo.writeEvidenceSourceStandards(eventOrigin.tenantId, standardsReports.slice(i, i + BATCH_CHUNK_SIZE), actor);
  }
  for (let i = 0; i < verdictRows.length; i += BATCH_CHUNK_SIZE) {
    await repo.insertEvidenceVerdictBatch(verdictRows.slice(i, i + BATCH_CHUNK_SIZE));
  }

  // A finding whose state this batch moved points at the observation of the batch that agrees
  // with its new state, the latest one, rather than at the one it last pointed to.
  const changedEvidenceIds = new Map((await rederiveFindings(repo, eventOrigin.tenantId, { evidenceIds }, null, replay?.at ?? new Date()))
    .map(({ row }) => [row.assetEvidenceId, exposureOfOrigin(row.origin)]));
  const agreeingByEvidenceId = new Map<string, BulkEvidenceRow>();
  for (const evidence of filed) {
    const evidenceId = upsertedByKey.get(evidenceUniqueKey(evidence))?.id;
    const changedTo = evidenceId === undefined ? undefined : changedEvidenceIds.get(evidenceId);
    if (evidenceId === undefined || changedTo === undefined || evidence.isExposed !== changedTo) {
      continue;
    }
    const current = agreeingByEvidenceId.get(evidenceId);
    if (!current || supersedes(evidence, current)) {
      agreeingByEvidenceId.set(evidenceId, evidence);
    }
  }
  const insertedIds = new Set(upsertResults.flatMap((row) => (row.isNew ? [row.id] : [])));
  const insertedRefs = new Map(dedupedForUpsert.flatMap((e) => (insertedIds.has(e.id) ? [[e.id, evidenceSourceRefsOf(e)] as const] : [])));
  const sourceRefsUpdates = [...agreeingByEvidenceId].flatMap(([id, evidence]) => {
    const refs = evidenceSourceRefsOf(evidence);
    const inserted = insertedRefs.get(id);
    // A finding this call inserted holds the transaction's `now()` as `updated_at` already, so the
    // write would change nothing. On an existing finding it is what moves `updated_at` with its state.
    return inserted !== undefined && sameEvidenceSourceRefs(inserted, refs) ? [] : [{ id, ...refs }];
  });
  for (let i = 0; i < sourceRefsUpdates.length; i += BATCH_CHUNK_SIZE) {
    await repo.updateEvidenceSourceRefsBatch(sourceRefsUpdates.slice(i, i + BATCH_CHUNK_SIZE));
  }

  await deps.techniqueMapping.resolveTechniquesForCves(
    upsertResults.map((row) => row.cveId).filter((cveId) => cveId !== null),
  );
  return testsDiffer;
};

/** The per-family property block a left-joined row carries — shared shape between `AssetObservation` and the tRPC-facing source DTO. */
interface JoinedPropertyColumns {
  machineProperties: {
    tenantId: string,
    hostname: string | null,
    ipAddresses: ReadonlyArray<string> | null,
    macAddresses: ReadonlyArray<string> | null,
    seenIp: string | null,
    hardwareUuid: string | null,
    directoryDeviceId: string | null,
    cloudVmId: string | null,
    cloudResourceId: string | null,
    cloudProvider: CloudProvider | null,
    cloudNativeType: string | null,
    cloudRegion: string | null,
    platform: string | null,
    arch: EndpointArch | null,
    vendor: string | null,
    model: string | null,
    operatingSystem: string | null,
    osVersion: string | null,
    isEol: boolean | null,
    agentExternalReference: string | null,
    agentExecutorType: string | null,
  } | null,
  aiTargetProperties: {
    tenantId: string,
    provider: AiTargetProvider | null,
    endpointUrl: string | null,
    normalizedEndpointUrl: string | null,
    model: string | null,
    modality: AiTargetModality | null,
    systemPrompt: string | null,
  } | null,
  identityProperties: {
    tenantId: string,
    directoryObjectId: string | null,
    cloudSid: string | null,
    onPremSid: string | null,
    userPrincipalName: string | null,
    accountDomain: string | null,
    accountName: string | null,
    directoryType: string | null,
    identityProvider: AssetIdentityProvider | null,
    department: string | null,
    jobTitle: string | null,
    isEnabled: boolean | null,
    assignedRoles: ReadonlyArray<string> | null,
    privilegedPimRoles: ReadonlyArray<string> | null,
  } | null,
}

/**
 * Discriminates a left-joined row's per-family block. Drizzle nulls out a whole nested-selection
 * object (`machineProperties`, `aiTargetProperties`, `identityProperties`) when its left join finds no row, rather than
 * each of its columns individually, which is exactly the "no properties" case this maps onto
 * `undefined`. A connector's row carries at most one block, but the manual one can carry
 * several: a person who moves an asset to another family keeps what they typed for the first, so a
 * wrong category pick can be undone. `family` is the one block the caller wants, and the other
 * is left unread.
 * `selectAssetObservations` (repository.ts) is the other half building the shape this reads, and
 * the two must agree.
 */
const toObservationProperties = (row: JoinedPropertyColumns, family: IdentityFamily): AssetObservationProperties | undefined => {
  const machine: AssetObservationProperties | undefined = row.machineProperties === null ? undefined : {
    family: 'machine' as const,
    hostname: row.machineProperties.hostname,
    ipAddresses: row.machineProperties.ipAddresses ?? [],
    macAddresses: row.machineProperties.macAddresses ?? [],
    seenIp: row.machineProperties.seenIp,
    hardwareUuid: row.machineProperties.hardwareUuid,
    directoryDeviceId: row.machineProperties.directoryDeviceId,
    cloudVmId: row.machineProperties.cloudVmId,
    cloudResourceId: row.machineProperties.cloudResourceId,
    cloudProvider: row.machineProperties.cloudProvider,
    cloudNativeType: row.machineProperties.cloudNativeType,
    cloudRegion: row.machineProperties.cloudRegion,
    platform: row.machineProperties.platform,
    arch: row.machineProperties.arch,
    vendor: row.machineProperties.vendor,
    model: row.machineProperties.model,
    operatingSystem: row.machineProperties.operatingSystem,
    osVersion: row.machineProperties.osVersion,
    isEol: row.machineProperties.isEol,
    agentExternalReference: row.machineProperties.agentExternalReference,
    agentExecutorType: row.machineProperties.agentExecutorType,
  };
  const aiTarget: AssetObservationProperties | undefined = row.aiTargetProperties === null ? undefined : {
    family: 'ai_target' as const,
    provider: row.aiTargetProperties.provider,
    endpointUrl: row.aiTargetProperties.endpointUrl,
    normalizedEndpointUrl: row.aiTargetProperties.normalizedEndpointUrl,
    model: row.aiTargetProperties.model,
    modality: row.aiTargetProperties.modality,
    systemPrompt: row.aiTargetProperties.systemPrompt,
  };
  const identity: AssetObservationProperties | undefined = row.identityProperties === null ? undefined : {
    family: 'identity' as const,
    directoryObjectId: row.identityProperties.directoryObjectId,
    cloudSid: row.identityProperties.cloudSid,
    onPremSid: row.identityProperties.onPremSid,
    userPrincipalName: row.identityProperties.userPrincipalName,
    accountDomain: row.identityProperties.accountDomain,
    accountName: row.identityProperties.accountName,
    directoryType: row.identityProperties.directoryType,
    identityProvider: row.identityProperties.identityProvider,
    department: row.identityProperties.department,
    jobTitle: row.identityProperties.jobTitle,
    isEnabled: row.identityProperties.isEnabled,
    assignedRoles: row.identityProperties.assignedRoles ?? [],
    privilegedPimRoles: row.identityProperties.privilegedPimRoles ?? [],
  };
  return [machine, aiTarget, identity].find((block) => block?.family === family);
};

/**
 * Maps a stored/candidate observation row (repo shape) to the pure-logic `AssetObservation`
 * shape. `selectAssetObservations` (repository.ts) is the other half building this same shape,
 * and the two must agree. Its block is the one of `family`; the others are kept out of it.
 */
const toObservationOfFamily = (row: {
  id: string,
  assetCategoryId: AssetCategory,
  connectorId: string | null,
  origin: AssetSourceOrigin,
  source: string | null,
  sourceAssetId: string,
  reportedName: string | null,
  reportedCategoryId: AssetCategory,
  reportedSubcategoryId: AssetSubcategory | null,
  reportedDescription: string | null,
  reportedExposure: SupportingAssetExposure,
  reportedCriticality: AssetCriticality,
  externalReference: string | null,
  reportedUrl: string | null,
  reportedLinkedPerson: string | null,
  firstSeenAt: Date | null,
  lastSeenAt: Date | null,
  sourceLastActivityAt: Date,
} & JoinedPropertyColumns, family: IdentityFamily): AssetObservation => ({
  id: row.id,
  connectorId: row.connectorId,
  origin: row.origin,
  source: row.source,
  sourceAssetId: row.sourceAssetId,
  reportedName: row.reportedName,
  reportedCategoryId: row.reportedCategoryId,
  reportedSubcategoryId: row.reportedSubcategoryId,
  reportedDescription: row.reportedDescription,
  reportedExposure: row.reportedExposure,
  reportedCriticality: row.reportedCriticality,
  externalReference: row.externalReference,
  reportedUrl: row.reportedUrl,
  reportedLinkedPerson: row.reportedLinkedPerson,
  firstSeenAt: row.firstSeenAt,
  lastSeenAt: row.lastSeenAt,
  sourceLastActivityAt: row.sourceLastActivityAt,
  properties: toObservationProperties(row, family),
});

/** The observation as the asset's current family reads it. */
const toAssetObservation = (row: Parameters<typeof toObservationOfFamily>[0]): AssetObservation =>
  toObservationOfFamily(row, identityFamilyOf(row.assetCategoryId));

interface SourceRow {
  supportingAssetId: string,
  connectorId: string | null,
  origin: AssetSourceOrigin,
  source: string | null,
  sourceAssetId: string,
  firstSeenAt: Date | null,
  lastSeenAt: Date | null,
  sourceLastActivityAt: Date,
  reportedName: string | null,
  reportedDescription: string | null,
  reportedCategoryId: AssetCategory,
  reportedSubcategoryId: AssetSubcategory | null,
  reportedExposure: SupportingAssetExposure,
  reportedCriticality: AssetCriticality,
  reportedCriticalityRule: AssetCriticalityRule | null,
  reportedUrl: string | null,
  reportedLinkedPerson: string | null,
  /** The OpenAEV tenant and kind of the asset an OpenAEV connector registered; `null` for any other source. */
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean | null,
}

/**
 * The Sources card's own row: what each connector reported, stripped of every family block. Which
 * block speaks for the asset is `resolveAssetProperties`' answer, one per asset rather than one per
 * source, so `sourceLastActivityAt` — the ranking's own key — never has to leave the service.
 *
 * Every block of `JoinedPropertyColumns` has to be named here. One left out rides along in the rest,
 * which nothing else rejects: an integration test asserts the keys a summary carries.
 */
const toSourceSummary = (
  { machineProperties, aiTargetProperties, identityProperties, sourceLastActivityAt, ...common }: SourceRow & JoinedPropertyColumns,
): Omit<SourceRow, 'sourceLastActivityAt'> => common;

/**
 * The block of `family` that speaks for the asset, ranked exactly as every other resolved
 * attribute is. Never a block of another family: the edit drawer offers only the current family's
 * fields, so the reader could not correct a card of another family.
 */
const resolveAssetProperties = (rows: Array<SourceRow & JoinedPropertyColumns>, family: IdentityFamily): AssetObservationProperties | null =>
  resolveObservationProperties(rows.map((row) => ({
    source: row.source,
    origin: row.origin,
    sourceAssetId: row.sourceAssetId,
    sourceLastActivityAt: row.sourceLastActivityAt,
    properties: toObservationProperties(row, family),
  })));

/** The families a person can type a block for. */
const PROPERTY_FAMILIES = ['machine', 'ai_target', 'identity'] as const satisfies ReadonlyArray<IdentityFamily>;

const toManualValue = (row: { attribute: AssetManualAttribute, value: string | null }): AssetManualValue | null =>
  (row.value === null ? null : { attribute: row.attribute, value: row.value });

type ObservationRow = Parameters<typeof toObservationOfFamily>[0];

const NAMING_FAMILIES = ['machine', 'identity', 'ai_target'] as const satisfies ReadonlyArray<IdentityFamily>;

/**
 * An unclassified asset has no property block of its own family, yet a connector files devices
 * there with a machine block: it is named by the first family whose block its sources carry. Every
 * other asset is named from the block of its own family, as `getSupportingAsset` reads it.
 */
const deriveNameFromRows = (rows: ReadonlyArray<ObservationRow>): string | null => {
  if (rows.length === 0) {
    return null;
  }
  if (identityFamilyOf(rows[0].assetCategoryId) !== 'unclassified') {
    return resolveDerivedName(rows.map((row) => toAssetObservation(row)));
  }
  for (const family of NAMING_FAMILIES) {
    const name = resolveDerivedName(rows.map((row) => toObservationOfFamily(row, family)));
    if (name !== null) {
      return name;
    }
  }
  return null;
};

/** Reads the manual observation too, unlike `resolveAssetAttributes`: a hostname typed by hand names the asset. */
const writeDerivedNames = (
  repo: SupportingAssetsRepo,
  assetIds: ReadonlyArray<string>,
  rowsByAssetId: ReadonlyMap<string, ReadonlyArray<ObservationRow>>,
) => repo.updateDerivedNames(assetIds.map((id) => ({ id, derivedName: deriveNameFromRows(rowsByAssetId.get(id) ?? []) })));

const refreshDerivedName = async (repo: SupportingAssetsRepo, assetId: string) => {
  const rows = await repo.findAssetObservationsByAssetIds([assetId]);
  await writeDerivedNames(repo, [assetId], new Map([[assetId, rows]]));
};

/**
 * Re-derives these assets from what is on file: their observations, their hand-set values and their
 * lift. An asset left with no connector observation keeps the values it has, since reprojecting
 * from none would blank a name and a band its hand-set values still explain.
 */
const reprojectAssets = async (repo: SupportingAssetsRepo, assetIds: Array<string>) => {
  if (assetIds.length === 0) {
    return;
  }
  await repo.lockSupportingAssetsForReprojection(assetIds);
  const observations = await repo.findAssetObservationsByAssetIds(assetIds);
  const manualValueRows = await repo.findManualValuesByAssetIds(assetIds);
  const lifts = await repo.findCriticalityLiftsByAssetIds(assetIds);
  const manualByAssetId = groupBy(manualValueRows, (r) => r.supportingAssetId);
  const observationsByAssetId = groupBy(observations, (r) => r.supportingAssetId);
  const liftByAssetId = new Map(lifts.map((lift) => [lift.supportingAssetId, lift.criticality]));
  const assetObservationsById = new Map(assetIds.map((id) => [id, (observationsByAssetId.get(id) ?? []).map(toAssetObservation)]));
  const observedIds = assetIds.filter((id) => (observationsByAssetId.get(id) ?? []).some((row) => row.origin !== 'user'));
  await repo.reprojectSupportingAssets(observedIds
    .map((id) => ({
      id,
      ...resolveAssetAttributes(
        assetObservationsById.get(id)!,
        (manualByAssetId.get(id) ?? []).map(toManualValue).filter((v): v is AssetManualValue => v !== null),
        liftByAssetId.get(id) ?? null,
      ),
    })));
  await writeDerivedNames(repo, observedIds, observationsByAssetId);
};

/** The delete cascades the scope mappings away, which no delta reports: the scopes are stamped first, in the same transaction. */
const deleteAssetsAndStampEstate = async (
  repo: SupportingAssetsRepo,
  deps: { organizations: { markEstateChangedByAssets: (ids: Array<string>) => Promise<void> } },
  ids: Array<string>,
) => {
  await deps.organizations.markEstateChangedByAssets(ids);
  return await repo.deleteSupportingAssets(ids);
};

/** Narrows a connector input's properties to the `machine` variant, for the identity set builder. */
const machineProps = (a: Pick<ConnectorAssetInput, 'properties'>) => (a.properties?.family === 'machine' ? a.properties : undefined);

/** One machine identifier off a connector input, as a 0-or-1-element array ready for `flatMap`. */
const machinePropValue = (a: Pick<ConnectorAssetInput, 'properties'>, key: 'hardwareUuid' | 'directoryDeviceId' | 'cloudVmId' | 'cloudResourceId' | 'agentExternalReference'): Array<string> => {
  const value = machineProps(a)?.[key];
  return value ? [value] : [];
};

/** Groups a flat rows-per-source list by its owning entity id, for attaching a `sources` array. */
const groupBy = <T, K>(rows: Array<T>, keyOf: (row: T) => K): Map<K, Array<T>> => {
  const map = new Map<K, Array<T>>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = map.get(key) ?? [];
    group.push(row);
    map.set(key, group);
  }
  return map;
};

/** What a generic asset's overview call carries beyond its identity, as a connector's source reports it. */
interface ReportedOverviewFields {
  description: string | null,
  url: string | null,
  linkedPerson: string | null,
}

/** A classification an API caller sent that no asset can hold: the enums alone allow any pair. */
export class InvalidAssetClassificationError extends StructuredError {
  override readonly name: string = 'InvalidAssetClassificationError';

  constructor(messageKey: string) {
    super(messageKey, { data: {} });
  }
}

/** An asset id the caller's tenant cannot see: unknown, or another tenant's. */
export class SupportingAssetNotFoundError extends StructuredError {
  override readonly name: string = 'SupportingAssetNotFoundError';

  constructor() {
    super('Supporting asset not found', { data: {} });
  }
}

/** A CVE id the caller's tenant cannot see: unknown, or another tenant's. */
export class CveNotFoundError extends StructuredError {
  override readonly name: string = 'CveNotFoundError';

  constructor() {
    super('CVE not found', { data: {} });
  }
}

/** A tag id the caller's tenant cannot see: unknown, or another tenant's. */
export class TagNotFoundError extends StructuredError {
  override readonly name: string = 'TagNotFoundError';

  constructor() {
    super('Tag not found', { data: {} });
  }
}

/** A tag name another tag of the tenant already holds, merged or not. */
export class TagNameTakenError extends StructuredError {
  override readonly name: string = 'TagNameTakenError';

  constructor() {
    super('This tag name is already taken', { data: {} });
  }
}

export class TagMergeRefusedError extends StructuredError<{ reason: TagMergeRefusal | 'notMerged' }> {
  override readonly name: string = 'TagMergeRefusedError';

  constructor(reason: TagMergeRefusal | 'notMerged') {
    super('This tag merge is refused', { data: { reason } });
  }
}

const assertSubcategoryWithin = (subcategoryId: AssetSubcategory | null | undefined, categoryId: AssetCategory): void => {
  if (subcategoryId != null && SUBCATEGORY_TO_CATEGORY[subcategoryId] !== categoryId) {
    throw new InvalidAssetClassificationError('This subcategory does not belong to the asset category');
  }
};

/**
 * Writes the family block a person types by hand as one more observation — a
 * `supportingAssetSources` row with `origin: 'user'` and its own `machine`/`ai_target`/`identity`
 * property row — normalised exactly as a connector's own input (`bulkUpsertAssets`), so it
 * enters the identity matcher on equal footing and a matching connector can adopt the asset
 * later. The scalar attributes never go through here: the calling `createSupportingAsset` or
 * `updateSupportingAsset` pins them in `supportingAssetManualValues`, and this observation is
 * never read for them (`resolveAssetAttributes` filters out `origin: 'user'`).
 * The other family's row is kept, unlike a connector's own reclassification in
 * `bulkUpsertAssets`: a person who picked the wrong category gets what they typed back by picking
 * the right one again. Out of the current family, it is neither shown nor matched on.
 */
const writeManualAssetProperties = async (
  repo: SupportingAssetsRepo,
  tenantId: string,
  assetId: string,
  categoryId: AssetCategory,
  properties: ManualAssetProperties,
) => {
  // A block of another family would be indexed with the category's matcher and shown on the wrong card.
  if (identityFamilyOf(categoryId) !== properties.family) {
    throw new InvalidAssetClassificationError('These properties do not belong to the asset category');
  }
  const existing = await repo.findManualSourceByAssetId(assetId);
  const [upserted] = await repo.upsertSupportingAssetSourceBatch([{
    id: existing?.id ?? uuidv7(),
    supportingAssetId: assetId,
    tenantId,
    connectorId: null,
    origin: 'user',
    sourceAssetId: assetId,
    reportedCategoryId: categoryId,
    reportedExposure: 'unknown',
    reportedCriticality: 'unknown',
    // An observation clock, not a person's: a manual entry is never "seen" at an instant.
    firstSeenAt: null,
    lastSeenAt: null,
  }]);
  // The guarded upsert returns nothing for a source whose reported columns did not change.
  const sourceId = upserted?.id ?? existing?.id;
  if (sourceId === undefined) {
    throw newError('The manual source of the asset could not be written');
  }

  if (properties.family === 'machine') {
    await repo.upsertMachinePropertiesBatch([{
      id: sourceId,
      supportingAssetSourceId: sourceId,
      tenantId,
      ...normalizeMachineProperties(properties),
    }]);
  } else if (properties.family === 'ai_target') {
    await repo.upsertAiTargetPropertiesBatch([{
      id: sourceId,
      supportingAssetSourceId: sourceId,
      tenantId,
      ...normalizeAiTargetProperties(properties),
    }]);
  } else {
    await repo.upsertIdentityPropertiesBatch([{
      id: sourceId,
      supportingAssetSourceId: sourceId,
      tenantId,
      ...normalizeIdentityProperties(properties),
    }]);
  }
};

/**
 * The owner write of a create or an update. An `ownerId` given outright is a person's choice
 * (`manual`) and wins over a name; otherwise an `ownerName` is resolved against the tenant's members
 * (`decideOwnerWrite`), so a push sending `ownerId: null` with a name never clears an owner. A null
 * `ownerId` with no name clears it; neither leaves it as it is.
 */
const decideAssetOwner = async (
  repo: SupportingAssetsRepo,
  tenantId: string,
  ownerId: string | null | undefined,
  ownerName: string | null,
  current: { ownerId: string | null, ownerSource: AssetOwnerSource | null } | null,
): Promise<{ write?: { ownerId: string | null, ownerSource: AssetOwnerSource | null }, report: OwnerDecision['report'] | null }> => {
  if (ownerId) {
    return { write: { ownerId, ownerSource: 'manual' }, report: null };
  }
  if (ownerName === null) {
    return ownerId === null ? { write: { ownerId: null, ownerSource: null }, report: null } : { report: null };
  }
  return decideOwnerWrite(ownerName, current, resolveOwner(ownerName, await repo.findOwnerCandidates(tenantId, ownerName)));
};

/**
 * The ids of the groups a push names, each matched by `matchPushedGroup` and created when none is
 * designated. A group matched on its reference is renamed, one matched on its name is given the
 * reference, a connector's group is linked to and never changed.
 */
const resolvePushedGroupIds = async (repo: SupportingAssetsRepo, tenantId: string, groups: ReadonlyArray<PushedAssetGroup>): Promise<Array<string>> => {
  const pushed = normalizePushedGroups(groups);
  if (pushed.length === 0) {
    return [];
  }
  const stored = [...await repo.findAssetGroups()];
  const ids: Array<string> = [];
  for (const group of pushed) {
    const match = matchPushedGroup(group, stored);
    if (match.action === 'create') {
      const id = uuidv7();
      await repo.insertAssetGroup({ id, tenantId, name: match.name, externalReference: match.externalReference });
      stored.push({ id, name: match.name, description: null, externalReference: match.externalReference, connectorId: null, sourceGroupId: null });
      ids.push(id);
    } else {
      if (match.update) {
        await repo.updateAssetGroup(match.groupId, match.update);
      }
      ids.push(match.groupId);
    }
  }
  return [...new Set(ids)];
};

/**
 * Makes one author's memberships of the given assets equal to `wanted`, as a diff: the rows of other
 * authors (a connector's, a person's, XTM One's) on the same assets are never touched.
 */
const replaceAuthorMemberships = async (
  repo: SupportingAssetsRepo,
  tenantId: string,
  author: { source: 'manual' | 'xtm_one', authorUserId: string | null } | { source: 'connector', connectorId: string },
  supportingAssetIds: Array<string>,
  wanted: Array<{ assetGroupId: string, supportingAssetId: string }>,
) => {
  if (supportingAssetIds.length === 0) {
    return;
  }
  const held = await repo.findGroupMembershipsOfAuthor(
    author.source === 'connector' ? { source: 'connector', connectorId: author.connectorId } : { source: author.source },
    supportingAssetIds,
  );
  const { staleIds, missing } = diffMemberships(held, wanted);
  await repo.deleteGroupMembers(staleIds);
  await repo.insertGroupMembers(missing.map((row) => ({
    id: uuidv7(),
    tenantId,
    assetGroupId: row.assetGroupId,
    supportingAssetId: row.supportingAssetId,
    source: author.source,
    connectorId: author.source === 'connector' ? author.connectorId : null,
    authorUserId: author.source === 'connector' ? null : author.authorUserId,
  })));
};

/**
 * The author of a membership written through the asset API: a person's own call is `manual`, a
 * service account's call is an XTM One push. A connector sync writes its groups through
 * `syncConnectorAssetGroups`, never through this path.
 */
const membershipAuthorOf = (eventOrigin: EventOrigin): { source: 'manual' | 'xtm_one', authorUserId: string | null } =>
  eventOrigin.type === 'client'
    ? { source: 'manual', authorUserId: originUserId(eventOrigin) ?? null }
    : { source: 'xtm_one', authorUserId: null };

const writeAssetGroupsOfPush = async (
  repo: SupportingAssetsRepo,
  eventOrigin: EventOrigin,
  tenantId: string,
  assetId: string,
  groups: ReadonlyArray<PushedAssetGroup>,
) => {
  const groupIds = await resolvePushedGroupIds(repo, tenantId, groups);
  await replaceAuthorMemberships(repo, tenantId, membershipAuthorOf(eventOrigin), [assetId], groupIds.map((assetGroupId) => ({ assetGroupId, supportingAssetId: assetId })));
};

/**
 * Resolves the names a person typed to canonical tag ids, then replaces what they assert on the
 * asset through `setAssetTagsBatch` with no connector — the same "replace this author's own links"
 * semantics `setAssetTags` gives a connector. Names go through `normalizeManualTagNames` first
 * (trimmed, emptied ones dropped, duplicates collapsed).
 *
 * A name that belongs to a merged tag links the asset to the root of its merges, which gets the
 * manual origin when it has none. Two typed names reaching the same root link it once.
 *
 * Resolved directly against `findTagsByNames`/`findManualTagSourcesByTagIds`, not through
 * `resolveTagOrigin`: that table exists to re-resolve an origin identified independently of the
 * name it currently reports (a connector's `sourceTagId`), which is what lets a new name mean
 * "rename", "split" or "merge" rather than "a different tag". A manual entry carries no such id —
 * the tag it belongs to can only be found by the very name being resolved — so there is nothing
 * for those three actions to disambiguate here; the only questions left are whether the tag
 * exists and whether it already has a manual origin.
 *
 * Never deletes a tag a removal leaves orphaned (`deleteTagIfOrphan` exists for the connector
 * vocabulary resync, not for this): whether a tenant's vocabulary entry should disappear because
 * the last asset that carried it by hand no longer does is a product decision, not this method's
 * to make.
 *
 * A service account's call is an XTM One push (#3152, section 2): its origins and links carry
 * `pushedByXtmOne`, so XTM One shows as the tag's origin and a push replaces only what XTM One
 * asserted, never a person's own tags, and the other way round.
 */
const writeManualAssetTags = async (repo: SupportingAssetsRepo, eventOrigin: EventOrigin, tenantId: string, assetId: string, names: Array<string>) => {
  const pushedByXtmOne = membershipAuthorOf(eventOrigin).source === 'xtm_one';
  const trimmedNames = normalizeManualTagNames(names);
  const tagIds: Array<string> = [];
  if (trimmedNames.length > 0) {
    const pointers = await repo.findMergedTagPointers();
    const tagIdByName = await repo.findTagsByNames(trimmedNames);
    const rootIdByName = new Map([...tagIdByName].map(([name, tagId]) => [name, resolveTagRoot(pointers, tagId)]));
    const manualOriginTagIds = new Set((await repo.findManualTagSourcesByTagIds([...new Set(rootIdByName.values())], pushedByXtmOne)).keys());
    for (const name of trimmedNames) {
      const existingTagId = rootIdByName.get(name) ?? null;
      let resolvedTagId: string;
      if (existingTagId !== null && manualOriginTagIds.has(existingTagId)) {
        resolvedTagId = existingTagId;
      } else if (existingTagId !== null) {
        resolvedTagId = existingTagId;
        await repo.insertTagSource({ id: uuidv7(), tenantId, tagId: resolvedTagId, connectorId: null, sourceTagId: null, reportedName: name, reportedColor: null, pushedByXtmOne });
        manualOriginTagIds.add(resolvedTagId);
      } else {
        resolvedTagId = uuidv7();
        await repo.insertTag({ id: resolvedTagId, tenantId, name });
        await repo.insertTagSource({ id: uuidv7(), tenantId, tagId: resolvedTagId, connectorId: null, sourceTagId: null, reportedName: name, reportedColor: null, pushedByXtmOne });
      }
      tagIds.push(resolvedTagId);
    }
  }
  await repo.setAssetTagsBatch(tenantId, null, [{ supportingAssetId: assetId, tagIds }], pushedByXtmOne);
};

/**
 * One observation to write: a connector's input, or an XTM One push (no connector, `connectorId`
 * null). `supersededSourceAssetId` is set on a Defender self-merge remapped onto its survivor.
 */
type ObservationInput = Omit<ConnectorAssetInput, 'connectorId'> & {
  connectorId: string | null,
  supersededSourceAssetId?: string,
  /** The connector records an XTM One push names as the same asset (opencrq #767): joined first. */
  sameAs?: ReadonlyArray<{ source: string, sourceAssetId: string }>,
};

/** The key a connector observation is found under by a push's `sameAs`: the connector family and its own id. */
const sameAsKey = (source: string, sourceAssetId: string) => `${source}::${sourceAssetId}`;

/** What a push did with one asset: its own observation was on file, it joined an asset the tenant held, or it created one. */
export type PushOutcome = 'updated' | 'matched' | 'created';

/** Assets the dedupe job reads per page: their observations come with them. */
const DEDUPE_PAGE_ASSETS = 500;

/** A nil UUID no relation's connector ever holds: a withdrawal retires no connector. */
const NO_RETIRING_CONNECTOR = '00000000-0000-0000-0000-000000000000';

/**
 * The key an XTM One observation is stored under: prefixed, so it never collides with a person's
 * own observation, keyed by the asset id under the same null connector.
 */
const xtmOneObservationId = (xtmOneAssetId: string) => `${XTM_ONE_SOURCE}:${xtmOneAssetId}`;

/** Who sends a batch of observation messages, which the messages themselves never say. */
export type ObservationSender =
  | { kind: 'connector', connectorId: string, source: ObservationSource }
  | { kind: 'push', identity: FindingSourcePushIdentity }
  | { kind: 'outside', source: OutsideSourceType }
  | { kind: 'manual', userId: string };

/**
 * The key an observation is stored under. An outside source's ids are prefixed with its type, which
 * holds no `:`, so they never meet the ids another connector-less source stores on the same finding.
 */
const storedObservationId = (sender: ObservationSender, id: string): string => (sender.kind === 'outside' ? `${sender.source}:${id}` : id);

const campaignIdOf = (message: ValidObservationMessage): string | null => message.provenance?.campaign?.id ?? null;

/**
 * What tells a sender's observations apart: its id and the campaign it names, so one test played in
 * two campaigns is two observations. The separator is a character a message may not carry.
 */
const observationKeyOf = (message: ValidObservationMessage): string => {
  const campaignId = campaignIdOf(message);
  return campaignId === null ? message.id : `${message.id}\u0000${campaignId}`;
};

interface ResolvedObservation extends Partial<FindingColumns> {
  supportingAssetId: string,
  cveId: string | null,
  mitreTechniqueId: string | null,
  expectationType: ExpectationType | null,
  /** The id the finding a person adds is filed under, which their observation joins. */
  assetEvidenceId?: string,
}

export interface AppliedObservation {
  id: string,
  supportingAssetId: string | null,
  answer: ObservationAnswer,
}

type ObservationWriteContext = Omit<
  ServiceContext<
    SupportingAssetsRepo,
    { techniqueMapping: ExtractPublicFromDef<typeof techniqueMappingService>, cve: ExtractPublicFromDef<typeof cveService> }
  >,
  'atomic'
>;

type HeldObservation = Awaited<ReturnType<SupportingAssetsRepo['findObservationsBySourceIds']>>[number];

/** On its asset, the finding a message names is its definition's, whichever source filed it first. */
const observesSameFinding = (held: HeldObservation, resolved: ResolvedObservation, message: ValidObservationMessage): boolean => {
  if (resolved.assetEvidenceId !== undefined) {
    return held.assetEvidenceId === resolved.assetEvidenceId;
  }
  if (message.kind === 'vulnerability') {
    return held.cveId === (resolved.cveId ?? null);
  }
  const definition = findingDefinitionOfMessage(message, { id: held.assetEvidenceId, cveId: null });
  return definition !== null && definition.kind === held.definitionKind && definition.identifier === held.definitionIdentifier;
};

const observationSourceOf = (sender: ObservationSender): ObservationSource => {
  if (sender.kind === 'connector' || sender.kind === 'outside') {
    return sender.source;
  }
  return sender.kind === 'push' ? sender.identity : 'manual';
};

/**
 * Holds a vulnerability's CVE row until the finding commits: the daily purge deletes a CVE nothing
 * carries. A message whose asset or CVE the tenant does not hold is left out.
 */
const resolvePushedObservations = async (
  { repo, deps }: ObservationWriteContext,
  messages: ReadonlyArray<ValidObservationMessage>,
): Promise<Map<string, ResolvedObservation>> => {
  const pushedAssetKeys = messages.flatMap((m) => ('sourceAssetId' in m.asset ? [xtmOneObservationId(m.asset.sourceAssetId)] : []));
  const bySourceAssetId = new Map((await repo.findSourcesByConnectorAndSourceAssetIds(null, pushedAssetKeys, 'xtm_one'))
    .map((row) => [row.sourceAssetId, row.supportingAssetId]));
  const heldIds = new Set(await repo.findHeldAssetIds(messages.flatMap((m) => ('assetId' in m.asset ? [m.asset.assetId] : []))));
  const cveIds = new Map<string, string>();
  const heldCodes = new Set<string>();
  const resolved = new Map<string, ResolvedObservation>();
  for (const message of messages) {
    const supportingAssetId = 'sourceAssetId' in message.asset
      ? bySourceAssetId.get(xtmOneObservationId(message.asset.sourceAssetId))
      : (heldIds.has(message.asset.assetId) ? message.asset.assetId : undefined);
    if (supportingAssetId === undefined) {
      continue;
    }
    const code = message.subject.code?.trim() ?? '';
    if (message.kind === 'vulnerability' && !heldCodes.has(code)) {
      heldCodes.add(code);
      const cveId = await deps.cve.holdCve(code.toUpperCase());
      if (cveId !== null) {
        cveIds.set(code, cveId);
      }
    }
    const finding = findingColumnsOf(message, { cveIds, techniqueIds: new Map(), capabilityIds: new Map() });
    if (finding !== null) {
      resolved.set(observationKeyOf(message), { supportingAssetId, ...finding });
    }
  }
  return resolved;
};

const attackReferencesOf = async (repo: SupportingAssetsRepo, messages: ReadonlyArray<ValidObservationMessage>) => {
  const ids = attackReferenceIdsOf(messages);
  return {
    techniqueIds: await repo.findTechniqueIdsByExternalIds(ids.techniques),
    capabilityIds: await repo.findCapabilityIdsByExternalIds(ids.controls),
  };
};

/**
 * A connector's messages on the findings they observe: an asset named by the connector's own id or
 * by OpenCRQ's, a CVE or a technique by its published id. A message whose asset or subject the tenant
 * does not hold is left out.
 */
const resolveConnectorObservations = async (
  { repo }: ObservationWriteContext,
  connector: { connectorId: string, source: ObservationSource },
  messages: ReadonlyArray<ValidObservationMessage>,
): Promise<Map<string, ResolvedObservation>> => {
  const sourceAssetIds = [...new Set(messages.flatMap((m) => ('sourceAssetId' in m.asset ? [m.asset.sourceAssetId] : [])))];
  const bySourceAssetId = new Map(sourceAssetIds.length === 0
    ? []
    : (await repo.findSourcesByConnectorAndSourceAssetIds(connector.connectorId, sourceAssetIds)).map((row) => [row.sourceAssetId, row.supportingAssetId]));
  const heldIds = new Set(await repo.findHeldAssetIds([...new Set(messages.flatMap((m) => ('assetId' in m.asset ? [m.asset.assetId] : [])))]));
  const references = {
    cveIds: await repo.findCveIdsByCodes([...new Set(messages.flatMap((m) => (m.kind === 'vulnerability' ? [m.subject.code?.trim() ?? ''] : [])))]),
    ...await attackReferencesOf(repo, messages),
  };
  const resolved = new Map<string, ResolvedObservation>();
  for (const message of messages) {
    const supportingAssetId = 'sourceAssetId' in message.asset
      ? bySourceAssetId.get(message.asset.sourceAssetId)
      : (heldIds.has(message.asset.assetId) ? message.asset.assetId : undefined);
    const finding = supportingAssetId === undefined ? null : findingColumnsOf(message, references);
    if (supportingAssetId !== undefined && finding !== null) {
      resolved.set(observationKeyOf(message), { supportingAssetId, ...finding });
    }
  }
  return resolved;
};

type ObservedAsset = ValidObservationMessage['asset'];

type OutsideAssetOf = (asset: ObservedAsset) => AssetHintMatch;

interface OutsideAssets {
  assetOf: OutsideAssetOf,
  /**
   * Pairs each of these ids with the asset its hints named, then answers it with the asset it is
   * paired with: another call may have paired it first, and its pairing stands.
   */
  pair: (sourceAssetIds: ReadonlyArray<string>) => Promise<void>,
}

/**
 * The assets an outside source names, in one bounded set of reads whatever their number: OpenCRQ's
 * id, else the asset the source paired its own id with, else the one asset its hints name through
 * the identity matcher's candidate read. Reads only: an id is paired by `pair`, once what the message
 * says of that asset is known to be filed. An outside source never creates an asset.
 */
const matchOutsideAssets = async (
  { repo, eventOrigin }: Pick<ObservationWriteContext, 'repo' | 'eventOrigin'>,
  registrationId: string,
  assets: ReadonlyArray<ObservedAsset>,
): Promise<OutsideAssets> => {
  const tenantId = requireTenantId(eventOrigin);
  const heldIds = new Set(await repo.findHeldAssetIds([...new Set(assets.flatMap((asset) => ('assetId' in asset ? [asset.assetId] : [])))]));
  const sourceAssetIds = [...new Set(assets.flatMap((asset) => ('sourceAssetId' in asset ? [asset.sourceAssetId] : [])))];
  const paired = new Map((await repo.findOutsideSourcePairings(registrationId, sourceAssetIds)).map((row) => [row.sourceAssetId, row.supportingAssetId]));
  const hintsById = new Map<string, NormalizedAssetHints>();
  const tooWeak = new Set<string>();
  for (const asset of assets) {
    if (!('sourceAssetId' in asset) || paired.has(asset.sourceAssetId) || hintsById.has(asset.sourceAssetId)) {
      continue;
    }
    const hints = readAssetHints(asset.hints);
    if (hints === 'too_weak') {
      tooWeak.add(asset.sourceAssetId);
    } else if (hints !== null) {
      hintsById.set(asset.sourceAssetId, hints);
    }
  }
  const matched = new Map<string, AssetHintMatch>([...tooWeak].map((sourceAssetId) => [sourceAssetId, { tooWeak: true }]));
  if (hintsById.size > 0) {
    const candidates = (await repo.findCandidateAssetObservationsForIdentities(tenantId, assetHintIdentities([...hintsById.values()])))
      .filter((c) => identityFamilyOf(c.reportedCategoryId) === identityFamilyOf(c.assetCategoryId))
      .map((c) => ({ assetId: c.supportingAssetId, observation: toAssetObservation(c) }));
    for (const [sourceAssetId, hints] of hintsById) {
      matched.set(sourceAssetId, matchAssetHints(hints, candidates));
    }
  }
  return {
    assetOf: (asset) => {
      if ('assetId' in asset) {
        return heldIds.has(asset.assetId) ? { assetId: asset.assetId } : null;
      }
      const pairedAssetId = paired.get(asset.sourceAssetId);
      return pairedAssetId === undefined ? matched.get(asset.sourceAssetId) ?? null : { assetId: pairedAssetId };
    },
    pair: async (ids) => {
      // Sorted, so two calls pairing the same new ids take their keys in one order and never deadlock.
      const pairs = [...new Set(ids)].sort().flatMap((sourceAssetId) => {
        const match = paired.has(sourceAssetId) ? null : matched.get(sourceAssetId);
        return match !== undefined && match !== null && 'assetId' in match ? [{ sourceAssetId, supportingAssetId: match.assetId }] : [];
      });
      if (pairs.length === 0) {
        return;
      }
      await repo.insertOutsideSourcePairings(pairs.map((pair) => ({ id: uuidv7(), tenantId, registrationId, ...pair })));
      for (const row of await repo.findOutsideSourcePairings(registrationId, pairs.map((pair) => pair.sourceAssetId))) {
        paired.set(row.sourceAssetId, row.supportingAssetId);
      }
    },
  };
};

/**
 * An outside source's messages on the findings they observe: an asset resolved by
 * `matchOutsideAssets`, a CVE held for the finding, a technique by its published id. A message whose
 * asset the tenant does not hold, or whose subject it cannot file, is left out, and pairs nothing.
 */
const resolveOutsideObservations = async (
  ctx: ObservationWriteContext,
  sender: { source: OutsideSourceType, registrationId: string },
  messages: ReadonlyArray<ValidObservationMessage>,
): Promise<{ resolved: Map<string, ResolvedObservation>, assetOf: OutsideAssetOf }> => {
  const { repo, deps } = ctx;
  const { assetOf, pair } = await matchOutsideAssets(ctx, sender.registrationId, messages.map((message) => message.asset));
  const assetIdOf = (message: ValidObservationMessage): string | undefined => {
    const match = assetOf(message.asset);
    return match !== null && 'assetId' in match ? match.assetId : undefined;
  };
  const cveIds = new Map<string, string>();
  for (const code of new Set(messages.flatMap((m) => (m.kind === 'vulnerability' && assetIdOf(m) !== undefined ? [m.subject.code?.trim() ?? ''] : [])))) {
    const cveId = await deps.cve.holdCve(code.toUpperCase());
    if (cveId !== null) {
      cveIds.set(code, cveId);
    }
  }
  const references = {
    cveIds,
    ...await attackReferencesOf(repo, messages),
  };
  const filed = messages.flatMap((message) => {
    const finding = assetIdOf(message) === undefined ? null : findingColumnsOf(message, references);
    return finding === null ? [] : [{ message, finding }];
  });
  await pair(filed.flatMap(({ message }) => ('sourceAssetId' in message.asset ? [message.asset.sourceAssetId] : [])));
  const resolved = new Map<string, ResolvedObservation>();
  for (const { message, finding } of filed) {
    const supportingAssetId = assetIdOf(message);
    if (supportingAssetId !== undefined) {
      resolved.set(observationKeyOf(message), { supportingAssetId, ...finding });
    }
  }
  return { resolved, assetOf };
};

/** One answer to an item an outside source posted: a closing has no id, nor has an item that is no object. */
export interface OutsideAnswer {
  id: string | null,
  answer: ObservationAnswer,
  /** What an item whose asset is unknown named its asset by, kept for the source's page and never answered. */
  sent?: SentAsset,
  /** The asset was found but the subject names nothing the tenant can file: kept for the source's page and never answered. */
  subjectUnknown?: true,
}

const sentAssetOf = (asset: ObservedAsset): SentAsset => ({ sourceAssetId: 'sourceAssetId' in asset ? asset.sourceAssetId : null, hints: asset.hints ?? null });

const unknownAsset = (match: AssetHintMatch): ObservationAnswer => {
  if (match !== null && 'several' in match) {
    return { outcome: 'asset_unknown', detail: 'several_assets_match' };
  }
  return match !== null && 'tooWeak' in match ? { outcome: 'asset_unknown', detail: 'hints_too_weak' } : { outcome: 'asset_unknown' };
};

/** An item answered `asset_unknown`: an asset found under a subject the tenant cannot file is answered so too, and told apart on the source's page. */
const outsideUnknown = (id: string | null, asset: ObservedAsset, match: AssetHintMatch): OutsideAnswer => ({
  id,
  answer: unknownAsset(match),
  sent: sentAssetOf(asset),
  ...(match !== null && 'assetId' in match ? { subjectUnknown: true as const } : {}),
});

const idOfItem = (item: unknown): string | null => {
  const id: unknown = typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : undefined;
  return typeof id === 'string' ? id : null;
};

/**
 * What a statement names on an asset: a scope, or a campaign. Prefixed so a scope never reads as a
 * campaign of the same text.
 */
const scopePart = (scope: string): string => `scope:${scope}`;
const campaignPart = (campaignId: string): string => `campaign:${campaignId}`;

/** A part of an asset a statement closes: a scope, or the campaign a connector played its tests in. */
export type StatementPart = { scope: string } | { campaignId: string };

const partOf = (part: StatementPart): string => ('scope' in part ? scopePart(part.scope) : campaignPart(part.campaignId));

/**
 * Closes what one reporter holds open or fixed in these parts of these assets and has not reported
 * since `asOf`, `not_reported` on a vulnerability or a misconfiguration, `retired` on a test,
 * then derives the assets' findings again. Takes the assets' findings, so it runs in a transaction
 * holding none. Returns the number of findings that changed to dismissed.
 */
const closeUnreportedInScopes = async (
  repo: SupportingAssetsRepo,
  tenantId: string,
  reporter: { connectorId: string } | { outsideSource: string },
  { scopesByAssetId, assetIds, asOf }: { scopesByAssetId: ReadonlyMap<string, ReadonlySet<string>>, assetIds: Array<string>, asOf: Date },
  reason: string | null,
  replay: SeedReplay | undefined,
  actor: ObservationActor,
): Promise<number> => {
  await claimFindingLocks(repo, replay);
  const lockedIds = new Set((await repo.lockFindingsOnAssets(assetIds)).map(({ id }) => id));
  const unreported = (await repo.findUnreportedObservations(reporter, assetIds, asOf))
    .filter((row) => {
      const parts = scopesByAssetId.get(row.supportingAssetId);
      return parts !== undefined && (parts.has(scopePart(row.scope)) || (row.campaignId !== null && parts.has(campaignPart(row.campaignId))));
    });
  for (const [test, rows] of Map.groupBy(unreported, (row) => findingIsTest(row))) {
    for (let j = 0; j < rows.length; j += BATCH_CHUNK_SIZE) {
      await repo.closeUnreportedObservations(rows.slice(j, j + BATCH_CHUNK_SIZE).map((row) => row.id), test ? 'retired' : 'not_reported', asOf, actor);
    }
  }
  const written = await rederiveFindings(repo, tenantId, { assetIds, lockedIds }, reason, replay?.at ?? new Date());
  return written.filter(({ row, previousState }) => row.state === 'dismissed' && previousState !== 'dismissed').length;
};

interface ObservationBatchOptions {
  /** Why each message was sent, kept on its observation (its evidence when absent) and on the history row a closing writes (none when absent). */
  reasonOf?: (message: ValidObservationMessage) => string | null,
  replay?: SeedReplay,
}

const evidenceOriginOf = (sender: ObservationSender): EvidenceSourceOrigin => {
  if (sender.kind === 'push') {
    return sender.identity;
  }
  if (sender.kind === 'manual') {
    return 'manual';
  }
  // An outside source is a connector that runs elsewhere: its observations close by its statement as a connector's do.
  return 'connector';
};

const rowOfMessage = (
  sender: ObservationSender,
  { message, observedAt }: { message: ValidObservationMessage, observedAt: Date },
  target: ResolvedObservation,
  options: ObservationBatchOptions,
): BulkEvidenceRow => ({
  id: target.assetEvidenceId ?? uuidv7(),
  supportingAssetId: target.supportingAssetId,
  cveId: target.cveId,
  mitreTechniqueId: target.mitreTechniqueId,
  expectationType: target.expectationType,
  securityPlatformType: target.securityPlatformType ?? null,
  sourceScenarioId: target.sourceScenarioId ?? null,
  misconfigurationCheck: target.misconfigurationCheck ?? null,
  misconfigurationKind: target.misconfigurationKind ?? null,
  misconfigurationDetail: target.misconfigurationDetail ?? null,
  attackCapabilityId: target.attackCapabilityId ?? null,
  attackFunction: target.attackFunction ?? null,
  attackTechnique: target.attackTechnique ?? null,
  attackProcedureId: target.attackProcedureId ?? null,
  checkName: target.checkName ?? null,
  isExposed: exposureOf(message),
  evaluatedAt: observedAt,
  connectorId: sender.kind === 'connector' ? sender.connectorId : null,
  sourceFindingId: storedObservationId(sender, message.id),
  campaignId: campaignIdOf(message),
  origin: evidenceOriginOf(sender),
  ...(sender.kind === 'outside' || sender.kind === 'manual' ? { source: observationSourceOf(sender) } : {}),
  ...(sender.kind === 'manual' ? { createdBy: sender.userId } : {}),
  reason: options.reasonOf === undefined ? message.evidence ?? null : options.reasonOf(message),
  message,
});

/**
 * The rows each message's `effects` writes and the ids it names that the catalogue does not hold, by
 * message id; a message without `effects` declares none.
 */
const resolveObservationEffects = async ({ repo }: ObservationWriteContext, messages: ReadonlyArray<ValidObservationMessage>) => {
  const ids = messages.map(effectIdsOf);
  const catalogue = {
    capabilityIdByExternalId: await repo.findCapabilityIdsByExternalIds([...new Set(ids.flatMap((id) => id.controls))]),
    knownTechniques: new Set((await repo.findTechniqueIdsByExternalIds([...new Set(ids.flatMap((id) => id.techniques))])).keys()),
  };
  return new Map(messages.map((message) => [observationKeyOf(message), observationEffectsOf(message, catalogue)]));
};

/**
 * Applies one sender's messages and answers each. A message the schema or its rules refuse writes
 * nothing. A re-report (`open`, or `fixed` with its date) is filed through `upsertEvidenceBatch`, an
 * older one too since it still dates the last report and an earlier first sighting; a closing moves
 * only the observation it closes. A batch holds re-reports or closings, never both: each takes its
 * findings in one step (`claimFindingLocks`). `resolve` is handed each standing message with its index in `messages`.
 */
const applyObservationBatch = async (
  ctx: ObservationWriteContext,
  sender: ObservationSender,
  messages: ReadonlyArray<ObservationMessage>,
  resolve: (standing: ReadonlyArray<{ index: number, message: ValidObservationMessage }>) => Promise<ReadonlyMap<string, ResolvedObservation>>,
  options: ObservationBatchOptions = {},
): Promise<{ applied: Array<AppliedObservation>, closed: number, dismissed: number }> => {
  const { repo, eventOrigin } = ctx;
  const tenantId = requireTenantId(eventOrigin);
  const actor = sender.kind === 'manual' ? personActor(sender.userId) : observationActorOf(eventOrigin);
  const receivedAt = options.replay?.at ?? new Date();
  const answers = new Map<number, AppliedObservation>();
  const answer = (index: number, message: { id: string }, supportingAssetId: string | null, value: ObservationAnswer) =>
    answers.set(index, { id: message.id, supportingAssetId, answer: value });

  const valid = messages.flatMap((input, index) => {
    const parsed = parseObservationMessage(input);
    if ('refusal' in parsed) {
      answer(index, input, null, { outcome: 'refused', reason: parsed.refusal });
      return [];
    }
    const { message } = parsed;
    return [{ index, message, observedAt: message.observedAt ?? receivedAt, status: message.status, result: message.result ?? null }];
  });
  const standing = [...Map.groupBy(valid, (entry) => observationKeyOf(entry.message)).values()].flatMap((entries) => {
    const latest = latestObservation(entries);
    for (const entry of entries) {
      if (entry !== latest) {
        answer(entry.index, entry.message, null, { outcome: 'ignored', reason: 'older' });
      }
    }
    return latest === undefined ? [] : [latest];
  });

  const resolved = await resolve(standing.map(({ index, message }) => ({ index, message })));
  const effectsById = await resolveObservationEffects(ctx, standing.map(({ message }) => message));
  const heldById = Map.groupBy(
    await repo.findObservationsBySourceIds(observationSourceOf(sender), standing.map(({ message }) => storedObservationId(sender, message.id))),
    (held) => held.sourceFindingId ?? '',
  );
  const reReports: Array<{ entry: (typeof standing)[number], target: ResolvedObservation, older: boolean }> = [];
  const movedAway: Array<HeldObservation> = [];
  const closings: Array<{ entry: (typeof standing)[number], bound: HeldObservation }> = [];
  for (const entry of standing) {
    const { message, index } = entry;
    const target = resolved.get(observationKeyOf(message));
    if (target === undefined) {
      answer(index, message, null, { outcome: 'asset_unknown' });
      continue;
    }
    const held = (heldById.get(storedObservationId(sender, message.id)) ?? []).filter((row) => row.campaignId === campaignIdOf(message));
    const bound = held.find((row) => row.supportingAssetId === target.supportingAssetId && observesSameFinding(row, target, message));
    if (bound === undefined && held.length > 0) {
      const onAsset = held.filter((row) => row.supportingAssetId === target.supportingAssetId);
      if (onAsset.length === 0 && sender.kind !== 'connector') {
        answer(index, message, target.supportingAssetId, { outcome: 'refused', reason: 'moved_asset' });
        continue;
      }
      // An id sent again for another subject follows it, but only on news the held observation does not outdate, and never to close it.
      if (onAsset.some((row) => observationEffect(entry, row) === 'refresh')) {
        answer(index, message, target.supportingAssetId, { outcome: 'ignored', reason: 'older' });
        continue;
      }
      if (onAsset.length > 0 && isClosingStatus(message.status)) {
        answer(index, message, target.supportingAssetId, { outcome: 'ignored', reason: 'never_opened' });
        continue;
      }
      // A connector's id on another asset is its device or asset matched anew.
      movedAway.push(...held);
    }
    if (bound === undefined && isClosingStatus(message.status)) {
      answer(index, message, target.supportingAssetId, { outcome: 'ignored', reason: 'never_opened' });
      continue;
    }
    const older = bound !== undefined && observationEffect(entry, bound) === 'refresh';
    if (older) {
      // A message older than the one the observation holds still dates the observation, never what it touches.
      effectsById.delete(observationKeyOf(message));
    }
    const ignoredEffects = effectsById.get(observationKeyOf(message))?.ignored;
    answer(index, message, target.supportingAssetId, older
      ? { outcome: 'ignored', reason: 'older' }
      : {
        outcome: 'accepted',
        ...(message.kind === 'attack_simulation' && (target.attackCapabilityId ?? null) === null ? { note: 'no_control' as const } : {}),
        ...(ignoredEffects !== undefined && hasIgnoredEffects(ignoredEffects) ? { ignoredEffects } : {}),
      });
    if (message.status === 'open' || message.status === 'fixed') {
      reReports.push({ entry, target, older });
    } else if (bound !== undefined && older) {
      await repo.setEvidenceSourcesReportedAt([bound.id], receivedAt);
    } else if (bound !== undefined) {
      closings.push({ entry, bound });
    }
  }

  if (reReports.length > 0) {
    const rows = reReports.map(({ entry, target, older }) => ({
      index: entry.index,
      row: {
        ...rowOfMessage(sender, entry, target, options),
        software: older ? undefined : entry.message.software ?? [],
        metadata: older ? undefined : storedMetadataOf(entry.message.metadata ?? []),
        standards: older ? undefined : observationStandardsOf(entry.message),
        effects: effectsById.get(observationKeyOf(entry.message))?.rows,
        techniques: effectsById.get(observationKeyOf(entry.message))?.techniques,
        older,
      },
    }));
    const testsDiffer = await upsertEvidenceBatch(ctx, rows.map(({ row }) => row), options.replay, actor);
    for (const { index, row } of rows) {
      const given = answers.get(index)?.answer;
      if (testsDiffer.has(row.id) && given?.outcome === 'accepted') {
        answer(index, row.message, row.supportingAssetId, { ...given, note: 'tests_differ' });
      }
    }
  }
  for (const [test, rows] of Map.groupBy(movedAway, (row) => findingIsTest(row))) {
    await repo.closeUnreportedObservations(rows.map((row) => row.id), test ? 'retired' : 'not_reported', receivedAt, actor);
  }
  if (movedAway.length > 0) {
    await rederiveFindings(repo, tenantId, { evidenceIds: [...new Set(movedAway.map((row) => row.assetEvidenceId))] }, null, options.replay?.at ?? new Date());
  }

  let dismissed = 0;
  const closedIds = new Set<string>();
  if (closings.length > 0) {
    await claimFindingLocks(repo, options.replay);
    for (const group of Map.groupBy(closings, ({ entry }) => `${entry.status}\u0000${entry.observedAt.toISOString()}`).values()) {
      const { entry } = group[0];
      for (const id of await repo.closeObservations(group.map(({ bound }) => bound.id), entry.status, entry.observedAt, actor, sender.kind === 'manual' ? sender.userId : undefined)) {
        closedIds.add(id);
      }
    }
    // A closing is a message received, whatever date its source gives it. A connector's is left out:
    // its retirement reads that date as what its last read listed.
    if (sender.kind !== 'connector') {
      await repo.setEvidenceSourcesReportedAt(closings.map(({ bound }) => bound.id), receivedAt);
    }
    for (const { entry, bound } of closings) {
      if (!closedIds.has(bound.id)) {
        // The observation already says it, or an open of the same instant outweighs it.
        answer(entry.index, entry.message, bound.supportingAssetId, { outcome: 'ignored', reason: bound.status === entry.status ? 'already_closed' : 'older' });
      }
    }
    const closed = closings.filter(({ bound }) => closedIds.has(bound.id));
    for (const [reason, group] of Map.groupBy(closed, ({ entry }) => options.reasonOf?.(entry.message) ?? null)) {
      const written = await rederiveFindings(repo, tenantId, { evidenceIds: [...new Set(group.map(({ bound }) => bound.assetEvidenceId))] }, reason, options.replay?.at ?? new Date());
      dismissed += written.filter(({ row, previousState }) => row.state === 'dismissed' && previousState !== 'dismissed').length;
    }
  }
  return {
    applied: messages.map((message, index) => answers.get(index) ?? { id: message.id, supportingAssetId: null, answer: { outcome: 'ignored', reason: 'older' } }),
    closed: closedIds.size,
    dismissed,
  };
};

/** The family block of a pushed asset, from the identifiers XTM One holds, for the family of its category. */
const pushedProperties = (a: PushedAssetInput): ConnectorAssetProperties | undefined => {
  const p = a.properties;
  if (!p) {
    return undefined;
  }
  const family = identityFamilyOf(a.categoryId);
  if (family === 'machine') {
    return {
      family: 'machine',
      hostname: p.hostname ?? p.fqdn ?? null,
      ipAddresses: p.ipAddresses ?? [],
      macAddresses: p.macAddresses ?? [],
      hardwareUuid: p.hardwareUuid ?? null,
      directoryDeviceId: p.directoryDeviceId ?? null,
      cloudResourceId: p.cloudResourceId ?? null,
    };
  }
  if (family === 'ai_target') {
    return { family: 'ai_target', endpointUrl: p.endpointUrl ?? null };
  }
  if (family === 'identity') {
    return {
      family: 'identity',
      directoryObjectId: p.directoryObjectId ?? null,
      userPrincipalName: p.userPrincipalName ?? null,
      cloudSid: p.cloudSid ?? null,
      onPremSid: p.onPremSid ?? null,
    };
  }
  return undefined;
};

/** The key an observation is stored under, `(connector, source id)`; an XTM One observation has no connector. */
const observationKey = (a: { connectorId: string | null, sourceAssetId: string }) => `${a.connectorId}::${a.sourceAssetId}`;

/**
 * Writes a batch of observations of one provenance (a connector's sync, or an XTM One push) and
 * resolves each through the identity matcher: the observation already on file under its own key
 * keeps its asset, one the matcher ties to an asset the tenant holds joins that asset, and only one
 * that matches nothing creates an asset. Shared by `bulkUpsertAssets` and `upsertPushedAssets`, so
 * a push is normalised and matched exactly as a connector's report is.
 */
const writeAssetObservations = async (
  atomicRepo: SupportingAssetsRepo,
  tenantId: string,
  deduped: ReadonlyArray<ObservationInput>,
  supersededAliases: ReadonlyMap<string, string>,
  origin: Exclude<AssetSourceOrigin, 'user'>,
): Promise<{ sourceAssetIdToAssetId: Map<string, string>, outcomes: Map<string, PushOutcome> }> => {
  // Bounded by what this batch itself carries, never the whole tenant: a row sharing none of
  // these could never be chosen by the matcher below regardless of what else it holds.
  // `sourceAssetIds` is family-independent — it is what lets a resync of an existing row (of
  // any family, with or without properties) find its own key again — while the per-family
  // blocks carry only what that family's matcher tiers read.
  const machineAssets = deduped.filter((a) => identityFamilyOf(a.categoryId) === 'machine');
  const aiTargetAssets = deduped.filter((a) => identityFamilyOf(a.categoryId) === 'ai_target');
  const identityAssets = deduped.filter((a) => identityFamilyOf(a.categoryId) === 'identity');
  const applicationAssets = deduped.filter((a) => identityFamilyOf(a.categoryId) === 'application');
  const applicationUrlHosts = applicationAssets.flatMap((a) => {
    const url = normalizeApplicationUrl(a.url);
    return url === null ? [] : [url.split('/', 1)[0]?.replace(/:\d+$/, '') ?? url];
  });
  const sameAsSourceAssetIds = [...new Set(deduped.flatMap((a) => (a.sameAs ?? []).map((s) => s.sourceAssetId)))];
  const identityProps = (a: Pick<ConnectorAssetInput, 'properties'>) => (a.properties?.family === 'identity' ? a.properties : undefined);
  const identities = {
    sourceAssetIds: [...new Set(deduped.map((a) => a.sourceAssetId))],
    externalReferences: [...new Set(deduped.flatMap((a) => (a.externalReference ? [a.externalReference] : [])))],
    machine: machineAssets.length === 0 ? undefined : {
      // Both spellings of a root-dotted name: the name tier compares them as one host (opencrq #769).
      hostnames: [...new Set(machineAssets.flatMap((a) => {
        const hostname = normalizeHostname(machineProps(a)?.hostname);
        return hostname === null ? [] : [hostname, hostname.replace(/\.+$/, '')].filter(Boolean);
      }))],
      hardwareUuids: [...new Set(machineAssets.flatMap((a) => machinePropValue(a, 'hardwareUuid')))],
      directoryDeviceIds: [...new Set(machineAssets.flatMap((a) => machinePropValue(a, 'directoryDeviceId')))],
      cloudVmIds: [...new Set(machineAssets.flatMap((a) => machinePropValue(a, 'cloudVmId')))],
      cloudResourceIds: [...new Set(machineAssets.flatMap((a) => machinePropValue(a, 'cloudResourceId')))],
      macAddresses: [...new Set(machineAssets.flatMap((a) => normalizeMacs(machineProps(a)?.macAddresses)))],
      agentExternalReferences: [...new Set(machineAssets.flatMap((a) => machinePropValue(a, 'agentExternalReference')))],
    },
    aiTarget: aiTargetAssets.length === 0 ? undefined : {
      normalizedEndpointUrls: [...new Set(aiTargetAssets.flatMap((a) => (
        a.properties?.family === 'ai_target' ? normalizeEndpointUrl(a.properties.endpointUrl) ?? [] : []
      )))],
    },
    identity: identityAssets.length === 0 ? undefined : {
      directoryObjectIds: [...new Set(identityAssets.flatMap((a) => normalizeIdentifier(identityProps(a)?.directoryObjectId) ?? []))],
      // Both columns are searched against this one list: a SID names one principal whichever
      // of the two a source happened to report it under.
      sids: [...new Set(identityAssets.flatMap((a) => [
        normalizeSid(identityProps(a)?.cloudSid) ?? [],
        normalizeSid(identityProps(a)?.onPremSid) ?? [],
      ].flat()))],
    },
    application: applicationAssets.length === 0 ? undefined : {
      names: [...new Set(applicationAssets.flatMap((a) => normalizeApplicationName(a.name) ?? []))],
      urlHosts: [...new Set(applicationUrlHosts)],
    },
    sameAsSourceAssetIds,
  };
  const candidates = await atomicRepo.findCandidateAssetObservationsForIdentities(tenantId, identities);
  const existingAssetIdByKey = new Map(candidates.map((c) => [observationKey(c), c.supportingAssetId]));
  // A connector's own observation, found by the record a push names in `sameAs`: the one join that
  // needs no ladder, since XTM One read that very record from the same source (opencrq #767).
  const connectorAssetIdBySameAsKey = new Map(candidates.flatMap((c) => (
    c.origin === 'connector' && c.source !== null ? [[sameAsKey(c.source, c.sourceAssetId), c.supportingAssetId] as const] : []
  )));
  // Only a source whose category belongs to the asset's current family is matched on. An asset
  // a person moved to another family keeps the old family's properties on file, so moving it
  // back restores them, but those must not pull the old family's observations onto it.
  const index = buildAssetIdentityIndex(candidates
    .filter((c) => identityFamilyOf(c.reportedCategoryId) === identityFamilyOf(c.assetCategoryId))
    .map((c) => ({ assetId: c.supportingAssetId, observation: toAssetObservation(c) })));

  const sourceAssetIdToAssetId = new Map<string, string>();
  const outcomes = new Map<string, PushOutcome>();
  const newAssetRows: Array<{ id: string, tenantId: string, name: string | null, exposure: SupportingAssetExposure, categoryId: AssetCategory, criticality: AssetCriticality, firstSeenAt: Date | null, lastSeenAt: Date | null }> = [];
  const observationRows: Array<typeof supportingAssetSources.$inferInsert> = [];
  // Keyed the same way as observationRows, so the property row can be built from the id
  // `.returning()` hands back rather than the (possibly conflicting) generated one above.
  const machinePropertiesByKey = new Map<string, Omit<typeof supportingAssetMachineProperties.$inferInsert, 'id' | 'supportingAssetSourceId'>>();
  const aiTargetPropertiesByKey = new Map<string, Omit<typeof supportingAssetAiTargetProperties.$inferInsert, 'id' | 'supportingAssetSourceId'>>();
  const identityPropertiesByKey = new Map<string, Omit<typeof supportingAssetIdentityProperties.$inferInsert, 'id' | 'supportingAssetSourceId'>>();
  const touchedAssetIds = new Set<string>();
  const knownAssetIds = new Set(candidates.map((c) => c.supportingAssetId));

  for (const a of deduped) {
    const key = observationKey(a);
    // A merged device only describes its survivor until an observation is on file under the
    // survivor's id: past that, writing it would overwrite the survivor's name, last seen and addresses.
    const survivorAssetId = a.supersededSourceAssetId === undefined ? undefined : existingAssetIdByKey.get(key);
    if (survivorAssetId !== undefined) {
      sourceAssetIdToAssetId.set(a.sourceAssetId, survivorAssetId);
      continue;
    }
    let properties: AssetObservation['properties'];
    if (a.properties?.family === 'machine') {
      properties = { family: 'machine', ...normalizeMachineProperties(a.properties) };
    } else if (a.properties?.family === 'ai_target') {
      properties = { family: 'ai_target', ...normalizeAiTargetProperties(a.properties) };
    } else if (a.properties?.family === 'identity') {
      properties = { family: 'identity', ...normalizeIdentityProperties(a.properties) };
    } else {
      properties = undefined;
    }
    const observation: AssetObservation = {
      id: a.sourceAssetId,
      connectorId: a.connectorId,
      // A connector's sync or an XTM One push, never a manual entry: `origin` says which.
      origin,
      source: a.source,
      sourceAssetId: a.sourceAssetId,
      reportedName: a.name?.trim() || null,
      reportedCategoryId: a.categoryId,
      reportedSubcategoryId: a.subcategoryId ?? null,
      reportedDescription: a.description ?? null,
      reportedExposure: a.exposure ?? 'unknown',
      reportedCriticality: a.criticality ?? 'unknown',
      // Normalised like every other identifier the matcher reads: the common tier joins on
      // equality alone, so a source serializing an absent reference as `""` would have every
      // asset sharing that absence collide on it.
      externalReference: normalizeIdentifier(a.externalReference),
      reportedUrl: a.url?.trim() || null,
      reportedLinkedPerson: normalizeIdentifier(a.linkedPerson),
      // Raw, unlike newAssetRows below: a connector's null here (no observation) must reach
      // the per-source upsert as NULL, not as a fabricated "now" overwriting a real value.
      firstSeenAt: a.firstSeenAt ?? null,
      lastSeenAt: a.lastSeenAt ?? null,
      // Unused by the identity matcher this feeds; attribute resolution always re-reads the
      // upserted row for its real value instead.
      sourceLastActivityAt: new Date(),
      properties,
    };

    const existingAssetId = existingAssetIdByKey.get(key);
    const sameAsAssetId = (a.sameAs ?? [])
      .map((s) => connectorAssetIdBySameAsKey.get(sameAsKey(s.source, s.sourceAssetId)))
      .find((id) => id !== undefined);
    const resolvedAssetId = existingAssetId ?? sameAsAssetId ?? index.resolve(observation) ?? uuidv7();

    if (!existingAssetId) {
      index.register(resolvedAssetId, observation);
    }
    outcomes.set(a.sourceAssetId, existingAssetId ? 'updated' : (knownAssetIds.has(resolvedAssetId) ? 'matched' : 'created'));
    if (!knownAssetIds.has(resolvedAssetId)) {
      knownAssetIds.add(resolvedAssetId);
      newAssetRows.push({
        id: resolvedAssetId,
        tenantId,
        name: observation.reportedName,
        exposure: observation.reportedExposure,
        categoryId: observation.reportedCategoryId,
        criticality: observation.reportedCriticality,
        // Reprojected from the observations further below before this transaction commits, so
        // this row's own value is never read: no fallback here to fabricate an honest null.
        firstSeenAt: observation.firstSeenAt,
        lastSeenAt: observation.lastSeenAt,
      });
    }

    sourceAssetIdToAssetId.set(a.sourceAssetId, resolvedAssetId);
    touchedAssetIds.add(resolvedAssetId);
    observationRows.push({
      id: uuidv7(),
      supportingAssetId: resolvedAssetId,
      tenantId,
      connectorId: a.connectorId,
      origin,
      sourceAssetId: a.sourceAssetId,
      reportedName: observation.reportedName,
      reportedCategoryId: observation.reportedCategoryId,
      reportedSubcategoryId: observation.reportedSubcategoryId,
      reportedDescription: observation.reportedDescription,
      reportedExposure: observation.reportedExposure,
      reportedCriticality: observation.reportedCriticality,
      reportedCriticalityRule: a.criticalityRule ?? null,
      externalReference: observation.externalReference,
      reportedUrl: observation.reportedUrl,
      reportedLinkedPerson: observation.reportedLinkedPerson,
      reportedMarkingRefs: [...new Set(a.markingRefs ?? [])].sort(),
      firstSeenAt: observation.firstSeenAt,
      lastSeenAt: observation.lastSeenAt,
    });
    if (properties?.family === 'machine') {
      machinePropertiesByKey.set(key, {
        tenantId,
        hostname: properties.hostname,
        ipAddresses: [...properties.ipAddresses],
        macAddresses: [...properties.macAddresses],
        seenIp: properties.seenIp,
        hardwareUuid: properties.hardwareUuid,
        directoryDeviceId: properties.directoryDeviceId,
        cloudVmId: properties.cloudVmId,
        cloudResourceId: properties.cloudResourceId,
        cloudProvider: properties.cloudProvider,
        cloudNativeType: properties.cloudNativeType,
        cloudRegion: properties.cloudRegion,
        platform: properties.platform,
        arch: properties.arch,
        vendor: properties.vendor,
        model: properties.model,
        operatingSystem: properties.operatingSystem,
        osVersion: properties.osVersion,
        isEol: properties.isEol,
        agentExternalReference: properties.agentExternalReference,
        agentExecutorType: properties.agentExecutorType,
      });
    } else if (properties?.family === 'ai_target') {
      aiTargetPropertiesByKey.set(key, {
        tenantId,
        provider: properties.provider,
        endpointUrl: properties.endpointUrl,
        normalizedEndpointUrl: properties.normalizedEndpointUrl,
        model: properties.model,
        modality: properties.modality,
        // ai_target_token and ai_target_configuration are never carried this far: neither field
        // exists on ConnectorAssetProperties, so there is nothing here that could persist them.
        systemPrompt: properties.systemPrompt,
      });
    } else if (properties?.family === 'identity') {
      identityPropertiesByKey.set(key, {
        tenantId,
        directoryObjectId: properties.directoryObjectId,
        cloudSid: properties.cloudSid,
        onPremSid: properties.onPremSid,
        userPrincipalName: properties.userPrincipalName,
        accountDomain: properties.accountDomain,
        accountName: properties.accountName,
        directoryType: properties.directoryType,
        identityProvider: properties.identityProvider,
        department: properties.department,
        jobTitle: properties.jobTitle,
        isEnabled: properties.isEnabled,
        assignedRoles: [...properties.assignedRoles],
        privilegedPimRoles: [...properties.privilegedPimRoles],
      });
    }
  }

  // A device Defender merged away is still the id the caller holds: its findings must resolve
  // to the surviving asset rather than be dropped for want of a key. Applied after the loop,
  // from the survivor's own final resolution, so it never depends on which of the two rows
  // sharing the remapped key the earlier dedup happened to keep. The observation still keyed
  // on the superseded id stays on file: deleting it alone would leave its asset with no source
  // at all, which the detail page reads as hand-created, while the duplicate asset row itself
  // survives — retiring that row means repointing its evidence onto the survivor first.
  for (const [supersededSourceAssetId, survivorSourceAssetId] of supersededAliases) {
    const finalAssetId = sourceAssetIdToAssetId.get(survivorSourceAssetId);
    if (finalAssetId !== undefined) {
      sourceAssetIdToAssetId.set(supersededSourceAssetId, finalAssetId);
    }
  }

  for (let i = 0; i < newAssetRows.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.insertSupportingAssetBatch(newAssetRows.slice(i, i + BATCH_CHUNK_SIZE));
  }

  // The parent source row first: PostgreSQL returns the *existing* row on conflict, so the
  // property row below is keyed off what this hands back, never off the uuidv7() generated
  // above — that one is only ever right for a genuine insert. A row the upsert found unchanged
  // is skipped and comes back with nothing: its id is read separately, since its property
  // block may still have changed.
  const upsertedSourceRows: Array<{ id: string, connectorId: string | null, sourceAssetId: string }> = [];
  for (let i = 0; i < observationRows.length; i += BATCH_CHUNK_SIZE) {
    upsertedSourceRows.push(...await atomicRepo.upsertSupportingAssetSourceBatch(observationRows.slice(i, i + BATCH_CHUNK_SIZE)));
  }
  const sourceRowIdByKey = new Map(upsertedSourceRows.map((r) => [observationKey(r), r.id]));
  // One call writes one provenance, so every row shares one connector (null for an XTM One push).
  const skippedSourceAssetIds = observationRows
    .filter((row) => !sourceRowIdByKey.has(observationKey({ connectorId: row.connectorId ?? null, sourceAssetId: row.sourceAssetId })))
    .map((row) => row.sourceAssetId);
  const batchConnectorId = observationRows.at(0)?.connectorId ?? null;
  for (let i = 0; i < skippedSourceAssetIds.length; i += BATCH_CHUNK_SIZE) {
    const skippedRows = await atomicRepo.findSourcesByConnectorAndSourceAssetIds(batchConnectorId, skippedSourceAssetIds.slice(i, i + BATCH_CHUNK_SIZE), origin);
    for (const skipped of skippedRows) {
      sourceRowIdByKey.set(observationKey({ connectorId: batchConnectorId, sourceAssetId: skipped.sourceAssetId }), skipped.id);
    }
  }

  const machinePropertyRows = [...machinePropertiesByKey.entries()].flatMap(([key, properties]) => {
    const sourceRowId = sourceRowIdByKey.get(key);
    // Reuses the source row's own id: the two are one-to-one and always written together.
    return sourceRowId === undefined ? [] : [{ id: sourceRowId, supportingAssetSourceId: sourceRowId, ...properties }];
  });
  for (let i = 0; i < machinePropertyRows.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.upsertMachinePropertiesBatch(machinePropertyRows.slice(i, i + BATCH_CHUNK_SIZE));
  }

  const aiTargetPropertyRows = [...aiTargetPropertiesByKey.entries()].flatMap(([key, properties]) => {
    const sourceRowId = sourceRowIdByKey.get(key);
    return sourceRowId === undefined ? [] : [{ id: sourceRowId, supportingAssetSourceId: sourceRowId, ...properties }];
  });
  for (let i = 0; i < aiTargetPropertyRows.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.upsertAiTargetPropertiesBatch(aiTargetPropertyRows.slice(i, i + BATCH_CHUNK_SIZE));
  }

  const identityPropertyRows = [...identityPropertiesByKey.entries()].flatMap(([key, properties]) => {
    const sourceRowId = sourceRowIdByKey.get(key);
    return sourceRowId === undefined ? [] : [{ id: sourceRowId, supportingAssetSourceId: sourceRowId, ...properties }];
  });
  for (let i = 0; i < identityPropertyRows.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.upsertIdentityPropertiesBatch(identityPropertyRows.slice(i, i + BATCH_CHUNK_SIZE));
  }

  // A connector's source that changed family would otherwise leave the other families' rows
  // behind, back on the asset's card the day a person moves the asset to one of them: only a
  // person's own blocks outlive a family change (`writeManualAssetProperties`). Every family
  // therefore clears the other two for the sources it just wrote. A source reporting no family
  // at all is left untouched — a detail call that simply did not return its row must not erase
  // an identity the matcher still needs.
  const sourceIdsOf = (rows: ReadonlyArray<{ supportingAssetSourceId: string }>) => rows.map((row) => row.supportingAssetSourceId);
  const machineSourceIds = sourceIdsOf(machinePropertyRows);
  const aiTargetSourceIds = sourceIdsOf(aiTargetPropertyRows);
  const identitySourceIds = sourceIdsOf(identityPropertyRows);

  const staleMachineSourceIds = [...aiTargetSourceIds, ...identitySourceIds];
  for (let i = 0; i < staleMachineSourceIds.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.deleteMachinePropertiesBySourceIds(staleMachineSourceIds.slice(i, i + BATCH_CHUNK_SIZE));
  }
  const staleAiTargetSourceIds = [...machineSourceIds, ...identitySourceIds];
  for (let i = 0; i < staleAiTargetSourceIds.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.deleteAiTargetPropertiesBySourceIds(staleAiTargetSourceIds.slice(i, i + BATCH_CHUNK_SIZE));
  }
  const staleIdentitySourceIds = [...machineSourceIds, ...aiTargetSourceIds];
  for (let i = 0; i < staleIdentitySourceIds.length; i += BATCH_CHUNK_SIZE) {
    await atomicRepo.deleteIdentityPropertiesBySourceIds(staleIdentitySourceIds.slice(i, i + BATCH_CHUNK_SIZE));
  }

  await reprojectAssets(atomicRepo, [...touchedAssetIds]);
  return { sourceAssetIdToAssetId, outcomes };
};

export const supportingAssetsService = defineService(
  'supportingAssets',
  supportingAssetsRepository,
).dependsOn(() => [cveService, organizationsService, techniqueMappingService, findingSourcesService]).implement({
  /**
   * Folds the tenant's duplicate assets (opencrq #767): re-runs the identity resolution over every
   * observation on file, and merges each group the resolution now joins into its survivor (the
   * oldest connector-observed asset). Idempotent: a second run finds nothing. `dryRun` answers the
   * plan and writes nothing. One transaction per group, so a large tenant never holds one lock for
   * the whole estate.
   */
  dedupeTenantAssets: async ({ atomic, eventOrigin }, params: { dryRun: boolean }) => {
    const tenantId = requireTenantId(eventOrigin);
    const actor = observationActorOf(eventOrigin);
    const assets: Array<DedupeAsset> = [];
    const heads = new Map<string, { name: string | null, categoryId: AssetCategory }>();
    let after: string | null = null;
    for (;;) {
      const cursor: string | null = after;
      const page = await atomic(async ({ repo }) => {
        const read = await repo.findTenantAssetObservationsPage(cursor, DEDUPE_PAGE_ASSETS);
        const assetHeads = await repo.findAssetHeadsByIds([...new Set(read.rows.map((r) => r.supportingAssetId))]);
        return { ...read, assetHeads };
      });
      const createdAtById = new Map(page.assetHeads.map((h) => [h.id, h.createdAt]));
      for (const h of page.assetHeads) {
        heads.set(h.id, { name: h.name, categoryId: h.categoryId });
      }
      for (const [assetId, rows] of groupBy(page.rows, (r) => r.supportingAssetId)) {
        assets.push({
          id: assetId,
          createdAt: createdAtById.get(assetId) ?? new Date(0),
          connectorObserved: rows.some((r) => r.origin === 'connector'),
          // Only the observations of the asset's current family are matched on, as a sync does.
          observations: rows
            .filter((r) => identityFamilyOf(r.reportedCategoryId) === identityFamilyOf(r.assetCategoryId))
            .map(toAssetObservation),
        });
      }
      if (page.lastAssetId === null) {
        break;
      }
      after = page.lastAssetId;
    }
    const groups = planAssetDedupe(assets);
    const describe = (id: string) => ({ id, name: heads.get(id)?.name ?? null, categoryId: heads.get(id)?.categoryId ?? null });
    const report = groups.map((g) => ({ survivor: describe(g.survivorId), duplicates: g.duplicateIds.map(describe) }));
    if (!params.dryRun) {
      for (const group of groups) {
        await atomic(async ({ repo, deps }) => {
          const ids = [group.survivorId, ...group.duplicateIds];
          await repo.lockSupportingAssetsForDeletion(ids);
          await claimFindingLocks(repo, undefined);
          await repo.lockFindingsOnAssets(ids);
          await deps.organizations.markEstateChangedByAssets(group.duplicateIds);
          await repo.mergeSupportingAssetsInto(tenantId, group.survivorId, group.duplicateIds, actor);
          await reprojectAssets(repo, [group.survivorId]);
        });
      }
    }
    return {
      dryRun: params.dryRun,
      assetsRead: assets.length,
      groups: report.length,
      assetsMerged: groups.reduce((n, g) => n + g.duplicateIds.length, 0),
      report,
    };
  },
  /**
   * `mapIntoOrganizationId` is the closed risk scope the asset is created inside, resolved by the
   * caller: an asset created by hand there is mapped into it, or it would not appear in the very
   * list it was created from. The two writes share one transaction.
   */
  createSupportingAsset: async ({ atomic, eventOrigin }, values: {
    id: string,
    name?: string | null,
    description?: string | null,
    ownerId?: string | null,
    /** An owner named as text (an XTM One push): resolved to a member, never trusted as an id. */
    ownerName?: string | null,
    exposure: SupportingAssetExposure,
    categoryId: AssetCategory,
    subcategoryId?: AssetSubcategory | null,
    criticality?: AssetCriticality,
    url?: string | null,
    linkedPerson?: string | null,
    firstSeenAt?: Date | null,
    lastSeenAt?: Date | null,
    mapIntoOrganizationId?: string | null,
    properties?: ManualAssetProperties,
    tagNames?: Array<string>,
    /** The groups this caller puts the asset in, by name and optional external reference; replaces this caller's own memberships. */
    groups?: Array<PushedAssetGroup>,
  }): Promise<{ owner: OwnerDecision['report'] | null }> => {
    if (!('tenantId' in eventOrigin)) {
      throw newError('Tenant context required');
    }
    const tenantId = eventOrigin.tenantId;
    assertSubcategoryWithin(values.subcategoryId, values.categoryId);
    const name = values.name?.trim() ? values.name.trim() : null;
    const description = values.description?.trim() ? values.description.trim() : null;
    const url = values.url?.trim() ? values.url.trim() : null;
    const ownerName = values.ownerName?.trim() ? values.ownerName.trim() : null;
    // The owner's text is kept as the linked person whatever the resolution says.
    const linkedPerson = values.linkedPerson?.trim() ? values.linkedPerson.trim() : ownerName;
    const criticality = values.criticality ?? 'unknown';
    return atomic(async ({ repo, deps }) => {
      const owner = await decideAssetOwner(repo, tenantId, values.ownerId, ownerName, null);
      // A hand-created asset has no observation and no connector: it is the canonical row from
      // the start, and never enters the identity matcher.
      await repo.insertSupportingAsset({
        id: values.id,
        tenantId,
        name,
        description,
        ownerId: owner.write?.ownerId ?? null,
        ownerSource: owner.write?.ownerSource ?? null,
        exposure: values.exposure,
        categoryId: values.categoryId,
        subcategoryId: values.subcategoryId ?? null,
        criticality,
        url,
        linkedPerson,
        firstSeenAt: values.firstSeenAt ?? null,
        lastSeenAt: values.lastSeenAt ?? null,
      });
      if (values.mapIntoOrganizationId != null) {
        await deps.organizations.mapAssetsIntoScope(values.mapIntoOrganizationId, [values.id]);
      }
      if (values.properties) {
        await writeManualAssetProperties(repo, tenantId, values.id, values.categoryId, values.properties);
        await refreshDerivedName(repo, values.id);
      }
      if (values.tagNames) {
        await writeManualAssetTags(repo, eventOrigin, tenantId, values.id, values.tagNames);
      }
      if (values.groups) {
        await writeAssetGroupsOfPush(repo, eventOrigin, tenantId, values.id, values.groups);
      }
      // Pin every scalar the creator gave it, on the same basis as `updateSupportingAsset`: once
      // the asset can be adopted by a matching connector, reprojection would otherwise recompute
      // these from the observation and overwrite what was typed here (owner excluded, the
      // platform owns it and no rule ever resolves it). An `unknown` exposure or criticality is
      // the form's default, not a statement, and must not hide what an adopting connector reports.
      if (eventOrigin.type !== 'client') {
        return { owner: owner.report };
      }
      const setAt = new Date();
      const setByUserId = originUserId(eventOrigin) ?? null;
      const manualAttributes: Array<{ attribute: AssetManualAttribute, value: string | null }> = [
        { attribute: 'name', value: name },
        { attribute: 'exposure', value: values.exposure === 'unknown' ? null : values.exposure },
        { attribute: 'category', value: values.categoryId },
        { attribute: 'subcategory', value: values.subcategoryId ?? null },
        { attribute: 'criticality', value: criticality === 'unknown' ? null : criticality },
        { attribute: 'description', value: description },
        { attribute: 'url', value: url },
        { attribute: 'linkedPerson', value: linkedPerson },
      ];
      for (const { attribute, value } of manualAttributes) {
        if (value === null) {
          continue;
        }
        await repo.upsertManualValue({ supportingAssetId: values.id, attribute, value, setByUserId, setAt });
      }
      return { owner: owner.report };
    });
  },
  updateSupportingAsset: async ({ atomic, eventOrigin }, id: string, values: {
    name?: string | null,
    description?: string | null,
    ownerId?: string | null,
    /** An owner named as text (an XTM One push): resolved to a member, never trusted as an id. */
    ownerName?: string | null,
    exposure?: SupportingAssetExposure,
    categoryId?: AssetCategory,
    subcategoryId?: AssetSubcategory | null,
    criticality?: AssetCriticality,
    url?: string | null,
    linkedPerson?: string | null,
    firstSeenAt?: Date | null,
    lastSeenAt?: Date | null,
    properties?: ManualAssetProperties,
    tagNames?: Array<string>,
    /** The groups this caller puts the asset in, by name and optional external reference; replaces this caller's own memberships. */
    groups?: Array<PushedAssetGroup>,
  }): Promise<{ owner: OwnerDecision['report'] | null }> => {
    if (!('tenantId' in eventOrigin)) {
      throw newError('Tenant context required');
    }
    const tenantId = eventOrigin.tenantId;
    const name = values.name !== undefined ? (values.name?.trim() || null) : undefined;
    const description = values.description !== undefined ? (values.description?.trim() || null) : undefined;
    const url = values.url !== undefined ? (values.url?.trim() || null) : undefined;
    const ownerName = values.ownerName?.trim() ? values.ownerName.trim() : null;
    // The owner's text is kept as the linked person whatever the resolution says.
    const linkedPerson = values.linkedPerson !== undefined
      ? (values.linkedPerson?.trim() || null)
      : (ownerName ?? undefined);
    return atomic(async ({ repo: atomicRepo }) => {
      // The only guard against a foreign asset: the source and property tables' policies check the
      // row's own tenant, not the asset's, so everything below relies on this read through `views`.
      const current = await atomicRepo.findSupportingAssetById(id);
      if (!current) {
        throw new SupportingAssetNotFoundError();
      }
      const owner = await decideAssetOwner(atomicRepo, tenantId, values.ownerId, ownerName, current);
      const categoryId = values.categoryId ?? current.categoryId;
      assertSubcategoryWithin(values.subcategoryId, categoryId);
      // A category switched on its own must not keep a subcategory of the old one: a hand-created
      // asset is never reprojected, so nothing else would ever drop it.
      const subcategoryId = values.subcategoryId === undefined
        && values.categoryId !== undefined
        && current.subcategoryId !== null
        && SUBCATEGORY_TO_CATEGORY[current.subcategoryId] !== categoryId
        ? null
        : values.subcategoryId;
      await atomicRepo.updateSupportingAsset(id, {
        ownerId: owner.write?.ownerId,
        ownerSource: owner.write?.ownerSource,
        exposure: values.exposure,
        categoryId: values.categoryId,
        subcategoryId,
        criticality: values.criticality,
        url,
        linkedPerson,
        firstSeenAt: values.firstSeenAt,
        lastSeenAt: values.lastSeenAt,
        name,
        description,
        updatedAt: new Date(),
      });
      if (values.properties) {
        await writeManualAssetProperties(atomicRepo, tenantId, id, categoryId, values.properties);
      } else if (values.categoryId !== undefined) {
        // The matcher skips a source reporting a category outside the asset's current family, so the
        // manual one follows the asset: left behind, a block typed for this family would stop being
        // matched on once the asset is moved back to it.
        await atomicRepo.updateManualSourceCategory(id, categoryId);
      }
      // A category switch changes which family block the name is read from, so it recomputes too.
      if (values.properties || values.categoryId !== undefined) {
        await refreshDerivedName(atomicRepo, id);
      }
      if (values.tagNames) {
        await writeManualAssetTags(atomicRepo, eventOrigin, tenantId, id, values.tagNames);
      }
      if (values.groups) {
        await writeAssetGroupsOfPush(atomicRepo, eventOrigin, tenantId, id, values.groups);
      }
      // A value a person sets by hand outranks every resolution rule from here on; owner is
      // excluded, the platform owns it and no rule resolves it.
      // Every attribute present is pinned, whatever it holds: the update sheet submits only the
      // fields the user touched, so an attribute they left alone never reaches here.
      if (eventOrigin.type !== 'client') {
        return { owner: owner.report };
      }
      const setAt = new Date();
      const setByUserId = originUserId(eventOrigin) ?? null;
      const manualAttributes: Array<{ attribute: AssetManualAttribute, value: string | null | undefined }> = [
        { attribute: 'name', value: name },
        { attribute: 'exposure', value: values.exposure },
        { attribute: 'category', value: values.categoryId },
        { attribute: 'subcategory', value: subcategoryId },
        { attribute: 'criticality', value: values.criticality },
        { attribute: 'description', value: description },
        { attribute: 'url', value: url },
        { attribute: 'linkedPerson', value: linkedPerson },
      ];
      for (const { attribute, value } of manualAttributes) {
        if (value === undefined) {
          continue;
        }
        // A `null` value clears the field: it must also clear any earlier pin on it, or the pin
        // outranks the clear at the next reprojection and silently restores the old value.
        if (value === null) {
          await atomicRepo.deleteManualValue(id, attribute);
          continue;
        }
        await atomicRepo.upsertManualValue({ supportingAssetId: id, attribute, value, setByUserId, setAt });
      }
      return { owner: owner.report };
    });
  },
  /**
   * Clears every hand-set value on the asset and re-derives it from its observations. An asset
   * no live connector observes — hand-created, carrying only its own manual observation, or only
   * observations whose connector was deleted — has nothing to resync, and is left untouched, tags
   * included: a resync corrects what automation reports, not what a person enriched by hand, and
   * an orphaned observation is a frozen report nothing will ever refresh.
   */
  resyncSupportingAssetWithConnectors: async ({ atomic }, id: string) => atomic(async ({ repo: atomicRepo }) => {
    await atomicRepo.lockSupportingAssetsForReprojection([id]);
    const rows = await atomicRepo.findAssetObservationsByAssetIds([id]);
    if (!rows.some((row) => row.connectorId !== null)) {
      return;
    }
    const connectorRows = rows.filter((row) => row.origin !== 'user');
    const connectorObservations = connectorRows.map((row) => toAssetObservation(row));
    await atomicRepo.deleteManualValues(id);
    await atomicRepo.deleteManualSourceByAssetId(id);
    const [lift] = await atomicRepo.findCriticalityLiftsByAssetIds([id]);
    const resolved = resolveAssetAttributes(connectorObservations, [], lift?.criticality ?? null);
    await atomicRepo.reprojectSupportingAssets([{ id, ...resolved }]);
    await writeDerivedNames(atomicRepo, [id], new Map([[id, connectorRows]]));
  }),
  deleteSupportingAssets: async ({ atomic }, ids: Array<string>) => await atomic(async ({ repo, deps }) =>
    await deleteAssetsAndStampEstate(repo, deps, ids)),
  getByHostnames: async ({ repo }, hostnames: Array<string>) => repo.findByHostnames(hostnames),
  getSupportingAsset: async ({ repo }, id: string) => {
    const asset = await repo.findSupportingAssetById(id);
    if (!asset) {
      return null;
    }
    const [sources, findingSourceNames, outsideSources, manualValues, linkedTags, manualTagLinks, pointers, relations, lift] = await Promise.all([
      repo.findSourcesByAssetIds([id]),
      repo.findFindingSourceNamesByAssetIds([id]),
      repo.findOutsideSourcePairingsByAssetId(id),
      repo.findManualValuesByAssetIds([id]),
      repo.findTagsByAssetIds([id]),
      repo.findManualTagLinksByAssetIds([id]),
      repo.findMergedTagPointers(),
      repo.findRelationsByAssetId(id),
      repo.findCriticalityLiftByAssetId(id),
    ]);
    const manualSource = sources.find((s) => s.origin === 'user');
    const manualTagIds = new Set(manualTagLinks.map((link) => link.tagId));
    const rootsById = new Map<string, DisplayedTag>(linkedTags.filter((tag) => !pointers.has(tag.id)).map((tag) => [tag.id, tag]));
    const missingRootIds = [...new Set(linkedTags.map((tag) => resolveTagRoot(pointers, tag.id)))].filter((rootId) => !rootsById.has(rootId));
    for (const root of await repo.findTagsByIds(missingRootIds)) {
      rootsById.set(root.id, root);
    }
    const family = identityFamilyOf(asset.categoryId);
    return {
      ...asset,
      sources: sources.map(toSourceSummary),
      findingSourceNames: findingSourceNames.map((row) => row.name),
      /** The external connectors paired with the asset, which report nothing of it but its findings. */
      outsideSources,
      properties: resolveAssetProperties(sources, family),
      // The manual block alone, never merged with a connector's: this is what lets a reader mark
      // a field "set by user" without recomputing provenance field by field — it already won the
      // merge in `properties` above, by ranking first.
      manualProperties: manualSource ? toObservationProperties(manualSource, family) ?? null : null,
      // Every family's block, the current one included: what the edit drawer prefills a family's
      // fields from once the reader switches the category to it, before anything is saved.
      propertiesByFamily: PROPERTY_FAMILIES.flatMap((f) => {
        const properties = resolveAssetProperties(sources, f);
        return properties === null ? [] : [{
          properties,
          manualProperties: manualSource ? toObservationProperties(manualSource, f) ?? null : null,
        }];
      }),
      manualValues,
      // `isManual` marks the asset's own link to that tag, not the tag's own name origin: a tag a
      // connector also asserts here still reads manual, since the two links are separate rows.
      tags: displayAssetTags(linkedTags, manualTagIds, pointers, rootsById),
      relations,
      criticalityLift: lift === null ? null : {
        criticality: lift.criticality,
        fromAsset: lift.fromAssetId === null || lift.fromAssetCriticality === null
          ? null
          : { id: lift.fromAssetId, name: lift.fromAssetName, derivedName: lift.fromAssetDerivedName, criticality: lift.fromAssetCriticality },
      },
    };
  },
  /**
   * `mappedToOrganizationId` narrows the page to a closed scope's mapping, the caller having
   * resolved the mode; `membershipOrganizationId` narrows nothing and only says, per row, whether
   * it is already mapped into that scope, which is what the scope drawer's picker reads while it
   * offers the whole estate. `estateTotal` sizes the estate itself, so a statement line and a
   * selection denominator do not shrink to the search's own result.
   */
  listSupportingAssets: async ({ repo }, params: {
    page: number,
    limit: number,
    search: string | null,
    source: string | null,
    findingSource?: string | null,
    categoryId?: AssetCategory | null,
    categoryMode?: 'only' | 'except',
    /** The assets of this group only, whoever asserted the membership. */
    groupId?: string | null,
    mappedToOrganizationId: string | null,
    membershipOrganizationId: string | null,
    sortBy: AssetSortKey,
    sortDesc: boolean,
  }) => {
    const offset = (params.page - 1) * params.limit;
    const filters = {
      search: params.search,
      source: params.source,
      findingSource: params.findingSource ?? null,
      categoryId: params.categoryId ?? null,
      categoryMode: params.categoryMode ?? 'only',
      groupId: params.groupId ?? null,
      mappedToOrganizationId: params.mappedToOrganizationId,
    };
    // With nothing narrowing the page, `total` already counts the estate, and asking twice counts it twice.
    const narrowed = params.search !== null || params.source !== null || (params.findingSource ?? null) !== null || (params.categoryId ?? null) !== null || (params.groupId ?? null) !== null;
    const [items, total, narrowedEstateTotal] = await Promise.all([
      repo.findSupportingAssetsPage({ ...params, offset }),
      repo.countSupportingAssets(filters),
      narrowed
        ? repo.countSupportingAssets({
          search: null, source: null, categoryId: null, categoryMode: 'only', mappedToOrganizationId: params.mappedToOrganizationId,
        })
        : undefined,
    ]);
    const estateTotal = narrowedEstateTotal ?? total;
    const pageIds = items.map((a) => a.id);
    const [sources, findingSourceNames, groupRows] = await Promise.all([
      repo.findSourceSummariesByAssetIds(pageIds),
      repo.findFindingSourceNamesByAssetIds(pageIds),
      repo.findGroupsByAssetIds(pageIds),
    ]);
    const sourcesByAssetId = groupBy(sources, (s) => s.supportingAssetId);
    const findingSourceNamesByAssetId = groupBy(findingSourceNames, (s) => s.supportingAssetId);
    const groupsByAssetId = groupBy(groupRows, (g) => g.supportingAssetId);
    // Every observation behind the matching assets, not just the page's own: the toolbar's own
    // count must not move when the page changes.
    const totalObservations = await repo.countObservationsForFilter(filters);
    return {
      items: items.map((asset) => ({
        ...asset,
        sources: sourcesByAssetId.get(asset.id) ?? [],
        findingSourceNames: (findingSourceNamesByAssetId.get(asset.id) ?? []).map((row) => row.name),
        groups: (groupsByAssetId.get(asset.id) ?? []).map(({ id, name }) => ({ id, name })),
      })),
      total,
      estateTotal,
      totalObservations,
      page: params.page,
      limit: params.limit,
    };
  },
  /**
   * The supporting assets a dependency drawer offers for one relation of one asset, the ones already
   * linked first. Unlike `listSupportingAssets` it counts no
   * observations and no unfiltered estate: the drawer shows neither, and pays for each keystroke.
   */
  listDependencyCandidates: async ({ repo }, params: {
    page: number,
    limit: number,
    search: string | null,
    source: string | null,
    categoryId: AssetCategory | null,
    dependency: DependencyCandidateScope,
  }) => {
    const filters = {
      search: params.search,
      source: params.source,
      categoryId: params.categoryId,
      categoryMode: 'only' as const,
      mappedToOrganizationId: null,
      dependency: params.dependency,
    };
    const [items, total] = await Promise.all([
      repo.findDependencyCandidatesPage({
        search: params.search,
        source: params.source,
        categoryId: params.categoryId,
        dependency: params.dependency,
        limit: params.limit,
        offset: (params.page - 1) * params.limit,
      }),
      repo.countSupportingAssets(filters),
    ]);
    const sources = await repo.findSourceSummariesByAssetIds(items.map((a) => a.id));
    const sourcesByAssetId = groupBy(sources, (s) => s.supportingAssetId);
    return {
      items: items.map((asset) => ({ ...asset, sources: sourcesByAssetId.get(asset.id) ?? [] })),
      total,
      page: params.page,
      limit: params.limit,
    };
  },
  getAssetCountsBySource: async ({ repo }, mappedToOrganizationId: string | null = null) => repo.getAssetCountsBySource(mappedToOrganizationId),
  getAssetCountsByFindingSource: async ({ repo }, mappedToOrganizationId: string | null = null) => repo.getAssetCountsByFindingSource(mappedToOrganizationId),

  /**
   * Says a finding is there on an asset, by hand, through the message every source sends. A CVE is
   * named by its row or by its published id, which brings a CVE the tenant does not hold into its scope.
   *
   * Filed on the asset's finding of that CVE whatever its state and whoever reports it: a finding holds
   * one observation entered by hand, whoever entered it, which the message opens, reopens or repeats
   * under its author. Two people entering at once both land on it: the one that lost the race runs once
   * more and finds the observation the other filed. Refused when the finding is one the person's
   * markings hide from them.
   */
  createEvidence: async ({ repo, atomic, eventOrigin }, values: {
    id: string,
    supportingAssetId: string,
    cve: { rowId: string } | { publishedId: string },
    userId?: string | null,
  }, dated?: SeedReplay) => {
    const replay = seedReplayOf(dated);
    if (!values.userId) {
      throw newError('userId is required to attach a finding by hand');
    }
    const userId = values.userId;
    requireTenantId(eventOrigin);
    const named = values.cve;
    const asset = await repo.findSupportingAssetById(values.supportingAssetId);
    if (!asset) {
      throw new SupportingAssetNotFoundError();
    }
    const enter = () => atomic(async (ctx) => {
      const { repo: atomicRepo, deps } = ctx;
      // The row is held until the finding commits: the daily purge deletes a CVE nothing carries.
      const cveId = 'rowId' in named
        ? (await deps.cve.lockCve(named.rowId) ? named.rowId : null)
        : await deps.cve.holdCve(named.publishedId);
      const cveCode = cveId === null ? undefined : (await atomicRepo.findCveCodes([cveId])).get(cveId);
      if (cveId === null || cveCode === undefined) {
        throw new CveNotFoundError();
      }
      const entry = { id: uuidv7(), observedAt: replay?.at ?? new Date(), assetId: values.supportingAssetId, cveCode };
      const parsed = parseObservationMessage(manualEntryMessages([entry])[0]);
      const definition = 'refusal' in parsed ? null : findingDefinitionOfMessage(parsed.message, { id: values.id, cveId });
      if (definition === null) {
        throw newError('A finding added by hand names no definition', { entry });
      }
      const heldId = await atomicRepo.findFindingIdOfDefinition(values.supportingAssetId, definition);
      const held = heldId === null ? null : await atomicRepo.findHandObservation(heldId);
      const evidenceId = heldId ?? values.id;
      const [message] = manualEntryMessages([{ ...entry, id: held?.sourceFindingId ?? entry.id }]);
      const { applied: [observation] } = await applyObservationBatch(ctx, { kind: 'manual', userId }, [message], () => Promise.resolve(new Map([[message.id, {
        supportingAssetId: values.supportingAssetId,
        cveId,
        mitreTechniqueId: null,
        expectationType: null,
        assetEvidenceId: evidenceId,
      }]])), { replay });
      if (observation?.answer.outcome !== 'accepted') {
        throw newError('The observation of a finding added by hand was not accepted', { answer: observation?.answer });
      }
      // Another finding took the observation in, one filed meanwhile or one this person cannot read: the transaction rolls it back.
      if (await atomicRepo.findFindingIdOfDefinition(values.supportingAssetId, definition) !== evidenceId) {
        throw new EvidenceAlreadyExistsError();
      }
    });
    const lostRace = (error: unknown) => error instanceof EvidenceAlreadyExistsError
      || isUniqueViolationOf(error, MANUAL_OBSERVATION_UNIQUE) || isUniqueViolationOf(error, ASSET_EVIDENCE_UNIQUE);
    try {
      await enter();
    } catch (error) {
      if (!lostRace(error)) {
        throw error;
      }
      try {
        await enter();
      } catch (again) {
        // A second loss is read as a finding this person cannot read, though a third person racing causes one too.
        throw lostRace(again) ? new EvidenceAlreadyExistsError() : again;
      }
    }
  },

  /**
   * Says a finding entered by hand is no longer there: a `withdrawn` message closes its observation
   * entered by hand, whoever entered it, through the path every message takes. The finding stays, in
   * the state its other sources give, or no longer reported when it has none; a person's decision on it
   * stands. Refused when the finding holds no open observation entered by hand.
   */
  closeEvidenceEntry: async ({ atomic }, params: { evidenceId: string, userId: string }) =>
    atomic(async (ctx) => {
      const held = await ctx.repo.findHandObservation(params.evidenceId);
      if (held?.status !== 'open' || held.sourceFindingId === null || held.cveId === null || held.cveCode === null) {
        throw new NoOpenHandEntryError();
      }
      const { cveId, supportingAssetId } = held;
      const [message] = manualClosingMessages([{ id: held.sourceFindingId, observedAt: new Date(), assetId: supportingAssetId, cveCode: held.cveCode }]);
      const { applied: [observation] } = await applyObservationBatch(ctx, { kind: 'manual', userId: params.userId }, [message], () => Promise.resolve(new Map([[message.id, {
        supportingAssetId,
        cveId,
        mitreTechniqueId: null,
        expectationType: null,
        assetEvidenceId: params.evidenceId,
      }]])));
      if (observation?.answer.outcome !== 'accepted') {
        throw new NoOpenHandEntryError();
      }
    }),

  /**
   * Sets a finding aside under a type and a reason code, with the rationale on top of the code.
   *
   * The code serves reporting and the prose serves the analyst, so neither replaces the other and
   * both are required. One dismissed state carries both types: the type is what the chip, the
   * instance field and the history row report.
   */
  dismissEvidence: async ({ atomic, eventOrigin }, params: {
    evidenceId: string,
    dismissalType: DismissalType,
    reasonCode: DismissalReasonCode,
    reason: string,
    changedByUserId?: string | null,
  }, dated?: SeedReplay) => {
    const replay = seedReplayOf(dated);
    if (!DISMISSAL_REASON_CODES_BY_TYPE[params.dismissalType].includes(params.reasonCode)) {
      throw newError('Reason code does not belong to that dismissal type', {
        dismissalType: params.dismissalType,
        reasonCode: params.reasonCode,
      });
    }
    const reason = params.reason.trim();
    if (reason.length === 0) {
      throw newError('A rationale is required to set a finding aside');
    }
    await atomic(({ repo }) => refusingUnreadableEvidence(() => repo.lockAssetEvidence(params.evidenceId), () => repo.insertEvidenceHistory({
      id: uuidv7(),
      tenantId: requireTenantId(eventOrigin),
      assetEvidenceId: params.evidenceId,
      stateChangedAt: replay?.at ?? new Date(),
      state: 'dismissed',
      reason,
      dismissalType: params.dismissalType,
      dismissalReasonCode: params.reasonCode,
      changedByUserId: params.changedByUserId ?? null,
      origin: 'user',
    })));
  },

  markEvidenceApplicable: async ({ atomic, eventOrigin }, params: {
    evidenceId: string,
    changedByUserId?: string | null,
  }) => {
    await atomic(({ repo }) => refusingUnreadableEvidence(() => repo.lockAssetEvidence(params.evidenceId), () => repo.insertEvidenceHistory({
      id: uuidv7(),
      tenantId: requireTenantId(eventOrigin),
      assetEvidenceId: params.evidenceId,
      stateChangedAt: new Date(),
      state: 'applicable',
      reason: null,
      changedByUserId: params.changedByUserId ?? null,
      origin: 'user',
    })));
  },

  // Hands control back to the connector without altering the current state or rewriting history:
  // appends a row carrying the same state under the `reset` origin, from which `deriveFindingState`
  // hears only verdicts given later. The person who asked stays on the row: stickiness keys off the
  // origin, never off the author.
  resetEvidenceState: async ({ repo, eventOrigin }, params: { evidenceId: string, changedByUserId?: string | null }) => {
    const evidence = await repo.findEvidenceById(params.evidenceId);
    if (!evidence) {
      throw newError('Evidence not found');
    }
    // A finding a person attached carries no reported observation, so nothing will ever come and supersede
    // the row this would write. Handing it back to automation there is not a weaker guarantee, it
    // is an empty one. A source whose connector was since deleted (`connectorId` nulled) is no
    // better: nothing will ever refresh it either.
    const sources = await repo.findEvidenceSourcesByEvidenceIds([params.evidenceId]);
    if (!sources.some((s) => s.connectorId !== null)) {
      throw newError('Evidence has no connector to hand control back to');
    }
    const [latest] = await repo.findLatestStatesByEvidenceIds([params.evidenceId]);
    if (!latest) {
      throw newError('Evidence has no history');
    }
    // An entry by hand is no decision to hand back: closing the entry is what leaves the state to the sources.
    const [[first], held] = latest.origin === 'user'
      ? await Promise.all([repo.findFirstHistoryRows([params.evidenceId]), repo.findHandObservation(params.evidenceId)])
      : [[], null];
    if (latest.origin !== 'user' || isEntryRow(latest, first?.id === latest.id, held !== null)) {
      throw newError('Evidence state is not manually set');
    }
    await repo.insertEvidenceHistory({
      id: uuidv7(),
      tenantId: requireTenantId(eventOrigin),
      assetEvidenceId: params.evidenceId,
      stateChangedAt: new Date(),
      state: latest.state,
      // No reason: the row carries none of a person's words, and `origin` is what names it. A string
      // written here reaches the history verbatim, in whatever language the server was written in.
      reason: null,
      changedByUserId: params.changedByUserId ?? null,
      origin: 'reset',
    });
  },

  getEvidenceDetail: async ({ repo }, evidenceId: string) => {
    const evidence = await repo.findEvidenceById(evidenceId);
    if (!evidence) {
      return null;
    }
    const [history, sources, software, observationSources, held, descriptions, tags] = await Promise.all([
      repo.findEvidenceHistoryByEvidenceId(evidenceId),
      repo.findEvidenceSourcesByEvidenceIds([evidenceId]),
      repo.findEvidenceSoftwareByEvidenceIds([evidenceId]),
      repo.findEvidenceObservationSources(evidenceId),
      repo.findHandObservation(evidenceId),
      repo.findDefinitionDescriptions(evidence.definitionId),
      repo.findOpenObservationTags(evidenceId),
    ]);
    const currentState = history.at(-1)?.state ?? null;
    return {
      ...evidence,
      descriptions,
      currentState,
      history: history.map((row, index) => ({ ...row, isEntry: isEntryRow(row, index === 0, held !== null) })),
      sources,
      hasOpenHandEntry: held?.status === 'open',
      observationSources:observationSources.map(({ source }) => source),
      software: software.map(({ vendor, name, version }) => ({ vendor, name, version })),
      tags,
    };
  },

  /** What each source says about the finding, one entry per observation. */
  listEvidenceObservations: async ({ repo }, evidenceId: string) => {
    const [evidence, observations, techniques] = await Promise.all([
      repo.findEvidenceById(evidenceId),
      repo.findEvidenceObservations(evidenceId),
      repo.findEvidenceObservationTechniques(evidenceId),
    ]);
    if (!evidence) {
      return null;
    }
    const techniquesOf = Map.groupBy(techniques, (row) => row.assetEvidenceSourceId);
    const ids = observations.map(({ id }) => id);
    const [metadata, standards, software, measures, cell] = await Promise.all([
      repo.findObservationMetadata(ids),
      repo.findObservationStandards(ids),
      repo.findObservationSoftware(ids),
      repo.findObservationMeasures(ids),
      repo.findAttackCell(evidence.definitionId),
    ]);
    const metadataOf = Map.groupBy(metadata, (entry) => entry.assetEvidenceSourceId);
    const standardsOf = Map.groupBy(standards, (entry) => entry.assetEvidenceSourceId);
    const softwareOf = Map.groupBy(software, (entry) => entry.assetEvidenceSourceId);
    const measuresOf = Map.groupBy(measures, (entry) => entry.assetEvidenceSourceId);
    return {
      findingKind: evidence.definitionKind,
      attackCell: cell ?? null,
      observations: observations.map((observation) => ({
        id: observation.id,
        origin: observation.origin,
        source: observation.source,
        subSource: observation.subSource,
        scope: observationScope(observation),
        status: observation.status,
        result: observation.result,
        metadata: (metadataOf.get(observation.id) ?? []).map(({ label, value, type }) => ({ label, value, type })),
        observedAt: observation.observedAt,
        evaluatedAt: observation.evaluatedAt,
        firstSeenAt: observation.firstSeenAt ?? observation.observedAt,
        lastReceivedAt: observation.lastReportedAt,
        sourceFindingId: observation.sourceFindingId,
        link: observation.link,
        campaign: observation.campaignName ?? observation.campaignId,
        tags: observation.tags ?? [],
        techniques: (techniquesOf.get(observation.id) ?? []).map(({ techniqueExternalId, role }) => ({ techniqueExternalId, role })),
        standards: (standardsOf.get(observation.id) ?? []).map(({ name, standardId, version }) => ({ name, id: standardId, version })),
        evidence: sourceWordsOf(observation.reason),
        description: observation.reportedDescription,
        reportedSeverity: observation.reportedSeverity,
        severityLevel: observation.severityLevel,
        cvssScore: observation.cvssScore,
        remediation: observation.remediation,
        cweIds: observation.reportedCweIds ?? [],
        installedVersion: observation.installedVersion,
        fixedVersion: observation.fixedVersion,
        fixAvailable: observation.fixAvailable,
        software: (softwareOf.get(observation.id) ?? []).map(({ vendor, name, version }) => ({ vendor, name, version })),
        checks: (measuresOf.get(observation.id) ?? []).map(({ controlId, controlExternalId, controlName, reach }) => ({ controlId, controlExternalId, controlName, reach })),
      })),
    };
  },

  listEvidenceRuns: ({ repo }, params: { evidenceId: string, limit: number }) => repo.findEvidenceRuns(params),

  /** Null when the reader may not see the observation's finding. */
  listObservationJournal: async ({ repo }, params: { observationId: string, page: number, limit: number, newestFirst?: boolean }) => {
    const read = await repo.findObservationJournalPage({ observationId: params.observationId, limit: params.limit, offset: (params.page - 1) * params.limit, newestFirst: params.newestFirst });
    if (read === undefined) {
      return null;
    }
    const lines = read.rows.map(({ oldValue, newValue, ...line }) => ({
      ...line,
      before: decodeObservationJournalValue(oldValue),
      after: decodeObservationJournalValue(newValue),
    }));
    const controlIdOf = (value: ObservationJournalValue): Array<string> =>
      (value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value.capabilityId === 'string' ? [value.capabilityId] : []);
    const controls = new Map((await repo.findControlLabels([...new Set(lines.flatMap((line) => (line.field === 'effects' ? [...controlIdOf(line.before), ...controlIdOf(line.after)] : [])))]))
      .map((control) => [control.id, control]));
    // An effect names its control by id, which no screen can show.
    const named = (value: ObservationJournalValue): ObservationJournalValue => {
      const control = controlIdOf(value).map((id) => controls.get(id)).at(0);
      return control === undefined || value === null || typeof value !== 'object' || Array.isArray(value)
        ? value
        : { ...value, controlExternalId: control.externalId, controlName: control.name };
    };
    return {
      items: lines.map((line) => (line.field === 'effects' ? { ...line, before: named(line.before), after: named(line.after) } : line)),
      total: read.total,
      page: params.page,
      limit: params.limit,
    };
  },

  getApplicableTechniquesForAsset: ({ repo }, assetId: string) =>
    repo.findApplicableTechniquesForAsset(assetId),

  /**
   * The scope's applicable findings on each day the activity heatmap draws, oldest first, days read
   * in the viewer's `timeZone`. A finding counts on a day when its last state change by the end of
   * that day left it applicable, so one without any history does not count yet.
   */
  getEvidenceActivity: async (
    { repo },
    scope: EvidenceActivityScope,
    timeZone: string,
    mappedToOrganizationId: string | null = null,
  ): Promise<Array<EvidenceActivityDay>> => {
    const days = daysEndingOn(calendarDayIn(timeZone, new Date()), EVIDENCE_ACTIVITY_DAYS);
    const spans = await repo.findApplicableSpans(scope, { timeZone, firstDay: days[0] }, mappedToOrganizationId);
    return countSpansByDay(spans, days);
  },

  listAffectedAssets: async ({ repo }, params: {
    flaw: AffectedAssetsFlaw,
    page: number,
    limit: number,
    sortBy: AffectedAssetSortKey,
    sortDesc: boolean,
  }) => {
    const [items, total] = await Promise.all([
      repo.findAffectedAssetsPage({ ...params, offset: (params.page - 1) * params.limit }),
      repo.countAffectedAssets(params.flaw),
    ]);
    return { items, total, page: params.page, limit: params.limit };
  },
  getAssetCountBySubcategory: async ({ repo }, mappedToOrganizationId: string | null = null) =>
    repo.countBySubcategory(mappedToOrganizationId),
  getAssetCountBySubcategoryAndIdentityState: async ({ repo }, mappedToOrganizationId: string | null) =>
    repo.countBySubcategoryAndIdentityState(mappedToOrganizationId),

  /**
   * Normalises, matches against every existing observation in the tenant and reprojects the
   * derived attributes onto the canonical row. Returns a map keyed by the connector's own
   * `sourceAssetId`, so a caller can build evidence rows off the connector's own device ids.
   */
  bulkUpsertAssets: async ({ atomic, eventOrigin }, assets: Array<ConnectorAssetInput>) => {
    if (!('tenantId' in eventOrigin)) {
      throw newError('Tenant context required');
    }
    const tenantId = eventOrigin.tenantId;
    if (assets.length === 0) {
      return new Map<string, string>();
    }

    // A Defender-side self-merge is followed rather than treated as a new device: the merged
    // observation lands on the surviving id's key, so it is never a duplicate. `connectorId` is
    // uniform across one call (one connector syncs at a time), which is what makes this safe.
    const withMergeApplied: Array<ConnectorAssetInput & { supersededSourceAssetId?: string }> = assets.map((a) => (
      a.mergedIntoSourceAssetId && a.mergedIntoSourceAssetId !== a.sourceAssetId ? { ...a, sourceAssetId: a.mergedIntoSourceAssetId, supersededSourceAssetId: a.sourceAssetId } : a
    ));

    // A batch can carry the same device twice (e.g. two vulnerable packages produced two rows
    // upstream); keep the last one, mirroring the connector handlers' own per-page dedup. The
    // survivor's own row always wins over a device merged into it, whose details are stale.
    const byKey = new Map<string, ConnectorAssetInput & { supersededSourceAssetId?: string }>();
    for (const a of withMergeApplied) {
      const key = `${a.connectorId}::${a.sourceAssetId}`;
      const held = byKey.get(key);
      if (held === undefined || held.supersededSourceAssetId !== undefined || a.supersededSourceAssetId === undefined) {
        byKey.set(key, a);
      }
    }
    const deduped = [...byKey.values()];

    // Collected from every remapped row, before the dedup above can keep only one entry per key:
    // the survivor's own natural row shares that same key, and whichever of the two wins the
    // dedup must not decide whether the id it superseded is remembered.
    const supersededAliases = new Map<string, string>();
    for (const a of withMergeApplied) {
      if (a.supersededSourceAssetId !== undefined) {
        supersededAliases.set(a.supersededSourceAssetId, a.sourceAssetId);
      }
    }

    return atomic(async ({ repo: atomicRepo }) =>
      (await writeAssetObservations(atomicRepo, tenantId, deduped, supersededAliases, 'connector')).sourceAssetIdToAssetId);
  },

  /**
   * An XTM One push (opencrq #669): each asset is written as an XTM One observation, keyed
   * `xtm_one:<XTM One asset id>` with no connector, normalised as `bulkUpsertAssets` normalises a
   * connector's report, and resolved through the same identity matcher: a pushed host OpenAEV or
   * Microsoft Graph already reports joins that asset instead of duplicating it. A second push of the
   * same asset updates its observation. Tags and groups keep their `xtm_one` authorship.
   */
  upsertPushedAssets: async ({ atomic, eventOrigin }, assets: Array<PushedAssetInput>) => {
    const tenantId = requireTenantId(eventOrigin);
    if (assets.length === 0) {
      return [];
    }
    // The last entry of an asset listed twice wins, as a connector's page dedup keeps its last row.
    const bySourceAssetId = new Map(assets.map((a) => [a.sourceAssetId, a]));
    // A push carries no date of its own: an asset is seen when XTM One pushes it.
    const pushedAt = new Date();
    const deduped: Array<ObservationInput> = [...bySourceAssetId.values()].map((a) => ({
      sourceAssetId: xtmOneObservationId(a.sourceAssetId),
      connectorId: null,
      source: XTM_ONE_SOURCE,
      firstSeenAt: pushedAt,
      lastSeenAt: pushedAt,
      categoryId: a.categoryId,
      subcategoryId: a.subcategoryId ?? null,
      name: a.name ?? null,
      description: a.description ?? null,
      exposure: a.exposure,
      criticality: a.criticality,
      externalReference: a.externalReference ?? null,
      url: a.url ?? null,
      linkedPerson: a.ownerName ?? null,
      properties: pushedProperties(a),
      sameAs: a.sameAs ?? [],
    }));
    return atomic(async ({ repo: atomicRepo }) => {
      await atomicRepo.ensureSources(tenantId, [XTM_ONE_SOURCE]);
      const { sourceAssetIdToAssetId, outcomes } = await writeAssetObservations(atomicRepo, tenantId, deduped, new Map(), 'xtm_one');
      const items: Array<{ sourceAssetId: string, supportingAssetId: string, outcome: PushOutcome }> = [];
      for (const a of bySourceAssetId.values()) {
        const key = xtmOneObservationId(a.sourceAssetId);
        const supportingAssetId = sourceAssetIdToAssetId.get(key);
        const outcome = outcomes.get(key);
        if (supportingAssetId === undefined || outcome === undefined) {
          continue;
        }
        if (a.tags) {
          await writeManualAssetTags(atomicRepo, eventOrigin, tenantId, supportingAssetId, a.tags);
        }
        if (a.groups) {
          await writeAssetGroupsOfPush(atomicRepo, eventOrigin, tenantId, supportingAssetId, a.groups);
        }
        items.push({ sourceAssetId: a.sourceAssetId, supportingAssetId, outcome });
      }
      return items;
    });
  },

  /**
   * Where each XTM One asset now lives (opencrq #769): the asset holding XTM One's observation of it.
   * A merge (`dedupeTenantAssets`) moves that observation onto the survivor, so this is the redirect a
   * push reads before it updates an id it stored: a merged-away id answers its survivor, and an asset
   * XTM One never pushed, or withdrew, is absent from the answer.
   */
  resolvePushedAssets: async ({ repo }, sourceAssetIds: Array<string>) => {
    const rows = await repo.findSourcesByConnectorAndSourceAssetIds(null, sourceAssetIds.map(xtmOneObservationId), 'xtm_one');
    const byKey = new Map(rows.map((row) => [row.sourceAssetId, row.supportingAssetId]));
    return sourceAssetIds.flatMap((sourceAssetId) => {
      const supportingAssetId = byKey.get(xtmOneObservationId(sourceAssetId));
      return supportingAssetId === undefined ? [] : [{ sourceAssetId, supportingAssetId }];
    });
  },

  /**
   * Withdraws XTM One's observation of these assets (XTM One asset ids) and nothing else: an asset
   * another source still observes is re-derived from what is left, and an asset left with no
   * source is removed only when nobody put anything into it, the rule a connector leaving follows.
   */
  withdrawPushedAssets: async ({ atomic }, sourceAssetIds: Array<string>) =>
    atomic(async ({ repo: atomicRepo, deps }) => {
      const rows = await atomicRepo.findSourcesByConnectorAndSourceAssetIds(null, sourceAssetIds.map(xtmOneObservationId), 'xtm_one');
      if (rows.length === 0) {
        return { sources: 0, assets: 0 };
      }
      const affectedIds = [...new Set(rows.map((row) => row.supportingAssetId))];
      await atomicRepo.lockSupportingAssetsForDeletion(affectedIds);
      await atomicRepo.deleteSupportingAssetSourcesByIds(rows.map((row) => row.id));
      const stillObserved = new Set(await atomicRepo.findAssetIdsWithConnectorSource(affectedIds));
      const orphanIds = affectedIds.filter((id) => !stillObserved.has(id));
      // No connector is retiring: every relation still counts as an investment.
      const investedIds = new Set(await atomicRepo.findInvestedAssetIds({ assetIds: orphanIds, retiringConnectorId: NO_RETIRING_CONNECTOR }));
      const removableIds = orphanIds.filter((id) => !investedIds.has(id));
      if (removableIds.length > 0) {
        await deleteAssetsAndStampEstate(atomicRepo, deps, removableIds);
      }
      await reprojectAssets(atomicRepo, affectedIds.filter((id) => stillObserved.has(id)));
      return { sources: rows.length, assets: removableIds.length };
    }),

  /**
   * Files XTM One's findings (opencrq #713) on the one finding per asset and CVE, as one more source
   * beside the connectors': a CVE XTM One, Defender and OpenAEV all report is one finding with three
   * sources. The push becomes messages (`xtmOnePushMessages`) keyed by (source, external id), so a
   * second push refreshes its source and never adds a finding, and a `fixed` for one never pushed open
   * writes nothing. The asset is the one XTM One pushed, or an OpenCRQ id; a finding on an asset this
   * tenant does not hold answers `asset_unknown` and writes nothing.
   */
  upsertPushedEvidence: async ({ atomic, eventOrigin, deps }, findings: Array<PushedEvidenceInput>, onRecordingFailure: RecordingFailureHandler = ignoreRecordingFailure) => {
    const tenantId = requireTenantId(eventOrigin);
    const { answers, applied: recorded } = await atomic(async (ctx) => {
      const { repo: atomicRepo } = ctx;
      await atomicRepo.registerPushIdentity({ id: uuidv7(), tenantId, pushIdentity: 'xtm_one', ...XTM_ONE_REGISTRATION });
      const pushingAccountId = originServiceAccountId(eventOrigin);
      if (pushingAccountId !== undefined) {
        await atomicRepo.bindPushRegistrationAccount('xtm_one', pushingAccountId);
      }
      const messages = xtmOnePushMessages(findings);
      const known = new Set((await atomicRepo.findObservationsBySourceIds(XTM_ONE_SOURCE, messages.map((m) => m.id))).map((row) => row.sourceFindingId));
      let heldBefore = new Set<string>();
      let resolvedById: ReadonlyMap<string, ResolvedObservation> = new Map();
      const { applied } = await applyObservationBatch(ctx, { kind: 'push', identity: 'xtm_one' }, messages, async (resolving) => {
        resolvedById = await resolvePushedObservations(ctx, resolving.map(({ message }) => message));
        const targets = [...resolvedById.values()];
        heldBefore = new Set([
          ...(await atomicRepo.findCveFindingKeys(targets.flatMap((t) => (t.cveId === null ? [] : [{ supportingAssetId: t.supportingAssetId, cveId: t.cveId }])))),
          ...(await atomicRepo.findWeaknessFindingKeys(targets.flatMap((t) => (t.misconfigurationDetail ? [{ supportingAssetId: t.supportingAssetId, weakness: t.misconfigurationDetail }] : [])))),
        ]);
        return resolvedById;
      }, { reasonOf: xtmOneReason });
      return {
        applied,
        answers: xtmOnePushAnswers(findings, applied, (id): PushOutcome => {
          const target = resolvedById.get(id);
          if (known.has(id)) {
            return 'updated';
          }
          return target !== undefined && heldBefore.has(`${target.supportingAssetId}:${target.cveId ?? target.misconfigurationDetail}`) ? 'matched' : 'created';
        }),
      };
    });
    await deps.findingSources.recordPushCall('xtm_one', recorded).catch(onRecordingFailure);
    return answers;
  },

  /**
   * Withdraws XTM One's report of these findings (source and external id) and nothing else, each as a
   * `withdrawn` message dated when it is received: a finding another source still reports keeps its
   * state, and one left with no source standing closes as no longer reported. A key never pushed is
   * answered ignored, and one already withdrawn changes nothing, so a replay is harmless.
   */
  withdrawPushedEvidence: async ({ atomic, eventOrigin, deps }, findings: Array<{ source: string, externalId: string }>, onRecordingFailure: RecordingFailureHandler = ignoreRecordingFailure) => {
    const tenantId = requireTenantId(eventOrigin);
    const { withdrawal, applied } = await atomic(async (ctx) => {
      await ctx.repo.registerPushIdentity({ id: uuidv7(), tenantId, pushIdentity: 'xtm_one', ...XTM_ONE_REGISTRATION });
      const ids = findings.map(xtmOneFindingId);
      const heldById = new Map((await ctx.repo.findObservationsBySourceIds(XTM_ONE_SOURCE, ids)).map((row) => [row.sourceFindingId ?? '', row]));
      const messages = xtmOneWithdrawalMessages({ findings, heldById });
      const result = await applyObservationBatch(ctx, { kind: 'push', identity: 'xtm_one' }, messages, (standing) => Promise.resolve(new Map(standing.map(({ message }) => {
        const held = heldById.get(message.id)!;
        return [message.id, {
          supportingAssetId: held.supportingAssetId,
          cveId: held.cveId,
          mitreTechniqueId: held.mitreTechniqueId,
          expectationType: held.expectationType,
          securityPlatformType: held.securityPlatformType,
          misconfigurationCheck: held.misconfigurationCheck,
          misconfigurationKind: held.misconfigurationKind,
          misconfigurationDetail: held.misconfigurationDetail,
        }];
      }))), { reasonOf: xtmOneReason });
      return {
        applied: result.applied,
        withdrawal: {
          withdrawn: result.closed,
          closed: result.dismissed,
          items: xtmOneWithdrawalAnswers(findings, new Map(result.applied.map((item) => [item.id, item.answer]))),
        },
      };
    });
    await deps.findingSources.recordPushCall('xtm_one', applied).catch(onRecordingFailure);
    return withdrawal;
  },

  /**
   * The description, url and linked person each of the connector's sources currently reports, keyed
   * by the connector's own `sourceAssetId`: the fields only a generic asset's `GET /assets/{id}`
   * serves. A source the connector has not written is absent from the map; a field it reports none
   * of is `null`.
   */
  getReportedOverviewFields: async (
    { repo }, connectorId: string, sourceAssetIds: Array<string>,
  ): Promise<Map<string, ReportedOverviewFields>> => {
    const fields = new Map<string, ReportedOverviewFields>();
    for (let i = 0; i < sourceAssetIds.length; i += BATCH_CHUNK_SIZE) {
      const rows = await repo.findReportedOverviewFieldsBySourceAssetIds(connectorId, sourceAssetIds.slice(i, i + BATCH_CHUNK_SIZE));
      for (const row of rows) {
        fields.set(row.sourceAssetId, { description: row.reportedDescription, url: row.reportedUrl, linkedPerson: row.reportedLinkedPerson });
      }
    }
    return fields;
  },

  /**
   * Writes the description, url and linked person a connector's sources report, and re-derives the
   * canonical attributes of the assets whose source changed, in one transaction. The url and the
   * linked person are stored as `bulkUpsertAssets` stores them (trimmed, never blank). An entry
   * equal to what the source holds is not written and does not move the source's `updated_at`; a
   * `null` field clears it. A `sourceAssetId` the connector has no source for is ignored, and so is
   * one listed twice (the last entry wins). A hand-set value keeps winning the asset's own.
   */
  updateReportedOverviewFields: async (
    { atomic }, input: { connectorId: string, entries: Array<{ sourceAssetId: string } & ReportedOverviewFields> },
  ): Promise<void> => {
    const entries = [...new Map(input.entries.map((entry) => [entry.sourceAssetId, {
      sourceAssetId: entry.sourceAssetId,
      description: entry.description,
      url: entry.url?.trim() || null,
      linkedPerson: normalizeIdentifier(entry.linkedPerson),
    }])).values()];
    if (entries.length === 0) {
      return;
    }
    await atomic(async ({ repo: atomicRepo }) => {
      const changedAssetIds = await atomicRepo.updateSourceReportedOverviewFields(input.connectorId, entries);
      for (let i = 0; i < changedAssetIds.length; i += BATCH_CHUNK_SIZE) {
        await reprojectAssets(atomicRepo, changedAssetIds.slice(i, i + BATCH_CHUNK_SIZE));
      }
    });
  },

  /**
   * Drops the observations a connector keyed under an identifier it has since replaced with a
   * stronger one, and re-derives the assets they were folded into.
   *
   * An account first seen in a logon event is keyed by its SID; once the directory returns it, the
   * connector keys it by its object id instead and the matcher folds the two onto one asset. Both
   * observations then sit on that asset, under one connector, and nothing else in the estate ever
   * retires a source row — a connector that stops reporting a key leaves it on file.
   *
   * Called after the replacement has been upserted, never before: the superseded row is what the
   * matcher reads to find the asset in the first place.
   */
  retireSupersededSources: async ({ atomic }, params: { connectorId: string, sourceAssetIds: Array<string> }) =>
    atomic(async ({ repo: atomicRepo }) => {
      const rows = await atomicRepo.findSourcesByConnectorAndSourceAssetIds(params.connectorId, params.sourceAssetIds);
      if (rows.length === 0) {
        return 0;
      }
      await atomicRepo.deleteSupportingAssetSourcesByIds(rows.map((row) => row.id));
      await reprojectAssets(atomicRepo, [...new Set(rows.map((row) => row.supportingAssetId))]);
      return rows.length;
    }),

  /**
   * Drops every observation a connector holds under these source ids, for records the connector
   * has decided to stop importing, and removes the assets that leaves with nothing: no source of
   * any kind and nothing a person put into them (see `findInvestedAssetIds`). An asset still
   * observed is re-derived from what is left; an asset kept only by a person's work keeps its last
   * projection, since a reprojection from no observation has nothing to say.
   */
  retireConnectorSources: async ({ atomic }, params: { connectorId: string, sourceAssetIds: Array<string> }) =>
    atomic(async ({ repo: atomicRepo, deps }) => {
      const rows = await atomicRepo.findSourcesByConnectorAndSourceAssetIds(params.connectorId, params.sourceAssetIds);
      if (rows.length === 0) {
        return { sources: 0, assets: 0 };
      }
      const affectedIds = [...new Set(rows.map((row) => row.supportingAssetId))];
      await atomicRepo.lockSupportingAssetsForDeletion(affectedIds);
      await atomicRepo.deleteSupportingAssetSourcesByIds(rows.map((row) => row.id));
      const stillObserved = new Set(await atomicRepo.findAssetIdsWithConnectorSource(affectedIds));
      const orphanIds = affectedIds.filter((id) => !stillObserved.has(id));
      const investedIds = new Set(await atomicRepo.findInvestedAssetIds({ assetIds: orphanIds, retiringConnectorId: params.connectorId }));
      const removableIds = orphanIds.filter((id) => !investedIds.has(id));
      if (removableIds.length > 0) {
        await deleteAssetsAndStampEstate(atomicRepo, deps, removableIds);
      }
      await reprojectAssets(atomicRepo, affectedIds.filter((id) => stillObserved.has(id)));
      return { sources: rows.length, assets: removableIds.length };
    }),

  /**
   * Brings every device's lift to the band its assigned identities give it, then reprojects the
   * devices whose lift changed and those alone: a reprojection is a write on the asset, so a run
   * with nothing to change has to write nothing.
   */
  recomputeCriticalityLifts: async ({ atomic, eventOrigin }, params: { batchSize?: number } = {}) => {
    if (eventOrigin.type !== 'job') {
      throw newError('Criticality lifts are recomputed by their job alone', { origin: eventOrigin.type });
    }
    const { tenantId } = eventOrigin;
    const { batchSize = BATCH_CHUNK_SIZE } = params;
    return await atomic(async ({ repo: atomicRepo }) => {
      const assignments = await atomicRepo.findCriticalityLiftAssignments();
      const stored = await atomicRepo.findAllCriticalityLifts();
      const computed = computeCriticalityLifts(assignments);
      const { upserts, deletedAssetIds, changedAssetIds } = diffCriticalityLifts(stored, computed);
      for (let i = 0; i < upserts.length; i += batchSize) {
        await atomicRepo.upsertCriticalityLifts(upserts.slice(i, i + batchSize).map((lift) => ({ ...lift, tenantId })));
      }
      for (let i = 0; i < deletedAssetIds.length; i += batchSize) {
        await atomicRepo.deleteCriticalityLiftsByAssetIds(deletedAssetIds.slice(i, i + batchSize));
      }
      // A first run after a large sync can change more devices than a statement takes parameters.
      for (const batch of toReprojectionBatches(changedAssetIds, batchSize)) {
        await reprojectAssets(atomicRepo, batch);
      }
      return { lifted: computed.length, changed: changedAssetIds.length };
    });
  },

  /** Both ends a connector's relations join on, read once per pass: its devices' identifiers and its identities' keys. */
  getConnectorRelationEndpoints: async ({ repo }, connectorId: string) => {
    const [devices, identities] = await Promise.all([
      repo.findConnectorDeviceIdentifiers(connectorId),
      repo.findConnectorIdentityKeys(connectorId),
    ]);
    return {
      devices: devices.map((device) => ({ ...device, macAddresses: device.macAddresses ?? [] })),
      identities,
    };
  },

  listConnectorRelations: async ({ repo }, params: { connectorId: string, kind: AssetRelationKind }) =>
    repo.findConnectorRelations(params),

  /**
   * Writes the relations one pass of a connector observed and deletes the ones it retires, in one
   * transaction. Which relations a pass retires is the connector's to decide, from what it holds
   * and which of its sources answered; only the connector's own relations of that kind are deleted.
   */
  reconcileConnectorRelations: async ({ atomic, eventOrigin }, params: {
    connectorId: string,
    kind: AssetRelationKind,
    observedAt: Date,
    relations: ReadonlyArray<{ fromAssetId: string, toAssetId: string, source: AssetRelationSource, evidenceRef?: string | null }>,
    retiredIds: ReadonlyArray<string>,
  }) => {
    if (!('tenantId' in eventOrigin)) {
      throw newError('Tenant context required');
    }
    const tenantId = eventOrigin.tenantId;
    // One statement cannot upsert the same key twice, so a pair reported twice is written once.
    const unique = [...new Map(params.relations.map((relation) => [`${relation.fromAssetId}:${relation.toAssetId}`, relation])).values()];
    return await atomic(async ({ repo: atomicRepo }) => {
      const rows = unique.map((relation) => ({
        id: uuidv7(),
        tenantId,
        connectorId: params.connectorId,
        fromAssetId: relation.fromAssetId,
        toAssetId: relation.toAssetId,
        kind: params.kind,
        source: relation.source,
        evidenceRef: relation.evidenceRef ?? null,
        firstSeenAt: params.observedAt,
        lastReportedAt: params.observedAt,
      }));
      for (let i = 0; i < rows.length; i += BATCH_CHUNK_SIZE) {
        await atomicRepo.upsertRelationsBatch(rows.slice(i, i + BATCH_CHUNK_SIZE));
      }
      let removed = 0;
      for (let i = 0; i < params.retiredIds.length; i += BATCH_CHUNK_SIZE) {
        removed += await atomicRepo.deleteRelationsByIds({
          connectorId: params.connectorId,
          kind: params.kind,
          ids: params.retiredIds.slice(i, i + BATCH_CHUNK_SIZE),
        });
      }
      return { written: rows.length, removed };
    });
  },

  /**
   * The (asset, scope) pairs a connector reported CVE evidence under since the given instant, read
   * back from what was already persisted rather than tracked by the caller, so a run that ingests
   * CVEs page by page needs no growing set in memory. A CVE source is scoped by the id its
   * connector gives the asset, so the scope tells which of the connector's assets reported it.
   * With `scopes`, only the pairs under one of them.
   */
  findCveScopePairsSince: ({ repo }, connectorId: string, since: Date, scopes?: ReadonlyArray<string>) =>
    repo.findCveScopePairsSince(connectorId, since, scopes),

  /**
   * When this connector last observed a misconfiguration under each scope and each scope it prefixes
   * (`<scope>:<port>`), so a check result older than what a scope already holds is not read as the
   * latest. A scope with no observation is absent.
   */
  findMisconfigurationObservedAtByScope: async ({ repo }, connectorId: string, scopes: ReadonlyArray<string>): Promise<Map<string, Date>> => {
    const observed = new Map<string, Date>();
    for (let i = 0; i < scopes.length; i += BATCH_CHUNK_SIZE) {
      for (const row of await repo.findMisconfigurationObservedAtByScope(connectorId, scopes.slice(i, i + BATCH_CHUNK_SIZE))) {
        if (row.observedAt !== null) {
          observed.set(row.scope, row.observedAt);
        }
      }
    }
    return observed;
  },

  /**
   * The links a connector builds for its observations held from before their message carried one. A
   * link a later message wrote is left as it is.
   */
  fillObservationLinks: async ({ repo }, input: { connectorId: string, links: ReadonlyArray<{ id: string, link: string }> }) => {
    for (let i = 0; i < input.links.length; i += BATCH_CHUNK_SIZE) {
      await repo.fillObservationLinks(input.connectorId, input.links.slice(i, i + BATCH_CHUNK_SIZE));
    }
  },

  /**
   * Keeps alive the sources of findings the connector knows are still current but did not
   * re-read in this run, by moving their sync clock to `reportedAt`. A key matches the sources of
   * this connector in that campaign whose finding is the key's (asset, technique, function) and whose tested control is one of the
   * key's `securityPlatformTypes`, so a control
   * the finding no longer carries is left to lapse; a source of another campaign or another
   * connector is left alone. `lastReportedAt` moves, never backwards, and a source a statement
   * retired opens again; neither the finding, its history, `evaluatedAt` nor the source's verdict is
   * touched. Returns the number of sources refreshed.
   */
  refreshEvidenceSources: async ({ repo, eventOrigin }, params: {
    connectorId: string,
    keys: Array<{
      supportingAssetId: string,
      campaignId: string,
      mitreTechniqueId: string,
      expectationType: ExpectationType,
      securityPlatformTypes: Array<string>,
    }>,
    reportedAt: Date,
  }): Promise<number> => {
    const actor = observationActorOf(eventOrigin);
    let refreshed = 0;
    for (let i = 0; i < params.keys.length; i += BATCH_CHUNK_SIZE) {
      const sourceIds = await repo.findEvidenceSourceIdsMatchingKeys(params.connectorId, params.keys.slice(i, i + BATCH_CHUNK_SIZE));
      refreshed += await repo.setEvidenceSourcesReportedAt(sourceIds, params.reportedAt);
      await repo.reopenRetiredObservations(sourceIds, params.reportedAt, actor);
    }
    return refreshed;
  },

  /**
   * Deletes, whole, the tenant's findings no source observes any more (`unobservedSince`), then the
   * definitions of a vulnerability or a misconfiguration no finding carries, a page per transaction.
   * `silentSince` is asked before each page, so a delay raised or turned off (null) while the purge
   * runs holds from the next page on; `signal` is read between two pages, and the next run walks again
   * from the start. A page waits on no message and no rule write: one the tenant's mapping-rules lock
   * is not free for is left to the next run, and so is a finding a sync holds, or whose definition it
   * holds. Runs as a job, whose origin no marking narrows: a finding out of a member's clearance would
   * otherwise read as absent.
   */
  purgeUnobservedFindings: async ({ atomic, eventOrigin }, params: {
    silentSince: () => Promise<Date | null>,
    signal?: AbortSignal,
    pageSize?: number,
  }) => {
    if (eventOrigin.type !== 'job') {
      throw newError('The finding purge runs as a job, whose origin no marking narrows');
    }
    const tenantId = requireTenantId(eventOrigin);
    const { signal, pageSize = PURGE_PAGE_SIZE } = params;
    const result = { findings: 0, definitions: 0, findingPagesHeld: 0, definitionsHeld: false, turnedOff: false, aborted: false };
    const nextSilentSince = async (): Promise<Date | null> => {
      const silentSince = await params.silentSince();
      result.turnedOff = silentSince === null;
      result.aborted = signal?.aborted === true;
      return result.aborted ? null : silentSince;
    };
    let after: string | null = null;
    for (let silentSince = await nextSilentSince(); silentSince !== null; silentSince = await nextSilentSince()) {
      const cursor = after;
      const since = silentSince;
      // The delete recomputes the mapping under the lock shared: taken before the findings, as a message does.
      const page = await atomic(async ({ repo: atomicRepo }) => {
        const ids = await atomicRepo.findFindingIdsPage(cursor, pageSize);
        if (ids.length > 0 && !await atomicRepo.tryHoldTenantFilings(tenantId, 'shared')) {
          return { last: ids.at(-1) ?? null, read: ids.length, deleted: null };
        }
        const locked = await atomicRepo.lockUnobservedFindings(ids, since);
        const held = new Set(await atomicRepo.holdFreeDefinitions(locked.map((row) => row.definitionId)));
        const deletable = locked.filter((row) => held.has(row.definitionId)).map((row) => row.id);
        return { last: ids.at(-1) ?? null, read: ids.length, deleted: await atomicRepo.deleteUnobservedFindings(deletable, since) };
      });
      if (page.deleted === null) {
        result.findingPagesHeld += 1;
      } else {
        result.findings += page.deleted;
      }
      after = page.last;
      if (page.read < pageSize) {
        break;
      }
    }
    if (result.aborted || result.turnedOff) {
      return result;
    }
    let afterDefinition: { kind: string, identifier: string } | null = null;
    while (await nextSilentSince() !== null) {
      const cursor = afterDefinition;
      const page = await atomic(async ({ repo: atomicRepo }) => {
        const rows = await atomicRepo.findPurgeableDefinitionsPage(cursor, pageSize);
        const candidates = rows.filter((row) => !row.carried).map((row) => row.id);
        if (candidates.length > 0 && !await atomicRepo.tryHoldTenantFilings(tenantId, 'exclusive')) {
          return null;
        }
        const last = rows.at(-1);
        return {
          last: last === undefined ? null : { kind: last.kind, identifier: last.identifier },
          read: rows.length,
          deleted: await atomicRepo.deleteDefinitionsWithoutFinding(candidates),
        };
      });
      if (page === null) {
        result.definitionsHeld = true;
        break;
      }
      result.definitions += page.deleted;
      afterDefinition = page.last;
      if (page.read < pageSize) {
        break;
      }
    }
    return result;
  },

  /**
   * Every distinct (asset, campaign) the connector holds a technique source under: the pairs a full
   * re-read of the attack observations must mark as enumerated to retire what no longer comes
   * back. CVE sources are left out, since a re-read of the attack stream says nothing about them.
   */
  findEvidenceCampaignPairsForConnector: ({ repo }, connectorId: string) =>
    repo.findDistinctEvidenceSourceCampaignPairs(connectorId),

  /**
   * A connector's statement that it read these (asset, scope or campaign) pairs whole at `asOf`: every
   * observation it holds open or fixed there and has not reported since is closed, `not_reported`
   * on a vulnerability or a misconfiguration, `retired` on a test, and the findings of those
   * assets are derived again, what no source reports any more retired under `reason`. It compares
   * the time each observation was last received, never the source's own date for it, so what the
   * read itself listed is never closed. Refused for a source that sends its closings itself. Returns
   * the number of findings that changed to dismissed.
   *
   * One transaction per batch of assets, holding the batch's findings until it commits. Inside a
   * caller's transaction the batches share it, and `claimFindingLocks` refuses every batch after the
   * first: such a caller passes one batch of assets at most.
   */
  applyStatement: async ({ atomic, repo, eventOrigin }, statement: {
    connectorId: string,
    pairs: Array<{ supportingAssetId: string } & StatementPart>,
    asOf: Date,
    reason: string,
  }, dated?: SeedReplay): Promise<number> => {
    const replay = seedReplayOf(dated);
    const tenantId = requireTenantId(eventOrigin);
    const actor = observationActorOf(eventOrigin);
    const registration = await repo.findConnectorRegistration(statement.connectorId);
    if (registration?.closesItself !== false) {
      throw new StatementRefusedError(registration === undefined ? 'unregistered' : 'closes_itself');
    }
    const scopesByAssetId = new Map<string, Set<string>>();
    for (const { supportingAssetId, ...part } of statement.pairs) {
      scopesByAssetId.set(supportingAssetId, (scopesByAssetId.get(supportingAssetId) ?? new Set()).add(partOf(part)));
    }
    const allAssetIds = [...scopesByAssetId.keys()];
    let dismissed = 0;
    for (let i = 0; i < allAssetIds.length; i += BATCH_CHUNK_SIZE) {
      const assetIds = allAssetIds.slice(i, i + BATCH_CHUNK_SIZE);
      dismissed += await atomic(({ repo: atomicRepo }) => closeUnreportedInScopes(
        atomicRepo,
        tenantId,
        { connectorId: statement.connectorId },
        { scopesByAssetId, assetIds, asOf: statement.asOf },
        statement.reason,
        replay,
        actor,
      ));
    }
    return dismissed;
  },

  /**
   * A connector's observation messages, cut to the bounds of the schema (`fitObservationMessage`) and
   * applied under its registration: the later of two messages for an id stands, and an id sent on
   * another asset moves there, closing the observation it left. Returns one answer per message.
   */
  applyObservations: async ({ atomic }, connectorId: string, messages: ReadonlyArray<ObservationMessage>, dated?: SeedReplay) => {
    const replay = seedReplayOf(dated);
    if (messages.length === 0) {
      return [];
    }
    return atomic(async (ctx) => {
      const registration = await ctx.repo.findConnectorRegistration(connectorId);
      if (registration === undefined) {
        throw newError('A connector sends observations under its registration, and this one has none', { connectorId });
      }
      const connector = { kind: 'connector' as const, connectorId, source: registration.source };
      const { applied } = await applyObservationBatch(
        ctx,
        connector,
        messages.map(fitObservationMessage),
        (standing) => resolveConnectorObservations(ctx, connector, standing.map(({ message }) => message)),
        { replay },
      );
      return applied;
    });
  },

  /**
   * What an outside source posted, as it posted it: observation messages, refused when the schema
   * does not take them and never cut, and closings, taken only from a source that does not send its
   * own. Re-reports, closing statuses and each closing are applied in a transaction of their own,
   * since each takes its findings in one step. Returns one answer per item, in order; a closing has
   * no id.
   */
  applyOutsideMessages: async ({ atomic, eventOrigin }, source: { id: string, sourceType: OutsideSourceType, closesItself: boolean }, items: ReadonlyArray<unknown>) => {
    const tenantId = requireTenantId(eventOrigin);
    const sender = { kind: 'outside' as const, source: source.sourceType };
    const answers: Array<OutsideAnswer> = items.map((item) => ({ id: idOfItem(item), answer: { outcome: 'refused', reason: 'invalid_message' } }));
    const reReports: Array<{ index: number, message: ValidObservationMessage }> = [];
    const closingStatuses: Array<{ index: number, message: ValidObservationMessage }> = [];
    const closings: Array<{ index: number, closing: ValidObservationClosing }> = [];
    items.forEach((item, index) => {
      if (isObservationClosing(item)) {
        const parsed = observationClosingSchema.safeParse(item);
        if (parsed.success && source.closesItself) {
          answers[index] = { id: null, answer: { outcome: 'refused', reason: 'closing_not_allowed' } };
        } else if (parsed.success) {
          closings.push({ index, closing: parsed.data });
        }
        return;
      }
      const parsed = parseObservationMessage(item);
      if ('refusal' in parsed) {
        answers[index] = { id: idOfItem(item), answer: { outcome: 'refused', reason: parsed.refusal } };
      } else {
        (isClosingStatus(parsed.message.status) ? closingStatuses : reReports).push({ index, message: parsed.message });
      }
    });
    for (const group of [reReports, closingStatuses]) {
      if (group.length === 0) {
        continue;
      }
      let assetOf: OutsideAssetOf = () => null;
      const { applied } = await atomic((ctx) => applyObservationBatch(
        ctx,
        sender,
        group.map(({ message }) => message),
        async (standing) => {
          const resolution = await resolveOutsideObservations(ctx, { source: source.sourceType, registrationId: source.id }, standing.map(({ message }) => message));
          assetOf = resolution.assetOf;
          return resolution.resolved;
        },
      ));
      applied.forEach(({ id, answer }, position) => {
        const { asset } = group[position].message;
        answers[group[position].index] = answer.outcome === 'asset_unknown' ? outsideUnknown(id, asset, assetOf(asset)) : { id, answer };
      });
    }
    if (closings.length === 0) {
      return answers;
    }
    // A closing pairs nothing: closing a scope says nothing of which asset an id names.
    const { assetOf } = await atomic((ctx) => matchOutsideAssets(ctx, source.id, closings.map(({ closing }) => closing.asset)));
    for (const { index, closing } of closings) {
      const match = assetOf(closing.asset);
      if (match === null || !('assetId' in match)) {
        answers[index] = outsideUnknown(null, closing.asset, match);
        continue;
      }
      await atomic(({ repo: atomicRepo }) => closeUnreportedInScopes(
        atomicRepo,
        tenantId,
        { outsideSource: source.sourceType },
        { scopesByAssetId: new Map([[match.assetId, new Set([scopePart(closing.scope)])]]), assetIds: [match.assetId], asOf: closing.asOf },
        null,
        undefined,
        observationActorOf(eventOrigin),
      ));
      answers[index] = { id: null, answer: { outcome: 'accepted' } };
    }
    return answers;
  },

  /**
   * Resolves one connector's tag vocabulary against the tenant's canonical tags and
   * returns `sourceTagId → our tag id`, so the inventory pass can resolve the tags an asset row
   * reports before it links them. Each source tag is matched by its own id first — a
   * rename then follows the tag it already points at (in place, or split off, per
   * `resolveTagOrigin`) instead of creating a duplicate — and only an id this connector has never
   * reported before falls back to matching by name.
   *
   * Processed one tag at a time rather than batched at the SQL level: a split or a merge changes
   * which canonical tag the *next* source tag of the same name should resolve to, so each
   * resolution has to see the previous one's effect — which is also why the whole vocabulary is
   * resolved in one transaction, an interrupted one leaving the tags it had already moved without
   * the ones that answer for them.
   */
  upsertTagVocabulary: async ({ atomic, eventOrigin }, connectorId: string, sourceTags: Array<{ sourceTagId: string, name: string, color: string | null }>) => {
    if (!('tenantId' in eventOrigin)) {
      throw newError('Tenant context required');
    }
    const tenantId = eventOrigin.tenantId;
    const tagIdBySourceTagId = new Map<string, string>();
    if (sourceTags.length === 0) {
      return tagIdBySourceTagId;
    }

    return atomic(async ({ repo }) => {
      const originBySourceTagId = await repo.findTagSourcesForConnector(connectorId, sourceTags.map((t) => t.sourceTagId));
      const originTagIds = [...new Set([...originBySourceTagId.values()].map((o) => o.tagId))];
      const originCountByTagId = await repo.countTagSourcesByTagIds(originTagIds);
      const originTagById = new Map((await repo.findTagsByIds(originTagIds)).map((tag) => [tag.id, tag]));
      const tagIdByName = await repo.findTagsByNames([...new Set(sourceTags.map((t) => t.name))]);

      // Both indexes decide the *next* source tag's resolution, and every action below changes
      // what they should say. Read once and left as snapshots, two origins of one tag renamed in
      // the same payload each split off it and strand the tag they left with no origin at all,
      // and a name a rename freed still resolves to the tag that no longer carries it.
      const moveOrigin = (fromTagId: string | null, toTagId: string | null) => {
        if (fromTagId !== null) {
          originCountByTagId.set(fromTagId, Math.max((originCountByTagId.get(fromTagId) ?? 1) - 1, 0));
        }
        if (toTagId !== null) {
          originCountByTagId.set(toTagId, (originCountByTagId.get(toTagId) ?? 0) + 1);
        }
      };
      const forgetName = (tagId: string) => {
        for (const [name, id] of tagIdByName) {
          if (id === tagId) {
            tagIdByName.delete(name);
          }
        }
      };

      for (const sourceTag of sourceTags) {
        const origin = originBySourceTagId.get(sourceTag.sourceTagId) ?? null;
        const originTag = origin ? originTagById.get(origin.tagId) : undefined;
        const resolution = resolveTagOrigin({
          reportedName: sourceTag.name,
          existingOrigin: origin
            ? {
              tagId: origin.tagId,
              reportedName: origin.reportedName,
              tagName: originTag?.name ?? origin.reportedName,
              tagIsMerged: (originTag?.mergedIntoTagId ?? null) !== null,
            }
            : null,
          isSoleOriginOfCurrentTag: origin !== null && (originCountByTagId.get(origin.tagId) ?? 1) <= 1,
          existingTagIdForReportedName: tagIdByName.get(sourceTag.name) ?? null,
        });

        let resolvedTagId: string;
        switch (resolution.action) {
          case 'noop':
            resolvedTagId = origin!.tagId;
            // A noop can still carry a new name, when the canonical tag already has it.
            if (origin!.reportedName !== sourceTag.name || origin!.reportedColor !== sourceTag.color) {
              await repo.updateTagSource(origin!.id, { reportedName: sourceTag.name, reportedColor: sourceTag.color });
            }
            break;
          case 'renameInPlace':
            resolvedTagId = origin!.tagId;
            await repo.updateTagName(resolvedTagId, sourceTag.name);
            await repo.updateTagSource(origin!.id, { reportedName: sourceTag.name, reportedColor: sourceTag.color });
            forgetName(resolvedTagId);
            break;
          case 'split':
            resolvedTagId = uuidv7();
            await repo.insertTag({ id: resolvedTagId, tenantId, name: sourceTag.name });
            await repo.updateTagSource(origin!.id, { tagId: resolvedTagId, reportedName: sourceTag.name, reportedColor: sourceTag.color });
            moveOrigin(origin!.tagId, resolvedTagId);
            break;
          case 'merge':
            resolvedTagId = resolution.targetTagId;
            await repo.updateTagSource(origin!.id, { tagId: resolvedTagId, reportedName: sourceTag.name, reportedColor: sourceTag.color });
            moveOrigin(origin!.tagId, resolvedTagId);
            if (resolution.deleteOldTag && await repo.deleteTagIfOrphan(origin!.tagId)) {
              forgetName(origin!.tagId);
            }
            break;
          case 'attachExisting':
            resolvedTagId = resolution.targetTagId;
            await repo.insertTagSource({ id: uuidv7(), tenantId, tagId: resolvedTagId, connectorId, sourceTagId: sourceTag.sourceTagId, reportedName: sourceTag.name, reportedColor: sourceTag.color });
            moveOrigin(null, resolvedTagId);
            break;
          case 'createNew':
            resolvedTagId = uuidv7();
            await repo.insertTag({ id: resolvedTagId, tenantId, name: sourceTag.name });
            await repo.insertTagSource({ id: uuidv7(), tenantId, tagId: resolvedTagId, connectorId, sourceTagId: sourceTag.sourceTagId, reportedName: sourceTag.name, reportedColor: sourceTag.color });
            moveOrigin(null, resolvedTagId);
            break;
        }
        // A noop's tag may not carry the reported name, when a user renamed it.
        if (resolution.action !== 'noop') {
          tagIdByName.set(sourceTag.name, resolvedTagId);
        }
        tagIdBySourceTagId.set(sourceTag.sourceTagId, resolvedTagId);
      }
      return tagIdBySourceTagId;
    });
  },

  /**
   * Replaces the tags **this connector** (`null` for a manual caller) asserted on each asset:
   * an entry with an empty `tagIds` clears its own contribution, and another source's
   * links on the same asset are untouched. Several entries can name the same `supportingAssetId` —
   * the matcher can fuse more than one connector observation onto one asset within a single batch —
   * so their tag sets are unioned here before the write.
   */
  setAssetTags: async ({ repo, eventOrigin }, connectorId: string | null, entries: Array<{ supportingAssetId: string, tagIds: Array<string> }>) => {
    const tenantId = requireTenantId(eventOrigin);
    const tagIdsByAssetId = new Map<string, Set<string>>();
    for (const entry of entries) {
      const tagIds = tagIdsByAssetId.get(entry.supportingAssetId) ?? new Set<string>();
      for (const tagId of entry.tagIds) {
        tagIds.add(tagId);
      }
      tagIdsByAssetId.set(entry.supportingAssetId, tagIds);
    }
    const deduped = [...tagIdsByAssetId.entries()].map(([supportingAssetId, tagIds]) => ({ supportingAssetId, tagIds: [...tagIds] }));
    for (let i = 0; i < deduped.length; i += BATCH_CHUNK_SIZE) {
      await repo.setAssetTagsBatch(tenantId, connectorId, deduped.slice(i, i + BATCH_CHUNK_SIZE));
    }
  },

  /**
   * Mirrors one connector's asset groups (#3152, section 2): each reported group is created or
   * updated on its `(connector, sourceGroupId)`, and this connector's memberships are made equal to
   * the members reported (a dynamic group's members as its filter resolved them at sync time). Rows
   * a person or XTM One wrote are never touched. With `complete`, a group of this connector the
   * listing no longer reports is deleted with its memberships; an incomplete listing deletes nothing.
   * Called once per run with every group of the connector, as its memberships are replaced whole.
   */
  syncConnectorAssetGroups: async ({ atomic, eventOrigin }, connectorId: string, groups: Array<{ sourceGroupId: string, name: string, description: string | null, supportingAssetIds: Array<string> }>, complete: boolean) => {
    const tenantId = requireTenantId(eventOrigin);
    return atomic(async ({ repo }) => {
      const stored = (await repo.findAssetGroups()).flatMap((group) =>
        group.connectorId === connectorId && group.sourceGroupId !== null ? [{ ...group, sourceGroupId: group.sourceGroupId }] : []);
      const storedBySourceId = new Map(stored.map((group) => [group.sourceGroupId, group]));
      const wanted: Array<{ assetGroupId: string, supportingAssetId: string }> = [];
      const reported = new Set<string>();
      for (const group of groups) {
        const name = group.name.trim();
        if (name.length === 0 || reported.has(group.sourceGroupId)) {
          continue;
        }
        reported.add(group.sourceGroupId);
        const description = group.description?.trim() || null;
        const existing = storedBySourceId.get(group.sourceGroupId);
        let groupId: string;
        if (existing) {
          groupId = existing.id;
          await repo.updateAssetGroup(groupId, {
            name: existing.name === name ? undefined : name,
            description: existing.description === description ? undefined : description,
          });
        } else {
          groupId = uuidv7();
          await repo.insertAssetGroup({ id: groupId, tenantId, name, description, connectorId, sourceGroupId: group.sourceGroupId });
        }
        for (const supportingAssetId of new Set(group.supportingAssetIds)) {
          wanted.push({ assetGroupId: groupId, supportingAssetId });
        }
      }
      const held = await repo.findGroupMembershipsOfAuthor({ source: 'connector', connectorId });
      const { staleIds, missing } = diffMemberships(held, wanted);
      await repo.deleteGroupMembers(staleIds);
      await repo.insertGroupMembers(missing.map((row) => ({ id: uuidv7(), tenantId, ...row, source: 'connector' as const, connectorId, authorUserId: null })));
      const gone = complete ? stored.filter((group) => !reported.has(group.sourceGroupId)).map((group) => group.id) : [];
      await repo.deleteAssetGroups(gone);
      return { groups: reported.size, membersAdded: missing.length, membersRemoved: staleIds.length, groupsDeleted: gone.length };
    });
  },

  /** The tenant's asset groups with their distinct asset count, for the group filter and column. */
  listAssetGroups: async ({ repo }) => {
    const [groups, counts] = await Promise.all([repo.findAssetGroups(), repo.countAssetsByGroup()]);
    return groups.map(({ id, name, description, externalReference, connectorId }) => ({
      id, name, description, externalReference, fromConnector: connectorId !== null, assetCount: counts.get(id) ?? 0,
    }));
  },

  /** The tenant's root tags (a merged one is not offered), for a tag picker — not just what one asset already carries. */
  listTags: async ({ repo }) => {
    const vocabulary = await repo.findAllTags();
    return vocabulary
      .filter((tag) => tag.mergedIntoTagId === null)
      .map(({ id, name, color }) => ({ id, name, color }));
  },

  /** Every tag of the tenant, merged ones included, with its origins and the assets reaching it through the tags merged into it. */
  listManagedTags: async ({ repo }) => {
    const [vocabulary, origins, directCounts, pointers] = await Promise.all([
      repo.findAllTags(),
      repo.findTagOriginsWithConnector(),
      repo.countAssetsByTagIds(),
      repo.findMergedTagPointers(),
    ]);
    const familyTagIds = [...new Set([...pointers.keys(), ...pointers.values()])];
    const familyLinks = await repo.findTagAssetLinks(familyTagIds);
    const assetCounts = subtreeAssetCounts({
      tagIds: vocabulary.map((tag) => tag.id),
      pointers,
      directCounts,
      familyLinks,
    });
    return assembleManagedTags({ vocabulary, origins, assetCounts });
  },

  renameTag: async ({ atomic }, tagId: string, rawName: string) => {
    const name = rawName.trim();
    try {
      await atomic(async ({ repo }) => {
        const [tag] = await repo.findTagsByIds([tagId]);
        if (!tag) {
          throw new TagNotFoundError();
        }
        if (tag.name === name) {
          return;
        }
        await repo.updateTagName(tagId, name);
      });
    } catch (error) {
      if (isUniqueViolationOf(error, TAG_NAME_UNIQUE)) {
        throw new TagNameTakenError();
      }
      throw error;
    }
  },

  mergeTag: async ({ atomic }, tagId: string, targetTagId: string) => {
    await atomic(async ({ repo }) => {
      await repo.lockTags([tagId, targetTagId]);
      const found = await repo.findTagsByIds([tagId, targetTagId]);
      if (!found.some((tag) => tag.id === tagId) || !found.some((tag) => tag.id === targetTagId)) {
        throw new TagNotFoundError();
      }
      const refusal = checkTagMerge(await repo.findMergedTagPointers(), tagId, targetTagId);
      if (refusal !== null) {
        throw new TagMergeRefusedError(refusal);
      }
      await repo.setTagMergedInto(tagId, targetTagId, new Date());
    });
  },

  unmergeTag: async ({ atomic }, tagId: string) => {
    await atomic(async ({ repo }) => {
      const [tag] = await repo.findTagsByIds([tagId]);
      if (!tag) {
        throw new TagNotFoundError();
      }
      if (tag.mergedIntoTagId === null) {
        throw new TagMergeRefusedError('notMerged');
      }
      await repo.setTagMergedInto(tagId, null, null);
    });
  },

  /** Deletes the tag, and with it every tag merged into it. */
  deleteTag: async ({ atomic }, tagId: string) => {
    await atomic(async ({ repo }) => {
      const [tag] = await repo.findTagsByIds([tagId]);
      if (!tag) {
        throw new TagNotFoundError();
      }
      await repo.deleteTag(tagId);
    });
  },

  /**
   * Rebuilds one connector's `sourceAssetId → supportingAssetId` map from what is already on file,
   * for a resumed sync to pick up where it left off without carrying the map through job state.
   */
  getInventoryAssetIdMap: async ({ repo }, connectorId: string) => {
    const rows = await repo.findSourceAssetIdMapForConnector(connectorId);
    return new Map(rows.map((r) => [r.sourceAssetId, r.supportingAssetId]));
  },
});
