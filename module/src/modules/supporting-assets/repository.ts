import { newError } from '@app/utils';
import { and, asc, count, countDistinct, desc, eq, exists, getTableName, gt, gte, inArray, isNotNull, isNull, max, ne, notExists, notInArray, or, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { union, unionAll } from 'drizzle-orm/pg-core';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { DependencyCandidateRelation } from '../asset-dependencies/constants';
import type { AffectedAssetsFlaw, AffectedAssetSortKey, AssetCategory, AssetManualAttribute, AssetRelationKind, AssetSourceOrigin, EvidenceActivityScope, FindingDefinitionKind, FindingSourcePushIdentity, ObservationSource, ObservationStatus } from './constants';
import type { ApplicableSpan } from './evidence-activity';
import type { ReportedSoftware } from './types';
import type { ObservationEffectRow, ObservationRuleEffectRow, ObservationStandardRow, ObservationTechniqueRow } from './observation-effects';
import type { OwnerCandidate } from './owner-resolution';
import type { DefinitionTests, FiledDefinition, MappingSubject } from './finding-definition';
import type { JournaledObservation, JournaledProperty, ObservationActor, ObservationJournalLine } from './observation-journal';
import type { StoredMetadataEntry } from './observation-metadata';
import type { AssetSortKey, SupportingAssetExposure } from './schema';
import type { RepositoryContext } from '../../registry';
import type { DrizzleDB } from '../../db';
import { LATERAL_ON } from '../../db/lateral';
import { diffRows } from '../../db/row-diff';
import { inUuids } from '../../db/uuid-array';
import { foldedLike, orderByFolded } from '../../db/fold-text';
import { updatedAtOnDataChange, valuesChange } from '../../db/write-guards';
import { MAPPING_RULES_LOCK_CLASS } from '../control-points/constants';
import { sourceLogo } from '../finding-sources/constants';
import { knownSources } from '../finding-sources/schema';
import { findingDefinitionMappingCalls } from '../control-points/schema';
import { defineRepository } from '../../registry';
import { estateFilter, estateOfMappedScope } from '../organizations/estate-filter';
import { assetReadable } from './asset-readable';
import { enabledIdentitiesOf } from './enabled-identities';
import { findingAsset } from './finding-asset';
import { findingDefinitionKind } from './finding-kind';
import { pushedSubSourceName, reportedObservation, reportedSourceName } from './reported-observation';
import { definitionDescriptions } from './definition-descriptions';
import { compareFindingDefinitionKeys, findingLockOrder } from './finding-lock-order';
import { historyRowEnteredAt, latestEvidenceState } from './latest-evidence-state';
import { ASSET_CRITICALITY_SEVERITY, DEFAULT_EVIDENCE_STATE, FINDING_SOURCE_PUSH_IDENTITY_VALUES, NO_SOURCE_NAMES, REPORTED_WEAKNESS } from './constants';
import { effectJournalValue, journalChanges, journalSetChanges, OBSERVATION_JOURNAL_FIELDS, OBSERVATION_JOURNAL_SET_FIELDS, softwareJournalValue, standardJournalValue, statusLine, techniqueJournalValue } from './observation-journal';
import { metadataJournalValue } from './observation-metadata';
import { isReportSql, reopensSilenceSql, standingOrderSql, supersedesObservationSql } from './observation-ordering';
import {
  ASSET_EVIDENCE_KEY,
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSourceEffects,
  assetEvidenceSourceEvents,
  assetEvidenceSourceMetadata,
  assetEvidenceSources,
  assetEvidenceSourceSoftware,
  assetEvidenceSourceStandards,
  assetEvidenceSourceTechniques,
  assetEvidenceVerdicts,
  assetGroupMembers,
  assetGroups,
  findingDefinitionDescriptions,
  findingDefinitions,
  findingSourceAssetPairings,
  findingSourceRegistrations,
  observationRuleEffects,
  supportingAssetAiTargetProperties,
  supportingAssetCriticalityLifts,
  supportingAssetIdentityProperties,
  supportingAssetMachineProperties,
  supportingAssetManualValues,
  supportingAssetRelations,
  supportingAssets,
  supportingAssetSources,
  supportingAssetTags,
  tags,
  tagSources,
} from './schema';

const MAPPING_CALL_CHUNK = 5000;

/** A line binds nine parameters: a chunk stays far below the 65,535 one statement takes. */
const JOURNAL_CHUNK_SIZE = 2000;

export interface ObservationJournalEntry extends ObservationJournalLine {
  tenantId: string,
  assetEvidenceSourceId: string,
  observedAt: Date,
}

const writeObservationJournal = async ({ db }: Pick<RepositoryContext, 'db'>, actor: ObservationActor, entries: ReadonlyArray<ObservationJournalEntry>) => {
  for (let i = 0; i < entries.length; i += JOURNAL_CHUNK_SIZE) {
    await db.insert(assetEvidenceSourceEvents).values(entries.slice(i, i + JOURNAL_CHUNK_SIZE).map((entry) => ({
      id: uuidv7(),
      tenantId: entry.tenantId,
      assetEvidenceSourceId: entry.assetEvidenceSourceId,
      field: entry.field,
      oldValue: entry.oldValue,
      newValue: entry.newValue,
      userId: actor.userId,
      serviceAccountId: actor.serviceAccountId,
      observedAt: entry.observedAt,
    })));
  }
};

const journaledColumns = <T extends Pick<typeof assetEvidenceSources, JournaledProperty>>(table: T): Pick<T, JournaledProperty> => ({
  status: table.status,
  result: table.result,
  reason: table.reason,
  scope: table.scope,
  subSource: table.subSource,
  readsVersion: table.readsVersion,
  installedVersion: table.installedVersion,
  fixedVersion: table.fixedVersion,
  fixAvailable: table.fixAvailable,
  reportedDescription: table.reportedDescription,
  reportedSeverity: table.reportedSeverity,
  severityLevel: table.severityLevel,
  cvssScore: table.cvssScore,
  remediation: table.remediation,
  tags: table.tags,
  reportedCweIds: table.reportedCweIds,
  campaignName: table.campaignName,
});

/**
 * The order a writer locks observations in before reading what they hold for the journal: their
 * findings' (`findingLockOrder`), then their id. Read unlocked, two writers closing one observation at
 * once would both name the status it held before either, and lose the step between them.
 */
const observationLockOrder = (views: RepositoryContext['views']): Array<SQL> => [
  sql`(select row(${sql.join(findingLockOrder(views.assetEvidence), sql`, `)}) from ${views.assetEvidence} where ${views.assetEvidence.id} = ${views.assetEvidenceSources.assetEvidenceId})`,
  sql`${views.assetEvidenceSources.id}`,
];

const lockHeldStatuses = async ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, ids: ReadonlyArray<string>) =>
  new Map((await db.select({ id: views.assetEvidenceSources.id, status: views.assetEvidenceSources.status })
    .from(views.assetEvidenceSources)
    .where(inUuids(views.assetEvidenceSources.id, [...ids]))
    .orderBy(...observationLockOrder(views))
    .for('no key update'))
    .map((row) => [row.id, row.status]));

const heldStatusOf = (held: ReadonlyMap<string, ObservationStatus>, id: string): ObservationStatus => {
  const status = held.get(id);
  if (status === undefined) {
    throw newError('An observation was closed that its locked read did not hold', { id });
  }
  return status;
};

/**
 * Criticality and exposure are ordinal vocabularies held in text columns, so ordering on the column
 * itself sorts them alphabetically — which put `unknown` ahead of `very_high`.
 * `ASSET_CRITICALITY_SEVERITY` and this rank them instead, least first, matching the order OpenAEV
 * declares its own `AssetCriticality` in. Both are
 * exhaustive, so a band added to either vocabulary stops compiling until it is placed on the ladder.
 */
const EXPOSURE_RANK: Record<SupportingAssetExposure, number> = {
  unknown: 0, internal: 1, internet_facing: 2,
};

const rankOf = (column: PgColumn, ranks: Record<string, number>): SQL =>
  sql`case ${column} ${sql.join(Object.entries(ranks).map(([value, rank]) => sql`when ${value} then ${rank}`), sql` `)} else -1 end`;

/** Read per row of `views.supportingAssets`: the asset's findings whose state is applicable. */
const applicableEvidenceCount = (views: RepositoryContext['views']) => sql<number>`(
  select count(*)::int
  from ${views.assetEvidence}
  where ${views.assetEvidence.supportingAssetId} = ${views.supportingAssets.id}
    and ${views.assetEvidence.currentState} = ${DEFAULT_EVIDENCE_STATE}
)`;

/**
 * A CVE is resolved through the tenant's own catalogue row, whose id the findings carry. Compared as
 * a scalar rather than `IN (subquery)`: the lookup then becomes a parameter, and the stored-state
 * indexes serve the order of a page instead of the planner sorting every finding of the CVE.
 */
const affectedAssetsOfFlaw = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, flaw: AffectedAssetsFlaw) => ('cveId' in flaw
  ? eq(views.assetEvidence.cveId, db.select({ id: views.cve.id }).from(views.cve).where(eq(views.cve.cveId, flaw.cveId)).limit(1))
  : eq(views.assetEvidence.mitreTechniqueId, flaw.mitreTechniqueId));

/**
 * A tag with the colour its newest origin reporting one gives it, merged tags included. The colour
 * tie-break is shared by every reader of the vocabulary, so it is written once.
 */
const selectTagVocabulary = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, where?: SQL) =>
  db
    .selectDistinctOn([views.tags.id], {
      id: views.tags.id,
      name: views.tags.name,
      color: views.tagSources.reportedColor,
      mergedIntoTagId: views.tags.mergedIntoTagId,
      mergedAt: views.tags.mergedAt,
    })
    .from(views.tags)
    .leftJoin(views.tagSources, eq(views.tagSources.tagId, views.tags.id))
    .where(where)
    .orderBy(
      views.tags.id,
      sql`${views.tagSources.reportedColor} is null`,
      desc(views.tagSources.id),
    );

/**
 * Row-locks the tags in id order, so two transactions touching overlapping tags queue instead of
 * deadlocking. The lock lives as long as the enclosing transaction.
 */
const lockTagRows = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, tagIds: Array<string>) =>
  db.select({ id: views.tags.id })
    .from(views.tags)
    .where(inArray(views.tags.id, tagIds))
    .orderBy(views.tags.id)
    .for('update');

/** A reprojection statement carries one CASE branch per row and column, so it is chunked small. */
const REPROJECT_CHUNK_SIZE = 500;
/** Six columns a row: well under the 65,535 bind parameters a statement takes. */
const SOFTWARE_INSERT_CHUNK = 5000;
/** Eight columns a row, under the 65,535 parameters of one statement. */
const EFFECT_INSERT_CHUNK = 5000;
/** Seven columns a row, under the 65,535 parameters of one statement. */
const METADATA_INSERT_CHUNK = 5000;
/** Six columns a row, under the 65,535 parameters of one statement. */
const STANDARD_INSERT_CHUNK = 5000;

type ObservationReport = { assetEvidenceId: string, connectorId: string | null, sourceFindingId: string, campaignId: string | null, journalAt: Date | null };

/** Each report with the id of the observation it names, a report naming none on file left out. */
const reportedObservations = async <R extends ObservationReport>(
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  reports: ReadonlyArray<R>,
): Promise<Array<R & { assetEvidenceSourceId: string }>> => {
  const sources = await db
    .select({
      id: views.assetEvidenceSources.id,
      assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
      connectorId: views.assetEvidenceSources.connectorId,
      sourceFindingId: views.assetEvidenceSources.sourceFindingId,
      campaignId: views.assetEvidenceSources.campaignId,
    })
    .from(views.assetEvidenceSources)
    .where(inUuids(views.assetEvidenceSources.assetEvidenceId, [...new Set(reports.map((report) => report.assetEvidenceId))]));
  const sourceKey = (row: { assetEvidenceId: string, connectorId: string | null, sourceFindingId: string | null, campaignId: string | null }) =>
    JSON.stringify([row.assetEvidenceId, row.connectorId, row.sourceFindingId, row.campaignId]);
  const sourceIdByKey = new Map(sources.map((source) => [sourceKey(source), source.id]));
  return reports.flatMap((report) => {
    const assetEvidenceSourceId = sourceIdByKey.get(sourceKey(report));
    return assetEvidenceSourceId === undefined ? [] : [{ ...report, assetEvidenceSourceId }];
  });
};
const FINDING_DEFINITION_CHUNK_SIZE = 1000;

/**
 * The key `attribute-resolution.ts` ranks sources of one authority on: the later of the source's
 * last change and its last sighting of the asset, so a source that stopped reporting loses to one
 * still reporting. A source reporting no sighting (an OpenAEV endpoint without an agent) is ranked
 * on its last change alone. Both are bounded by the database clock, `last_seen_at` being
 * clamped when written (`upsertSupportingAssetSourceBatch`).
 */
const sourceLastActivityAt = ({ views }: Pick<RepositoryContext, 'views'>) =>
  sql<Date>`greatest(${views.supportingAssetSources.updatedAt}, ${views.supportingAssetSources.lastSeenAt})`
    .mapWith(views.supportingAssetSources.updatedAt);

/**
 * A property block is one more value its source reports: writing one (new or changed) moves the
 * source's `updated_at`, which `sourceLastActivityAt` ranks the sources on.
 */
const markSourcesChanged = async ({ db }: Pick<RepositoryContext, 'db'>, written: Array<{ supportingAssetSourceId: string }>) => {
  if (written.length === 0) {
    return;
  }
  await db.update(supportingAssetSources)
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
    .set({ updatedAt: sql`now()` as unknown as Date })
    .where(and(inArray(supportingAssetSources.id, written.map((w) => w.supportingAssetSourceId)), ne(supportingAssetSources.updatedAt, sql`now()`)));
};

/**
 * The observation shape the matcher and the attribute resolution both read. The per-family
 * property tables are left-joined in and nested under their own key — Drizzle nulls out the whole
 * nested object when the join finds no row, rather than each of its columns, which is exactly the
 * "no properties" case. `toAssetObservation` (service.ts) is the other half that turns this into
 * the discriminated `properties` block, and the two must agree on the shape below.
 * `assetCategoryId` is the asset's current category, not the source's: the matcher reads it to
 * leave out a source reporting another family than the one the asset now belongs to.
 */
const selectAssetObservations = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>) =>
  db
    .select({
      id: views.supportingAssetSources.id,
      supportingAssetId: views.supportingAssetSources.supportingAssetId,
      assetCategoryId: views.supportingAssets.categoryId,
      connectorId: views.supportingAssetSources.connectorId,
      origin: views.supportingAssetSources.origin,
      source: views.integrationSettings.source,
      sourceAssetId: views.supportingAssetSources.sourceAssetId,
      reportedName: views.supportingAssetSources.reportedName,
      reportedCategoryId: views.supportingAssetSources.reportedCategoryId,
      reportedSubcategoryId: views.supportingAssetSources.reportedSubcategoryId,
      reportedDescription: views.supportingAssetSources.reportedDescription,
      reportedExposure: views.supportingAssetSources.reportedExposure,
      reportedCriticality: views.supportingAssetSources.reportedCriticality,
      externalReference: views.supportingAssetSources.externalReference,
      reportedUrl: views.supportingAssetSources.reportedUrl,
      reportedLinkedPerson: views.supportingAssetSources.reportedLinkedPerson,
      firstSeenAt: views.supportingAssetSources.firstSeenAt,
      lastSeenAt: views.supportingAssetSources.lastSeenAt,
      sourceLastActivityAt: sourceLastActivityAt({ views }),
      machineProperties: {
        // `tenantId` (never null) leads the group: Drizzle decides whether a left-joined nested
        // selection is "no matching row" from its *first* column alone, and every other column
        // here can be null on a genuine row (e.g. hostname unset) without meaning that.
        tenantId: views.supportingAssetMachineProperties.tenantId,
        hostname: views.supportingAssetMachineProperties.hostname,
        ipAddresses: views.supportingAssetMachineProperties.ipAddresses,
        macAddresses: views.supportingAssetMachineProperties.macAddresses,
        seenIp: views.supportingAssetMachineProperties.seenIp,
        hardwareUuid: views.supportingAssetMachineProperties.hardwareUuid,
        directoryDeviceId: views.supportingAssetMachineProperties.directoryDeviceId,
        cloudVmId: views.supportingAssetMachineProperties.cloudVmId,
        cloudResourceId: views.supportingAssetMachineProperties.cloudResourceId,
        cloudProvider: views.supportingAssetMachineProperties.cloudProvider,
        cloudNativeType: views.supportingAssetMachineProperties.cloudNativeType,
        cloudRegion: views.supportingAssetMachineProperties.cloudRegion,
        platform: views.supportingAssetMachineProperties.platform,
        arch: views.supportingAssetMachineProperties.arch,
        vendor: views.supportingAssetMachineProperties.vendor,
        model: views.supportingAssetMachineProperties.model,
        operatingSystem: views.supportingAssetMachineProperties.operatingSystem,
        osVersion: views.supportingAssetMachineProperties.osVersion,
        isEol: views.supportingAssetMachineProperties.isEol,
        agentExternalReference: views.supportingAssetMachineProperties.agentExternalReference,
        agentExecutorType: views.supportingAssetMachineProperties.agentExecutorType,
      },
      aiTargetProperties: {
        // Same "first column leads" rule as `machineProperties` above.
        tenantId: views.supportingAssetAiTargetProperties.tenantId,
        provider: views.supportingAssetAiTargetProperties.provider,
        endpointUrl: views.supportingAssetAiTargetProperties.endpointUrl,
        normalizedEndpointUrl: views.supportingAssetAiTargetProperties.normalizedEndpointUrl,
        model: views.supportingAssetAiTargetProperties.model,
        modality: views.supportingAssetAiTargetProperties.modality,
        systemPrompt: views.supportingAssetAiTargetProperties.systemPrompt,
      },
      identityProperties: {
        // Same "first column leads" rule as `machineProperties` above.
        tenantId: views.supportingAssetIdentityProperties.tenantId,
        directoryObjectId: views.supportingAssetIdentityProperties.directoryObjectId,
        cloudSid: views.supportingAssetIdentityProperties.cloudSid,
        onPremSid: views.supportingAssetIdentityProperties.onPremSid,
        userPrincipalName: views.supportingAssetIdentityProperties.userPrincipalName,
        accountDomain: views.supportingAssetIdentityProperties.accountDomain,
        accountName: views.supportingAssetIdentityProperties.accountName,
        directoryType: views.supportingAssetIdentityProperties.directoryType,
        identityProvider: views.supportingAssetIdentityProperties.identityProvider,
        department: views.supportingAssetIdentityProperties.department,
        jobTitle: views.supportingAssetIdentityProperties.jobTitle,
        isEnabled: views.supportingAssetIdentityProperties.isEnabled,
        assignedRoles: views.supportingAssetIdentityProperties.assignedRoles,
        privilegedPimRoles: views.supportingAssetIdentityProperties.privilegedPimRoles,
      },
    })
    .from(views.supportingAssetSources)
    .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.supportingAssetSources.supportingAssetId))
    .leftJoin(views.integrationSettings, eq(views.supportingAssetSources.connectorId, views.integrationSettings.id))
    .leftJoin(views.supportingAssetMachineProperties, eq(views.supportingAssetMachineProperties.supportingAssetSourceId, views.supportingAssetSources.id))
    .leftJoin(views.supportingAssetAiTargetProperties, eq(views.supportingAssetAiTargetProperties.supportingAssetSourceId, views.supportingAssetSources.id))
    .leftJoin(views.supportingAssetIdentityProperties, eq(views.supportingAssetIdentityProperties.supportingAssetSourceId, views.supportingAssetSources.id));

/** The sentinel the `source` filter takes for an asset with no observation at all. */
const NO_SOURCE = 'user';

/**
 * The name of the source behind an asset's observation joined, left, to its connector: a
 * connector's source, or the push identity that pushed it, which no connector carries.
 */
const assetSourceName = (views: RepositoryContext['views']) => sql<string | null>`coalesce(
  ${views.integrationSettings.source},
  case when ${inArray(views.supportingAssetSources.origin, [...FINDING_SOURCE_PUSH_IDENTITY_VALUES])} then ${views.supportingAssetSources.origin} end
)`;

/**
 * Every name the applicable findings of an asset answer to as a source, one row per asset and name,
 * any name repeated: what reports each finding, the tool a pushed one names behind its sender, the
 * outside sources paired with the asset, and `user` for a finding no source reports. The asset's own
 * source is not one of them, unless it also reports a finding.
 */
const findingSourceNamesOfAssets = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, assetIds?: Array<string>) => {
  const pairings = views.findingSourceAssetPairings;
  // Inside each branch: a filter on the union's output is not pushed through the secured views.
  const ofAssets = (column: PgColumn) => (assetIds === undefined ? undefined : inUuids(column, assetIds));
  const applicable = and(eq(views.assetEvidence.currentState, DEFAULT_EVIDENCE_STATE), ofAssets(views.assetEvidence.supportingAssetId));
  const observedAs = (name: SQL<string | null>) => db
    .select({ supportingAssetId: views.assetEvidence.supportingAssetId, name: sql<string>`${name}`.as('name') })
    .from(views.assetEvidenceSources)
    .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
    .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceSources.connectorId))
    .where(and(applicable, sql`${name} is not null`));
  return unionAll(
    observedAs(reportedSourceName(views)),
    observedAs(pushedSubSourceName(views)),
    db.select({ supportingAssetId: pairings.supportingAssetId, name: sql<string>`${views.findingSourceRegistrations.source}`.as('name') })
      .from(pairings)
      .innerJoin(views.findingSourceRegistrations, eq(views.findingSourceRegistrations.id, pairings.registrationId))
      .where(ofAssets(pairings.supportingAssetId)),
    db.select({ supportingAssetId: views.assetEvidence.supportingAssetId, name: sql<string>`${NO_SOURCE}`.as('name') })
      .from(views.assetEvidence)
      .where(and(applicable, notExists(db.select({ reported: sql`1` })
        .from(views.assetEvidenceSources)
        .where(and(eq(views.assetEvidenceSources.assetEvidenceId, views.assetEvidence.id), reportedObservation(views)))))),
  ).as('finding_source_name');
};

/**
 * An asset no connector observes — a manual observation does not count, so an asset a person only
 * typed properties onto still reads as `user` here, same as one with no source row at all.
 * Correlated on the row under test rather than tested against the set of observed ids, because a
 * `NOT IN` over the secured view cannot become an anti-join: the view hides the column's
 * `NOT NULL`, so Postgres keeps a per-row rescan of the whole set.
 */
const buildNoObservationFilter = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>) =>
  notExists(
    db.select({ observed: sql`1` })
      .from(views.supportingAssetSources)
      .where(and(
        eq(views.supportingAssetSources.supportingAssetId, views.supportingAssets.id),
        inArray(views.supportingAssetSources.origin, ['connector', 'xtm_one']),
      )),
  );

/**
 * The `source` select's own filter, shared by the page query, its count and the tenant-wide
 * observation count. `user` names no source of its own: it selects the assets no source observes.
 */
const buildAssetSourceFilter = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, source: string | null) => {
  if (source === NO_SOURCE) {
    return buildNoObservationFilter({ db, views });
  }
  if (source === null || NO_SOURCE_NAMES.includes(source)) {
    return undefined;
  }
  const sourceFilterSq = db.select({ supportingAssetId: views.supportingAssetSources.supportingAssetId })
    .from(views.supportingAssetSources)
    .leftJoin(views.integrationSettings, eq(views.supportingAssetSources.connectorId, views.integrationSettings.id))
    .where(sql`${assetSourceName(views)} = ${source}`);
  return inArray(views.supportingAssets.id, sourceFilterSq);
};

/** The assets with an applicable finding one source reports, under any name `findingSourceNamesOfAssets` gives it. */
const buildAssetFindingSourceFilter = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, source: string | null | undefined) => {
  if (source == null) {
    return undefined;
  }
  const named = findingSourceNamesOfAssets({ db, views });
  return inArray(views.supportingAssets.id, db.select({ supportingAssetId: named.supportingAssetId }).from(named).where(eq(named.name, source)));
};

/** `null` for a scope measured over the whole tenant estate: the caller resolves the mode. */
const buildEstateFilter = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  mappedToOrganizationId: string | null,
  assetIdColumn: PgColumn = views.supportingAssets.id,
) => estateFilter({ db, views }, estateOfMappedScope(mappedToOrganizationId), assetIdColumn);

/**
 * Server-side, not a filter over the page already fetched: thousands of identities entering an
 * estate of a few hundred machines is what makes the list unreadable, and a client-side filter
 * would still have paged through them to get there.
 *
 * `except` is what a reader wanting the machines back reaches for, and it is not the same as
 * picking every other category: a category this list does not yet know would drop out of an
 * enumerated filter and stays in an excluding one.
 */
const buildAssetCategoryFilter = (
  { views }: Pick<RepositoryContext, 'views'>,
  categoryId: AssetCategory | null,
  categoryMode: 'only' | 'except',
) => {
  if (categoryId === null) {
    return undefined;
  }
  return categoryMode === 'except'
    ? ne(views.supportingAssets.categoryId, categoryId)
    : eq(views.supportingAssets.categoryId, categoryId);
};

/** The asset a dependency candidate list is drawn for, and whether it keeps only the assets already linked. */
export interface DependencyCandidateScope {
  relation: DependencyCandidateRelation,
  assetId: string,
  linkedOnly: boolean,
}

/** The supporting assets already linked to the scope's asset through its relation. */
const selectDependencyLinkedIds = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  dependency: DependencyCandidateScope,
) => {
  const s2s = views.supportToSupportLinks;
  const scopeReadable = assetReadable({ db, views }, dependency.assetId);
  switch (dependency.relation) {
    case 'dependsOn':
      return db.select({ id: s2s.providerAssetId }).from(s2s).where(and(eq(s2s.dependentAssetId, dependency.assetId), scopeReadable));
    case 'providesTo':
      return db.select({ id: s2s.dependentAssetId }).from(s2s).where(and(eq(s2s.providerAssetId, dependency.assetId), scopeReadable));
    case 'supportsPrimary':
      return db.select({ id: views.supportToPrimaryLinks.supportingAssetId })
        .from(views.supportToPrimaryLinks)
        .where(eq(views.supportToPrimaryLinks.primaryAssetId, dependency.assetId));
  }
};

/**
 * Past this many links, binding them as a list costs more than sorting the whole tenant, and
 * Postgres refuses a statement of more than 65,535 parameters.
 */
const LINKED_FIRST_MAX_BOUND_LINKS = 2_000;

/** Whether the row is already linked to the scope's asset through its relation, as a test on the row. */
const buildDependencyMembership = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  dependency: DependencyCandidateScope,
) => inArray(views.supportingAssets.id, selectDependencyLinkedIds({ db, views }, dependency));

/** A supporting asset is never offered as its own provider or dependent, which the service refuses anyway. */
const buildDependencyCandidateFilters = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  dependency: DependencyCandidateScope | null,
) => (dependency === null ? [] : [
  dependency.relation === 'supportsPrimary' ? undefined : ne(views.supportingAssets.id, dependency.assetId),
  dependency.linkedOnly ? buildDependencyMembership({ db, views }, dependency) : undefined,
]);

/** The assets of one group, whoever asserted the membership (a person, XTM One or a connector). */
const buildAssetGroupFilter = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  groupId: string | null,
) => (groupId === null
  ? undefined
  : inArray(
    views.supportingAssets.id,
    db.select({ id: views.assetGroupMembers.supportingAssetId })
      .from(views.assetGroupMembers)
      .where(eq(views.assetGroupMembers.assetGroupId, groupId)),
  ));

/** The asset list's own filters, shared by the page query, its count and the observation count. */
const buildAssetListFilters = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  params: {
    search: string | null,
    source: string | null,
    findingSource?: string | null,
    categoryId?: AssetCategory | null,
    categoryMode?: 'only' | 'except',
    groupId?: string | null,
    mappedToOrganizationId?: string | null,
    dependency?: DependencyCandidateScope | null,
  },
) => [
  params.search ? foldedLike(views.supportingAssets.displayNameFolded, params.search, 'contains') : undefined,
  buildAssetSourceFilter({ db, views }, params.source),
  buildAssetFindingSourceFilter({ db, views }, params.findingSource),
  buildAssetCategoryFilter({ views }, params.categoryId ?? null, params.categoryMode ?? 'only'),
  buildAssetGroupFilter({ db, views }, params.groupId ?? null),
  buildEstateFilter({ db, views }, params.mappedToOrganizationId ?? null),
  ...buildDependencyCandidateFilters({ db, views }, params.dependency ?? null),
].filter((c) => c !== undefined);

type Executor = Pick<DrizzleDB, 'execute'>;

/** What a merge folded: the observations it dropped, and those of them the one kept does not repeat. */
export interface FoldCount { folded: number, differing: number }

const uuidArray = (ids: ReadonlyArray<string>): SQL => sql`${sql.param(ids)}::uuid[]`;

/** An attack is never purged here: a test outlives its sources by another rule than a defect. */
const PURGEABLE_DEFINITION_KINDS = ['vulnerability', 'misconfiguration'] as const satisfies ReadonlyArray<FindingDefinitionKind>;

/**
 * Whether the purge takes a finding: a vulnerability or a misconfiguration no observation holds open,
 * whose sources last said anything of it before `silentSince`. Said is the later of the last message
 * received and the observation's own date, which a connector's walk moves when it closes it; that date
 * is the source's clock, ignored once ahead of ours. A finding with no observation at all is dated by
 * its own last write.
 */
const unobservedSince = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  finding: { id: SQLWrapper, definitionId: SQLWrapper, currentState: SQLWrapper, updatedAt: SQLWrapper },
  silentSince: Date,
): SQL | undefined => {
  const observations = views.assetEvidenceSources;
  const lastSaid = db.select({
    at: sql`max(case when ${observations.observedAt} <= now() then greatest(${observations.lastReportedAt}, ${observations.observedAt}) else ${observations.lastReportedAt} end)`,
  })
    .from(observations)
    .where(eq(observations.assetEvidenceId, finding.id));
  return and(
    exists(db.select({ one: sql`1` }).from(views.findingDefinitions).where(and(
      eq(views.findingDefinitions.id, finding.definitionId),
      inArray(views.findingDefinitions.kind, [...PURGEABLE_DEFINITION_KINDS]),
    ))),
    // An applicable finding is kept, whatever made it so: a person can say it is there with no source behind it.
    ne(finding.currentState, DEFAULT_EVIDENCE_STATE),
    notExists(db.select({ one: sql`1` }).from(observations).where(and(eq(observations.assetEvidenceId, finding.id), eq(observations.status, 'open')))),
    sql`coalesce((${lastSaid}), ${finding.updatedAt}) < ${silentSince.toISOString()}::timestamptz`,
  );
};

interface MergeJournalEntry extends ObservationJournalLine {
  tenantId: string,
  assetEvidenceSourceId: string,
  handedOverFrom: string | null,
}

/** Writes lines of a merge of findings, dated by its transaction and naming its caller. */
const writeMergeJournal = async (raw: Executor, actor: ObservationActor, entries: ReadonlyArray<MergeJournalEntry>) => {
  if (entries.length === 0) {
    return;
  }
  await raw.execute(sql`
    insert into asset_evidence_source_events (id, tenant_id, asset_evidence_source_id, field, old_value, new_value, user_id, service_account_id, observed_at, handed_over_from)
    select l.id, l.tenant_id, l.source_id, l.field, l.old_value, l.new_value, ${actor.userId}::uuid, ${actor.serviceAccountId}::uuid, now(), l.handed_over_from
    from unnest(
      ${uuidArray(entries.map(() => uuidv7()))}, ${uuidArray(entries.map((entry) => entry.tenantId))}, ${uuidArray(entries.map((entry) => entry.assetEvidenceSourceId))},
      ${sql.param(entries.map((entry) => entry.field))}::text[], ${sql.param(entries.map((entry) => entry.oldValue))}::text[],
      ${sql.param(entries.map((entry) => entry.newValue))}::text[], ${sql.param(entries.map((entry) => entry.handedOverFrom))}::uuid[]
    ) l(id, tenant_id, source_id, field, old_value, new_value, handed_over_from)
  `);
};

/** Replaces the techniques each observation's last message names, as a diff, journaled as its effects are. */
const writeEvidenceSourceTechniques = async (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  tenantId: string,
  reported: ReadonlyArray<{ assetEvidenceSourceId: string, techniques: ReadonlyArray<ObservationTechniqueRow>, journalAt: Date | null }>,
  actor: ObservationActor,
) => {
  if (reported.length === 0) {
    return;
  }
  const techniques = views.assetEvidenceSourceTechniques;
  const held = await db
    .select({
      id: techniques.id,
      assetEvidenceSourceId: techniques.assetEvidenceSourceId,
      techniqueExternalId: techniques.techniqueExternalId,
      role: techniques.role,
    })
    .from(techniques)
    .where(inUuids(techniques.assetEvidenceSourceId, [...new Set(reported.map((report) => report.assetEvidenceSourceId))]));
  const wanted = reported.flatMap(({ assetEvidenceSourceId, techniques: sent }) => sent.map((technique) => ({ tenantId, assetEvidenceSourceId, ...technique })));
  const valueKey = (row: { assetEvidenceSourceId: string } & ObservationTechniqueRow) => JSON.stringify([row.assetEvidenceSourceId, row.techniqueExternalId, row.role]);
  const { stale, missing } = diffRows(held, wanted, valueKey, valueKey);
  const heldOf = Map.groupBy(held, (row) => row.assetEvidenceSourceId);
  await writeObservationJournal({ db }, actor, reported.flatMap(({ assetEvidenceSourceId, techniques: sent, journalAt }) => (journalAt === null ? [] : journalSetChanges(
    OBSERVATION_JOURNAL_SET_FIELDS.techniques,
    (heldOf.get(assetEvidenceSourceId) ?? []).map(techniqueJournalValue),
    sent.map(techniqueJournalValue),
  ).map((line) => ({ ...line, tenantId, assetEvidenceSourceId, observedAt: journalAt })))));
  if (stale.length > 0) {
    await db.delete(assetEvidenceSourceTechniques).where(inUuids(assetEvidenceSourceTechniques.id, stale.map((row) => row.id)));
  }
  for (let i = 0; i < missing.length; i += EFFECT_INSERT_CHUNK) {
    await db.insert(assetEvidenceSourceTechniques).values(missing.slice(i, i + EFFECT_INSERT_CHUNK).map((row) => ({ ...row, id: uuidv7() })));
  }
};

/**
 * What each folded observation said that its kept one does not, as the lines that take the folded one
 * to the kept one, each naming the folded one in `handed_over_from`: its handed-over lines then end on
 * what the kept one held at the fold.
 */
const foldJournal = async (raw: Executor, folds: ReadonlyArray<{ foldedId: string, keeperId: string }>): Promise<Array<MergeJournalEntry>> => {
  const ids = uuidArray(folds.flatMap(({ foldedId, keeperId }) => [foldedId, keeperId]));
  const columns = Object.entries(OBSERVATION_JOURNAL_FIELDS).map(([property, column]) => sql`src.${sql.identifier(column)} as ${sql.identifier(property)}`);
  // One after the other: the merge runs them on its transaction's single connection.
  const said = await raw.execute<JournaledObservation & { id: string, tenantId: string }>(sql`
    select src.id, src.tenant_id as "tenantId", ${sql.join(columns, sql`, `)}
    from asset_evidence_sources src
    where src.id = any(${ids})
  `);
  const software = await raw.execute<Pick<ReportedSoftware, keyof ReportedSoftware> & { id: string }>(sql`
    select w.asset_evidence_source_id as id, w.vendor, w.name, w.version
    from asset_evidence_source_software w
    where w.asset_evidence_source_id = any(${ids})
  `);
  const effects = await raw.execute<Pick<ObservationEffectRow, keyof ObservationEffectRow> & { id: string }>(sql`
    select e.asset_evidence_source_id as id, e.capability_id as "capabilityId", e.technique_external_id as "techniqueExternalId", e.function, e.measures, e.reach
    from asset_evidence_source_effects e
    where e.asset_evidence_source_id = any(${ids})
  `);
  const techniques = await raw.execute<Pick<ObservationTechniqueRow, keyof ObservationTechniqueRow> & { id: string }>(sql`
    select t.asset_evidence_source_id as id, t.technique_external_id as "techniqueExternalId", t.role
    from asset_evidence_source_techniques t
    where t.asset_evidence_source_id = any(${ids})
  `);
  const metadata = await raw.execute<Pick<StoredMetadataEntry, keyof StoredMetadataEntry> & { id: string }>(sql`
    select m.asset_evidence_source_id as id, m.label, m.value, m.type
    from asset_evidence_source_metadata m
    where m.asset_evidence_source_id = any(${ids})
    order by m.position
  `);
  const standards = await raw.execute<Pick<ObservationStandardRow, keyof ObservationStandardRow> & { id: string }>(sql`
    select s.asset_evidence_source_id as id, s.name, s.standard_id as "standardId", s.version
    from asset_evidence_source_standards s
    where s.asset_evidence_source_id = any(${ids})
  `);
  const saidOf = new Map(said.rows.map((row) => [row.id, row]));
  const standardsOf = Map.groupBy(standards.rows, (row) => row.id);
  const softwareOf = Map.groupBy(software.rows, (row) => row.id);
  const effectsOf = Map.groupBy(effects.rows, (row) => row.id);
  const techniquesOf = Map.groupBy(techniques.rows, (row) => row.id);
  const metadataOf = Map.groupBy(metadata.rows, (row) => row.id);
  return folds.flatMap(({ foldedId, keeperId }) => {
    const folded = saidOf.get(foldedId);
    const kept = saidOf.get(keeperId);
    if (folded === undefined || kept === undefined) {
      throw newError('A fold reads the observation it folds and the one it keeps');
    }
    return [
      ...journalChanges(folded, kept),
      ...journalSetChanges(OBSERVATION_JOURNAL_SET_FIELDS.software, (softwareOf.get(foldedId) ?? []).map(softwareJournalValue), (softwareOf.get(keeperId) ?? []).map(softwareJournalValue)),
      ...journalSetChanges(OBSERVATION_JOURNAL_SET_FIELDS.effects, (effectsOf.get(foldedId) ?? []).map(effectJournalValue), (effectsOf.get(keeperId) ?? []).map(effectJournalValue)),
      ...journalSetChanges(OBSERVATION_JOURNAL_SET_FIELDS.techniques, (techniquesOf.get(foldedId) ?? []).map(techniqueJournalValue), (techniquesOf.get(keeperId) ?? []).map(techniqueJournalValue)),
      ...journalSetChanges(OBSERVATION_JOURNAL_SET_FIELDS.metadata, (metadataOf.get(foldedId) ?? []).map(metadataJournalValue), (metadataOf.get(keeperId) ?? []).map(metadataJournalValue)),
      ...journalSetChanges(OBSERVATION_JOURNAL_SET_FIELDS.standards, (standardsOf.get(foldedId) ?? []).map(standardJournalValue), (standardsOf.get(keeperId) ?? []).map(standardJournalValue)),
    ].map((line) => ({ ...line, tenantId: kept.tenantId, assetEvidenceSourceId: keeperId, handedOverFrom: foldedId }));
  });
};

const idsOf = async (raw: Executor, query: SQL): Promise<Array<string>> =>
  (await raw.execute<{ id: string }>(query)).rows.map(({ id }) => id);

/**
 * The fold of colliding observations: of the observations a merge gathers on one finding, those of
 * one connector and source finding id, or those a person made by hand, would break
 * `asset_evidence_sources_uq` (finding, connector, source finding id, nulls not distinct). The one a
 * message would keep stands (`standingOrderSql`), widened to the dates of the others, which go with
 * their software and effects.
 * `groups` pairs each finding of the merge with its survivor, the survivor with itself.
 *
 * Returns how many observations it folded, and how many of them said something the one kept does
 * not: another scope, result, status, exposure or version, or software, an effect or an entry of metadata it lacks.
 */
const foldCollidingObservations = async (raw: Executor, groups: SQL, actor: ObservationActor): Promise<FoldCount> => {
  const folds = (await raw.execute<{ folded_id: string, keeper_id: string }>(sql`
    select r.id as folded_id, r.keeper_id
    from (
      select c.id, first_value(c.id) over w as keeper_id, row_number() over w as rank
      from (
        select k.*, bool_or(${isReportSql('k')}) over (partition by k.survivor_id, k.by_hand, k.connector_key, k.source_key) as reported
        from (
          select src.id, src.origin, src.status, src.result, src.observed_at, g.survivor_id, src.origin = 'manual' as by_hand,
            case when src.origin <> 'manual' then src.connector_id end as connector_key,
            case when src.origin <> 'manual' then src.source_finding_id end as source_key
          from asset_evidence_sources src
          join ${groups} on g.finding_id = src.asset_evidence_id
        ) k
      ) c
      window w as (
        partition by c.survivor_id, c.by_hand, c.connector_key, c.source_key
        order by ${standingOrderSql('c', sql`c.reported`)}, c.id desc
      )
    ) r
    where r.rank > 1
  `)).rows;
  if (folds.length === 0) {
    return { folded: 0, differing: 0 };
  }
  const foldPairs = sql`unnest(${uuidArray(folds.map(({ folded_id: id }) => id))}, ${uuidArray(folds.map(({ keeper_id: id }) => id))}) f(folded_id, keeper_id)`;
  const [differing] = (await raw.execute<{ differing: number }>(sql`
    select count(*)::int as differing
    from ${foldPairs}
    join asset_evidence_sources fo on fo.id = f.folded_id
    join asset_evidence_sources k on k.id = f.keeper_id
    where (fo.scope, fo.result, fo.status, fo.is_exposed, fo.installed_version, fo.fixed_version)
      is distinct from (k.scope, k.result, k.status, k.is_exposed, k.installed_version, k.fixed_version)
      or exists (
        select e.capability_id, e.technique_external_id, e.function from asset_evidence_source_effects e where e.asset_evidence_source_id = fo.id
        except
        select e.capability_id, e.technique_external_id, e.function from asset_evidence_source_effects e where e.asset_evidence_source_id = k.id
      )
      or exists (
        select t.technique_external_id, t.role from asset_evidence_source_techniques t where t.asset_evidence_source_id = fo.id
        except
        select t.technique_external_id, t.role from asset_evidence_source_techniques t where t.asset_evidence_source_id = k.id
      )
      or exists (
        select w.vendor, w.name, w.version from asset_evidence_source_software w where w.asset_evidence_source_id = fo.id
        except
        select w.vendor, w.name, w.version from asset_evidence_source_software w where w.asset_evidence_source_id = k.id
      )
      or exists (
        select m.label, m.value, m.type from asset_evidence_source_metadata m where m.asset_evidence_source_id = fo.id
        except
        select m.label, m.value, m.type from asset_evidence_source_metadata m where m.asset_evidence_source_id = k.id
      )
  `)).rows;
  await raw.execute(sql`
    update asset_evidence_history h set asset_evidence_source_id = f.keeper_id
    from ${foldPairs}
    where h.asset_evidence_source_id = f.folded_id
  `);
  // The folded observation's lines become the kept one's, each naming in `handed_over_from` the observation it was written for.
  await raw.execute(sql`
    update asset_evidence_source_events j set asset_evidence_source_id = f.keeper_id, handed_over_from = coalesce(j.handed_over_from, f.folded_id)
    from ${foldPairs}
    where j.asset_evidence_source_id = f.folded_id
  `);
  await writeMergeJournal(raw, actor, await foldJournal(raw, folds.map(({ folded_id: foldedId, keeper_id: keeperId }) => ({ foldedId, keeperId }))));
  await raw.execute(sql`
    update asset_evidence_sources k set
      first_seen_at = least(k.first_seen_at, w.first_seen_at),
      last_seen_at = greatest(k.last_seen_at, w.last_seen_at),
      last_reported_at = greatest(k.last_reported_at, w.last_reported_at)
    from (
      select f.keeper_id, min(src.first_seen_at) as first_seen_at, max(src.last_seen_at) as last_seen_at, max(src.last_reported_at) as last_reported_at
      from ${foldPairs}
      join asset_evidence_sources src on src.id = f.folded_id
      group by f.keeper_id
    ) w
    where k.id = w.keeper_id
  `);
  await raw.execute(sql`delete from asset_evidence_sources src using ${foldPairs} where src.id = f.folded_id`);
  return { folded: folds.length, differing: differing?.differing ?? 0 };
};

/**
 * Merges each finding of `mergedIds` into the finding at the same position of `survivorIds`, one of
 * its tenant and its definition: its observations, runs, history, markings and every record naming it
 * move to the survivor, and it is deleted. A survivor whose findings stood in different states or
 * decisions, or on an entry by hand, is handed back, then given its state as `deriveFindingRow` does.
 *
 * With `definitionId`, a definition of their tenant, a finding merges into an older one of its asset
 * whatever their definitions, and the one survivor of each asset is filed under `definitionId`.
 * The call is refused when a finding left out of the merge already holds that definition there.
 *
 * The upgrade to one finding per asset and definition ran these statements in its own SQL, before an
 * entry by hand held a finding: the merge tests run both, and only this one reads entries and orders
 * the observations it folds by `standingOrderSql`, where the upgrade's fold orders them by date and id alone.
 */
export const mergeFindings = async (
  raw: Executor,
  mergedIds: ReadonlyArray<string>,
  survivorIds: ReadonlyArray<string>,
  { definitionId, actor }: { definitionId?: string, actor: ObservationActor },
): Promise<FoldCount> => {
  if (mergedIds.length !== survivorIds.length) {
    throw newError('mergeFindings: every merged finding names the finding it merges into');
  }
  if (mergedIds.length === 0) {
    return { folded: 0, differing: 0 };
  }
  const merged = uuidArray(mergedIds);
  const survivors = uuidArray([...new Set(survivorIds)]);
  const pairs = sql`unnest(${merged}, ${uuidArray(survivorIds)}) p(merged_id, survivor_id)`;
  const groups = sql`(select p.merged_id as finding_id, p.survivor_id from ${pairs} union select x, x from unnest(${survivors}) x) g`;

  const misfiled = await raw.execute(sql`
    select 1 from ${pairs}
    left join asset_evidence m on m.id = p.merged_id
    left join asset_evidence s on s.id = p.survivor_id
    where m.id is null or s.id is null or m.tenant_id <> s.tenant_id or p.merged_id = any(${survivors})
      or ${definitionId === undefined ? sql`m.definition_id <> s.definition_id` : sql`m.supporting_asset_id <> s.supporting_asset_id or (m.created_at, m.id) < (s.created_at, s.id)`}
    union all
    select 1 from unnest(${merged}) x group by x having count(*) > 1
    limit 1
  `);
  if (misfiled.rows.length > 0) {
    throw newError(definitionId === undefined
      ? 'mergeFindings: a finding merges once, into a finding of its tenant and its definition that is not merged itself'
      : 'mergeFindings: a finding merges once, into an older finding of its tenant and its asset that is not merged itself');
  }
  if (definitionId !== undefined) {
    const unfileable = await raw.execute(sql`
      select 1 from asset_evidence s
      left join finding_definitions d on d.id = ${definitionId} and d.tenant_id = s.tenant_id
      where s.id = any(${survivors}) and (
        d.id is null
        or exists (
          select 1 from asset_evidence o
          where o.tenant_id = s.tenant_id and o.supporting_asset_id = s.supporting_asset_id and o.id <> s.id and not o.id = any(${merged})
            and (o.definition_id = d.id or o.id = any(${survivors}))
        )
      )
      limit 1
    `);
    if (unfileable.rows.length > 0) {
      throw newError('mergeFindings: the definition is not of the findings\' tenant, or another finding of the asset holds it or survives beside them');
    }
  }

  await raw.execute(sql`
    select 1 from asset_evidence
    where id = any(${merged}) or id = any(${survivors})
    order by supporting_asset_id, definition_id, id
    for update
  `);

  // A finding standing on an entry by hand, as `isEntryRow` reads one, is handed back too: the merge
  // may leave its line where it is no longer its finding's first.
  const handedBack = await idsOf(raw, sql`
    select g.survivor_id as id
    from ${groups}
    join asset_evidence f on f.id = g.finding_id
    left join lateral (
      select h.id, h.state, h.origin, h.dismissal_type, h.dismissal_reason_code
      from asset_evidence_history h
      where h.tenant_id = f.tenant_id and h.asset_evidence_id = f.id
      order by h.state_changed_at desc, h.id desc
      limit 1
    ) l on true
    left join lateral (
      select h.id
      from asset_evidence_history h
      where h.tenant_id = f.tenant_id and h.asset_evidence_id = f.id
      order by h.state_changed_at, h.id
      limit 1
    ) first_row on true
    group by g.survivor_id
    having count(distinct (f.current_state, f.current_state_origin, l.dismissal_type, l.dismissal_reason_code)) > 1
      or bool_or(l.origin = 'entered' or (
        l.origin = 'user' and l.state = 'applicable' and l.id = first_row.id
        and exists (select 1 from asset_evidence_sources m where m.tenant_id = f.tenant_id and m.asset_evidence_id = f.id and m.origin = 'manual')
      ))
  `);

  // Each finding's history marked with its first observation, which its reappearances are counted on.
  await raw.execute(sql`
    update asset_evidence_history h set asset_evidence_source_id = o.id
    from (
      select distinct on (src.asset_evidence_id) src.asset_evidence_id, src.id, src.tenant_id
      from asset_evidence_sources src
      where src.asset_evidence_id = any(${merged}) or src.asset_evidence_id = any(${survivors})
      order by src.asset_evidence_id, src.created_at, src.id
    ) o
    where h.tenant_id = o.tenant_id and h.asset_evidence_id = o.asset_evidence_id and h.asset_evidence_source_id is null
  `);

  const foldCount = await foldCollidingObservations(raw, groups, actor);

  await raw.execute(sql`
    update asset_evidence_sources src set asset_evidence_id = p.survivor_id
    from ${pairs}
    where src.asset_evidence_id = p.merged_id
  `);
  await raw.execute(sql`
    update asset_evidence_history h set asset_evidence_id = p.survivor_id
    from ${pairs}
    join asset_evidence m on m.id = p.merged_id
    where h.tenant_id = m.tenant_id and h.asset_evidence_id = p.merged_id
  `);
  await raw.execute(sql`update asset_evidence_verdicts v set asset_evidence_id = p.survivor_id from ${pairs} where v.asset_evidence_id = p.merged_id`);

  await raw.execute(sql`
    update asset_evidence s set
      marking_refs = case when s.marking_refs @> u.refs then s.marking_refs else u.refs end,
      evaluated_at = greatest(s.evaluated_at, u.evaluated_at)
    from (
      select g.survivor_id,
        coalesce(array_agg(distinct r.ref) filter (where r.ref is not null), '{}') as refs,
        max(f.evaluated_at) as evaluated_at
      from ${groups}
      join asset_evidence f on f.id = g.finding_id
      left join lateral unnest(f.marking_refs) r(ref) on true
      group by g.survivor_id
    ) u
    where s.id = u.survivor_id
      and (not s.marking_refs @> u.refs or s.evaluated_at is distinct from greatest(s.evaluated_at, u.evaluated_at))
  `);

  // A survivor no recompute scored yet takes a merged finding's score until the next one.
  await raw.execute(sql`
    update finding_scores x set asset_evidence_id = c.survivor_id
    from (
      select distinct on (p.survivor_id) p.survivor_id, p.merged_id
      from ${pairs}
      join finding_scores f on f.asset_evidence_id = p.merged_id
      where not exists (select 1 from finding_scores k where k.asset_evidence_id = p.survivor_id)
      order by p.survivor_id, p.merged_id
    ) c
    where x.asset_evidence_id = c.merged_id
  `);
  await raw.execute(sql`update finding_score_history x set asset_evidence_id = p.survivor_id from ${pairs} where x.asset_evidence_id = p.merged_id`);
  await raw.execute(sql`update asset_technique_scores x set asset_evidence_id = p.survivor_id from ${pairs} where x.asset_evidence_id = p.merged_id`);
  await raw.execute(sql`update asset_posture_history x set worst_asset_evidence_id = p.survivor_id from ${pairs} where x.worst_asset_evidence_id = p.merged_id`);
  await raw.execute(sql`
    insert into entry_openings (tenant_id, asset_evidence_id, supporting_asset_id, mitre_technique_id, cve_id, opening, threat)
    select x.tenant_id, p.survivor_id, s.supporting_asset_id, x.mitre_technique_id, x.cve_id, x.opening, x.threat
    from ${pairs}
    join entry_openings x on x.asset_evidence_id = p.merged_id
    join asset_evidence s on s.id = p.survivor_id
    on conflict do nothing
  `);

  await raw.execute(sql`delete from asset_evidence where id = any(${merged})`);
  if (definitionId !== undefined) {
    await raw.execute(sql`update asset_evidence set definition_id = ${definitionId} where id = any(${survivors}) and definition_id <> ${definitionId}`);
  }

  // The history and the runs moved by update, which their refresh triggers do not follow.
  await raw.execute(sql`
    update asset_evidence e set
      current_state = coalesce(d.state, 'applicable'),
      current_state_changed_at = coalesce(d.state_changed_at, e.created_at),
      current_state_since = coalesce(d.entered_at, e.created_at),
      current_state_origin = d.origin,
      reappearance_count = coalesce(d.reappearances, 0)
    from asset_evidence t
    cross join lateral asset_evidence_derived_state((
      select array_agg(h order by h.state_changed_at, h.id)
      from asset_evidence_history h
      where h.tenant_id = t.tenant_id and h.asset_evidence_id = t.id
    )) d
    where t.id = any(${survivors}) and e.id = t.id
  `);
  await raw.execute(sql`
    update asset_evidence e set
      latest_verdict_exposed = r.is_exposed,
      latest_verdict_observed_at = r.observed_at
    from asset_evidence t
    cross join lateral (
      select v.is_exposed, v.observed_at
      from asset_evidence_verdicts v
      where v.tenant_id = t.tenant_id and v.asset_evidence_id = t.id
      order by v.recorded_at desc, v.observed_at desc, v.id desc
      limit 1
    ) r
    where t.id = any(${survivors}) and e.id = t.id
  `);

  if (handedBack.length > 0) {
    const handed = uuidArray(handedBack);
    // A source's state is handed back, never a person's decision.
    await raw.execute(sql`
      insert into asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, origin)
      select gen_random_uuid(), e.tenant_id, e.id, now(), null, case
        when exists (
          select 1 from asset_evidence_sources src
          where src.tenant_id = e.tenant_id and src.asset_evidence_id = e.id and src.origin <> 'manual'
        ) then e.current_state
        else ${DEFAULT_EVIDENCE_STATE}
      end, null, 'reset'
      from asset_evidence e
      where e.id = any(${handed})
    `);
    const openEntry = sql`exists (
      select 1 from asset_evidence_sources m
      where m.tenant_id = e.tenant_id and m.asset_evidence_id = e.id and m.origin = 'manual' and m.status = 'open'
    )`;
    // `deriveFindingRow` after the handover above: an open entry by hand holds the finding, its sources
    // give its state otherwise, and a finding nothing observes is no longer reported.
    await raw.execute(sql`
      insert into asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, changed_by_user_id, origin)
      select gen_random_uuid(), e.tenant_id, e.id, now() + interval '1 microsecond', now() + interval '1 microsecond', 'applicable', null, m.created_by, 'entered'
      from asset_evidence e
      join asset_evidence_sources m on m.tenant_id = e.tenant_id and m.asset_evidence_id = e.id and m.origin = 'manual' and m.status = 'open'
      where e.id = any(${handed})
    `);
    await raw.execute(sql`
      insert into asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, origin)
      select gen_random_uuid(), e.tenant_id, e.id, now() + interval '1 microsecond', now() + interval '1 microsecond', 'dismissed', null, 'no_longer_reported'
      from asset_evidence e
      where e.id = any(${handed}) and not ${openEntry} and not exists (
        select 1 from asset_evidence_sources src
        where src.tenant_id = e.tenant_id and src.asset_evidence_id = e.id and src.origin <> 'manual'
      )
    `);
    await raw.execute(sql`
      insert into asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, origin)
      select gen_random_uuid(), e.tenant_id, e.id, now() + interval '1 microsecond', d.observed_at, d.state, d.reason, d.origin
      from asset_evidence e
      cross join lateral (
        select
          case when o.opened_at is not null then 'applicable' else 'dismissed' end as state,
          case when o.opened_at is not null then 'exposed' when o.undetermined then 'undetermined' when o.reporting then 'not_exposed' else 'no_longer_reported' end as origin,
          case when o.opened_at is not null then o.opened_at when o.reporting then o.closed_at else o.silent_at end as observed_at,
          case when o.opened_at is not null then o.opening_reason when o.undetermined then o.undetermined_reason when o.reporting then o.closing_reason end as reason
        from (
          select
            (array_agg(s.observed_at order by s.observed_at, s.id) filter (where s.reporting and s.exposed))[1] as opened_at,
            (array_agg(s.reason order by s.observed_at, s.id) filter (where s.reporting and s.exposed))[1] as opening_reason,
            bool_or(s.reporting) as reporting,
            coalesce(bool_or(s.reporting and s.exposed is null), false) as undetermined,
            (array_agg(s.reason order by s.observed_at desc, s.id desc) filter (where s.reporting and s.exposed is null))[1] as undetermined_reason,
            max(s.observed_at) filter (where s.reporting or s.exposed) as closed_at,
            (array_agg(s.reason order by s.observed_at desc, s.id desc) filter (where s.reporting))[1] as closing_reason,
            max(s.observed_at) as silent_at
          from (
            select src.id, src.observed_at,
              case when src.reason is null or nullif(btrim(src.campaign_name), '') is null then src.reason
                else src.reason || ' in campaign ' || btrim(src.campaign_name) end as reason,
              src.status in ('open', 'fixed') as reporting,
              case
                when src.status = 'fixed' then false
                when src.status = 'open' then case src.result when 'pass' then false when 'warning' then null else true end
                else src.is_exposed
              end as exposed
            from asset_evidence_sources src
            where src.tenant_id = e.tenant_id and src.asset_evidence_id = e.id and src.origin <> 'manual'
          ) s
          having count(*) > 0
        ) o
      ) d
      where e.id = any(${handed}) and not ${openEntry}
    `);
  }
  return foldCount;
};

export const supportingAssetsRepository = defineRepository({
  insertSupportingAsset: ({ db }, values: typeof supportingAssets.$inferInsert) =>
    db.insert(supportingAssets).values([values]),
  updateSupportingAsset: ({ db }, id: string, values: Partial<typeof supportingAssets.$inferInsert>) =>
    db.update(supportingAssets).set(values).where(eq(supportingAssets.id, id)),
  deleteSupportingAssets: ({ db }, ids: Array<string>) =>
    db.delete(supportingAssets).where(inArray(supportingAssets.id, ids)),
  /**
   * The members of the tenant whose email or shown name is `text`, case-insensitively: the owner
   * candidates of a push (`resolveOwner`). The shown name is the tenant's own name for the member,
   * else the account's.
   */
  findOwnerCandidates: async ({ db, views }, tenantId: string, text: string): Promise<Array<OwnerCandidate>> => {
    const wanted = text.trim().toLowerCase();
    if (!wanted) {
      return [];
    }
    const shownName = sql<string | null>`coalesce(${views.tenantUsers.name}, ${views.users.name})`;
    return db.select({ id: views.users.id, email: views.users.email, name: shownName })
      .from(views.tenantUsers)
      .innerJoin(views.users, eq(views.tenantUsers.userId, views.users.id))
      .where(and(
        eq(views.tenantUsers.tenantId, tenantId),
        or(eq(sql`lower(${views.users.email})`, wanted), eq(sql`lower(trim(${shownName}))`, wanted)),
      ));
  },
  /** The assets reported under these hostnames (lower-cased at ingestion), for the cross-product lookup. */
  findByHostnames: async ({ db, views }, hostnames: Array<string>) => {
    if (hostnames.length === 0) {
      return [];
    }
    return db.selectDistinct({
      id: views.supportingAssets.id,
      name: views.supportingAssets.name,
      hostname: views.supportingAssetMachineProperties.hostname,
    })
      .from(views.supportingAssetMachineProperties)
      .innerJoin(views.supportingAssetSources, eq(views.supportingAssetSources.id, views.supportingAssetMachineProperties.supportingAssetSourceId))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.supportingAssetSources.supportingAssetId))
      .where(inArray(views.supportingAssetMachineProperties.hostname, hostnames));
  },

  findSupportingAssetById: ({ db, views }, id: string) =>
    db
      .select({
        id: views.supportingAssets.id,
        tenantId: views.supportingAssets.tenantId,
        name: views.supportingAssets.name,
        derivedName: views.supportingAssets.derivedName,
        description: views.supportingAssets.description,
        ownerId: views.supportingAssets.ownerId,
        ownerSource: views.supportingAssets.ownerSource,
        exposure: views.supportingAssets.exposure,
        categoryId: views.supportingAssets.categoryId,
        subcategoryId: views.supportingAssets.subcategoryId,
        criticality: views.supportingAssets.criticality,
        externalReference: views.supportingAssets.externalReference,
        url: views.supportingAssets.url,
        linkedPerson: views.supportingAssets.linkedPerson,
        firstSeenAt: views.supportingAssets.firstSeenAt,
        lastSeenAt: views.supportingAssets.lastSeenAt,
        createdAt: views.supportingAssets.createdAt,
        updatedAt: views.supportingAssets.updatedAt,
        owner: {
          id: views.users.id,
          name: views.users.name,
        },
        applicableEvidenceCount: applicableEvidenceCount(views),
      })
      .from(views.supportingAssets)
      .leftJoin(views.users, eq(views.supportingAssets.ownerId, views.users.id))
      .where(eq(views.supportingAssets.id, id))
      .limit(1)
      .then((r) => r.at(0) ?? null),
  /**
   * A paged, searchable, filterable read mirroring `findScoredFindingsPage` /
   * `countScoredFindings` in `finding-score/repository.ts`. `search` matches the displayed name
   * (the real one, else the derived one), never an observed name a source reported, case-insensitively.
   */
  findSupportingAssetsPage: async (
    { db, views },
    params: {
      search: string | null,
      source: string | null,
      findingSource?: string | null,
      categoryId?: AssetCategory | null,
      categoryMode?: 'only' | 'except',
      groupId?: string | null,
      mappedToOrganizationId: string | null,
      membershipOrganizationId: string | null,
      limit: number,
      offset: number,
      sortBy: AssetSortKey,
      sortDesc: boolean,
    },
  ) => {
    const sortColumns: Record<Exclude<AssetSortKey, 'mapped'>, PgColumn | SQL> = {
      name: views.supportingAssets.displayName,
      categoryId: views.supportingAssets.categoryId,
      subcategoryId: views.supportingAssets.subcategoryId,
      exposure: rankOf(views.supportingAssets.exposure, EXPOSURE_RANK),
      criticality: rankOf(views.supportingAssets.criticality, ASSET_CRITICALITY_SEVERITY),
      lastSeenAt: views.supportingAssets.lastSeenAt,
      posture: views.assetPostures.score,
    };
    // Membership of the named scope's mapping, both read on the row and ordered as a boolean, so a
    // picker states and raises what is already mapped without ever holding the mapping's ids.
    const membership = buildEstateFilter({ db, views }, params.membershipOrganizationId);
    const primaryOrder: Array<SQL> = params.sortBy === 'mapped' && membership !== undefined
      ? [sql`(${membership}) ${params.sortDesc ? sql`desc` : sql`asc`}`]
      : (() => {
        const sortKey = params.sortBy === 'mapped' ? 'name' : params.sortBy;
        if (sortKey === 'name') {
          return orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, params.sortDesc);
        }
        const sortColumn = sortColumns[sortKey];
        return [params.sortDesc ? sql`${sortColumn} desc nulls last` : sql`${sortColumn} asc nulls last`];
      })();

    const whereClauses = buildAssetListFilters({ db, views }, params);
    // Ties broken on the id: equal sort values can otherwise swap between requests.
    const ordering = [
      ...primaryOrder,
      ...(params.sortBy === 'mapped' ? orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, false) : []),
      asc(views.supportingAssets.id),
    ];

    /*
     * The page is cut on the ordered ids alone, and every per-row aggregate is read back against
     * that handful: a join and a group-by would compute the evidence count for the whole park to
     * serve one page of it.
     */
    const ids = db.select({ id: views.supportingAssets.id }).from(views.supportingAssets).$dynamic();
    const pageIds = (params.sortBy === 'posture'
      ? ids.leftJoin(views.assetPostures, eq(views.assetPostures.supportingAssetId, views.supportingAssets.id))
      : ids)
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
      .orderBy(...ordering)
      .limit(params.limit)
      .offset(params.offset)
      .as('page');

    return db
      .select({
        id: views.supportingAssets.id,
        tenantId: views.supportingAssets.tenantId,
        name: views.supportingAssets.name,
        derivedName: views.supportingAssets.derivedName,
        description: views.supportingAssets.description,
        ownerId: views.supportingAssets.ownerId,
        exposure: views.supportingAssets.exposure,
        categoryId: views.supportingAssets.categoryId,
        // What the list's human / non-human mark reads. It costs no extra read: the column is on
        // the row the page already selects.
        subcategoryId: views.supportingAssets.subcategoryId,
        criticality: views.supportingAssets.criticality,
        firstSeenAt: views.supportingAssets.firstSeenAt,
        lastSeenAt: views.supportingAssets.lastSeenAt,
        createdAt: views.supportingAssets.createdAt,
        updatedAt: views.supportingAssets.updatedAt,
        owner: {
          id: views.users.id,
          name: views.users.name,
        },
        applicableEvidenceCount: applicableEvidenceCount(views),
        mapped: membership === undefined ? sql<boolean>`false` : sql<boolean>`(${membership})`,
        posture: views.assetPostures.score,
      })
      .from(views.supportingAssets)
      .innerJoin(pageIds, eq(pageIds.id, views.supportingAssets.id))
      .leftJoin(views.users, eq(views.supportingAssets.ownerId, views.users.id))
      .leftJoin(views.assetPostures, eq(views.assetPostures.supportingAssetId, views.supportingAssets.id))
      .orderBy(...ordering);
  },
  /**
   * The page a dependency drawer offers for one relation of one asset: the linked rows first, then
   * the others, each in name order, with only the columns the drawer shows.
   *
   * No index serves the linked-first order, so ordering on it sorts every matching asset of the
   * tenant on each page. Up to `LINKED_FIRST_MAX_BOUND_LINKS`, the linked rows are read whole and
   * sliced here, and the others are paged in name order, which `supporting_assets_tenant_display_name_idx`
   * serves. The link ids are bound as a list rather than a subquery: against a subquery the
   * planner scans the whole tenant for the linked rows, or walks the name index testing each row.
   */
  findDependencyCandidatesPage: async (
    { db, views },
    params: {
      search: string | null,
      source: string | null,
      categoryId: AssetCategory | null,
      dependency: DependencyCandidateScope,
      limit: number,
      offset: number,
    },
  ) => {
    const whereClauses = buildAssetListFilters({ db, views }, params);
    const linkMembership = buildDependencyMembership({ db, views }, params.dependency);
    const nameOrder = orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, false);
    const ordering = [sql`(${linkMembership}) desc`, ...nameOrder, asc(views.supportingAssets.id)];
    const idsInNameOrder = (...clauses: Array<SQL>) => db
      .select({ id: views.supportingAssets.id })
      .from(views.supportingAssets)
      .where(and(...whereClauses, ...clauses))
      .orderBy(...nameOrder, asc(views.supportingAssets.id));

    const pageIds = await (async () => {
      const linkIds = await selectDependencyLinkedIds({ db, views }, params.dependency)
        .limit(LINKED_FIRST_MAX_BOUND_LINKS + 1)
        .then((rows) => rows.map((row) => row.id));
      if (linkIds.length > LINKED_FIRST_MAX_BOUND_LINKS) {
        return db
          .select({ id: views.supportingAssets.id })
          .from(views.supportingAssets)
          .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
          .orderBy(...ordering)
          .limit(params.limit)
          .offset(params.offset)
          .as('page');
      }
      const linkedIds = await idsInNameOrder(inArray(views.supportingAssets.id, linkIds))
        .then((rows) => rows.map((row) => row.id));
      const linkedOnPage = linkedIds.slice(params.offset, params.offset + params.limit);
      const linked = db
        .select({ id: views.supportingAssets.id })
        .from(views.supportingAssets)
        .where(inArray(views.supportingAssets.id, linkedOnPage));
      if (params.dependency.linkedOnly || linkedOnPage.length === params.limit) {
        return linked.as('page');
      }
      const unlinked = idsInNameOrder(notInArray(views.supportingAssets.id, linkIds))
        .limit(params.limit - linkedOnPage.length)
        .offset(Math.max(0, params.offset - linkedIds.length));
      return (linkedOnPage.length === 0 ? unlinked : linked.unionAll(unlinked)).as('page');
    })();

    return db
      .select({
        id: views.supportingAssets.id,
        name: views.supportingAssets.name,
        derivedName: views.supportingAssets.derivedName,
        categoryId: views.supportingAssets.categoryId,
        exposure: views.supportingAssets.exposure,
        criticality: views.supportingAssets.criticality,
      })
      .from(views.supportingAssets)
      .innerJoin(pageIds, eq(pageIds.id, views.supportingAssets.id))
      .orderBy(...ordering);
  },
  countSupportingAssets: async ({ db, views }, params: {
    search: string | null,
    source: string | null,
    findingSource?: string | null,
    categoryId: AssetCategory | null,
    categoryMode: 'only' | 'except',
    groupId?: string | null,
    mappedToOrganizationId: string | null,
    dependency?: DependencyCandidateScope | null,
  }) => {
    const whereClauses = buildAssetListFilters({ db, views }, params);
    const rows = await db
      .select({ value: count() })
      .from(views.supportingAssets)
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined);
    return rows.at(0)?.value ?? 0;
  },
  /**
   * The connector observation count behind every matching asset, regardless of page: the
   * toolbar's `M observations` must not move when the page changes, and a hand-typed block is no
   * observation.
   */
  countObservationsForFilter: async ({ db, views }, params: { search: string | null, source: string | null, findingSource?: string | null, categoryId: AssetCategory | null, categoryMode: 'only' | 'except', groupId?: string | null, mappedToOrganizationId: string | null }) => {
    const whereClauses = buildAssetListFilters({ db, views }, params);
    const matchingAssetIdsSq = db.select({ id: views.supportingAssets.id })
      .from(views.supportingAssets)
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined);
    const rows = await db
      .select({ value: count() })
      .from(views.supportingAssetSources)
      .where(and(
        inArray(views.supportingAssetSources.supportingAssetId, matchingAssetIdsSq),
        eq(views.supportingAssetSources.origin, 'connector'),
      ));
    return rows.at(0)?.value ?? 0;
  },
  /**
   * Every source that has actually written an asset in the estate the caller resolved, with its
   * own count, never a hardcoded connector list. `user` (assets with no *connector* observation —
   * whether it has none at all, or carries only a manual one) is appended last when any exist; an
   * observation whose connector was later deleted (`connectorId` set to null, `origin` still
   * `connector`) is neither counted here nor as `user`: it is not hand-created, and the connector
   * it named is gone.
   */
  getAssetCountsBySource: async ({ db, views }, mappedToOrganizationId: string | null = null) => {
    const name = assetSourceName(views);
    const bySource = await db
      .select({ source: sql<string>`${name}`.as('source_name'), assetCount: countDistinct(views.supportingAssetSources.supportingAssetId) })
      .from(views.supportingAssetSources)
      .leftJoin(views.integrationSettings, eq(views.supportingAssetSources.connectorId, views.integrationSettings.id))
      // No join to views.supportingAssets: a marking hides an asset, not a count (domain-modules deep-dive).
      .where(and(buildEstateFilter({ db, views }, mappedToOrganizationId, views.supportingAssetSources.supportingAssetId), sql`${name} is not null`))
      .groupBy(sql`source_name`)
      .orderBy(sql`source_name`);

    // The asset view is the only read of a hand-made asset, so its markings narrow this bucket.
    const userRows = await db
      .select({ value: count() })
      .from(views.supportingAssets)
      .where(and(
        buildNoObservationFilter({ db, views }),
        buildEstateFilter({ db, views }, mappedToOrganizationId),
      ));
    const userCount = userRows.at(0)?.value ?? 0;

    return [
      ...bySource,
      ...(userCount > 0 ? [{ source: NO_SOURCE, assetCount: userCount }] : []),
    ];
  },
  /**
   * One row per reporting source, with its family block, for one asset's detail page: the Sources
   * card and the family-specific property card `resolveAssetProperties` derives from it.
   * `machineProperties`/`aiTargetProperties` follow the same "Drizzle nulls out the whole nested
   * object on a join miss" shape `selectAssetObservations` relies on — `toObservationProperties`
   * (service.ts) is what discriminates them. A list page wants `findSourceSummariesByAssetIds`
   * instead: it reads none of these columns, and joining both property tables for every source of
   * every row on the page is around two dozen columns thrown away per row.
   */
  findSourcesByAssetIds: ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        supportingAssetId: views.supportingAssetSources.supportingAssetId,
        connectorId: views.supportingAssetSources.connectorId,
        origin: views.supportingAssetSources.origin,
        source: assetSourceName(views),
        sourceAssetId: views.supportingAssetSources.sourceAssetId,
        firstSeenAt: views.supportingAssetSources.firstSeenAt,
        lastSeenAt: views.supportingAssetSources.lastSeenAt,
        sourceLastActivityAt: sourceLastActivityAt({ views }),
        reportedName: views.supportingAssetSources.reportedName,
        reportedDescription: views.supportingAssetSources.reportedDescription,
        reportedCategoryId: views.supportingAssetSources.reportedCategoryId,
        reportedSubcategoryId: views.supportingAssetSources.reportedSubcategoryId,
        reportedExposure: views.supportingAssetSources.reportedExposure,
        reportedCriticality: views.supportingAssetSources.reportedCriticality,
        reportedCriticalityRule: views.supportingAssetSources.reportedCriticalityRule,
        reportedUrl: views.supportingAssetSources.reportedUrl,
        reportedLinkedPerson: views.supportingAssetSources.reportedLinkedPerson,
        openaevTenantId: views.openaevAssets.openaevTenantId,
        openaevAssetIsEndpoint: views.openaevAssets.isEndpoint,
        machineProperties: {
          tenantId: views.supportingAssetMachineProperties.tenantId,
          hostname: views.supportingAssetMachineProperties.hostname,
          ipAddresses: views.supportingAssetMachineProperties.ipAddresses,
          macAddresses: views.supportingAssetMachineProperties.macAddresses,
          seenIp: views.supportingAssetMachineProperties.seenIp,
          hardwareUuid: views.supportingAssetMachineProperties.hardwareUuid,
          directoryDeviceId: views.supportingAssetMachineProperties.directoryDeviceId,
          cloudVmId: views.supportingAssetMachineProperties.cloudVmId,
          cloudResourceId: views.supportingAssetMachineProperties.cloudResourceId,
          cloudProvider: views.supportingAssetMachineProperties.cloudProvider,
          cloudNativeType: views.supportingAssetMachineProperties.cloudNativeType,
          cloudRegion: views.supportingAssetMachineProperties.cloudRegion,
          platform: views.supportingAssetMachineProperties.platform,
          arch: views.supportingAssetMachineProperties.arch,
          vendor: views.supportingAssetMachineProperties.vendor,
          model: views.supportingAssetMachineProperties.model,
          operatingSystem: views.supportingAssetMachineProperties.operatingSystem,
          osVersion: views.supportingAssetMachineProperties.osVersion,
          isEol: views.supportingAssetMachineProperties.isEol,
          agentExternalReference: views.supportingAssetMachineProperties.agentExternalReference,
          agentExecutorType: views.supportingAssetMachineProperties.agentExecutorType,
        },
        aiTargetProperties: {
          tenantId: views.supportingAssetAiTargetProperties.tenantId,
          provider: views.supportingAssetAiTargetProperties.provider,
          endpointUrl: views.supportingAssetAiTargetProperties.endpointUrl,
          normalizedEndpointUrl: views.supportingAssetAiTargetProperties.normalizedEndpointUrl,
          model: views.supportingAssetAiTargetProperties.model,
          modality: views.supportingAssetAiTargetProperties.modality,
          systemPrompt: views.supportingAssetAiTargetProperties.systemPrompt,
        },
        identityProperties: {
          tenantId: views.supportingAssetIdentityProperties.tenantId,
          directoryObjectId: views.supportingAssetIdentityProperties.directoryObjectId,
          cloudSid: views.supportingAssetIdentityProperties.cloudSid,
          onPremSid: views.supportingAssetIdentityProperties.onPremSid,
          userPrincipalName: views.supportingAssetIdentityProperties.userPrincipalName,
          accountDomain: views.supportingAssetIdentityProperties.accountDomain,
          accountName: views.supportingAssetIdentityProperties.accountName,
          directoryType: views.supportingAssetIdentityProperties.directoryType,
          identityProvider: views.supportingAssetIdentityProperties.identityProvider,
          department: views.supportingAssetIdentityProperties.department,
          jobTitle: views.supportingAssetIdentityProperties.jobTitle,
          isEnabled: views.supportingAssetIdentityProperties.isEnabled,
          assignedRoles: views.supportingAssetIdentityProperties.assignedRoles,
          privilegedPimRoles: views.supportingAssetIdentityProperties.privilegedPimRoles,
        },
      })
      .from(views.supportingAssetSources)
      .leftJoin(views.integrationSettings, eq(views.supportingAssetSources.connectorId, views.integrationSettings.id))
      .leftJoin(views.supportingAssetMachineProperties, eq(views.supportingAssetMachineProperties.supportingAssetSourceId, views.supportingAssetSources.id))
      .leftJoin(views.supportingAssetAiTargetProperties, eq(views.supportingAssetAiTargetProperties.supportingAssetSourceId, views.supportingAssetSources.id))
      .leftJoin(views.supportingAssetIdentityProperties, eq(views.supportingAssetIdentityProperties.supportingAssetSourceId, views.supportingAssetSources.id))
      .leftJoin(views.openaevAssets, and(
        eq(views.openaevAssets.connectorId, views.supportingAssetSources.connectorId),
        eq(views.openaevAssets.sourceAssetId, views.supportingAssetSources.sourceAssetId),
      ))
      .where(inArray(views.supportingAssetSources.supportingAssetId, assetIds))
      // Oldest observation first: readers that show a single source must not see it change
      // between two identical requests.
      .orderBy(asc(views.supportingAssetSources.firstSeenAt), asc(views.supportingAssetSources.id));
  },
  /**
   * The same rows without either family block: what a list page's source icon stack reads, plus the
   * OpenAEV tenant and kind of an asset an OpenAEV connector registered, so a row links it in OpenAEV.
   */
  findSourceSummariesByAssetIds: ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        supportingAssetId: views.supportingAssetSources.supportingAssetId,
        connectorId: views.supportingAssetSources.connectorId,
        source: assetSourceName(views),
        sourceAssetId: views.supportingAssetSources.sourceAssetId,
        firstSeenAt: views.supportingAssetSources.firstSeenAt,
        lastSeenAt: views.supportingAssetSources.lastSeenAt,
        reportedName: views.supportingAssetSources.reportedName,
        reportedDescription: views.supportingAssetSources.reportedDescription,
        reportedCategoryId: views.supportingAssetSources.reportedCategoryId,
        reportedSubcategoryId: views.supportingAssetSources.reportedSubcategoryId,
        reportedExposure: views.supportingAssetSources.reportedExposure,
        reportedCriticality: views.supportingAssetSources.reportedCriticality,
        openaevTenantId: views.openaevAssets.openaevTenantId,
        openaevAssetIsEndpoint: views.openaevAssets.isEndpoint,
      })
      .from(views.supportingAssetSources)
      .leftJoin(views.integrationSettings, eq(views.supportingAssetSources.connectorId, views.integrationSettings.id))
      .leftJoin(views.openaevAssets, and(
        eq(views.openaevAssets.connectorId, views.supportingAssetSources.connectorId),
        eq(views.openaevAssets.sourceAssetId, views.supportingAssetSources.sourceAssetId),
      ))
      .where(inArray(views.supportingAssetSources.supportingAssetId, assetIds))
      .orderBy(asc(views.supportingAssetSources.firstSeenAt), asc(views.supportingAssetSources.id));
  },
  /**
   * Every source the applicable findings of an asset answer to, with how many assets each names, in
   * name order. `user` counts the assets holding a finding no source reports.
   */
  getAssetCountsByFindingSource: async ({ db, views }, mappedToOrganizationId: string | null = null) => {
    const named = findingSourceNamesOfAssets({ db, views });
    return db
      .select({ source: named.name, assetCount: countDistinct(named.supportingAssetId) })
      .from(named)
      // No join to views.supportingAssets: a marking hides an asset, not a count (domain-modules deep-dive).
      .where(buildEstateFilter({ db, views }, mappedToOrganizationId, named.supportingAssetId))
      .groupBy(named.name)
      .orderBy(asc(named.name));
  },
  /** Every name the applicable findings of each of these assets answer to as a source, once, in name order. */
  findFindingSourceNamesByAssetIds: async ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return [];
    }
    const named = findingSourceNamesOfAssets({ db, views }, assetIds);
    return db
      .selectDistinct({ supportingAssetId: named.supportingAssetId, name: named.name })
      .from(named)
      .orderBy(asc(named.supportingAssetId), asc(named.name));
  },
  /** The asset's one manual observation row, if a person has ever typed a family block onto it. */
  findManualSourceByAssetId: async ({ db, views }, supportingAssetId: string) => {
    const rows = await db
      .select({ id: views.supportingAssetSources.id, reportedCategoryId: views.supportingAssetSources.reportedCategoryId })
      .from(views.supportingAssetSources)
      .where(and(
        eq(views.supportingAssetSources.supportingAssetId, supportingAssetId),
        eq(views.supportingAssetSources.origin, 'user'),
      ))
      .limit(1);
    return rows.at(0) ?? null;
  },
  /** Moves the asset's manual observation, if any, to the category the asset was just given; its property blocks stay as they are. */
  updateManualSourceCategory: async ({ db }, supportingAssetId: string, categoryId: AssetCategory) => {
    await db.update(supportingAssetSources)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
      .set({ reportedCategoryId: categoryId, updatedAt: sql`now()` as unknown as Date })
      .where(and(
        eq(supportingAssetSources.supportingAssetId, supportingAssetId),
        eq(supportingAssetSources.origin, 'user'),
      ));
  },
  /** Deletes the asset's manual observation row; its property blocks cascade with it (FK `onDelete: 'cascade'`). */
  deleteManualSourceByAssetId: async ({ db }, supportingAssetId: string) => {
    await db.delete(supportingAssetSources).where(and(
      eq(supportingAssetSources.supportingAssetId, supportingAssetId),
      eq(supportingAssetSources.origin, 'user'),
    ));
  },
  /**
   * An asset's tags, one row per (asset, tag) — never per author: the link table carries one row
   * per author asserting a tag, so two connectors naming the same tag on the same asset
   * would otherwise paint two chips for it. `distinctOn` the (asset, tag) pair collapses them,
   * since every author of a given tag id reports the same canonical name by construction.
   *
   * The colour comes along in the same pass rather than a second query: it is the one the tag's
   * newest origin reports, skipping origins that report none (`reported_color IS NULL` sorts last,
   * so a colourless origin only wins when no origin has one). The tie-break is the newest origin
   * rather than the most recently synced one because an origin row carries no sync timestamp —
   * adding a column to settle a colour would cost more than the tie is worth, and ordering on the
   * row's own time-ordered id is stable.
   */
  findTagsByAssetIds: ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .selectDistinctOn([views.supportingAssetTags.supportingAssetId, views.tags.id], {
        supportingAssetId: views.supportingAssetTags.supportingAssetId,
        id: views.tags.id,
        name: views.tags.name,
        color: views.tagSources.reportedColor,
      })
      .from(views.supportingAssetTags)
      .innerJoin(views.tags, eq(views.supportingAssetTags.tagId, views.tags.id))
      .leftJoin(views.tagSources, eq(views.tagSources.tagId, views.tags.id))
      .where(inArray(views.supportingAssetTags.supportingAssetId, assetIds))
      .orderBy(
        views.supportingAssetTags.supportingAssetId,
        views.tags.id,
        sql`${views.tagSources.reportedColor} is null`,
        desc(views.tagSources.id),
      );
  },
  /**
   * Every (asset, tag) pair the manual author — never a connector — asserted, straight off
   * `supportingAssetTags.connectorId`: that column, not `tagSources` (which speaks to a tag's own
   * *name* origin, not to any one asset's link), is what tells this asset's link apart from a
   * connector's. A tag a connector also reports on the same asset still has its own row here
   * (`supporting_asset_tags_asset_tag_connector_uq` keeps one row per author), so this never
   * conflates the two.
   */
  findManualTagLinksByAssetIds: ({ db, views }, assetIds: Array<string>): Promise<Array<{ supportingAssetId: string, tagId: string }>> => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({ supportingAssetId: views.supportingAssetTags.supportingAssetId, tagId: views.supportingAssetTags.tagId })
      .from(views.supportingAssetTags)
      .where(and(
        inArray(views.supportingAssetTags.supportingAssetId, assetIds),
        isNull(views.supportingAssetTags.connectorId),
      ));
  },
  findManualValuesByAssetIds: ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        supportingAssetId: views.supportingAssetManualValues.supportingAssetId,
        attribute: views.supportingAssetManualValues.attribute,
        value: views.supportingAssetManualValues.value,
        setByUserId: views.supportingAssetManualValues.setByUserId,
        setByUserName: views.users.name,
        setAt: views.supportingAssetManualValues.setAt,
      })
      .from(views.supportingAssetManualValues)
      .leftJoin(views.users, eq(views.supportingAssetManualValues.setByUserId, views.users.id))
      .where(inArray(views.supportingAssetManualValues.supportingAssetId, assetIds));
  },
  upsertManualValue: async ({ db }, row: typeof supportingAssetManualValues.$inferInsert) => {
    await db.insert(supportingAssetManualValues).values([row]).onConflictDoUpdate({
      target: [supportingAssetManualValues.supportingAssetId, supportingAssetManualValues.attribute],
      set: { value: row.value, setByUserId: row.setByUserId, setAt: row.setAt },
    });
  },
  deleteManualValues: async ({ db }, supportingAssetId: string) => {
    await db.delete(supportingAssetManualValues).where(eq(supportingAssetManualValues.supportingAssetId, supportingAssetId));
  },
  deleteManualValue: async ({ db }, supportingAssetId: string, attribute: AssetManualAttribute) => {
    await db.delete(supportingAssetManualValues).where(and(
      eq(supportingAssetManualValues.supportingAssetId, supportingAssetId),
      eq(supportingAssetManualValues.attribute, attribute),
    ));
  },
  /**
   * The candidates a batch could possibly resolve against, narrowed to what the matcher can ever
   * read: a row already keyed on one of the batch's own `(connectorId, sourceAssetId)` pairs
   * (what makes a resync of an existing row, of any family, find itself again), the common tier's
   * `externalReference`, or — within the `machine` family — a tier-0/tier-1 identifier, a MAC or a
   * hostname, in either direction (a candidate's `agentExternalReference` against an incoming
   * `sourceAssetId` covers OpenAEV naming a Defender machine id, and back — this is why
   * `sourceAssetId` is checked against both `sourceAssetIds` and `agentExternalReferences`,
   * regardless of family). A row with none of these in common could never be chosen by
   * `resolve()` regardless of what else it carries, so this never drops a reachable match — but an
   * asset can span several rows (one per connector), and the veto needs every one of them, so the
   * match is widened from rows to whole assets before the real observations are read back.
   *
   * A candidate row carrying no machine properties at all (nothing was ever reported beyond the
   * common part) is found by the first query alone, on its `sourceAssetId`/`externalReference`:
   * every predicate of the family queries below reads the joined property table, so a row without
   * one can only ever come from that first query.
   */
  findCandidateAssetObservationsForIdentities: async (
    { db, views },
    tenantId: string,
    identities: {
      sourceAssetIds: Array<string>,
      externalReferences: Array<string>,
      machine?: {
        hostnames: Array<string>,
        hardwareUuids: Array<string>,
        directoryDeviceIds: Array<string>,
        cloudVmIds: Array<string>,
        cloudResourceIds: Array<string>,
        macAddresses: Array<string>,
        agentExternalReferences: Array<string>,
      },
      aiTarget?: {
        normalizedEndpointUrls: Array<string>,
      },
      identity?: {
        directoryObjectIds: Array<string>,
        sids: Array<string>,
      },
      /**
       * The application tiers (opencrq #767): address-like names (FQDN, repository full name) and
       * the hosts of the reported URLs, lower-cased. Each is compared to a candidate's name and to
       * its URL's host; the matcher itself then compares the normalised values.
       */
      application?: {
        names: Array<string>,
        urlHosts: Array<string>,
      },
      /**
       * The connectors' own ids of the records an XTM One push names in `sameAs` (opencrq #767): the
       * asset holding a connector observation under one of them is a candidate whatever its family.
       */
      sameAsSourceAssetIds?: Array<string>,
    },
  ) => {
    // Either side of tier 0: a candidate's own device id, or the executor reference it was named
    // under, against every value the batch carries under either name.
    const referenceValues = [...new Set([...identities.sourceAssetIds, ...(identities.machine?.agentExternalReferences ?? [])])];
    const ownKeyValues = [...new Set([...referenceValues, ...(identities.sameAsSourceAssetIds ?? [])])];
    const sources = views.supportingAssetSources;
    type PropertyTable = typeof views.supportingAssetMachineProperties | typeof views.supportingAssetAiTargetProperties | typeof views.supportingAssetIdentityProperties;
    const queries = [];
    // One indexed lookup per identifier, never an OR across them: an OR spanning several columns
    // reads every row of the tenant.
    const unionOf = (lookups: Array<ReturnType<typeof sourceLookup> | ReturnType<typeof propertyLookup>>) => {
      const [first, second, ...rest] = lookups;
      if (first !== undefined) {
        queries.push(second === undefined ? first : union(first, second, ...rest));
      }
    };
    const sourceLookup = (lookup: SQL) => db.select({ supportingAssetId: sources.supportingAssetId })
      .from(sources)
      .where(and(eq(sources.tenantId, tenantId), lookup));
    const propertyLookup = (props: PropertyTable, lookup: SQL) => db.select({ supportingAssetId: sources.supportingAssetId })
      .from(props)
      .innerJoin(sources, eq(sources.id, props.supportingAssetSourceId))
      .where(and(eq(props.tenantId, tenantId), lookup));
    unionOf([
      ...(ownKeyValues.length > 0 ? [sourceLookup(inArray(sources.sourceAssetId, ownKeyValues))] : []),
      ...(identities.externalReferences.length > 0 ? [sourceLookup(inArray(sources.externalReference, identities.externalReferences))] : []),
    ]);
    if (identities.machine) {
      const m = identities.machine;
      const props = views.supportingAssetMachineProperties;
      unionOf([
        m.hostnames.length > 0 ? inArray(props.hostname, m.hostnames) : undefined,
        m.hardwareUuids.length > 0 ? inArray(props.hardwareUuid, m.hardwareUuids) : undefined,
        m.directoryDeviceIds.length > 0 ? inArray(props.directoryDeviceId, m.directoryDeviceIds) : undefined,
        m.cloudVmIds.length > 0 ? inArray(props.cloudVmId, m.cloudVmIds) : undefined,
        m.cloudResourceIds.length > 0 ? inArray(props.cloudResourceId, m.cloudResourceIds) : undefined,
        referenceValues.length > 0 ? inArray(props.agentExternalReference, referenceValues) : undefined,
      ].flatMap((lookup) => (lookup === undefined ? [] : [propertyLookup(props, lookup)])));
      if (m.macAddresses.length > 0) {
        // Driven from the MACs sent, one index probe each: an overlap with the whole list is
        // estimated as a scan of every machine of the tenant.
        queries.push(db.select({ supportingAssetId: sources.supportingAssetId })
          .from(sql`unnest(${sql.param(m.macAddresses)}::text[]) as hint_mac(mac)`)
          .innerJoin(props, sql`${props.macAddresses} @> array[hint_mac.mac]`)
          .innerJoin(sources, eq(sources.id, props.supportingAssetSourceId))
          .where(eq(props.tenantId, tenantId)));
      }
    }
    if (identities.aiTarget && identities.aiTarget.normalizedEndpointUrls.length > 0) {
      const props = views.supportingAssetAiTargetProperties;
      unionOf([propertyLookup(props, inArray(props.normalizedEndpointUrl, identities.aiTarget.normalizedEndpointUrls))]);
    }
    if (identities.identity) {
      const i = identities.identity;
      const props = views.supportingAssetIdentityProperties;
      unionOf([
        i.directoryObjectIds.length > 0 ? inArray(props.directoryObjectId, i.directoryObjectIds) : undefined,
        // One list against both columns: an account reaches us under whichever SID its source
        // knew, and the two never collide, since a SID names one security principal.
        i.sids.length > 0 ? inArray(props.cloudSid, i.sids) : undefined,
        i.sids.length > 0 ? inArray(props.onPremSid, i.sids) : undefined,
      ].flatMap((lookup) => (lookup === undefined ? [] : [propertyLookup(props, lookup)])));
    }
    if (identities.application && (identities.application.names.length > 0 || identities.application.urlHosts.length > 0)) {
      const a = identities.application;
      const nameValues = [...new Set([...a.names, ...a.urlHosts])];
      queries.push(
        db.selectDistinct({ supportingAssetId: views.supportingAssetSources.supportingAssetId })
          .from(views.supportingAssetSources)
          .where(and(
            eq(views.supportingAssetSources.tenantId, tenantId),
            inArray(views.supportingAssetSources.reportedCategoryId, ['web_application', 'saas_application', 'source_code']),
            or(
              inArray(sql<string>`lower(rtrim(trim(${views.supportingAssetSources.reportedName}), '.'))`, nameValues),
              // The host of the stored URL, scheme and port dropped, against the same list.
              inArray(sql<string>`substring(lower(trim(${views.supportingAssetSources.reportedUrl})) from '^[a-z][a-z0-9+.-]*://([^/:?#]+)')`, nameValues),
            ),
          )),
      );
    }
    if (queries.length === 0) {
      return [];
    }
    // Sequential, not `Promise.all`: a connector sync matches its batch inside a transaction.
    const matchingAssetIds = new Set<string>();
    for (const query of queries) {
      for (const { supportingAssetId } of await query) {
        matchingAssetIds.add(supportingAssetId);
      }
    }
    if (matchingAssetIds.size === 0) {
      return [];
    }
    return selectAssetObservations({ db, views }).where(inArray(views.supportingAssetSources.supportingAssetId, [...matchingAssetIds]));
  },
  /**
   * Every observation of the tenant, one page of assets at a time (keyset on the asset id): what the
   * dedupe job re-runs the identity resolution over (opencrq #767).
   */
  findTenantAssetObservationsPage: async ({ db, views }, afterAssetId: string | null, assetLimit: number) => {
    const page = await db.select({ id: views.supportingAssets.id })
      .from(views.supportingAssets)
      .where(afterAssetId === null ? undefined : sql`${views.supportingAssets.id} > ${afterAssetId}`)
      .orderBy(asc(views.supportingAssets.id))
      .limit(assetLimit);
    const ids = page.map((row) => row.id);
    return {
      lastAssetId: ids.at(-1) ?? null,
      rows: ids.length === 0 ? [] : await selectAssetObservations({ db, views }).where(inArray(views.supportingAssetSources.supportingAssetId, ids)),
    };
  },
  /** The asset rows the dedupe job ranks a survivor by: oldest first, its category and name. */
  findAssetHeadsByIds: async ({ db, views }, ids: Array<string>) => (ids.length === 0
    ? []
    : db.select({
      id: views.supportingAssets.id,
      name: views.supportingAssets.name,
      categoryId: views.supportingAssets.categoryId,
      createdAt: views.supportingAssets.createdAt,
    }).from(views.supportingAssets).where(inArray(views.supportingAssets.id, ids))),
  /**
   * Folds `duplicateIds` into `survivorId` (opencrq #767): every row keyed on a duplicate moves to
   * the survivor, unless the survivor already holds a row with the same key, in which case the
   * duplicate's row is dropped with the duplicate, and the findings of one definition merge into one.
   * The duplicates are then deleted.
   * Runs on the caller's transaction, after both sides are locked for deletion.
   */
  mergeSupportingAssetsInto: async ({ rawDb }, tenantId: string, survivorId: string, duplicateIds: Array<string>, actor: ObservationActor) => {
    if (duplicateIds.length === 0) {
      return;
    }
    const dups = sql`array[${sql.join(duplicateIds.map((id) => sql`${id}::uuid`), sql`, `)}]`;
    const s = sql`${survivorId}::uuid`;
    const t = sql`${tenantId}::uuid`;
    // eslint-disable-next-line no-restricted-syntax -- a merge rewrites the asset key of rows across tables no view writes; every statement is scoped on the tenant and on assets the caller locked
    const tx = rawDb();
    // Findings first: of each definition the assets hold, the survivor's finding stands, else the oldest,
    // and the others merge into it before it moves onto the survivor.
    const findingMerges = (await tx.execute<{ id: string, keep_id: string }>(sql`
      select g.id, g.keep_id
      from (
        select e.id, first_value(e.id) over w as keep_id, row_number() over w as rank
        from asset_evidence e
        where e.tenant_id = ${t} and (e.supporting_asset_id = ${s} or e.supporting_asset_id = any(${dups}))
        window w as (partition by e.definition_id order by e.supporting_asset_id = ${s} desc, e.created_at, e.id)
      ) g
      where g.rank > 1
    `)).rows;
    await mergeFindings(tx, findingMerges.map(({ id }) => id), findingMerges.map(({ keep_id: keepId }) => keepId), { actor });
    await tx.execute(sql`update asset_evidence d set supporting_asset_id = ${s} where d.tenant_id = ${t} and d.supporting_asset_id = any(${dups})`);
    await tx.execute(sql`update entry_openings e set supporting_asset_id = ae.supporting_asset_id from asset_evidence ae where e.asset_evidence_id = ae.id and e.tenant_id = ${t} and e.supporting_asset_id = any(${dups}) and ae.supporting_asset_id = ${s}`);
    // Rows keyed on the asset alone or with other columns: moved where the survivor holds no twin.
    const moves: Array<[string, string, Array<string>]> = [
      ['supporting_asset_sources', 'supporting_asset_id', []],
      ['supporting_asset_tags', 'supporting_asset_id', ['tag_id', 'connector_id', 'pushed_by_xtm_one']],
      ['asset_group_members', 'supporting_asset_id', ['asset_group_id', 'source', 'connector_id']],
      ['supporting_asset_manual_values', 'supporting_asset_id', ['attribute']],
      ['support_to_primary_links', 'supporting_asset_id', ['primary_asset_id']],
      ['dependency_rule_suppressions', 'supporting_asset_id', ['primary_asset_id']],
      ['support_to_support_links', 'provider_asset_id', ['dependent_asset_id']],
      ['support_to_support_links', 'dependent_asset_id', ['provider_asset_id']],
      ['supporting_asset_relations', 'from_asset_id', ['connector_id', 'to_asset_id', 'kind']],
      ['supporting_asset_relations', 'to_asset_id', ['connector_id', 'from_asset_id', 'kind']],
      ['openaev_scan_measurements', 'supporting_asset_id', ['connector_id', 'scenario_id']],
      ['organization_assets', 'supporting_asset_id', ['organization_id']],
      ['third_party_assets', 'supporting_asset_id', ['third_party_id']],
      // Keyed without the asset: an outside source's id is paired with one asset at most, so it never has a twin.
      ['finding_source_asset_pairings', 'supporting_asset_id', []],
    ];
    for (const [table, column, key] of moves) {
      const twin = key.length === 0 || table === 'supporting_asset_sources'
        ? sql``
        : sql` and not exists (select 1 from ${sql.identifier(table)} o where o.${sql.identifier(column)} = ${s}${sql.join(key.map((k) => sql` and o.${sql.identifier(k)} is not distinct from x.${sql.identifier(k)}`), sql``)})`;
      const tenantScope = table === 'supporting_asset_manual_values' ? sql`` : sql` and x.tenant_id = ${t}`;
      // A self-link the move would make (a relation or a support link between the two) is dropped.
      const other = table === 'support_to_support_links' || table === 'supporting_asset_relations'
        ? sql` and x.${sql.identifier(key[key.length === 3 ? 1 : 0] ?? column)} <> ${s}`
        : sql``;
      await tx.execute(sql`update ${sql.identifier(table)} x set ${sql.identifier(column)} = ${s} where x.${sql.identifier(column)} = any(${dups})${tenantScope}${other}${twin}`);
    }
    // The lift points at the asset it came from: a lift from a duplicate now comes from the survivor.
    await tx.execute(sql`update supporting_asset_criticality_lifts set from_asset_id = ${s} where tenant_id = ${t} and from_asset_id = any(${dups}) and supporting_asset_id <> ${s}`);
    // Whatever did not move (a twin the survivor already holds, the reach the job rewrites) cascades.
    await tx.delete(supportingAssets).where(and(eq(supportingAssets.tenantId, tenantId), inArray(supportingAssets.id, duplicateIds)));
  },
  /** The same rows, narrowed to a few assets: what a reprojection or a single resync needs. */
  findAssetObservationsByAssetIds: ({ db, views }, assetIds: Array<string>) => (
    assetIds.length === 0
      ? Promise.resolve([])
      : selectAssetObservations({ db, views }).where(inArray(views.supportingAssetSources.supportingAssetId, assetIds))
  ),
  insertSupportingAssetBatch: async ({ db }, rows: Array<typeof supportingAssets.$inferInsert>) => {
    if (rows.length === 0) {
      return [];
    }
    const inserted = await db.insert(supportingAssets).values(rows).returning();
    return inserted.map((r) => ({ id: r.id }));
  },
  /**
   * Rewrites a conflicting row only when the values it would hold differ from the stored ones
   * (`setWhere`, compared after the `LEAST`/`GREATEST`/`COALESCE` resolution): an identical
   * re-report leaves the row, its `updated_at` and its change notification alone, and one that only
   * advances `last_seen_at` leaves `updated_at` alone, so `updated_at` means "last changed".
   *
   * `RETURNING` hands back only the rows written, and for a conflict the row that already existed,
   * not the `uuidv7()` the caller put in the insert payload: a key absent from the result was
   * skipped by the guard, and callers must read its id back with
   * `findSourcesByConnectorAndSourceAssetIds` rather than build their
   * `(connectorId, sourceAssetId) → id` map from this return value alone.
   */
  upsertSupportingAssetSourceBatch: async ({ db }, rows: Array<typeof supportingAssetSources.$inferInsert>) => {
    if (rows.length === 0) {
      return [];
    }
    // A sighting the connector dates in the future would outrank every other source of its
    // authority until real time caught up, so it is clamped to the database clock.
    const clamped = rows.map((row) => (row.lastSeenAt
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
      ? { ...row, lastSeenAt: sql`LEAST(${row.lastSeenAt.toISOString()}::timestamptz, now())` as unknown as Date }
      : row));
    // Keeps the first-seen and last-seen walks monotonic, and keeps a connector that reports no
    // date (an OpenAEV endpoint without an agent) from erasing the one we already hold.
    const written = {
      supportingAssetId: sql`excluded.supporting_asset_id`,
      reportedName: sql`COALESCE(excluded.reported_name, supporting_asset_sources.reported_name)`,
      reportedCategoryId: sql`excluded.reported_category_id`,
      reportedSubcategoryId: sql`excluded.reported_subcategory_id`,
      reportedDescription: sql`excluded.reported_description`,
      reportedExposure: sql`excluded.reported_exposure`,
      reportedCriticality: sql`excluded.reported_criticality`,
      reportedCriticalityRule: sql`excluded.reported_criticality_rule`,
      externalReference: sql`excluded.external_reference`,
      reportedUrl: sql`excluded.reported_url`,
      reportedLinkedPerson: sql`excluded.reported_linked_person`,
      reportedMarkingRefs: sql`excluded.reported_marking_refs`,
      firstSeenAt: sql`LEAST(supporting_asset_sources.first_seen_at, excluded.first_seen_at)`,
      lastSeenAt: sql`GREATEST(supporting_asset_sources.last_seen_at, excluded.last_seen_at)`,
    };
    return db.insert(supportingAssetSources).values(clamped).onConflictDoUpdate({
      target: [supportingAssetSources.tenantId, supportingAssetSources.connectorId, supportingAssetSources.sourceAssetId],
      set: { ...written, updatedAt: updatedAtOnDataChange(supportingAssetSources, written) },
      setWhere: valuesChange(supportingAssetSources, written),
    }).returning();
  },
  /** Conflicts on `supportingAssetSourceId`: one row per source, upserted after its parent, and not rewritten when no reported column differs; a row written moves its source's `updated_at`. */
  upsertMachinePropertiesBatch: async ({ db }, rows: Array<typeof supportingAssetMachineProperties.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    const set = {
      hostname: sql`excluded.hostname`,
      ipAddresses: sql`excluded.ip_addresses`,
      macAddresses: sql`excluded.mac_addresses`,
      seenIp: sql`excluded.seen_ip`,
      hardwareUuid: sql`excluded.hardware_uuid`,
      directoryDeviceId: sql`excluded.directory_device_id`,
      cloudVmId: sql`excluded.cloud_vm_id`,
      cloudResourceId: sql`excluded.cloud_resource_id`,
      cloudProvider: sql`excluded.cloud_provider`,
      cloudNativeType: sql`excluded.cloud_native_type`,
      cloudRegion: sql`excluded.cloud_region`,
      platform: sql`excluded.platform`,
      arch: sql`excluded.arch`,
      vendor: sql`excluded.vendor`,
      model: sql`excluded.model`,
      operatingSystem: sql`excluded.operating_system`,
      osVersion: sql`excluded.os_version`,
      isEol: sql`excluded.is_eol`,
      agentExternalReference: sql`excluded.agent_external_reference`,
      agentExecutorType: sql`excluded.agent_executor_type`,
    };
    const written = await db.insert(supportingAssetMachineProperties).values(rows).onConflictDoUpdate({
      target: [supportingAssetMachineProperties.supportingAssetSourceId],
      set,
      setWhere: valuesChange(supportingAssetMachineProperties, set),
    }).returning();
    await markSourcesChanged({ db }, written);
  },
  /** Conflicts on `supportingAssetSourceId`: one row per source, upserted after its parent, and not rewritten when no reported column differs; a row written moves its source's `updated_at`. */
  upsertAiTargetPropertiesBatch: async ({ db }, rows: Array<typeof supportingAssetAiTargetProperties.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    const set = {
      provider: sql`excluded.provider`,
      endpointUrl: sql`excluded.endpoint_url`,
      normalizedEndpointUrl: sql`excluded.normalized_endpoint_url`,
      model: sql`excluded.model`,
      modality: sql`excluded.modality`,
      systemPrompt: sql`excluded.system_prompt`,
    };
    const written = await db.insert(supportingAssetAiTargetProperties).values(rows).onConflictDoUpdate({
      target: [supportingAssetAiTargetProperties.supportingAssetSourceId],
      set,
      setWhere: valuesChange(supportingAssetAiTargetProperties, set),
    }).returning();
    await markSourcesChanged({ db }, written);
  },
  /** Conflicts on `supportingAssetSourceId`: one row per source, upserted after its parent, and not rewritten when no reported column differs; a row written moves its source's `updated_at`. */
  upsertIdentityPropertiesBatch: async ({ db }, rows: Array<typeof supportingAssetIdentityProperties.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    const set = {
      directoryObjectId: sql`excluded.directory_object_id`,
      cloudSid: sql`excluded.cloud_sid`,
      onPremSid: sql`excluded.on_prem_sid`,
      userPrincipalName: sql`excluded.user_principal_name`,
      accountDomain: sql`excluded.account_domain`,
      accountName: sql`excluded.account_name`,
      directoryType: sql`excluded.directory_type`,
      identityProvider: sql`excluded.identity_provider`,
      department: sql`excluded.department`,
      jobTitle: sql`excluded.job_title`,
      isEnabled: sql`excluded.is_enabled`,
      assignedRoles: sql`excluded.assigned_roles`,
      privilegedPimRoles: sql`excluded.privileged_pim_roles`,
    };
    const written = await db.insert(supportingAssetIdentityProperties).values(rows).onConflictDoUpdate({
      target: [supportingAssetIdentityProperties.supportingAssetSourceId],
      set,
      setWhere: valuesChange(supportingAssetIdentityProperties, set),
    }).returning();
    await markSourcesChanged({ db }, written);
  },
  /**
   * Drops the property rows of the family a connector's source no longer reports: a row left
   * behind would be read again as that source's block once the asset is in that family.
   */
  deleteMachinePropertiesBySourceIds: async ({ db }, sourceIds: Array<string>) => {
    if (sourceIds.length === 0) {
      return;
    }
    await db.delete(supportingAssetMachineProperties)
      .where(inArray(supportingAssetMachineProperties.supportingAssetSourceId, sourceIds));
  },
  deleteAiTargetPropertiesBySourceIds: async ({ db }, sourceIds: Array<string>) => {
    if (sourceIds.length === 0) {
      return;
    }
    await db.delete(supportingAssetAiTargetProperties)
      .where(inArray(supportingAssetAiTargetProperties.supportingAssetSourceId, sourceIds));
  },
  deleteIdentityPropertiesBySourceIds: async ({ db }, sourceIds: Array<string>) => {
    if (sourceIds.length === 0) {
      return;
    }
    await db.delete(supportingAssetIdentityProperties)
      .where(inArray(supportingAssetIdentityProperties.supportingAssetSourceId, sourceIds));
  },
  /**
   * The observations one provenance holds under these source ids. A null `connectorId` reads the
   * XTM One push's own rows (`origin` `xtm_one`, no connector), never a manual one.
   */
  findSourcesByConnectorAndSourceAssetIds: async (
    { db, views }, connectorId: string | null, sourceAssetIds: Array<string>, origin: Exclude<AssetSourceOrigin, 'user'> = 'connector',
  ) => {
    if (sourceAssetIds.length === 0) {
      return [];
    }
    return await db
      .select({ id: views.supportingAssetSources.id, supportingAssetId: views.supportingAssetSources.supportingAssetId, sourceAssetId: views.supportingAssetSources.sourceAssetId })
      .from(views.supportingAssetSources)
      .where(and(
        connectorId === null ? isNull(views.supportingAssetSources.connectorId) : eq(views.supportingAssetSources.connectorId, connectorId),
        eq(views.supportingAssetSources.origin, origin),
        inArray(views.supportingAssetSources.sourceAssetId, sourceAssetIds),
      ));
  },
  deleteSupportingAssetSourcesByIds: async ({ db }, ids: Array<string>) => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(supportingAssetSources).where(inArray(supportingAssetSources.id, ids));
  },
  /**
   * Of these assets, the ones a source still observes: an observation of `connector` or `xtm_one`
   * origin remains, so a connector leaving never removes an asset XTM One still pushes, nor the
   * other way round.
   */
  findAssetIdsWithConnectorSource: async ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return [];
    }
    const rows = await db
      .selectDistinct({ id: views.supportingAssetSources.supportingAssetId })
      .from(views.supportingAssetSources)
      .where(and(
        inArray(views.supportingAssetSources.supportingAssetId, assetIds),
        inArray(views.supportingAssetSources.origin, ['connector', 'xtm_one']),
      ));
    return rows.map((row) => row.id);
  },
  /**
   * Of these assets, the ones a person put something into, which deleting would destroy. Any
   * table pointing at `supporting_assets` that only a person writes is read here, in one statement
   * for the whole batch; what jobs and connectors write (postures, scores, lifts, enumerations,
   * connector tags and findings, the per-family property rows) is not an investment.
   *
   * Relations are written by connectors alone but tie the asset to another one, so they count as
   * links nobody should lose silently, except those of `retiringConnectorId`: that connector drops
   * them itself once the asset is no longer one of its endpoints, and would leave the asset behind.
   */
  findInvestedAssetIds: async ({ db, views }, params: { assetIds: Array<string>, retiringConnectorId: string }) => {
    const { assetIds, retiringConnectorId } = params;
    if (assetIds.length === 0) {
      return [];
    }
    const [first, ...rest] = [
      db.select({ id: views.supportingAssets.id })
        .from(views.supportingAssets)
        .where(and(inArray(views.supportingAssets.id, assetIds), isNotNull(views.supportingAssets.ownerId))),
      db.select({ id: views.supportingAssetManualValues.supportingAssetId })
        .from(views.supportingAssetManualValues)
        .where(inArray(views.supportingAssetManualValues.supportingAssetId, assetIds)),
      db.select({ id: views.supportingAssetSources.supportingAssetId })
        .from(views.supportingAssetSources)
        .where(and(inArray(views.supportingAssetSources.supportingAssetId, assetIds), eq(views.supportingAssetSources.origin, 'user'))),
      db.select({ id: views.supportingAssetTags.supportingAssetId })
        .from(views.supportingAssetTags)
        .where(and(inArray(views.supportingAssetTags.supportingAssetId, assetIds), isNull(views.supportingAssetTags.connectorId))),
      db.select({ id: views.supportingAssetRelations.fromAssetId })
        .from(views.supportingAssetRelations)
        .where(and(inArray(views.supportingAssetRelations.fromAssetId, assetIds), ne(views.supportingAssetRelations.connectorId, retiringConnectorId))),
      db.select({ id: views.supportingAssetRelations.toAssetId })
        .from(views.supportingAssetRelations)
        .where(and(inArray(views.supportingAssetRelations.toAssetId, assetIds), ne(views.supportingAssetRelations.connectorId, retiringConnectorId))),
      // A link a dependency rule wrote is the rule's, rewritten from what the estate holds: it ties
      // the asset to nothing a person decided, and must not keep a retired asset in scope.
      db.select({ id: views.supportToPrimaryLinks.supportingAssetId })
        .from(views.supportToPrimaryLinks)
        .where(and(inArray(views.supportToPrimaryLinks.supportingAssetId, assetIds), isNull(views.supportToPrimaryLinks.ruleId))),
      db.select({ id: views.supportToSupportLinks.providerAssetId })
        .from(views.supportToSupportLinks)
        .where(inArray(views.supportToSupportLinks.providerAssetId, assetIds)),
      db.select({ id: views.supportToSupportLinks.dependentAssetId })
        .from(views.supportToSupportLinks)
        .where(inArray(views.supportToSupportLinks.dependentAssetId, assetIds)),
      db.select({ id: views.organizationAssets.supportingAssetId })
        .from(views.organizationAssets)
        .where(inArray(views.organizationAssets.supportingAssetId, assetIds)),
      db.select({ id: views.assetEvidence.supportingAssetId })
        .from(views.assetEvidence)
        .where(and(inArray(views.assetEvidence.supportingAssetId, assetIds), isNotNull(views.assetEvidence.userId))),
      db.select({ id: views.assetEvidence.supportingAssetId })
        .from(views.assetEvidenceHistory)
        .innerJoin(views.assetEvidence, eq(views.assetEvidenceHistory.assetEvidenceId, views.assetEvidence.id))
        .where(and(inArray(views.assetEvidence.supportingAssetId, assetIds), inArray(views.assetEvidenceHistory.origin, ['user', 'entered']))),
    ];
    const rows = await unionAll(first, ...rest);
    return rows.map((row) => row.id);
  },
  /** Every device a connector observes, with the identifiers a relation's device end joins on. */
  findConnectorDeviceIdentifiers: ({ db, views }, connectorId: string) => db
    .select({
      supportingAssetId: views.supportingAssetSources.supportingAssetId,
      directoryDeviceId: views.supportingAssetMachineProperties.directoryDeviceId,
      macAddresses: views.supportingAssetMachineProperties.macAddresses,
      lastSeenAt: views.supportingAssetSources.lastSeenAt,
    })
    .from(views.supportingAssetSources)
    .innerJoin(views.supportingAssetMachineProperties, eq(views.supportingAssetMachineProperties.supportingAssetSourceId, views.supportingAssetSources.id))
    .where(eq(views.supportingAssetSources.connectorId, connectorId)),
  /** Every identity a connector observes, by the key it reports it under: the Entra object id, or `sid:…`. */
  findConnectorIdentityKeys: ({ db, views }, connectorId: string) => db
    .select({
      supportingAssetId: views.supportingAssetSources.supportingAssetId,
      sourceAssetId: views.supportingAssetSources.sourceAssetId,
    })
    .from(views.supportingAssetSources)
    .where(and(
      eq(views.supportingAssetSources.connectorId, connectorId),
      eq(views.supportingAssetSources.reportedCategoryId, 'identity'),
    )),
  /** A re-observed relation keeps its first sighting and takes the source and evidence that reported it this time. */
  upsertRelationsBatch: async ({ db }, rows: Array<typeof supportingAssetRelations.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(supportingAssetRelations).values(rows).onConflictDoUpdate({
      target: [
        supportingAssetRelations.tenantId,
        supportingAssetRelations.connectorId,
        supportingAssetRelations.fromAssetId,
        supportingAssetRelations.toAssetId,
        supportingAssetRelations.kind,
      ],
      set: {
        source: sql`excluded.source`,
        evidenceRef: sql`excluded.evidence_ref`,
        lastReportedAt: sql`excluded.last_reported_at`,
      },
    });
  },
  /** The relations of one kind a connector holds, its own and no other connector's. */
  findConnectorRelations: ({ db, views }, params: { connectorId: string, kind: AssetRelationKind }) => db
    .select({
      id: views.supportingAssetRelations.id,
      fromAssetId: views.supportingAssetRelations.fromAssetId,
      toAssetId: views.supportingAssetRelations.toAssetId,
      source: views.supportingAssetRelations.source,
    })
    .from(views.supportingAssetRelations)
    .where(and(
      eq(views.supportingAssetRelations.connectorId, params.connectorId),
      eq(views.supportingAssetRelations.kind, params.kind),
    )),
  deleteRelationsByIds: async ({ db }, params: { connectorId: string, kind: AssetRelationKind, ids: ReadonlyArray<string> }) => {
    if (params.ids.length === 0) {
      return 0;
    }
    const deleted = await db.delete(supportingAssetRelations)
      .where(and(
        eq(supportingAssetRelations.connectorId, params.connectorId),
        eq(supportingAssetRelations.kind, params.kind),
        inArray(supportingAssetRelations.id, [...params.ids]),
      ))
      .returning();
    return deleted.length;
  },
  findRelationsByAssetId: async ({ db, views }, assetId: string) => {
    const read = (direction: 'outgoing' | 'incoming') => {
      const ownEnd = direction === 'outgoing' ? views.supportingAssetRelations.fromAssetId : views.supportingAssetRelations.toAssetId;
      const otherEnd = direction === 'outgoing' ? views.supportingAssetRelations.toAssetId : views.supportingAssetRelations.fromAssetId;
      return db
        .select({
          id: views.supportingAssetRelations.id,
          kind: views.supportingAssetRelations.kind,
          source: views.supportingAssetRelations.source,
          lastReportedAt: views.supportingAssetRelations.lastReportedAt,
          otherAsset: {
            id: views.supportingAssets.id,
            name: views.supportingAssets.name,
            derivedName: views.supportingAssets.derivedName,
            categoryId: views.supportingAssets.categoryId,
            subcategoryId: views.supportingAssets.subcategoryId,
            criticality: views.supportingAssets.criticality,
          },
        })
        .from(views.supportingAssetRelations)
        .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, otherEnd))
        .where(eq(ownEnd, assetId))
        .orderBy(...orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, false), asc(views.supportingAssets.id))
        .then((rows) => rows.map((row) => ({ ...row, direction })));
    };
    const [outgoing, incoming] = await Promise.all([read('outgoing'), read('incoming')]);
    return [...outgoing, ...incoming];
  },
  /** Every device an identity is the primary user of, with that identity's band in effect, whichever connector saw it. */
  findCriticalityLiftAssignments: ({ db, views }) => db
    .select({
      deviceId: views.supportingAssetRelations.toAssetId,
      identityId: views.supportingAssetRelations.fromAssetId,
      identityCriticality: views.supportingAssets.criticality,
    })
    .from(views.supportingAssetRelations)
    .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.supportingAssetRelations.fromAssetId))
    .where(eq(views.supportingAssetRelations.kind, 'primary_user_of')),
  findAllCriticalityLifts: ({ db, views }) => db
    .select({
      supportingAssetId: views.supportingAssetCriticalityLifts.supportingAssetId,
      criticality: views.supportingAssetCriticalityLifts.criticality,
      fromAssetId: views.supportingAssetCriticalityLifts.fromAssetId,
    })
    .from(views.supportingAssetCriticalityLifts),
  /**
   * Holds these assets for the rest of the transaction, taken before a reprojection reads what it
   * derives them from: two reprojections of one asset then run one after the other, the second
   * reading what the first committed, instead of the later commit writing back what it read before.
   *
   * `no key update`, the lock the reprojection's own update takes anyway: it leaves the KEY SHARE a
   * source row's insert takes on its asset alone, so a sync still writes its observations meanwhile.
   * Taken in id order, so that two reprojections never wait on each other's half.
   */
  lockSupportingAssetsForReprojection: ({ db, views }, assetIds: Array<string>) =>
    db.select({ id: views.supportingAssets.id })
      .from(views.supportingAssets)
      .where(inArray(views.supportingAssets.id, assetIds))
      .orderBy(views.supportingAssets.id)
      .for('no key update'),
  /**
   * Holds assets that may be deleted while the transaction decides. `update`, unlike the reprojection
   * lock, blocks the KEY SHARE a child row's insert takes: what a person adds meanwhile then fails on
   * its foreign key instead of being cascaded away unseen.
   */
  lockSupportingAssetsForDeletion: ({ db, views }, assetIds: Array<string>) =>
    db.select({ id: views.supportingAssets.id })
      .from(views.supportingAssets)
      .where(inArray(views.supportingAssets.id, assetIds))
      .orderBy(views.supportingAssets.id)
      .for('update'),
  findCriticalityLiftsByAssetIds: ({ db, views }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        supportingAssetId: views.supportingAssetCriticalityLifts.supportingAssetId,
        criticality: views.supportingAssetCriticalityLifts.criticality,
      })
      .from(views.supportingAssetCriticalityLifts)
      .where(inArray(views.supportingAssetCriticalityLifts.supportingAssetId, assetIds));
  },
  /**
   * An asset's lift with the identity it comes from, for the detail; null when it carries none. An
   * identity the caller cannot read gives no id, as a deleted one does.
   */
  findCriticalityLiftByAssetId: ({ db, views }, assetId: string) => db
    .select({
      criticality: views.supportingAssetCriticalityLifts.criticality,
      fromAssetId: views.supportingAssets.id,
      fromAssetName: views.supportingAssets.name,
      fromAssetDerivedName: views.supportingAssets.derivedName,
      fromAssetCriticality: views.supportingAssets.criticality,
    })
    .from(views.supportingAssetCriticalityLifts)
    .leftJoin(views.supportingAssets, eq(views.supportingAssets.id, views.supportingAssetCriticalityLifts.fromAssetId))
    .where(eq(views.supportingAssetCriticalityLifts.supportingAssetId, assetId))
    .then((rows) => rows[0] ?? null),
  upsertCriticalityLifts: async ({ db }, rows: Array<typeof supportingAssetCriticalityLifts.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(supportingAssetCriticalityLifts).values(rows).onConflictDoOverwrite({
      target: [supportingAssetCriticalityLifts.tenantId, supportingAssetCriticalityLifts.supportingAssetId],
      columns: ['criticality', 'fromAssetId'],
    });
  },
  deleteCriticalityLiftsByAssetIds: async ({ db }, assetIds: Array<string>) => {
    if (assetIds.length === 0) {
      return;
    }
    await db.delete(supportingAssetCriticalityLifts).where(inArray(supportingAssetCriticalityLifts.supportingAssetId, assetIds));
  },
  /**
   * Writes the derivation's output back onto the canonical rows, one statement per chunk. A row
   * whose resolved values all equal the stored ones is not rewritten, and one where only
   * `last_seen_at` moved is rewritten without moving `updated_at`, so a re-sync that changed nothing
   * leaves the asset's `updated_at` and change notification alone.
   */
  reprojectSupportingAssets: async (
    { db },
    rows: Array<{
      id: string,
      name: string | null,
      exposure: (typeof supportingAssets.$inferInsert)['exposure'],
      categoryId: (typeof supportingAssets.$inferInsert)['categoryId'],
      subcategoryId: (typeof supportingAssets.$inferInsert)['subcategoryId'],
      criticality: (typeof supportingAssets.$inferInsert)['criticality'],
      description: string | null,
      externalReference: string | null,
      url: string | null,
      linkedPerson: string | null,
      firstSeenAt: Date | null,
      lastSeenAt: Date | null,
    }>,
  ) => {
    for (let i = 0; i < rows.length; i += REPROJECT_CHUNK_SIZE) {
      const chunk = rows.slice(i, i + REPROJECT_CHUNK_SIZE);
      const caseExpression = <T>(fallbackColumn: PgColumn, getValue: (row: typeof chunk[number]) => Date | string | null | undefined) => {
        const value = sql`
          case ${supportingAssets.id}
          ${sql.join(chunk.map((row) => sql`when ${row.id} then ${getValue(row) ?? null}`), sql` `)}
          else ${fallbackColumn}
          end
        `;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions carry no column type
        return value as unknown as T;
      };
      const resolved = {
        name: caseExpression<string | null>(supportingAssets.name, (row) => row.name),
        exposure: caseExpression<(typeof supportingAssets.$inferInsert)['exposure']>(supportingAssets.exposure, (row) => row.exposure),
        categoryId: caseExpression<(typeof supportingAssets.$inferInsert)['categoryId']>(supportingAssets.categoryId, (row) => row.categoryId),
        subcategoryId: caseExpression<(typeof supportingAssets.$inferInsert)['subcategoryId']>(supportingAssets.subcategoryId, (row) => row.subcategoryId),
        criticality: caseExpression<(typeof supportingAssets.$inferInsert)['criticality']>(supportingAssets.criticality, (row) => row.criticality),
        description: caseExpression<string | null>(supportingAssets.description, (row) => row.description),
        externalReference: caseExpression<string | null>(supportingAssets.externalReference, (row) => row.externalReference),
        url: caseExpression<string | null>(supportingAssets.url, (row) => row.url),
        linkedPerson: caseExpression<string | null>(supportingAssets.linkedPerson, (row) => row.linkedPerson),
        firstSeenAt: caseExpression<Date | null>(supportingAssets.firstSeenAt, (row) => row.firstSeenAt),
        lastSeenAt: caseExpression<Date | null>(supportingAssets.lastSeenAt, (row) => row.lastSeenAt),
        // The union of the markings its sources state (CTEM marking parity, G4): a source that
        // restricts the asset restricts the fused asset, as a multi-marked row is read under AND.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: a subquery carries no column type
        markingRefs: sql`array(select distinct source_marking from supporting_asset_sources as marking_source, unnest(marking_source.reported_marking_refs) as source_marking where marking_source.supporting_asset_id = ${supportingAssets.id} order by source_marking)` as unknown as Array<string>,
      };
      await db.update(supportingAssets).set({
        ...resolved,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        updatedAt: updatedAtOnDataChange(supportingAssets, resolved) as unknown as Date,
      }).where(and(
        inArray(supportingAssets.id, chunk.map((row) => row.id)),
        valuesChange(supportingAssets, resolved),
      ));
    }
  },
  /**
   * Writes only the names that changed, and leaves `updated_at` alone: the name is deduced from
   * properties the asset already carries, not an edit of the asset.
   */
  updateDerivedNames: async ({ db }, rows: Array<{ id: string, derivedName: string | null }>) => {
    for (let i = 0; i < rows.length; i += REPROJECT_CHUNK_SIZE) {
      const chunk = rows.slice(i, i + REPROJECT_CHUNK_SIZE);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions carry no column type
      const derivedName = sql`
        case ${supportingAssets.id}
        ${sql.join(chunk.map((row) => sql`when ${row.id} then ${row.derivedName}`), sql` `)}
        else ${supportingAssets.derivedName}
        end
      ` as unknown as string | null;
      await db.update(supportingAssets)
        .set({ derivedName })
        .where(and(
          inArray(supportingAssets.id, chunk.map((row) => row.id)),
          sql`${supportingAssets.derivedName} is distinct from ${derivedName}`,
        ));
    }
  },
  /** The finding the asset holds under a definition, whoever reported it; null when it holds none it can read. */
  findFindingIdOfDefinition: async ({ db, views }, supportingAssetId: string, definition: { kind: FindingDefinitionKind, identifier: string }): Promise<string | null> => {
    const [row] = await db
      .select({ id: views.assetEvidence.id })
      .from(views.assetEvidence)
      .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.assetEvidence.definitionId))
      .where(and(
        eq(views.assetEvidence.supportingAssetId, supportingAssetId),
        eq(views.findingDefinitions.kind, definition.kind),
        eq(views.findingDefinitions.identifier, definition.identifier),
      ));
    return row?.id ?? null;
  },
  /**
   * Holds the finding for the rest of the transaction, so that a connector sync reaching the same
   * row serializes against the caller instead of slipping an observation in between its source
   * check and its delete.
   *
   * `for('update')` and not `for('key share')`: inserting a source row takes a KEY SHARE on its
   * parent, and KEY SHARE does not conflict with itself.
   */
  lockAssetEvidence: ({ db, views }, id: string) =>
    db.select({ id: views.assetEvidence.id })
      .from(views.assetEvidence)
      .where(eq(views.assetEvidence.id, id))
      .for('update'),
  /**
   * Whether the transaction already locked or wrote a finding: either leaves it a table lock on
   * `asset_evidence` above a read's until it ends. So does an insert into a table referencing it,
   * through the foreign key check.
   */
  holdsFindingLocks: async ({ rawDb }): Promise<boolean> => {
    // eslint-disable-next-line no-restricted-syntax -- reads this backend's own locks, not table data: there are no rows for a policy to scope, and this runs on the caller's own transaction
    const result = await rawDb().execute(sql`
      select exists (
        select 1 from pg_locks
        where pid = pg_backend_pid()
          and locktype = 'relation'
          and relation = ${getTableName(assetEvidence)}::regclass
          and mode <> 'AccessShareLock'
      ) as held
    `);
    return result.rows[0]?.['held'] === true;
  },
  /**
   * Holds every finding of these assets for the rest of the transaction and returns their ids, taken
   * before their sources are read: a sync writing one of them meanwhile then either commits before
   * the reads or waits for the caller's commit. `no key update` is the lock the sync's upsert takes,
   * in the same order (`findingLockOrder`), so the two queue instead of deadlocking.
   */
  lockFindingsOnAssets: ({ db, views }, assetIds: Array<string>) =>
    db.select({ id: views.assetEvidence.id })
      .from(views.assetEvidence)
      .where(inUuids(views.assetEvidence.supportingAssetId, assetIds))
      .orderBy(...findingLockOrder(views.assetEvidence))
      .for('no key update'),
  /** The techniques an asset has at least one applicable result on, each once. */
  findApplicableTechniquesForAsset: ({ db, views }, assetId: string) =>
    db
      .selectDistinct({
        id: views.mitreTechniques.id,
        externalId: views.mitreTechniques.externalId,
        name: views.mitreTechniques.name,
      })
      .from(views.assetEvidence)
      .innerJoin(views.mitreTechniques, eq(views.mitreTechniques.id, views.assetEvidence.mitreTechniqueId))
      .where(and(
        eq(views.assetEvidence.supportingAssetId, assetId),
        eq(views.assetEvidence.currentState, DEFAULT_EVIDENCE_STATE),
      )),
  insertEvidenceHistory: ({ db }, values: typeof assetEvidenceHistory.$inferInsert) =>
    db.insert(assetEvidenceHistory).values([values]),
  findEvidenceById: ({ db, views }, id: string) => {
    const { asset, join } = findingAsset(views);
    return db
      .select({
        id: views.assetEvidence.id,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        cveId: views.cve.cveId,
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        mitreTechniqueExternalId: views.mitreTechniques.externalId,
        mitreTechniqueName: views.mitreTechniques.name,
        expectationType: views.assetEvidence.expectationType,
        misconfigurationCheck: views.assetEvidence.misconfigurationCheck,
        misconfigurationKind: views.assetEvidence.misconfigurationKind,
        misconfigurationDetail: views.assetEvidence.misconfigurationDetail,
        checkName: views.assetEvidence.checkName,
        definitionId: views.assetEvidence.definitionId,
        definitionKind: findingDefinitionKind(views),
        securityPlatformType: views.assetEvidence.securityPlatformType,
        evaluatedAt: views.assetEvidence.evaluatedAt,
        sourceScenarioId: views.assetEvidence.sourceScenarioId,
        sourceScenarioName: views.assetEvidence.sourceScenarioName,
        userId: views.assetEvidence.userId,
        createdAt: views.assetEvidence.createdAt,
        updatedAt: views.assetEvidence.updatedAt,
        cveDescription: views.cve.cveDescription,
        userName: views.users.name,
        assetName: asset.name,
        assetDerivedName: asset.derivedName,
        assetCategoryId: asset.categoryId,
      })
      .from(views.assetEvidence)
      .leftJoin(views.cve, eq(views.assetEvidence.cveId, views.cve.id))
      .leftJoin(views.mitreTechniques, eq(views.assetEvidence.mitreTechniqueId, views.mitreTechniques.id))
      .leftJoin(views.users, eq(views.assetEvidence.userId, views.users.id))
      .innerJoin(...join)
      .where(eq(views.assetEvidence.id, id))
      .limit(1)
      .then((r) => r.at(0) ?? null);
  },
  findDefinitionDescriptions: (ctx, definitionId: string) => definitionDescriptions(ctx, definitionId),
  /** One row per reporting source, for the finding's Sources card and the list's icon stack. */
  findEvidenceSourcesByEvidenceIds: ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
        connectorId: views.assetEvidenceSources.connectorId,
        source: views.integrationSettings.source,
        /** The connector's source or the source that pushed it, the name the lists show it under. */
        sourceName: reportedSourceName(views),
        subSourceName: pushedSubSourceName(views),
        sourceFindingId: views.assetEvidenceSources.sourceFindingId,
        link: views.assetEvidenceSources.link,
        reportedSeverity: views.assetEvidenceSources.reportedSeverity,
        reportedCweIds: views.assetEvidenceSources.reportedCweIds,
        installedVersion: views.assetEvidenceSources.installedVersion,
        fixedVersion: views.assetEvidenceSources.fixedVersion,
        fixAvailable: views.assetEvidenceSources.fixAvailable,
        reason: views.assetEvidenceSources.reason,
        firstSeenAt: views.assetEvidenceSources.firstSeenAt,
        lastSeenAt: views.assetEvidenceSources.lastSeenAt,
        evaluatedAt: views.assetEvidenceSources.evaluatedAt,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.integrationSettings, eq(views.assetEvidenceSources.connectorId, views.integrationSettings.id))
      .where(and(inArray(views.assetEvidenceSources.assetEvidenceId, evidenceIds), reportedObservation(views)))
      // Oldest source first: readers that show a single source must not see it change between
      // two identical requests.
      .orderBy(asc(views.assetEvidenceSources.firstSeenAt), asc(views.assetEvidenceSources.id));
  },
  /**
   * Every observation of the finding, the one its author holds included, with the source it
   * names itself. The header's count reads `findEvidenceObservationSources`, which must keep this
   * join and filter so the two never disagree.
   */
  findEvidenceObservations: ({ db, views }, evidenceId: string) => {
    const observation = views.assetEvidenceSources;
    const assetSource = views.supportingAssetSources;
    // bounded-by: one finding's observations
    return db
      .select({
        id: observation.id,
        origin: observation.origin,
        source: observation.source,
        connectorId: observation.connectorId,
        status: observation.status,
        result: observation.result,
        scope: observation.scope,
        subSource: observation.subSource,
        createdByName: views.users.name,
        // The asset as the source names it: a `tls-pqc` scope names the OpenAEV asset before its
        // port, an OpenAEV weakness's the asset alone, and a connector walking the asset whole none.
        scopeAssetName: sql<string | null>`(
          select ${assetSource.reportedName} from ${assetSource}
          where ${assetSource.connectorId} = ${observation.connectorId}
            and ${assetSource.supportingAssetId} = ${views.assetEvidence.supportingAssetId}
            and (${observation.scope} = '' or ${assetSource.sourceAssetId} = case
              when ${observation.scope} like 'tls-pqc:%' then split_part(${observation.scope}, ':', 2)
              else ${observation.scope}
            end)
          order by ${assetSource.sourceAssetId}
          limit 1
        )`,
        observedAt: observation.observedAt,
        evaluatedAt: observation.evaluatedAt,
        firstSeenAt: observation.firstSeenAt,
        lastReportedAt: observation.lastReportedAt,
        sourceFindingId: observation.sourceFindingId,
        link: observation.link,
        campaignId: observation.campaignId,
        campaignName: observation.campaignName,
        tags: observation.tags,
        reason: observation.reason,
        reportedDescription: observation.reportedDescription,
        reportedSeverity: observation.reportedSeverity,
        severityLevel: observation.severityLevel,
        cvssScore: observation.cvssScore,
        remediation: observation.remediation,
        reportedCweIds: observation.reportedCweIds,
        installedVersion: observation.installedVersion,
        fixedVersion: observation.fixedVersion,
        fixAvailable: observation.fixAvailable,
      })
      .from(observation)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, observation.assetEvidenceId))
      .leftJoin(views.users, eq(views.users.id, observation.createdBy))
      .where(eq(observation.assetEvidenceId, evidenceId))
      .orderBy(asc(observation.id));
  },
  findEvidenceObservationTechniques: ({ db, views }, evidenceId: string) => {
    const techniques = views.assetEvidenceSourceTechniques;
    return db
      .select({
        assetEvidenceSourceId: techniques.assetEvidenceSourceId,
        techniqueExternalId: techniques.techniqueExternalId,
        role: techniques.role,
      })
      .from(techniques)
      .innerJoin(views.assetEvidenceSources, eq(views.assetEvidenceSources.id, techniques.assetEvidenceSourceId))
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(eq(views.assetEvidenceSources.assetEvidenceId, evidenceId))
      .orderBy(asc(techniques.assetEvidenceSourceId), asc(techniques.techniqueExternalId), asc(techniques.role));
  },
  /** The tags a finding carries: those of its open observations, each once, in order. */
  findOpenObservationTags: async ({ db, views }, evidenceId: string): Promise<Array<string>> => {
    const observation = views.assetEvidenceSources;
    const rows = await db
      .selectDistinct({ tag: sql<string>`unnest(${observation.tags})` })
      .from(observation)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, observation.assetEvidenceId))
      .where(and(eq(observation.assetEvidenceId, evidenceId), eq(observation.status, 'open')))
      .orderBy(sql`1`);
    return rows.map(({ tag }) => tag);
  },
  /** The metadata of observations whose ids a read of their findings gave, each observation's in the order its message sent it. */
  findObservationMetadata: ({ db, views }, observationIds: ReadonlyArray<string>) => {
    if (observationIds.length === 0) {
      return Promise.resolve([]);
    }
    const table = views.assetEvidenceSourceMetadata;
    return db
      .select({ assetEvidenceSourceId: table.assetEvidenceSourceId, label: table.label, value: table.value, type: table.type })
      .from(table)
      .where(inArray(table.assetEvidenceSourceId, [...observationIds]))
      .orderBy(table.assetEvidenceSourceId, table.position);
  },
  findObservationStandards: ({ db, views }, observationIds: ReadonlyArray<string>) => {
    if (observationIds.length === 0) {
      return Promise.resolve([]);
    }
    const table = views.assetEvidenceSourceStandards;
    return db
      .select({ assetEvidenceSourceId: table.assetEvidenceSourceId, name: table.name, standardId: table.standardId, version: table.version })
      .from(table)
      .where(inArray(table.assetEvidenceSourceId, [...observationIds]))
      .orderBy(table.assetEvidenceSourceId, table.name, table.standardId);
  },
  /** The software of observations whose ids a read of their findings gave. */
  findObservationSoftware: ({ db, views }, observationIds: ReadonlyArray<string>) => {
    if (observationIds.length === 0) {
      return Promise.resolve([]);
    }
    const table = views.assetEvidenceSourceSoftware;
    return db
      .select({ assetEvidenceSourceId: table.assetEvidenceSourceId, vendor: table.vendor, name: table.name, version: table.version })
      .from(table)
      .where(inArray(table.assetEvidenceSourceId, [...observationIds]))
      .orderBy(table.assetEvidenceSourceId, table.name, table.vendor, table.version);
  },
  /** The controls and layers a test's observation credits on a pass, of observations whose ids a read of their findings gave. */
  findObservationMeasures: ({ db, views }, observationIds: ReadonlyArray<string>) => {
    if (observationIds.length === 0) {
      return Promise.resolve([]);
    }
    const effects = views.assetEvidenceSourceEffects;
    const control = views.controlCapabilities;
    return db
      .select({ assetEvidenceSourceId: effects.assetEvidenceSourceId, controlId: control.id, controlExternalId: control.externalId, controlName: control.name, reach: effects.reach })
      .from(effects)
      .innerJoin(control, eq(control.id, effects.capabilityId))
      .where(and(inArray(effects.assetEvidenceSourceId, [...observationIds]), eq(effects.measures, true)))
      .orderBy(effects.assetEvidenceSourceId, control.externalId);
  },
  /** The cell an attack is recognized by, the names of its control and technique with it; undefined on any other kind. */
  findAttackCell: async ({ db, views }, definitionId: string) => {
    const definition = views.findingDefinitions;
    const [cell] = await db
      .select({
        controlId: definition.attackCapabilityId,
        controlExternalId: views.controlCapabilities.externalId,
        controlName: views.controlCapabilities.name,
        function: definition.attackFunction,
        techniqueExternalId: definition.attackTechnique,
        techniqueName: views.mitreTechniques.name,
        procedureName: definition.attackProcedureName,
      })
      .from(definition)
      .leftJoin(views.controlCapabilities, eq(views.controlCapabilities.id, definition.attackCapabilityId))
      .leftJoin(views.mitreTechniques, eq(views.mitreTechniques.externalId, definition.attackTechnique))
      .where(and(eq(definition.id, definitionId), eq(definition.kind, 'attack_simulation')))
      .limit(1);
    return cell;
  },
  /** The names of the controls and layers an observation's history names by id. */
  findControlLabels: ({ db, views }, controlIds: ReadonlyArray<string>) => {
    if (controlIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({ id: views.controlCapabilities.id, externalId: views.controlCapabilities.externalId, name: views.controlCapabilities.name })
      .from(views.controlCapabilities)
      .where(inArray(views.controlCapabilities.id, [...controlIds]));
  },
  /** One source per observation, as `findEvidenceObservations` lists them. */
  findEvidenceObservationSources: ({ db, views }, evidenceId: string) =>
    db
      .select({ source: views.assetEvidenceSources.source })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(eq(views.assetEvidenceSources.assetEvidenceId, evidenceId))
      .orderBy(asc(views.assetEvidenceSources.id)),
  findEvidenceSoftwareByEvidenceIds:({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .selectDistinct({
        assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
        vendor: views.assetEvidenceSourceSoftware.vendor,
        name: views.assetEvidenceSourceSoftware.name,
        version: views.assetEvidenceSourceSoftware.version,
      })
      .from(views.assetEvidenceSourceSoftware)
      .innerJoin(views.assetEvidenceSources, eq(views.assetEvidenceSources.id, views.assetEvidenceSourceSoftware.assetEvidenceSourceId))
      .where(inArray(views.assetEvidenceSources.assetEvidenceId, evidenceIds))
      .orderBy(
        asc(views.assetEvidenceSources.assetEvidenceId),
        asc(views.assetEvidenceSourceSoftware.name),
        asc(views.assetEvidenceSourceSoftware.vendor),
        asc(views.assetEvidenceSourceSoftware.version),
      );
  },
  /** A finding's latest test results, newest first: on a check one per run, elsewhere one per change of verdict. */
  findEvidenceRuns: ({ db, views }, params: { evidenceId: string, limit: number }) => db
    .select({
      id: views.assetEvidenceVerdicts.id,
      isExposed: views.assetEvidenceVerdicts.isExposed,
      observedAt: views.assetEvidenceVerdicts.observedAt,
      recordedAt: views.assetEvidenceVerdicts.recordedAt,
      source: views.integrationSettings.source,
    })
    .from(views.assetEvidenceVerdicts)
    .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.assetEvidenceVerdicts.connectorId))
    .where(eq(views.assetEvidenceVerdicts.assetEvidenceId, params.evidenceId))
    .orderBy(desc(views.assetEvidenceVerdicts.observedAt), desc(views.assetEvidenceVerdicts.recordedAt), desc(views.assetEvidenceVerdicts.id))
    .limit(params.limit),
  /**
   * A page of an observation's journal, in the order it was written, its senders by name: undefined
   * when the reader may not see the observation's finding. A sender since deleted reads with no name.
   */
  findObservationJournalPage: async ({ db, views }, params: { observationId: string, limit: number, offset: number, newestFirst?: boolean }) => {
    const observation = views.assetEvidenceSources;
    const [readable] = await db
      .select({ id: observation.id })
      .from(observation)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, observation.assetEvidenceId))
      .where(eq(observation.id, params.observationId));
    if (readable === undefined) {
      return undefined;
    }
    const lines = views.assetEvidenceSourceEvents;
    const [rows, [{ total }]] = await Promise.all([
      db
        .select({
          id: lines.id,
          field: lines.field,
          oldValue: lines.oldValue,
          newValue: lines.newValue,
          observedAt: lines.observedAt,
          recordedAt: lines.createdAt,
          handedOverFrom: lines.handedOverFrom,
          userId: lines.userId,
          userName: sql<string | null>`coalesce(${views.users.name}, ${views.users.email})`,
          serviceAccountId: lines.serviceAccountId,
          serviceAccountName: views.serviceAccounts.name,
        })
        .from(lines)
        .leftJoin(views.users, eq(views.users.id, lines.userId))
        .leftJoin(views.serviceAccounts, eq(views.serviceAccounts.id, lines.serviceAccountId))
        .where(eq(lines.assetEvidenceSourceId, readable.id))
        .orderBy(...(params.newestFirst === true ? [desc(lines.createdAt), desc(lines.id)] : [asc(lines.createdAt), asc(lines.id)]))
        .limit(params.limit)
        .offset(params.offset),
      db.select({ total: count() }).from(lines).where(eq(lines.assetEvidenceSourceId, readable.id)),
    ]);
    return { rows, total };
  },
  /**
   * A source not yet on file is skipped: the caller writes the sources first. Each software added or
   * removed is a line of the journal dated `journalAt`, none for a report whose `journalAt` is null.
   */
  writeEvidenceSourceSoftware: async (
    { db, views },
    tenantId: string,
    reports: ReadonlyArray<{ assetEvidenceId: string, connectorId: string | null, sourceFindingId: string, campaignId: string | null, software: ReadonlyArray<ReportedSoftware>, journalAt: Date | null }>,
    actor: ObservationActor,
  ) => {
    if (reports.length === 0) {
      return;
    }
    const reported = await reportedObservations({ db, views }, reports);
    const wanted = reported.flatMap(({ assetEvidenceSourceId, software }) => software.map((entry) => ({
      tenantId,
      assetEvidenceSourceId,
      vendor: entry.vendor,
      name: entry.name,
      version: entry.version,
    })));
    const held = await db
      .select({
        id: views.assetEvidenceSourceSoftware.id,
        assetEvidenceSourceId: views.assetEvidenceSourceSoftware.assetEvidenceSourceId,
        vendor: views.assetEvidenceSourceSoftware.vendor,
        name: views.assetEvidenceSourceSoftware.name,
        version: views.assetEvidenceSourceSoftware.version,
      })
      .from(views.assetEvidenceSourceSoftware)
      .where(inUuids(views.assetEvidenceSourceSoftware.assetEvidenceSourceId, reported.map((report) => report.assetEvidenceSourceId)));
    const softwareKey = (row: { assetEvidenceSourceId: string, vendor: string | null, name: string, version: string }) =>
      JSON.stringify([row.assetEvidenceSourceId, row.vendor, row.name, row.version]);
    const { stale, missing } = diffRows(held, wanted, softwareKey, softwareKey);

    const heldOf = Map.groupBy(held, (row) => row.assetEvidenceSourceId);
    await writeObservationJournal({ db }, actor, reported.flatMap(({ assetEvidenceSourceId, software, journalAt }) => (journalAt === null ? [] : journalSetChanges(
      OBSERVATION_JOURNAL_SET_FIELDS.software,
      (heldOf.get(assetEvidenceSourceId) ?? []).map(softwareJournalValue),
      software.map(softwareJournalValue),
    ).map((line) => ({ ...line, tenantId, assetEvidenceSourceId, observedAt: journalAt })))));
    if (stale.length > 0) {
      await db.delete(assetEvidenceSourceSoftware).where(inUuids(assetEvidenceSourceSoftware.id, stale.map((row) => row.id)));
    }
    for (let i = 0; i < missing.length; i += SOFTWARE_INSERT_CHUNK) {
      await db.insert(assetEvidenceSourceSoftware).values(missing.slice(i, i + SOFTWARE_INSERT_CHUNK).map((row) => ({ ...row, id: uuidv7() })));
    }
  },
  /**
   * Replaces each observation's metadata with its last message's, as a diff, journaled as
   * `writeEvidenceSourceSoftware` journals software. A move of an entry alone is written, never journaled.
   */
  writeEvidenceSourceMetadata: async (
    { db, views },
    tenantId: string,
    reports: ReadonlyArray<ObservationReport & { metadata: ReadonlyArray<StoredMetadataEntry> }>,
    actor: ObservationActor,
  ) => {
    if (reports.length === 0) {
      return;
    }
    const reported = await reportedObservations({ db, views }, reports);
    const wanted = reported.flatMap(({ assetEvidenceSourceId, metadata }) => metadata.map((entry, position) => ({ tenantId, assetEvidenceSourceId, position, ...entry })));
    const table = views.assetEvidenceSourceMetadata;
    const held = await db
      .select({
        id: table.id,
        assetEvidenceSourceId: table.assetEvidenceSourceId,
        position: table.position,
        label: table.label,
        value: table.value,
        type: table.type,
      })
      .from(table)
      .where(inUuids(table.assetEvidenceSourceId, reported.map((report) => report.assetEvidenceSourceId)))
      .orderBy(table.assetEvidenceSourceId, table.position);
    const entryKey = (row: { assetEvidenceSourceId: string, position: number } & StoredMetadataEntry) =>
      JSON.stringify([row.assetEvidenceSourceId, row.position, row.label, row.value, row.type]);
    const { stale, missing } = diffRows(held, wanted, entryKey, entryKey);

    const heldOf = Map.groupBy(held, (row) => row.assetEvidenceSourceId);
    await writeObservationJournal({ db }, actor, reported.flatMap(({ assetEvidenceSourceId, metadata, journalAt }) => (journalAt === null ? [] : journalSetChanges(
      OBSERVATION_JOURNAL_SET_FIELDS.metadata,
      (heldOf.get(assetEvidenceSourceId) ?? []).map(metadataJournalValue),
      metadata.map(metadataJournalValue),
    ).map((line) => ({ ...line, tenantId, assetEvidenceSourceId, observedAt: journalAt })))));
    if (stale.length > 0) {
      await db.delete(assetEvidenceSourceMetadata).where(inUuids(assetEvidenceSourceMetadata.id, stale.map((row) => row.id)));
    }
    for (let i = 0; i < missing.length; i += METADATA_INSERT_CHUNK) {
      await db.insert(assetEvidenceSourceMetadata).values(missing.slice(i, i + METADATA_INSERT_CHUNK).map((row) => ({ ...row, id: uuidv7() })));
    }
  },
  /**
   * Replaces what each observation's last message says it touches, as a diff: a value it keeps is
   * not rewritten, and one whose reach changed is updated in place rather than falling and coming back.
   * Journaled as `writeEvidenceSourceSoftware` journals software.
   */
  writeEvidenceSourceEffects: async (
    { db, views },
    tenantId: string,
    reports: ReadonlyArray<{
      assetEvidenceId: string,
      connectorId: string | null,
      sourceFindingId: string,
      campaignId: string | null,
      effects: ReadonlyArray<ObservationEffectRow>,
      techniques?: ReadonlyArray<ObservationTechniqueRow>,
      journalAt: Date | null,
    }>,
    actor: ObservationActor,
  ) => {
    if (reports.length === 0) {
      return;
    }
    const sources = await db
      .select({
        id: views.assetEvidenceSources.id,
        assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
        connectorId: views.assetEvidenceSources.connectorId,
        sourceFindingId: views.assetEvidenceSources.sourceFindingId,
        campaignId: views.assetEvidenceSources.campaignId,
      })
      .from(views.assetEvidenceSources)
      .where(inUuids(views.assetEvidenceSources.assetEvidenceId, [...new Set(reports.map((report) => report.assetEvidenceId))]));
    const sourceKey = (row: { assetEvidenceId: string, connectorId: string | null, sourceFindingId: string | null, campaignId: string | null }) =>
      JSON.stringify([row.assetEvidenceId, row.connectorId, row.sourceFindingId, row.campaignId]);
    const sourceIdByKey = new Map(sources.map((source) => [sourceKey(source), source.id]));
    const reported = reports.flatMap((report) => {
      const assetEvidenceSourceId = sourceIdByKey.get(sourceKey(report));
      return assetEvidenceSourceId === undefined ? [] : [{ assetEvidenceSourceId, effects: report.effects, techniques: report.techniques, journalAt: report.journalAt }];
    });
    const wanted = reported.flatMap(({ assetEvidenceSourceId, effects: sent }) => sent.map((effect) => ({ tenantId, assetEvidenceSourceId, ...effect })));
    const effects = views.assetEvidenceSourceEffects;
    const held = await db
      .select({
        id: effects.id,
        assetEvidenceSourceId: effects.assetEvidenceSourceId,
        capabilityId: effects.capabilityId,
        techniqueExternalId: effects.techniqueExternalId,
        function: effects.function,
        measures: effects.measures,
        reach: effects.reach,
      })
      .from(effects)
      .where(inUuids(effects.assetEvidenceSourceId, [...new Set(reported.map((report) => report.assetEvidenceSourceId))]));
    const valueKey = (row: { assetEvidenceSourceId: string, capabilityId: string, techniqueExternalId: string | null, function: string | null }) =>
      JSON.stringify([row.assetEvidenceSourceId, row.capabilityId, row.techniqueExternalId, row.function]);
    const { stale, missing } = diffRows(held, wanted, valueKey, valueKey);
    const wantedByKey = new Map(wanted.map((row) => [valueKey(row), row]));
    const moved = held.flatMap((row) => {
      const target = wantedByKey.get(valueKey(row));
      return target !== undefined && (target.measures !== row.measures || target.reach !== row.reach) ? [{ id: row.id, measures: target.measures, reach: target.reach }] : [];
    });
    const heldOf = Map.groupBy(held, (row) => row.assetEvidenceSourceId);
    await writeObservationJournal({ db }, actor, reported.flatMap(({ assetEvidenceSourceId, effects: sent, journalAt }) => (journalAt === null ? [] : journalSetChanges(
      OBSERVATION_JOURNAL_SET_FIELDS.effects,
      (heldOf.get(assetEvidenceSourceId) ?? []).map(effectJournalValue),
      sent.map(effectJournalValue),
    ).map((line) => ({ ...line, tenantId, assetEvidenceSourceId, observedAt: journalAt })))));
    if (stale.length > 0) {
      await db.delete(assetEvidenceSourceEffects).where(inUuids(assetEvidenceSourceEffects.id, stale.map((row) => row.id)));
    }
    for (const group of Map.groupBy(moved, (row) => `${row.measures}:${row.reach}`).values()) {
      const [first] = group;
      if (first !== undefined) {
        await db.update(assetEvidenceSourceEffects).set({ measures: first.measures, reach: first.reach })
          .where(inUuids(assetEvidenceSourceEffects.id, group.map((row) => row.id)));
      }
    }
    for (let i = 0; i < missing.length; i += EFFECT_INSERT_CHUNK) {
      await db.insert(assetEvidenceSourceEffects).values(missing.slice(i, i + EFFECT_INSERT_CHUNK).map((row) => ({ ...row, id: uuidv7() })));
    }
    await writeEvidenceSourceTechniques({ db, views }, tenantId, reported.flatMap(({ techniques, ...report }) => (techniques === undefined ? [] : [{ ...report, techniques }])), actor);
  },
  /**
   * Replaces each check's standards with its last message's, as a diff, journaled as
   * `writeEvidenceSourceSoftware` journals software.
   */
  writeEvidenceSourceStandards: async (
    { db, views },
    tenantId: string,
    reports: ReadonlyArray<ObservationReport & { standards: ReadonlyArray<ObservationStandardRow> }>,
    actor: ObservationActor,
  ) => {
    if (reports.length === 0) {
      return;
    }
    const reported = await reportedObservations({ db, views }, reports);
    const wanted = reported.flatMap(({ assetEvidenceSourceId, standards }) => standards.map((standard) => ({ tenantId, assetEvidenceSourceId, ...standard })));
    const table = views.assetEvidenceSourceStandards;
    const held = await db
      .select({
        id: table.id,
        assetEvidenceSourceId: table.assetEvidenceSourceId,
        name: table.name,
        standardId: table.standardId,
        version: table.version,
      })
      .from(table)
      .where(inUuids(table.assetEvidenceSourceId, reported.map((report) => report.assetEvidenceSourceId)));
    const standardKey = (row: { assetEvidenceSourceId: string } & ObservationStandardRow) =>
      JSON.stringify([row.assetEvidenceSourceId, row.name, row.standardId, row.version]);
    const { stale, missing } = diffRows(held, wanted, standardKey, standardKey);

    const heldOf = Map.groupBy(held, (row) => row.assetEvidenceSourceId);
    await writeObservationJournal({ db }, actor, reported.flatMap(({ assetEvidenceSourceId, standards, journalAt }) => (journalAt === null ? [] : journalSetChanges(
      OBSERVATION_JOURNAL_SET_FIELDS.standards,
      (heldOf.get(assetEvidenceSourceId) ?? []).map(standardJournalValue),
      standards.map(standardJournalValue),
    ).map((line) => ({ ...line, tenantId, assetEvidenceSourceId, observedAt: journalAt })))));
    if (stale.length > 0) {
      await db.delete(assetEvidenceSourceStandards).where(inUuids(assetEvidenceSourceStandards.id, stale.map((row) => row.id)));
    }
    for (let i = 0; i < missing.length; i += STANDARD_INSERT_CHUNK) {
      await db.insert(assetEvidenceSourceStandards).values(missing.slice(i, i + STANDARD_INSERT_CHUNK).map((row) => ({ ...row, id: uuidv7() })));
    }
  },
  /**
   * What the tenant's enabled mapping rules add to each message, by its index in `subjects`: a rule's
   * condition is read on the message and its sender's source alone, never on what is on file. The
   * shared lock, held to the end of the transaction, lets no rule write land between this read and the
   * mapping the message's writes recompute, and no purge of definitions between the filing of a
   * definition and of its finding (`tryHoldTenantFilings`), so it is taken with no subject too.
   */
  matchMappingRules: async (
    { db, views, rawDb },
    tenantId: string,
    subjects: ReadonlyArray<MappingSubject & { source: ObservationSource }>,
  ): Promise<Map<number, Array<ObservationRuleEffectRow>>> => {
    const matched = new Map<number, Array<ObservationRuleEffectRow>>();
    // eslint-disable-next-line no-restricted-syntax -- an advisory lock of the caller's own transaction, no table data
    await rawDb().execute(sql`select pg_advisory_xact_lock_shared(${MAPPING_RULES_LOCK_CLASS}, hashtext(${tenantId}))`);
    if (subjects.length === 0) {
      return matched;
    }
    const rules = views.measurementRules;
    const [anyEnabled] = await db.select({ id: rules.id }).from(rules).where(eq(rules.enabled, true)).limit(1);
    if (anyEnabled === undefined) {
      return matched;
    }
    const subject = sql`unnest(
      ${sql.param(subjects.map((_, index) => index))}::int[],
      ${sql.param(subjects.map((s) => s.kind))}::text[],
      ${sql.param(subjects.map((s) => s.code))}::text[],
      ${sql.param(subjects.map((s) => s.name))}::text[],
      ${sql.param(subjects.map((s) => s.testsFunction))}::text[],
      ${sql.param(subjects.map((s) => s.subSource))}::text[],
      ${sql.param(subjects.map((s) => s.source))}::text[]
    ) as rule_subject(subject_index, subject_kind, subject_code, subject_name, subject_tests_function, subject_sub_source, subject_source)`;
    const rows = await db
      .select({
        index: sql<number>`subject_index`,
        ruleId: rules.id,
        ruleName: rules.name,
        ruleMode: rules.mode,
        capabilityId: rules.capabilityId,
        measures: rules.measures,
        reach: rules.reach,
      })
      .from(rules)
      .innerJoin(subject, sql`${rules.enabled}
        AND (${rules.definitionKind} IS NULL OR ${rules.definitionKind} = subject_kind)
        AND public.mapping_rule_text_matches(subject_code, ${rules.codeMatch}, ${rules.codeValue})
        AND public.mapping_rule_text_matches(subject_name, ${rules.nameMatch}, ${rules.nameValue})
        AND (${rules.testsFunction} IS NULL OR ${rules.testsFunction} = subject_tests_function)
        AND (${rules.source} IS NULL OR ${rules.source} = subject_source)
        AND (${rules.subSource} IS NULL OR ${rules.subSource} = subject_sub_source)`);
    if (rows.length === 0) {
      return matched;
    }
    const techniques = Map.groupBy(
      await db
        .select({
          ruleId: views.measurementRuleTechniques.ruleId,
          techniqueExternalId: views.measurementRuleTechniques.techniqueExternalId,
          function: views.measurementRuleTechniques.function,
        })
        .from(views.measurementRuleTechniques)
        .where(inUuids(views.measurementRuleTechniques.ruleId, [...new Set(rows.map((row) => row.ruleId))])),
      (row) => row.ruleId,
    );
    for (const { index, ruleId, ruleName, ruleMode, capabilityId, measures, reach } of rows) {
      const rule = { ruleId, ruleName, ruleMode, capabilityId };
      const effects = matched.get(index) ?? [];
      effects.push(
        { ...rule, techniqueExternalId: null, function: null, measures, reach: measures ? reach : null },
        ...(techniques.get(ruleId) ?? []).map((technique) => ({
          ...rule, techniqueExternalId: technique.techniqueExternalId, function: technique.function, measures: false, reach: null,
        })),
      );
      matched.set(index, effects);
    }
    return matched;
  },
  /**
   * Opens a call of the write path over the observations it is about to write, held or not yet: the
   * mapping is derived once, by `deriveMappingCall`, which the transaction must reach before it commits.
   */
  beginMappingCall: async ({ db }, tenantId: string, observationIds: ReadonlyArray<string>): Promise<void> => {
    const sorted = observationIds.toSorted();
    for (let i = 0; i < sorted.length; i += MAPPING_CALL_CHUNK) {
      // The insert's statement trigger (`mapping_call_begin`) opens the call and snapshots what these observations carry.
      await db.insert(findingDefinitionMappingCalls).values(sorted.slice(i, i + MAPPING_CALL_CHUNK).map((id) => ({ id, tenantId })));
    }
  },
  observationsCarryEffects: async ({ db, views }, observationIds: ReadonlyArray<string>): Promise<boolean> => {
    if (observationIds.length === 0) {
      return false;
    }
    const [declared] = await db.select({ id: views.assetEvidenceSourceEffects.id }).from(views.assetEvidenceSourceEffects)
      .where(inUuids(views.assetEvidenceSourceEffects.assetEvidenceSourceId, observationIds)).limit(1);
    if (declared !== undefined) {
      return true;
    }
    const [added] = await db.select({ id: views.observationRuleEffects.id }).from(views.observationRuleEffects)
      .where(inUuids(views.observationRuleEffects.assetEvidenceSourceId, observationIds)).limit(1);
    return added !== undefined;
  },
  /** Derives the mapping of every definition the open call touched, and closes the call. */
  deriveMappingCall: async ({ db }, tenantId: string): Promise<void> => {
    // The delete's statement trigger (`mapping_call_derive`) is what derives.
    await db.delete(findingDefinitionMappingCalls).where(eq(findingDefinitionMappingCalls.tenantId, tenantId));
  },
  /**
   * Replaces what the rules added to each observation when its last message entered, as a diff: a
   * value it keeps is not rewritten, and one whose rule changed its name, mode or reach is updated in
   * place. A tenant holding none, sent none, pays one probe.
   */
  writeObservationRuleEffects: async (
    { db, views },
    tenantId: string,
    reports: ReadonlyArray<{ assetEvidenceId: string, connectorId: string | null, sourceFindingId: string, campaignId: string | null, effects: ReadonlyArray<ObservationRuleEffectRow> }>,
  ) => {
    if (reports.length === 0) {
      return;
    }
    const effects = views.observationRuleEffects;
    if (reports.every((report) => report.effects.length === 0)) {
      const [anyHeld] = await db.select({ id: effects.id }).from(effects).where(eq(effects.tenantId, tenantId)).limit(1);
      if (anyHeld === undefined) {
        return;
      }
    }
    const sources = await db
      .select({
        id: views.assetEvidenceSources.id,
        assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
        connectorId: views.assetEvidenceSources.connectorId,
        sourceFindingId: views.assetEvidenceSources.sourceFindingId,
        campaignId: views.assetEvidenceSources.campaignId,
      })
      .from(views.assetEvidenceSources)
      .where(inUuids(views.assetEvidenceSources.assetEvidenceId, [...new Set(reports.map((report) => report.assetEvidenceId))]));
    const sourceKey = (row: { assetEvidenceId: string, connectorId: string | null, sourceFindingId: string | null, campaignId: string | null }) =>
      JSON.stringify([row.assetEvidenceId, row.connectorId, row.sourceFindingId, row.campaignId]);
    const sourceIdByKey = new Map(sources.map((source) => [sourceKey(source), source.id]));
    const wanted = reports.flatMap((report) => {
      const assetEvidenceSourceId = sourceIdByKey.get(sourceKey(report));
      return assetEvidenceSourceId === undefined ? [] : report.effects.map((effect) => ({ tenantId, assetEvidenceSourceId, ...effect }));
    });
    const held = await db
      .select({
        id: effects.id,
        assetEvidenceSourceId: effects.assetEvidenceSourceId,
        ruleId: effects.ruleId,
        ruleName: effects.ruleName,
        ruleMode: effects.ruleMode,
        capabilityId: effects.capabilityId,
        techniqueExternalId: effects.techniqueExternalId,
        function: effects.function,
        measures: effects.measures,
        reach: effects.reach,
      })
      .from(effects)
      .where(inUuids(effects.assetEvidenceSourceId, [...new Set(reports.flatMap((report) => sourceIdByKey.get(sourceKey(report)) ?? []))]));
    const valueKey = (row: { assetEvidenceSourceId: string, ruleId: string, capabilityId: string, techniqueExternalId: string | null, function: string | null }) =>
      JSON.stringify([row.assetEvidenceSourceId, row.ruleId, row.capabilityId, row.techniqueExternalId, row.function]);
    const { stale, missing } = diffRows(held, wanted, valueKey, valueKey);
    const wantedByKey = new Map(wanted.map((row) => [valueKey(row), row]));
    const moved = held.flatMap((row) => {
      const target = wantedByKey.get(valueKey(row));
      return target !== undefined && (target.ruleName !== row.ruleName || target.ruleMode !== row.ruleMode || target.measures !== row.measures || target.reach !== row.reach)
        ? [{ id: row.id, ruleName: target.ruleName, ruleMode: target.ruleMode, measures: target.measures, reach: target.reach }]
        : [];
    });
    if (stale.length > 0) {
      await db.delete(observationRuleEffects).where(inUuids(observationRuleEffects.id, stale.map((row) => row.id)));
    }
    for (const group of Map.groupBy(moved, (row) => JSON.stringify([row.ruleName, row.ruleMode, row.measures, row.reach])).values()) {
      const [first] = group;
      if (first !== undefined) {
        await db.update(observationRuleEffects).set({ ruleName: first.ruleName, ruleMode: first.ruleMode, measures: first.measures, reach: first.reach })
          .where(inUuids(observationRuleEffects.id, group.map((row) => row.id)));
      }
    }
    for (let i = 0; i < missing.length; i += EFFECT_INSERT_CHUNK) {
      await db.insert(observationRuleEffects).values(missing.slice(i, i + EFFECT_INSERT_CHUNK).map((row) => ({ ...row, id: uuidv7() })));
    }
  },
  /** The catalogue's controls and layers by their external id, as a message names them. */
  findCapabilityIdsByExternalIds: async ({ db, views }, externalIds: ReadonlyArray<string>): Promise<Map<string, string>> => {
    if (externalIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ id: views.controlCapabilities.id, externalId: views.controlCapabilities.externalId })
      .from(views.controlCapabilities)
      .where(inArray(views.controlCapabilities.externalId, [...externalIds]));
    return new Map(rows.map((row) => [row.externalId, row.id]));
  },
  /** Every observation of the given findings, or of the findings of the given assets, as the derivation of their state reads it. */
  findEvidenceSourceVerdicts: ({ db, views }, scope: { assetIds: Array<string> } | { evidenceIds: Array<string> }) => {
    const ids = 'assetIds' in scope ? scope.assetIds : scope.evidenceIds;
    if (ids.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        id: views.assetEvidenceSources.id,
        assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
        origin: views.assetEvidenceSources.origin,
        status: views.assetEvidenceSources.status,
        result: views.assetEvidenceSources.result,
        isExposed: views.assetEvidenceSources.isExposed,
        observedAt: views.assetEvidenceSources.observedAt,
        reason: views.assetEvidenceSources.reason,
        campaignName: views.assetEvidenceSources.campaignName,
        createdBy: views.assetEvidenceSources.createdBy,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where('assetIds' in scope ? inArray(views.assetEvidence.supportingAssetId, ids) : inArray(views.assetEvidenceSources.assetEvidenceId, ids));
  },
  /** A reporter is a connector of this instance, or an outside source, which no connector carries. */
  findUnreportedObservations: ({ db, views }, reporter: { connectorId: string } | { outsideSource: string }, assetIds: ReadonlyArray<string>, asOf: Date) => {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        id: views.assetEvidenceSources.id,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        scope: views.assetEvidenceSources.scope,
        campaignId: views.assetEvidenceSources.campaignId,
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        misconfigurationCheck: views.assetEvidence.misconfigurationCheck,
        misconfigurationKind: views.assetEvidence.misconfigurationKind,
        checkName: views.assetEvidence.checkName,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(and(
        'connectorId' in reporter
          ? eq(views.assetEvidenceSources.connectorId, reporter.connectorId)
          : and(isNull(views.assetEvidenceSources.connectorId), eq(views.assetEvidenceSources.source, reporter.outsideSource)),
        inUuids(views.assetEvidence.supportingAssetId, [...assetIds]),
        inArray(views.assetEvidenceSources.status, ['open', 'fixed']),
        sql`${views.assetEvidenceSources.lastReportedAt} < ${asOf.toISOString()}::timestamptz`,
      ));
  },
  /** Closes these observations at `asOf` with `status`, those still open or fixed and not reported since. */
  closeUnreportedObservations: async ({ db, views }, ids: ReadonlyArray<string>, status: ObservationStatus, asOf: Date, actor: ObservationActor) => {
    if (ids.length === 0) {
      return 0;
    }
    const held = await lockHeldStatuses({ db, views }, ids);
    const at = sql`${asOf.toISOString()}::timestamptz`;
    const closed = await db.update(assetEvidenceSources)
      .set({
        status,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        observedAt: sql`GREATEST(${assetEvidenceSources.observedAt}, ${at})` as unknown as Date,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        updatedAt: sql`now()` as unknown as Date,
      })
      .where(and(
        inUuids(assetEvidenceSources.id, [...ids]),
        inArray(assetEvidenceSources.status, ['open', 'fixed']),
        sql`${assetEvidenceSources.lastReportedAt} < ${at}`,
      ))
      .returning();
    await writeObservationJournal({ db }, actor, closed.map((row) => ({ ...statusLine(heldStatusOf(held, row.id), status), tenantId: row.tenantId, assetEvidenceSourceId: row.id, observedAt: asOf })));
    return closed.length;
  },
  findConnectorRegistration: async ({ db, views }, connectorId: string) => {
    const [registration] = await db
      .select({
        source: views.findingSourceRegistrations.source,
        closesItself: views.findingSourceRegistrations.closesItself,
      })
      .from(views.findingSourceRegistrations)
      .where(eq(views.findingSourceRegistrations.connectorId, connectorId));
    return registration;
  },
  findConnectorSources: async ({ db, views }, connectorIds: ReadonlyArray<string>): Promise<Map<string, ObservationSource>> => {
    if (connectorIds.length === 0) {
      return new Map();
    }
    const rows = await db.select({ id: views.integrationSettings.id, source: views.integrationSettings.source })
      .from(views.integrationSettings)
      .where(inUuids(views.integrationSettings.id, [...connectorIds]));
    return new Map(rows.map((row) => [row.id, row.source]));
  },
  findCveCodes: async ({ db, views }, ids: ReadonlyArray<string>): Promise<Map<string, string>> => {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await db.select({ id: views.cve.id, cveId: views.cve.cveId }).from(views.cve).where(inUuids(views.cve.id, [...ids]));
    return new Map(rows.map((row) => [row.id, row.cveId]));
  },
  /** The tenant's CVE rows by published id, as a message names them. */
  findCveIdsByCodes: async ({ db, views }, codes: ReadonlyArray<string>): Promise<Map<string, string>> => {
    if (codes.length === 0) {
      return new Map();
    }
    const rows = await db.select({ id: views.cve.id, cveId: views.cve.cveId }).from(views.cve).where(inArray(views.cve.cveId, [...codes]));
    return new Map(rows.map((row) => [row.cveId, row.id]));
  },
  /** The ATT&CK techniques by their external id, as a message names them. */
  findTechniqueIdsByExternalIds: async ({ db, views }, externalIds: ReadonlyArray<string>): Promise<Map<string, string>> => {
    if (externalIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ id: views.mitreTechniques.id, externalId: views.mitreTechniques.externalId })
      .from(views.mitreTechniques)
      .where(inArray(views.mitreTechniques.externalId, [...externalIds]));
    return new Map(rows.map((row) => [row.externalId, row.id]));
  },
  findTechniqueNamesByExternalIds: async ({ db, views }, externalIds: ReadonlyArray<string>): Promise<Map<string, string>> => {
    if (externalIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ name: views.mitreTechniques.name, externalId: views.mitreTechniques.externalId })
      .from(views.mitreTechniques)
      .where(inArray(views.mitreTechniques.externalId, [...externalIds]));
    return new Map(rows.map((row) => [row.externalId, row.name]));
  },
  /**
   * What each source of these findings holds, which a new observation is compared against before it
   * replaces it: its verdict, and what its journal records a change of. Locked until the transaction
   * ends, after the findings the caller's upsert locked.
   */
  findEvidenceSourceStandings: ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return Promise.resolve([]);
    }
    const held = views.assetEvidenceSources;
    return db
      .select({
        id: held.id,
        assetEvidenceId: held.assetEvidenceId,
        connectorId: held.connectorId,
        sourceFindingId: held.sourceFindingId,
        campaignId: held.campaignId,
        // A test that could not tell holds no exposure, as the verdict it logged does not.
        isExposed: sql<boolean | null>`case when ${held.result} = 'warning' then null else ${held.isExposed} end`,
        evaluatedAt: held.evaluatedAt,
        origin: held.origin,
        observedAt: held.observedAt,
        createdBy: held.createdBy,
        ...journaledColumns(held),
      })
      .from(held)
      .where(inArray(held.assetEvidenceId, evidenceIds))
      .orderBy(...observationLockOrder(views))
      .for('no key update');
  },
  /**
   * Every distinct (asset, scope) this connector reported CVE evidence under since the given
   * instant, or a weakness of OpenAEV's vulnerability stream, which is scoped and retired as a CVE
   * of that stream is: what it already wrote, read back rather than accumulated in memory across pages.
   * `scopes` is bound as one array parameter, since it can hold a whole estate's asset ids.
   */
  findCveScopePairsSince: ({ db, views }, connectorId: string, since: Date, scopes?: ReadonlyArray<string>) =>
    db
      .selectDistinct({ supportingAssetId: views.assetEvidence.supportingAssetId, scope: views.assetEvidenceSources.scope })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(and(
        eq(views.assetEvidenceSources.connectorId, connectorId),
        or(isNotNull(views.assetEvidence.cveId), eq(views.assetEvidence.misconfigurationCheck, REPORTED_WEAKNESS.check)),
        gte(views.assetEvidenceSources.lastReportedAt, since),
        scopes === undefined ? undefined : sql`${views.assetEvidenceSources.scope} = any(${sql.param([...scopes])}::text[])`,
      )),
  /**
   * The latest observation of this connector's misconfiguration sources under each of the scopes and
   * the scopes they prefix (`<scope>:<port>`), a scope with none left out.
   */
  findMisconfigurationObservedAtByScope: ({ db, views }, connectorId: string, scopes: ReadonlyArray<string>) =>
    db
      .select({ scope: views.assetEvidenceSources.scope, observedAt: max(views.assetEvidenceSources.evaluatedAt) })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(and(
        eq(views.assetEvidenceSources.connectorId, connectorId),
        or(isNotNull(views.assetEvidence.misconfigurationKind), isNotNull(views.assetEvidence.checkName)),
        or(
          sql`${views.assetEvidenceSources.scope} = any(${sql.param([...scopes])}::text[])`,
          sql`${views.assetEvidenceSources.scope} like any(${sql.param(scopes.map((scope) => `${scope.replaceAll(/[\\%_]/g, (character) => `\\${character}`)}:%`))}::text[])`,
        ),
      ))
      .groupBy(views.assetEvidenceSources.scope),
  /**
   * The sources of this connector in each key's campaign whose finding is the key's (asset,
   * technique, function) and carries one of the key's tested controls.
   */
  findEvidenceSourceIdsMatchingKeys: async (
    { db, views },
    connectorId: string,
    keys: Array<{ supportingAssetId: string, campaignId: string, mitreTechniqueId: string, expectationType: string, securityPlatformTypes: Array<string> }>,
  ) => {
    const typedKeys = keys.filter((k) => k.securityPlatformTypes.length > 0);
    if (typedKeys.length === 0) {
      return [];
    }
    // A key with no platform type matches nothing: it stands for a document that wrote no evidence.
    const keyTuples = sql.join(
      typedKeys.flatMap((k) => k.securityPlatformTypes.map(
        (type) => sql`(${k.supportingAssetId}::uuid, ${k.campaignId}, ${k.mitreTechniqueId}::uuid, ${k.expectationType}, ${type})`,
      )),
      sql`, `,
    );
    const rows = await db
      .select({ id: views.assetEvidenceSources.id })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(and(
        eq(views.assetEvidenceSources.connectorId, connectorId),
        sql`(${views.assetEvidence.supportingAssetId}, ${views.assetEvidenceSources.campaignId}, ${views.assetEvidence.mitreTechniqueId}, ${views.assetEvidence.expectationType}, ${views.assetEvidence.securityPlatformType}) in (${keyTuples})`,
      ));
    return rows.map((row) => row.id);
  },
  /** Reopens at `at` those of these observations a statement retired: their source stands behind them again. */
  reopenRetiredObservations: async ({ db }, ids: ReadonlyArray<string>, at: Date, actor: ObservationActor) => {
    if (ids.length === 0) {
      return;
    }
    const reopened = await db.update(assetEvidenceSources)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
      .set({ status: 'open', updatedAt: sql`now()` as unknown as Date })
      .where(and(inUuids(assetEvidenceSources.id, [...ids]), eq(assetEvidenceSources.status, 'retired')))
      .returning();
    await writeObservationJournal({ db }, actor, reopened.map((row) => ({ ...statusLine('retired', 'open'), tenantId: row.tenantId, assetEvidenceSourceId: row.id, observedAt: at })));
  },
  /** Fills the link of these observations of the connector, those whose message carried none since. */
  fillObservationLinks: async ({ db }, connectorId: string, links: ReadonlyArray<{ id: string, link: string }>) => {
    if (links.length === 0) {
      return;
    }
    await db.update(assetEvidenceSources)
      .set({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions need explicit casts for text columns
        link: sql`case ${assetEvidenceSources.id} ${sql.join(links.map(({ id, link }) => sql`when ${id}::uuid then ${link}`), sql` `)} end` as unknown as string,
      })
      .where(and(
        inUuids(assetEvidenceSources.id, links.map(({ id }) => id)),
        eq(assetEvidenceSources.connectorId, connectorId),
        isNull(assetEvidenceSources.link),
      ));
  },
  /** Only the sync clock moves, and never backwards: a stale caller must not make a source look older than it is. */
  setEvidenceSourcesReportedAt: async ({ db }, ids: Array<string>, reportedAt: Date) => {
    if (ids.length === 0) {
      return 0;
    }
    const updated = await db.update(assetEvidenceSources)
      .set({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        lastReportedAt: sql`GREATEST(${assetEvidenceSources.lastReportedAt}, ${reportedAt.toISOString()}::timestamptz)` as unknown as Date,
      })
      .where(inArray(assetEvidenceSources.id, ids))
      .returning();
    return updated.length;
  },
  findDistinctEvidenceSourceCampaignPairs: async ({ db, views }, connectorId: string) => {
    const rows = await db
      .selectDistinct({ supportingAssetId: views.assetEvidence.supportingAssetId, campaignId: views.assetEvidenceSources.campaignId })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .where(and(
        eq(views.assetEvidenceSources.connectorId, connectorId),
        isNotNull(views.assetEvidence.mitreTechniqueId),
        isNotNull(views.assetEvidenceSources.campaignId),
      ));
    return rows.flatMap(({ supportingAssetId, campaignId }) => (campaignId === null ? [] : [{ supportingAssetId, campaignId }]));
  },
  findEvidenceHistoryByEvidenceId: ({ db, views }, evidenceId: string) =>
    db
      .select({
        id: views.assetEvidenceHistory.id,
        state: views.assetEvidenceHistory.state,
        stateChangedAt: views.assetEvidenceHistory.stateChangedAt,
        observedAt: views.assetEvidenceHistory.observedAt,
        enteredAt: historyRowEnteredAt({ views }),
        reason: views.assetEvidenceHistory.reason,
        dismissalType: views.assetEvidenceHistory.dismissalType,
        dismissalReasonCode: views.assetEvidenceHistory.dismissalReasonCode,
        changedByUserId: views.assetEvidenceHistory.changedByUserId,
        origin: views.assetEvidenceHistory.origin,
        changedByUserName: views.users.name,
      })
      .from(views.assetEvidenceHistory)
      .leftJoin(views.users, eq(views.assetEvidenceHistory.changedByUserId, views.users.id))
      .where(eq(views.assetEvidenceHistory.assetEvidenceId, evidenceId))
      .orderBy(asc(views.assetEvidenceHistory.stateChangedAt), asc(views.assetEvidenceHistory.id)),
  /**
   * The scope's applicable spans, days read in `timeZone`: how many findings went applicable on one
   * day and left that state on another, or never did. A span ending on or before `firstDay` is left
   * out and one opening earlier is clamped to it, so the pairs stay within the window drawn.
   *
   * Grouped in SQL rather than returned per history row: a widespread technique has hundreds of
   * thousands, and the heatmap needs a count per day.
   */
  findApplicableSpans: (
    { db, views },
    scope: EvidenceActivityScope,
    window: { timeZone: string, firstDay: string },
    mappedToOrganizationId: string | null = null,
  ): Promise<Array<ApplicableSpan>> => {
    const history = views.assetEvidenceHistory;
    const firstDay = sql`${window.firstDay}::date`;
    const spans = db
      .select({
        state: history.state,
        fromDay: sql<string>`greatest((${history.stateChangedAt} at time zone ${window.timeZone})::date, ${firstDay})`.as('from_day'),
        // The day the next state change lands, in the order the latest-state read uses.
        toDay: sql<string | null>`(lead(${history.stateChangedAt}) over (partition by ${history.assetEvidenceId} order by ${history.stateChangedAt}, ${history.id}) at time zone ${window.timeZone})::date`.as('to_day'),
      })
      .from(history)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, history.assetEvidenceId))
      .where(and(
        'supportingAssetId' in scope
          ? eq(views.assetEvidence.supportingAssetId, scope.supportingAssetId)
          : affectedAssetsOfFlaw({ db, views }, scope),
        buildEstateFilter({ db, views }, mappedToOrganizationId, views.assetEvidence.supportingAssetId),
      ))
      .as('spans');
    return db
      .select({
        // As text: the driver would read a `date` into a midnight in the server's own time zone.
        fromDay: sql<string>`to_char(${spans.fromDay}, 'YYYY-MM-DD')`,
        toDay: sql<string | null>`to_char(${spans.toDay}, 'YYYY-MM-DD')`,
        findings: count(),
      })
      .from(spans)
      // A finding that left the state the day it entered it never counted on any day.
      .where(and(eq(spans.state, 'applicable'), or(isNull(spans.toDay), sql`${spans.toDay} > ${spans.fromDay}`)))
      .groupBy(spans.fromDay, spans.toDay);
  },
  /**
   * One page of the findings of a CVE or a technique, each with the asset it is found on.
   *
   * Two passes, as `findListedFindingsPage` does: the first cuts the page on narrow ordered ids, and
   * the second reads the reason and the origin of the latest state for those rows alone. The state
   * itself is stored on the finding, so ordering on it walks an index instead of reading the history
   * of every finding of the flaw, which a widespread technique counts in hundreds of thousands.
   */
  findAffectedAssetsPage: async (
    { db, views },
    params: { flaw: AffectedAssetsFlaw, limit: number, offset: number, sortBy: AffectedAssetSortKey, sortDesc: boolean },
  ) => {
    const latest = latestEvidenceState({ db, views }, views.assetEvidence.id);
    const { asset, join } = findingAsset(views);
    const sortColumns: Record<AffectedAssetSortKey, PgColumn | SQL> = {
      assetName: asset.displayName,
      assetCategoryId: asset.categoryId,
      assetCriticality: rankOf(asset.criticality, ASSET_CRITICALITY_SEVERITY),
      currentState: views.assetEvidence.currentState,
      stateChangedAt: views.assetEvidence.currentStateChangedAt,
      expectationType: views.assetEvidence.expectationType,
      securityPlatformType: views.assetEvidence.securityPlatformType,
    };
    const sortColumn = sortColumns[params.sortBy];
    // Ties broken on the id: equal values can otherwise swap between requests. A stored state sorts
    // on its own index, which ends in the id: neither column is null, and the id follows the
    // direction, so a backward walk of the index serves the descending order.
    const sortsOnStoredState = params.sortBy === 'currentState' || params.sortBy === 'stateChangedAt';
    const primaryOrder = params.sortBy === 'assetName'
      ? orderByFolded(asset.displayNameFolded, asset.displayName, params.sortDesc)
      : [params.sortDesc ? sql`${sortColumn} desc nulls last` : sql`${sortColumn} asc nulls last`];
    const ordering: Array<SQL> = sortsOnStoredState
      ? [params.sortDesc ? sql`${sortColumn} desc` : sql`${sortColumn} asc`, params.sortDesc ? desc(views.assetEvidence.id) : asc(views.assetEvidence.id)]
      : [...primaryOrder, asc(views.assetEvidence.id)];

    const narrowed = db
      .select({ assetEvidenceId: views.assetEvidence.id })
      .from(views.assetEvidence)
      .$dynamic();
    const sortsOnAsset = params.sortBy === 'assetName' || params.sortBy === 'assetCategoryId' || params.sortBy === 'assetCriticality';
    const page = (sortsOnAsset ? narrowed.innerJoin(...findingAsset(views, { sortsOnAsset }).join) : narrowed)
      .where(affectedAssetsOfFlaw({ db, views }, params.flaw))
      .orderBy(...ordering)
      .limit(params.limit)
      .offset(params.offset)
      .as('affected_page');

    return db
      .select({
        evidenceId: views.assetEvidence.id,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        assetName: asset.name,
        assetDerivedName: asset.derivedName,
        assetCategoryId: asset.categoryId,
        assetCriticality: asset.criticality,
        expectationType: views.assetEvidence.expectationType,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        currentState: views.assetEvidence.currentState,
        stateChangedAt: views.assetEvidence.currentStateChangedAt,
        stateReason: latest.reason,
        stateOrigin: latest.origin,
        dismissalType: latest.dismissalType,
      })
      .from(page)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, page.assetEvidenceId))
      .innerJoin(...join)
      .leftJoinLateral(latest, LATERAL_ON)
      .orderBy(...ordering);
  },
  countAffectedAssets: async ({ db, views }, flaw: AffectedAssetsFlaw) => {
    const rows = await db
      .select({ value: count() })
      .from(views.assetEvidence)
      .where(affectedAssetsOfFlaw({ db, views }, flaw));
    return rows.at(0)?.value ?? 0;
  },
  countBySubcategory: ({ db, views }, mappedToOrganizationId: string | null) =>
    db
      .select({
        categoryId: views.supportingAssets.categoryId,
        subcategoryId: views.supportingAssets.subcategoryId,
        assetCount: count(views.supportingAssets.id),
      })
      .from(views.supportingAssets)
      .where(buildEstateFilter({ db, views }, mappedToOrganizationId))
      .groupBy(views.supportingAssets.categoryId, views.supportingAssets.subcategoryId)
      .orderBy(asc(views.supportingAssets.categoryId), asc(views.supportingAssets.subcategoryId)),
  /** The enabled state is the door's own definition. */
  countBySubcategoryAndIdentityState: ({ db, views }, mappedToOrganizationId: string | null) => {
    const { observedEnabled, identityEnabled } = enabledIdentitiesOf({ db, views });
    return db
      .select({
        categoryId: views.supportingAssets.categoryId,
        subcategoryId: views.supportingAssets.subcategoryId,
        identityEnabled,
        assetCount: count(views.supportingAssets.id),
      })
      .from(views.supportingAssets)
      .leftJoin(observedEnabled, eq(observedEnabled.supportingAssetId, views.supportingAssets.id))
      .where(buildEstateFilter({ db, views }, mappedToOrganizationId))
      .groupBy(views.supportingAssets.categoryId, views.supportingAssets.subcategoryId, identityEnabled);
  },
  /**
   * Files, ahead of a batch of findings, the definitions it brings, in the order of their key: two
   * syncs taking the same new definitions in different orders deadlock. The first finding of a
   * definition files it, and one already filed keeps what it holds. Returns, per finding, the id and
   * the tests of the definition it is filed under.
   */
  fileFindingDefinitions: async ({ db, views }, tenantId: string, filings: ReadonlyArray<{ findingId: string, definition: FiledDefinition }>) => {
    const definitionKey = (definition: { kind: string, identifier: string }) => JSON.stringify([definition.kind, definition.identifier]);
    const filed = new Map<string, FiledDefinition>();
    for (const { definition } of filings) {
      const key = definitionKey(definition);
      if (!filed.has(key)) {
        filed.set(key, definition);
      }
    }
    const ordered = [...filed.values()].toSorted(compareFindingDefinitionKeys);
    const storedByKey = new Map<string, DefinitionTests & { id: string }>();
    for (let i = 0; i < ordered.length; i += FINDING_DEFINITION_CHUNK_SIZE) {
      const chunk = ordered.slice(i, i + FINDING_DEFINITION_CHUNK_SIZE);
      await db.insert(findingDefinitions).values(chunk.map((definition) => ({ ...definition, tenantId }))).onConflictDoNothing();
      const stored = await db
        .select({
          id: views.findingDefinitions.id,
          kind: views.findingDefinitions.kind,
          identifier: views.findingDefinitions.identifier,
          attackTechnique: views.findingDefinitions.attackTechnique,
          attackFunction: views.findingDefinitions.attackFunction,
        })
        .from(views.findingDefinitions)
        .where(and(
          eq(views.findingDefinitions.tenantId, tenantId),
          inArray(views.findingDefinitions.identifier, [...new Set(chunk.map((definition) => definition.identifier))]),
        ));
      for (const { kind, identifier, ...definition } of stored) {
        storedByKey.set(definitionKey({ kind, identifier }), definition);
      }
    }
    return new Map(filings.flatMap(({ findingId, definition }) => {
      const stored = storedByKey.get(definitionKey(definition));
      return stored === undefined ? [] : [[findingId, stored]];
    }));
  },
  upsertAssetEvidenceBatch: async ({ db }, rows: Array<typeof assetEvidence.$inferInsert>) => {
    if (rows.length === 0) {
      return [];
    }
    // Track the UUIDs we're attempting to insert.
    // On conflict DO UPDATE, PostgreSQL RETURNING returns the EXISTING row (with its original id).
    // On a true insert, the returned id matches the one we supplied.
    // This lets us identify newly-created rows without a separate query.
    const attemptedIds = new Set(rows.map((r) => r.id));
    // GREATEST ignores nulls (only null when both sides are null): evaluatedAt can
    // only move forward, regardless of the order sync calls happen to arrive in.
    const evaluatedAt = sql`GREATEST(${assetEvidence.evaluatedAt}, excluded.evaluated_at)`;
    const result = await db
      .insert(assetEvidence)
      .values(rows)
      .onConflictDoUpdate({
        target: ASSET_EVIDENCE_KEY.map(({ column }) => assetEvidence[column]),
        // No `setWhere`: it would drop the unchanged rows from `RETURNING`, which the caller needs.
        set: { evaluatedAt, updatedAt: updatedAtOnDataChange(assetEvidence, { evaluatedAt }) },
      })
      .returning();
    // Return the unique-constraint columns alongside the real (post-upsert) id, so callers
    // can resolve every original row (including duplicates collapsed before this call) to
    // the actual DB id, which differs from the attempted id whenever a conflict occurred.
    return result.map((row) => ({
      id: row.id,
      isNew: attemptedIds.has(row.id),
      supportingAssetId: row.supportingAssetId,
      definitionId: row.definitionId,
      cveId: row.cveId,
    }));
  },
  /** The journal's lines are derived by the caller (`journalOfMessage`), which applies the rule of this upsert in memory. */
  upsertAssetEvidenceSourceBatch: async (
    { db },
    rows: Array<typeof assetEvidenceSources.$inferInsert>,
    journal: { actor: ObservationActor, entries: ReadonlyArray<ObservationJournalEntry> },
  ) => {
    if (rows.length === 0) {
      return;
    }
    const reopensSilence = reopensSilenceSql('excluded', 'asset_evidence_sources');
    const isNewer = supersedesObservationSql('excluded', 'asset_evidence_sources');
    const newerOr = (column: string) => sql`CASE WHEN ${isNewer} THEN ${sql.raw(`excluded.${column}`)} ELSE ${sql.raw(`asset_evidence_sources.${column}`)} END`;
    const written = {
      scope: newerOr('scope'),
      isExposed: newerOr('is_exposed'),
      reason: newerOr('reason'),
      link: newerOr('link'),
      campaignName: newerOr('campaign_name'),
      reportedDescription: newerOr('reported_description'),
      reportedSeverity: newerOr('reported_severity'),
      severityLevel: newerOr('severity_level'),
      cvssScore: newerOr('cvss_score'),
      remediation: newerOr('remediation'),
      tags: newerOr('tags'),
      reportedCweIds: newerOr('reported_cwe_ids'),
      installedVersion: newerOr('installed_version'),
      fixedVersion: newerOr('fixed_version'),
      fixAvailable: newerOr('fix_available'),
      result: newerOr('result'),
      status: newerOr('status'),
      observedAt: sql`CASE WHEN ${reopensSilence} THEN excluded.observed_at ELSE GREATEST(asset_evidence_sources.observed_at, excluded.observed_at) END`,
      lastSeenAt: sql`GREATEST(asset_evidence_sources.last_seen_at, excluded.last_seen_at)`,
      evaluatedAt: sql`GREATEST(asset_evidence_sources.evaluated_at, excluded.evaluated_at)`,
      withdrawnAt: newerOr('withdrawn_at'),
      createdBy: newerOr('created_by'),
      readsVersion: newerOr('reads_version'),
      subSource: newerOr('sub_source'),
    };
    // Dates of sighting, the only columns an older message moves: senders deliver the messages of
    // one id out of order. Neither is something the observation says, so neither moves updated_at.
    const sighted = {
      firstSeenAt: sql`LEAST(asset_evidence_sources.first_seen_at, excluded.first_seen_at)`,
      lastReportedAt: sql`excluded.last_reported_at`,
    };
    await db.insert(assetEvidenceSources).values(rows).onConflictDoUpdate({
      target: [assetEvidenceSources.assetEvidenceId, assetEvidenceSources.connectorId, assetEvidenceSources.sourceFindingId, assetEvidenceSources.campaignId],
      set: { ...written, ...sighted, updatedAt: updatedAtOnDataChange(assetEvidenceSources, written) },
      setWhere: valuesChange(assetEvidenceSources, { ...written, ...sighted }),
    });
    await writeObservationJournal({ db }, journal.actor, journal.entries);
  },
  /** Written in the order of the key, so two syncs never lock the rows crosswise. */
  upsertFindingDefinitionDescriptions: async (
    { db },
    tenantId: string,
    rows: ReadonlyArray<{ definitionId: string, source: ObservationSource, subSource: string | null, description: string }>,
  ) => {
    if (rows.length === 0) {
      return;
    }
    const set = { description: sql`excluded.description` };
    const ordered = rows.toSorted((a, b) => a.definitionId.localeCompare(b.definitionId) || a.source.localeCompare(b.source) || (a.subSource ?? '').localeCompare(b.subSource ?? ''));
    await db.insert(findingDefinitionDescriptions)
      .values(ordered.map((row) => ({ ...row, id: uuidv7(), tenantId })))
      .onConflictDoUpdate({
        target: [findingDefinitionDescriptions.definitionId, findingDefinitionDescriptions.source, findingDefinitionDescriptions.subSource],
        set: { ...set, updatedAt: updatedAtOnDataChange(findingDefinitionDescriptions, set) },
        setWhere: valuesChange(findingDefinitionDescriptions, set),
      });
  },
  /** With the asset and the finding each is bound to, which a message for its id must not move. */
  findObservationsBySourceIds: ({ db, views }, source: ObservationSource, sourceFindingIds: ReadonlyArray<string>) => {
    if (sourceFindingIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .select({
        id: views.assetEvidenceSources.id,
        assetEvidenceId: views.assetEvidenceSources.assetEvidenceId,
        sourceFindingId: views.assetEvidenceSources.sourceFindingId,
        campaignId: views.assetEvidenceSources.campaignId,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        cveId: views.assetEvidence.cveId,
        cveCode: views.cve.cveId,
        mitreTechniqueId: views.assetEvidence.mitreTechniqueId,
        expectationType: views.assetEvidence.expectationType,
        securityPlatformType: views.assetEvidence.securityPlatformType,
        misconfigurationCheck: views.assetEvidence.misconfigurationCheck,
        misconfigurationKind: views.assetEvidence.misconfigurationKind,
        misconfigurationDetail: views.assetEvidence.misconfigurationDetail,
        checkName: views.assetEvidence.checkName,
        definitionKind: views.findingDefinitions.kind,
        definitionIdentifier: views.findingDefinitions.identifier,
        origin: views.assetEvidenceSources.origin,
        status: views.assetEvidenceSources.status,
        result: views.assetEvidenceSources.result,
        observedAt: views.assetEvidenceSources.observedAt,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.assetEvidence.definitionId))
      .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .where(and(
        eq(views.assetEvidenceSources.source, source),
        inArray(views.assetEvidenceSources.sourceFindingId, [...sourceFindingIds]),
      ));
  },
  /**
   * Closes these observations with `status` at `observedAt`, the ones it supersedes and does not
   * already say; a withdrawal keeps the first date it was withdrawn at. `createdBy`, the person who
   * sent the closing, replaces the observation's author. Returns the ids it closed.
   */
  closeObservations: async ({ db, views }, ids: ReadonlyArray<string>, status: ObservationStatus, observedAt: Date, actor: ObservationActor, createdBy?: string) => {
    if (ids.length === 0) {
      return [];
    }
    const held = await lockHeldStatuses({ db, views }, ids);
    const at = sql`${observedAt.toISOString()}::timestamptz`;
    const closed = await db.update(assetEvidenceSources)
      .set({
        status,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        observedAt: sql`GREATEST(${assetEvidenceSources.observedAt}, ${at})` as unknown as Date,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        withdrawnAt: (status === 'withdrawn' ? sql`coalesce(${assetEvidenceSources.withdrawnAt}, ${at})` : sql`NULL`) as unknown as Date,
        ...(createdBy === undefined ? {} : { createdBy }),
        updatedAt: observedAt,
      })
      .where(and(
        inArray(assetEvidenceSources.id, [...ids]),
        ne(assetEvidenceSources.status, status),
        or(sql`${assetEvidenceSources.observedAt} < ${at}`, and(sql`${assetEvidenceSources.observedAt} = ${at}`, ne(assetEvidenceSources.status, 'open'))),
      ))
      .returning();
    await writeObservationJournal({ db }, actor, closed.map((row) => ({ ...statusLine(heldStatusOf(held, row.id), status), tenantId: row.tenantId, assetEvidenceSourceId: row.id, observedAt })));
    return closed.map((row) => row.id);
  },
  findFindingIdsPage: async ({ db, views }, after: string | null, limit: number) =>
    (await db.select({ id: views.assetEvidence.id })
      .from(views.assetEvidence)
      .where(after === null ? undefined : gt(views.assetEvidence.id, after))
      .orderBy(asc(views.assetEvidence.id))
      .limit(limit))
      .map((row) => row.id),
  /**
   * Holds those of these findings the purge takes (`unobservedSince`), in the order every writer locks
   * findings in. One a sync holds is skipped: it is being reported.
   */
  lockUnobservedFindings: async ({ db, views }, ids: ReadonlyArray<string>, silentSince: Date) =>
    (ids.length === 0 ? [] : await db.select({ id: views.assetEvidence.id, definitionId: views.assetEvidence.definitionId })
      .from(views.assetEvidence)
      .where(and(inUuids(views.assetEvidence.id, [...ids]), unobservedSince({ db, views }, views.assetEvidence, silentSince)))
      .orderBy(...findingLockOrder(views.assetEvidence))
      .for('update', { skipLocked: true })),
  /**
   * Holds those of these definitions no sync holds, in the order the mapping triggers lock them in, and
   * returns them. Deleting a finding recomputes its definition's mapping under that lock, which a sync
   * keeps until it commits.
   */
  holdFreeDefinitions: async ({ db, views }, ids: ReadonlyArray<string>) =>
    (ids.length === 0 ? [] : await db.select({ id: views.findingDefinitions.id })
      .from(views.findingDefinitions)
      .where(inUuids(views.findingDefinitions.id, [...new Set(ids)]))
      .orderBy(asc(views.findingDefinitions.id))
      .for('no key update', { skipLocked: true }))
      .map((row) => row.id),
  /**
   * Deletes these findings whole, asking again in this statement whether the purge takes them: a sync
   * that reopened one before the lock is seen here, and its finding stays.
   */
  deleteUnobservedFindings: async ({ db, views }, ids: ReadonlyArray<string>, silentSince: Date) =>
    (ids.length === 0 ? 0 : (await db.delete(assetEvidence)
      .where(and(inUuids(assetEvidence.id, [...ids]), unobservedSince({ db, views }, assetEvidence, silentSince)))
      .returning()).length),
  /**
   * Takes the tenant's mapping-rules lock for the caller's transaction, only if it is free now: a
   * message files its definition, then its finding, under the lock shared, and a rule write takes it
   * exclusively. Never queues, so no message or rule write ever waits on the purge.
   */
  tryHoldTenantFilings: async ({ rawDb }, tenantId: string, mode: 'shared' | 'exclusive'): Promise<boolean> => {
    const take = mode === 'shared' ? sql`pg_try_advisory_xact_lock_shared` : sql`pg_try_advisory_xact_lock`;
    // eslint-disable-next-line no-restricted-syntax -- an advisory lock of the caller's own transaction, no table data
    const { rows: [row] } = await rawDb().execute<{ held: boolean }>(sql`select ${take}(${MAPPING_RULES_LOCK_CLASS}, hashtext(${tenantId})) as held`);
    return row?.held === true;
  },
  findPurgeableDefinitionsPage: async ({ db, views }, after: { kind: string, identifier: string } | null, limit: number) =>
    db.select({
      id: views.findingDefinitions.id,
      kind: views.findingDefinitions.kind,
      identifier: views.findingDefinitions.identifier,
      carried: sql<boolean>`${exists(db.select({ one: sql`1` }).from(views.assetEvidence).where(eq(views.assetEvidence.definitionId, views.findingDefinitions.id)))}`,
    })
      .from(views.findingDefinitions)
      .where(and(
        inArray(views.findingDefinitions.kind, [...PURGEABLE_DEFINITION_KINDS]),
        after === null ? undefined : sql`(${views.findingDefinitions.kind}, ${views.findingDefinitions.identifier}) > (${after.kind}, ${after.identifier})`,
      ))
      .orderBy(asc(views.findingDefinitions.kind), asc(views.findingDefinitions.identifier))
      .limit(limit),
  deleteDefinitionsWithoutFinding: async ({ db, views }, ids: ReadonlyArray<string>) =>
    (ids.length === 0 ? 0 : (await db.delete(findingDefinitions)
      .where(and(
        inUuids(findingDefinitions.id, [...ids]),
        inArray(findingDefinitions.kind, [...PURGEABLE_DEFINITION_KINDS]),
        notExists(db.select({ one: sql`1` }).from(views.assetEvidence).where(eq(views.assetEvidence.definitionId, findingDefinitions.id))),
      ))
      .returning()).length),
  /** Adds the names a tenant has not been reported under yet, and gives a held one the logo it now has. */
  ensureSources: async ({ db, views }, tenantId: string, names: ReadonlyArray<string>): Promise<void> => {
    const unique = [...new Set(names)].toSorted();
    if (unique.length === 0) {
      return;
    }
    // Every push of a tenant names the same sources: an upsert would lock their rows for the length of
    // each push's transaction, so only a new name is inserted and only a changed logo written.
    await db.insert(knownSources)
      .values(unique.map((name) => ({ id: uuidv7(), tenantId, name, logo: sourceLogo(name) })))
      .onConflictDoNothing({ target: [knownSources.tenantId, knownSources.name] });
    const held = await db.select({ id: views.knownSources.id, name: views.knownSources.name, logo: views.knownSources.logo })
      .from(views.knownSources)
      .where(inArray(views.knownSources.name, unique));
    for (const { id, name, logo } of held.filter((row) => row.logo !== sourceLogo(row.name))) {
      await db.update(knownSources).set({ logo: sourceLogo(name) }).where(and(eq(knownSources.id, id), logo === null ? isNull(knownSources.logo) : eq(knownSources.logo, logo)));
    }
  },
  registerPushIdentity: async ({ db }, row: typeof findingSourceRegistrations.$inferInsert & { pushIdentity: FindingSourcePushIdentity }): Promise<void> => {
    await db.insert(findingSourceRegistrations).values(row).onConflictDoNothing({
      target: [findingSourceRegistrations.tenantId, findingSourceRegistrations.pushIdentity],
    });
  },
  /** Binds a push identity's registration to the account that pushed, when it has none and that account carries no registration. */
  bindPushRegistrationAccount: async ({ db, views }, pushIdentity: FindingSourcePushIdentity, serviceAccountId: string) => {
    const [held] = await db.select({ id: views.findingSourceRegistrations.id })
      .from(views.findingSourceRegistrations)
      .where(eq(views.findingSourceRegistrations.serviceAccountId, serviceAccountId));
    if (held === undefined) {
      await db.update(findingSourceRegistrations)
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        .set({ serviceAccountId, updatedAt: sql`now()` as unknown as Date })
        .where(and(eq(findingSourceRegistrations.pushIdentity, pushIdentity), isNull(findingSourceRegistrations.serviceAccountId)));
    }
  },
  /** The ids among these the tenant holds an asset under, read through the asset view. */
  findHeldAssetIds: async ({ db, views }, ids: Array<string>) => {
    if (ids.length === 0) {
      return [];
    }
    const rows = await db.select({ id: views.supportingAssets.id })
      .from(views.supportingAssets)
      .where(inUuids(views.supportingAssets.id, ids));
    return rows.map((row) => row.id);
  },
  /** The assets an outside source paired these ids of its own with, among those the tenant holds. */
  findOutsideSourcePairings: async ({ db, views }, registrationId: string, sourceAssetIds: Array<string>) => {
    if (sourceAssetIds.length === 0) {
      return [];
    }
    const pairings = views.findingSourceAssetPairings;
    return db.select({ sourceAssetId: pairings.sourceAssetId, supportingAssetId: pairings.supportingAssetId })
      .from(pairings)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, pairings.supportingAssetId))
      .where(and(eq(pairings.registrationId, registrationId), inArray(pairings.sourceAssetId, sourceAssetIds)));
  },
  /** An id already paired keeps its asset: the first pairing stands. */
  insertOutsideSourcePairings: async ({ db }, rows: Array<typeof findingSourceAssetPairings.$inferInsert>) => {
    if (rows.length > 0) {
      await db.insert(findingSourceAssetPairings).values(rows).onConflictDoNothing({
        target: [findingSourceAssetPairings.tenantId, findingSourceAssetPairings.registrationId, findingSourceAssetPairings.sourceAssetId],
      });
    }
  },
  /** The outside sources paired with an asset the caller reads, with the id each knows it by. */
  findOutsideSourcePairingsByAssetId: ({ db, views }, assetId: string) => {
    const pairings = views.findingSourceAssetPairings;
    return db.select({ sourceType: views.findingSourceRegistrations.source, sourceAssetId: pairings.sourceAssetId, pairedAt: pairings.createdAt })
      .from(pairings)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, pairings.supportingAssetId))
      .innerJoin(views.findingSourceRegistrations, eq(views.findingSourceRegistrations.id, pairings.registrationId))
      .where(eq(pairings.supportingAssetId, assetId))
      .orderBy(asc(views.findingSourceRegistrations.source), asc(pairings.sourceAssetId));
  },
  /** The CVE findings already on file among these (asset, CVE) pairs, as `<asset id>:<cve row id>`. */
  findCveFindingKeys: async ({ db, views }, pairs: Array<{ supportingAssetId: string, cveId: string }>) => {
    if (pairs.length === 0) {
      return [];
    }
    const wanted = new Set(pairs.map((p) => `${p.supportingAssetId}:${p.cveId}`));
    const rows = await db.select({ supportingAssetId: views.assetEvidence.supportingAssetId, cveId: views.assetEvidence.cveId })
      .from(views.assetEvidence)
      .where(and(
        inUuids(views.assetEvidence.supportingAssetId, [...new Set(pairs.map((p) => p.supportingAssetId))]),
        inUuids(views.assetEvidence.cveId, [...new Set(pairs.map((p) => p.cveId))]),
      ));
    return rows.map((row) => `${row.supportingAssetId}:${row.cveId}`).filter((key) => wanted.has(key));
  },
  /** The XTM One weakness findings already on file among these (asset, weakness) pairs, as `<asset id>:<weakness>`. */
  findWeaknessFindingKeys: async ({ db, views }, pairs: Array<{ supportingAssetId: string, weakness: string }>) => {
    if (pairs.length === 0) {
      return [];
    }
    const wanted = new Set(pairs.map((p) => `${p.supportingAssetId}:${p.weakness}`));
    const rows = await db.select({ supportingAssetId: views.assetEvidence.supportingAssetId, weakness: views.assetEvidence.misconfigurationDetail })
      .from(views.assetEvidence)
      .where(and(
        inUuids(views.assetEvidence.supportingAssetId, [...new Set(pairs.map((p) => p.supportingAssetId))]),
        eq(views.assetEvidence.misconfigurationCheck, REPORTED_WEAKNESS.check),
        inArray(views.assetEvidence.misconfigurationDetail, [...new Set(pairs.map((p) => p.weakness))]),
      ));
    return rows.map((row) => `${row.supportingAssetId}:${row.weakness}`).filter((key) => wanted.has(key));
  },
  updateEvidenceSourceRefsBatch: async (
    { db },
    rows: Array<{
      id: string,
      sourceScenarioId: string | null,
      sourceScenarioName: string | null,
    }>,
  ) => {
    if (rows.length === 0) {
      return;
    }
    const buildCaseExpression = (
      fallbackColumn:
        | typeof assetEvidence.sourceScenarioId
        | typeof assetEvidence.sourceScenarioName,
      getValue: (row: typeof rows[number]) => string | null,
    ) => (
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions need explicit casts for text columns
      sql`
        case ${assetEvidence.id}
        ${sql.join(rows.map((row) => sql`when ${row.id} then ${getValue(row)}`), sql` `)}
        else ${fallbackColumn}
        end
      ` as unknown as string
    );

    await db
      .update(assetEvidence)
      .set({
        sourceScenarioId: buildCaseExpression(assetEvidence.sourceScenarioId, (row) => row.sourceScenarioId),
        sourceScenarioName: buildCaseExpression(assetEvidence.sourceScenarioName, (row) => row.sourceScenarioName),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        updatedAt: sql`now()` as unknown as Date,
      })
      .where(inArray(assetEvidence.id, rows.map((row) => row.id)));
  },
  insertEvidenceHistoryBatch: async ({ db }, rows: Array<typeof assetEvidenceHistory.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(assetEvidenceHistory).values(rows);
  },
  insertEvidenceVerdictBatch: async ({ db }, rows: Array<typeof assetEvidenceVerdicts.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(assetEvidenceVerdicts).values(rows);
  },
  /** When each of these findings was last handed back to its connectors, for those ever handed back. */
  findLatestResetsByEvidenceIds: ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return Promise.resolve([]);
    }
    // bounded-by: the given findings, whose history holds a row per change the connectors derive and per person decision
    return db
      .selectDistinctOn([views.assetEvidenceHistory.assetEvidenceId], {
        assetEvidenceId: views.assetEvidenceHistory.assetEvidenceId,
        stateChangedAt: views.assetEvidenceHistory.stateChangedAt,
      })
      .from(views.assetEvidenceHistory)
      .where(and(
        inArray(views.assetEvidenceHistory.assetEvidenceId, evidenceIds),
        eq(views.assetEvidenceHistory.origin, 'reset'),
      ))
      .orderBy(views.assetEvidenceHistory.assetEvidenceId, desc(views.assetEvidenceHistory.stateChangedAt));
  },
  findLatestStatesByEvidenceIds: ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return Promise.resolve([]);
    }
    // bounded-by: the given findings, whose history holds a row per change the connectors derive and per person decision
    return db
      .selectDistinctOn([views.assetEvidenceHistory.assetEvidenceId], {
        id: views.assetEvidenceHistory.id,
        assetEvidenceId: views.assetEvidenceHistory.assetEvidenceId,
        state: views.assetEvidenceHistory.state,
        stateChangedAt: views.assetEvidenceHistory.stateChangedAt,
        changedByUserId: views.assetEvidenceHistory.changedByUserId,
        origin: views.assetEvidenceHistory.origin,
      })
      .from(views.assetEvidenceHistory)
      .where(inArray(views.assetEvidenceHistory.assetEvidenceId, evidenceIds))
      .orderBy(views.assetEvidenceHistory.assetEvidenceId, desc(views.assetEvidenceHistory.stateChangedAt), desc(views.assetEvidenceHistory.id));
  },
  /** The observation entered by hand on a finding, if it holds one, with what a message on it names. */
  findHandObservation: async ({ db, views }, evidenceId: string) => {
    const [row] = await db
      .select({
        sourceFindingId: views.assetEvidenceSources.sourceFindingId,
        status: views.assetEvidenceSources.status,
        supportingAssetId: views.assetEvidence.supportingAssetId,
        cveId: views.assetEvidence.cveId,
        cveCode: views.cve.cveId,
      })
      .from(views.assetEvidenceSources)
      .innerJoin(views.assetEvidence, eq(views.assetEvidence.id, views.assetEvidenceSources.assetEvidenceId))
      .leftJoin(views.cve, eq(views.cve.id, views.assetEvidence.cveId))
      .where(and(eq(views.assetEvidenceSources.assetEvidenceId, evidenceId), eq(views.assetEvidenceSources.origin, 'manual')))
      .limit(1);
    return row ?? null;
  },
  /** The first history row of each of these findings, in the order `findLatestStatesByEvidenceIds` reads the last. */
  findFirstHistoryRows: ({ db, views }, evidenceIds: Array<string>) => {
    if (evidenceIds.length === 0) {
      return Promise.resolve([]);
    }
    // bounded-by: the given findings, whose history holds a row per change the connectors derive and per person decision
    return db
      .selectDistinctOn([views.assetEvidenceHistory.assetEvidenceId], {
        id: views.assetEvidenceHistory.id,
        assetEvidenceId: views.assetEvidenceHistory.assetEvidenceId,
      })
      .from(views.assetEvidenceHistory)
      .where(inArray(views.assetEvidenceHistory.assetEvidenceId, evidenceIds))
      .orderBy(views.assetEvidenceHistory.assetEvidenceId, asc(views.assetEvidenceHistory.stateChangedAt), asc(views.assetEvidenceHistory.id));
  },
  /** One row per `sourceTagId` already known to this connector, keyed for the resolution to read before it writes. */
  findTagSourcesForConnector: async (
    { db, views },
    connectorId: string,
    sourceTagIds: Array<string>,
  ): Promise<Map<string, { id: string, tagId: string, reportedName: string, reportedColor: string | null }>> => {
    if (sourceTagIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ id: views.tagSources.id, tagId: views.tagSources.tagId, sourceTagId: views.tagSources.sourceTagId, reportedName: views.tagSources.reportedName, reportedColor: views.tagSources.reportedColor })
      .from(views.tagSources)
      .where(and(eq(views.tagSources.connectorId, connectorId), inArray(views.tagSources.sourceTagId, sourceTagIds)));
    return new Map(rows.map((row) => [row.sourceTagId!, { id: row.id, tagId: row.tagId, reportedName: row.reportedName, reportedColor: row.reportedColor }]));
  },
  /**
   * How many origins each of these tags still has — what tells a rename whether it may rewrite the
   * tag in place or must split off a new one. Only origins that can still speak are counted: a
   * connector origin whose connector was deleted keeps its row (with `connectorId` set null) and
   * its asset links, but no resync will ever reach it again, so counting it would make every later
   * rename split off a duplicate and strand the tag it left. A manual origin has no `sourceTagId`,
   * which is what tells it apart from that dead row.
   */
  countTagSourcesByTagIds: async ({ db, views }, tagIds: Array<string>): Promise<Map<string, number>> => {
    if (tagIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ tagId: views.tagSources.tagId, originCount: count() })
      .from(views.tagSources)
      .where(and(
        inArray(views.tagSources.tagId, tagIds),
        or(isNotNull(views.tagSources.connectorId), isNull(views.tagSources.sourceTagId)),
      ))
      .groupBy(views.tagSources.tagId);
    return new Map(rows.map((row) => [row.tagId, row.originCount]));
  },
  /** The tenant's canonical tag for each of these names, if one already exists — what an unknown origin or a rename reconciles against. */
  findTagsByNames: async ({ db, views }, names: Array<string>): Promise<Map<string, string>> => {
    if (names.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ id: views.tags.id, name: views.tags.name })
      .from(views.tags)
      .where(inArray(views.tags.name, names));
    return new Map(rows.map((row) => [row.name, row.id]));
  },
  insertTag: async ({ db }, row: typeof tags.$inferInsert) => {
    await db.insert(tags).values([row]);
  },
  insertTagSource: async ({ db }, row: typeof tagSources.$inferInsert) => {
    await db.insert(tagSources).values([row]);
  },
  /**
   * Each of these tags' own manual origin, if it has one (`tag_sources_manual_per_tag_uq`
   * guarantees at most one) — what tells a person's tag entry apart from one already attached
   * only through a connector. With `pushedByXtmOne`, the origin an XTM One push gave it instead.
   */
  findManualTagSourcesByTagIds: async ({ db, views }, tagIds: Array<string>, pushedByXtmOne = false): Promise<Map<string, { id: string, reportedName: string }>> => {
    if (tagIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ id: views.tagSources.id, tagId: views.tagSources.tagId, reportedName: views.tagSources.reportedName })
      .from(views.tagSources)
      .where(and(
        inArray(views.tagSources.tagId, tagIds),
        isNull(views.tagSources.connectorId),
        isNull(views.tagSources.sourceTagId),
        eq(views.tagSources.pushedByXtmOne, pushedByXtmOne),
      ));
    return new Map(rows.map((row) => [row.tagId, { id: row.id, reportedName: row.reportedName }]));
  },
  /**
   * The tenant's whole tag vocabulary, merged tags included, not just what an asset already carries.
   * Same colour tie-break as `findTagsByAssetIds`: the newest origin reporting one wins.
   */
  findAllTags: (ctx) => selectTagVocabulary(ctx),
  findTagsByIds: (ctx, tagIds: Array<string>) => {
    if (tagIds.length === 0) {
      return Promise.resolve([]);
    }
    return selectTagVocabulary(ctx, inArray(ctx.views.tags.id, tagIds));
  },
  /** tagId → the tag it is merged into, for the merged tags only. */
  findMergedTagPointers: async ({ db, views }): Promise<Map<string, string>> => {
    const rows = await db
      .select({ id: views.tags.id, mergedIntoTagId: views.tags.mergedIntoTagId })
      .from(views.tags)
      .where(isNotNull(views.tags.mergedIntoTagId));
    return new Map(rows.map((row) => [row.id, row.mergedIntoTagId!]));
  },
  /** Every origin of every tag, with the source of the connector that gave it; a deleted connector leaves `connectorSource` null. */
  findTagOriginsWithConnector: ({ db, views }) =>
    db
      .select({
        tagId: views.tagSources.tagId,
        connectorId: views.tagSources.connectorId,
        sourceTagId: views.tagSources.sourceTagId,
        reportedName: views.tagSources.reportedName,
        pushedByXtmOne: views.tagSources.pushedByXtmOne,
        connectorSource: views.integrationSettings.source,
      })
      .from(views.tagSources)
      .leftJoin(views.integrationSettings, eq(views.integrationSettings.id, views.tagSources.connectorId)),
  /** Distinct assets per tag, whoever linked them. */
  countAssetsByTagIds: async ({ db, views }): Promise<Map<string, number>> => {
    const rows = await db
      .select({ tagId: views.supportingAssetTags.tagId, assetCount: countDistinct(views.supportingAssetTags.supportingAssetId) })
      .from(views.supportingAssetTags)
      .groupBy(views.supportingAssetTags.tagId);
    return new Map(rows.map((row) => [row.tagId, row.assetCount]));
  },
  findTagAssetLinks: ({ db, views }, tagIds: Array<string>): Promise<Array<{ tagId: string, supportingAssetId: string }>> => {
    if (tagIds.length === 0) {
      return Promise.resolve([]);
    }
    return db
      .selectDistinct({ tagId: views.supportingAssetTags.tagId, supportingAssetId: views.supportingAssetTags.supportingAssetId })
      .from(views.supportingAssetTags)
      .where(inArray(views.supportingAssetTags.tagId, tagIds));
  },
  /**
   * Serialises the merges and the orphan cleanups touching these tags: two crossed merges (A into B,
   * B into A) each pass the check on the pointers they read, and committed together they would leave
   * a cycle.
   */
  lockTags: (ctx, tagIds: Array<string>) => lockTagRows(ctx, tagIds),
  setTagMergedInto: async ({ db }, tagId: string, mergedIntoTagId: string | null, mergedAt: Date | null) => {
    await db.update(tags).set({ mergedIntoTagId, mergedAt }).where(eq(tags.id, tagId));
  },
  /** Cascades remove the tags merged into this one, and every link and origin of them all. */
  deleteTag: async ({ db }, tagId: string) => {
    await db.delete(tags).where(eq(tags.id, tagId));
  },
  updateTagName: async ({ db }, tagId: string, name: string) => {
    await db.update(tags).set({ name }).where(eq(tags.id, tagId));
  },
  /** Refreshes an origin's own record, and reattaches it to a different canonical tag when `tagId` is given (a split or a merge). */
  updateTagSource: async (
    { db },
    tagSourceId: string,
    values: { tagId?: string, reportedName: string, reportedColor: string | null },
  ) => {
    await db.update(tagSources).set(values).where(eq(tagSources.id, tagSourceId));
  },
  /**
   * Deletes a tag a merge left with no origin — a split never does, since it only fires when the
   * tag has another origin left behind. Returns whether the row is gone, which is what tells the
   * caller it may stop offering that tag's name: a tag still holding an origin keeps its name, and
   * forgetting it would send the next source tag of that name into a duplicate insert. A tag other
   * tags are merged into is kept too, since the delete would cascade to all of them.
   */
  deleteTagIfOrphan: async (ctx, tagId: string): Promise<boolean> => {
    const { db, views } = ctx;
    await lockTagRows(ctx, [tagId]);
    const [remaining] = await db.select({ originCount: count() }).from(views.tagSources).where(eq(views.tagSources.tagId, tagId));
    if ((remaining?.originCount ?? 0) > 0) {
      return false;
    }
    const [mergedInto] = await db.select({ mergedCount: count() }).from(views.tags).where(eq(views.tags.mergedIntoTagId, tagId));
    if ((mergedInto?.mergedCount ?? 0) > 0) {
      return false;
    }
    await db.delete(tags).where(eq(tags.id, tagId));
    return true;
  },
  /**
   * Replaces, never accumulates, the tags **this connector** asserted on every asset in the batch
   * (`null` for a manual caller or an XTM One push, told apart by `pushedByXtmOne`): a tag OpenAEV removed must disappear here too, but another
   * author's own links must not — only rows carrying this same author are compared, including
   * for an asset whose `tagIds` is now empty, which is what clears this connector's tags down to
   * none rather than leaving the last-known set stuck.
   *
   * Written as a diff, never delete-then-insert: a link the new set keeps is not touched, so an
   * unchanged set writes no row and a link keeps its id. A second row for a kept (asset, tag) —
   * which only a null author can hold, since nulls are distinct in the unique key — is swept with
   * the stale ones. `onConflictDoNothing` on the insert: two authors of the same tag on the same
   * asset are two separate rows, not one fighting over authorship.
   */
  setAssetTagsBatch: async (
    { db, views },
    tenantId: string,
    connectorId: string | null,
    entries: Array<{ supportingAssetId: string, tagIds: Array<string> }>,
    pushedByXtmOne = false,
  ) => {
    if (entries.length === 0) {
      return;
    }
    const wantedByAssetId = new Map<string, Set<string>>();
    for (const entry of entries) {
      const wanted = wantedByAssetId.get(entry.supportingAssetId) ?? new Set<string>();
      entry.tagIds.forEach((tagId) => wanted.add(tagId));
      wantedByAssetId.set(entry.supportingAssetId, wanted);
    }
    const held = await db
      .select({ id: views.supportingAssetTags.id, supportingAssetId: views.supportingAssetTags.supportingAssetId, tagId: views.supportingAssetTags.tagId })
      .from(views.supportingAssetTags)
      .where(and(
        inArray(views.supportingAssetTags.supportingAssetId, [...wantedByAssetId.keys()]),
        connectorId === null ? isNull(views.supportingAssetTags.connectorId) : eq(views.supportingAssetTags.connectorId, connectorId),
        eq(views.supportingAssetTags.pushedByXtmOne, connectorId === null && pushedByXtmOne),
      ));
    const kept = new Set<string>();
    const staleLinkIds: Array<string> = [];
    for (const link of held) {
      const key = `${link.supportingAssetId}::${link.tagId}`;
      if (wantedByAssetId.get(link.supportingAssetId)?.has(link.tagId) === true && !kept.has(key)) {
        kept.add(key);
      } else {
        staleLinkIds.push(link.id);
      }
    }
    if (staleLinkIds.length > 0) {
      // eslint-disable-next-line app/no-unguarded-rewrite -- a diff written by hand: only the stale links are deleted and only the missing ones inserted
      await db.delete(supportingAssetTags).where(inArray(supportingAssetTags.id, staleLinkIds));
    }
    const rows = [...wantedByAssetId].flatMap(([supportingAssetId, wanted]) => [...wanted]
      .filter((tagId) => !kept.has(`${supportingAssetId}::${tagId}`))
      .map((tagId) => ({ id: uuidv7(), tenantId, supportingAssetId, tagId, connectorId, pushedByXtmOne: connectorId === null && pushedByXtmOne })));
    if (rows.length > 0) {
      await db.insert(supportingAssetTags).values(rows).onConflictDoNothing({
        target: [supportingAssetTags.supportingAssetId, supportingAssetTags.tagId, supportingAssetTags.connectorId, supportingAssetTags.pushedByXtmOne],
      });
    }
  },
  /** The description, url and linked person the connector's sources among the given ids report; an id with no source is absent. */
  findReportedOverviewFieldsBySourceAssetIds: ({ db, views }, connectorId: string, sourceAssetIds: Array<string>) =>
    db
      .select({
        sourceAssetId: views.supportingAssetSources.sourceAssetId,
        reportedDescription: views.supportingAssetSources.reportedDescription,
        reportedUrl: views.supportingAssetSources.reportedUrl,
        reportedLinkedPerson: views.supportingAssetSources.reportedLinkedPerson,
      })
      .from(views.supportingAssetSources)
      .where(and(
        eq(views.supportingAssetSources.connectorId, connectorId),
        inArray(views.supportingAssetSources.sourceAssetId, sourceAssetIds),
      )),
  /**
   * Sets the description, url and linked person on the connector's own sources, one statement per
   * chunk, and returns the canonical asset ids of the sources it changed. A source already holding
   * all three values is not rewritten, so its `updated_at` and its change notification stay where
   * they were. The caller passes each source asset id once: a `CASE` over a repeated id would keep
   * one branch arbitrarily.
   */
  updateSourceReportedOverviewFields: async (
    { db },
    connectorId: string,
    entries: Array<{ sourceAssetId: string, description: string | null, url: string | null, linkedPerson: string | null }>,
  ): Promise<Array<string>> => {
    const changedAssetIds = new Set<string>();
    for (let i = 0; i < entries.length; i += REPROJECT_CHUNK_SIZE) {
      const chunk = entries.slice(i, i + REPROJECT_CHUNK_SIZE);
      const caseOf = (getValue: (entry: typeof chunk[number]) => string | null) => sql`
        case ${supportingAssetSources.sourceAssetId}
        ${sql.join(chunk.map((entry) => sql`when ${entry.sourceAssetId} then ${getValue(entry)}::text`), sql` `)}
        end
      `;
      const written = {
        reportedDescription: caseOf((entry) => entry.description),
        reportedUrl: caseOf((entry) => entry.url),
        reportedLinkedPerson: caseOf((entry) => entry.linkedPerson),
      };
      const changed = await db.update(supportingAssetSources).set({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions carry no column type
        reportedDescription: written.reportedDescription as unknown as string | null,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions carry no column type
        reportedUrl: written.reportedUrl as unknown as string | null,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: CASE expressions carry no column type
        reportedLinkedPerson: written.reportedLinkedPerson as unknown as string | null,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
        updatedAt: sql`now()` as unknown as Date,
      }).where(and(
        eq(supportingAssetSources.connectorId, connectorId),
        inArray(supportingAssetSources.sourceAssetId, chunk.map((entry) => entry.sourceAssetId)),
        // `updated_at` is what the write sets, so it stays out of the comparison.
        sql`(${supportingAssetSources.reportedDescription}, ${supportingAssetSources.reportedUrl}, ${supportingAssetSources.reportedLinkedPerson})
          is distinct from (${written.reportedDescription}, ${written.reportedUrl}, ${written.reportedLinkedPerson})`,
      )).returning();
      for (const row of changed) {
        changedAssetIds.add(row.supportingAssetId);
      }
    }
    return [...changedAssetIds];
  },
  /**
   * `sourceAssetId → supportingAssetId` for one connector, read back from what was already
   * written — what a resumed sync rebuilds its inventory map from, instead of carrying that map
   * through every state snapshot of the run.
   */
  findSourceAssetIdMapForConnector: ({ db, views }, connectorId: string) =>
    db
      .select({
        sourceAssetId: views.supportingAssetSources.sourceAssetId,
        supportingAssetId: views.supportingAssetSources.supportingAssetId,
      })
      .from(views.supportingAssetSources)
      .where(eq(views.supportingAssetSources.connectorId, connectorId)),
  /** Every asset group of the tenant, with what a push or a resync matches it on. */
  findAssetGroups: ({ db, views }) =>
    db
      .select({
        id: views.assetGroups.id,
        name: views.assetGroups.name,
        description: views.assetGroups.description,
        externalReference: views.assetGroups.externalReference,
        connectorId: views.assetGroups.connectorId,
        sourceGroupId: views.assetGroups.sourceGroupId,
      })
      .from(views.assetGroups)
      .orderBy(asc(views.assetGroups.name), asc(views.assetGroups.id)),
  insertAssetGroup: async ({ db }, row: typeof assetGroups.$inferInsert) => {
    await db.insert(assetGroups).values([row]);
  },
  /** Writes only when a value changes, so an unchanged resync leaves `updated_at` and its notification alone. */
  updateAssetGroup: async ({ db }, id: string, values: { name?: string, description?: string | null, externalReference?: string | null }) => {
    if (values.name === undefined && values.description === undefined && values.externalReference === undefined) {
      return;
    }
    await db.update(assetGroups).set({
      name: values.name,
      description: values.description,
      externalReference: values.externalReference,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
      updatedAt: sql`now()` as unknown as Date,
    }).where(eq(assetGroups.id, id));
  },
  deleteAssetGroups: async ({ db }, ids: Array<string>) => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(assetGroups).where(inArray(assetGroups.id, ids));
  },
  /**
   * The membership rows one author holds: a connector's (`connectorId` set) or a non-connector
   * source's, narrowed to the given assets when `supportingAssetIds` is passed.
   */
  findGroupMembershipsOfAuthor: ({ db, views }, author: { source: 'manual' | 'xtm_one' } | { source: 'connector', connectorId: string }, supportingAssetIds?: Array<string>) =>
    db
      .select({
        id: views.assetGroupMembers.id,
        assetGroupId: views.assetGroupMembers.assetGroupId,
        supportingAssetId: views.assetGroupMembers.supportingAssetId,
      })
      .from(views.assetGroupMembers)
      .where(and(
        eq(views.assetGroupMembers.source, author.source),
        author.source === 'connector' ? eq(views.assetGroupMembers.connectorId, author.connectorId) : isNull(views.assetGroupMembers.connectorId),
        supportingAssetIds === undefined ? undefined : inArray(views.assetGroupMembers.supportingAssetId, supportingAssetIds),
      )),
  deleteGroupMembers: async ({ db }, ids: Array<string>) => {
    if (ids.length === 0) {
      return;
    }
    await db.delete(assetGroupMembers).where(inArray(assetGroupMembers.id, ids));
  },
  insertGroupMembers: async ({ db }, rows: Array<typeof assetGroupMembers.$inferInsert>) => {
    if (rows.length === 0) {
      return;
    }
    await db.insert(assetGroupMembers).values(rows).onConflictDoNothing({
      target: [assetGroupMembers.assetGroupId, assetGroupMembers.supportingAssetId, assetGroupMembers.source, assetGroupMembers.connectorId],
    });
  },
  /** The groups each of these assets belongs to, whoever asserted it, one row per (asset, group). */
  findGroupsByAssetIds: async ({ db, views }, assetIds: Array<string>): Promise<Array<{ supportingAssetId: string, id: string, name: string }>> => {
    if (assetIds.length === 0) {
      return [];
    }
    return db
      .selectDistinct({
        supportingAssetId: views.assetGroupMembers.supportingAssetId,
        id: views.assetGroups.id,
        name: views.assetGroups.name,
      })
      .from(views.assetGroupMembers)
      .innerJoin(views.assetGroups, eq(views.assetGroups.id, views.assetGroupMembers.assetGroupId))
      .where(inArray(views.assetGroupMembers.supportingAssetId, assetIds))
      .orderBy(asc(views.assetGroups.name));
  },
  /** Distinct assets per group, whoever asserted the membership. */
  countAssetsByGroup: async ({ db, views }): Promise<Map<string, number>> => {
    const rows = await db
      .select({ assetGroupId: views.assetGroupMembers.assetGroupId, assets: countDistinct(views.assetGroupMembers.supportingAssetId) })
      .from(views.assetGroupMembers)
      .groupBy(views.assetGroupMembers.assetGroupId);
    return new Map(rows.map((row) => [row.assetGroupId, Number(row.assets)]));
  },
});
