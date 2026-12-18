import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { boolean, check, doublePrecision, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { AiTargetModality, AiTargetProvider, AssetCategory, AssetCriticality, AssetCriticalityRule, AssetIdentityProvider, AssetManualAttribute, AssetRelationKind, AssetRelationSource, AssetSourceOrigin, AssetSubcategory, CloudProvider, DismissalReasonCode, DismissalType, EndpointArch, EvidenceHistoryOrigin, EvidenceSourceOrigin, EvidenceState, ExpectationFunction, ExpectationType, FindingDefinitionKind, FindingSourcePushIdentity, MisconfigurationCheck, MisconfigurationKind, ObservationMetadataType, ObservationResult, ObservationSeverityLevel, ObservationSource, ObservationStatus, TechniqueRole } from './constants';
import type { AssetOwnerSource } from './owner-resolution';
import type { ObservationJournalField } from './observation-journal';
import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MappingRuleMode } from '../control-points/constants';
import { journalCreatedAt } from '../../db/journal-value';
import { defineSecurityPolicies, nativeMarkingPolicy, supportingAssetMarkingPolicy, tenantIsolationPolicy } from '../../security';
import { supportingAssetTenantIsolationPolicy } from '../../security/policies/tenant-policies';
import { mitreTechniques } from '../mitre-attack/schema';
import { CATALOGUE_EDGE_FUNCTIONS } from '../controls/capability/constants';
import { MAPPING_RULE_MODES } from '../control-points/constants';
import { controlCapabilities } from '../controls/capability/schema';
import { integrationSettings } from '../integration-settings/schema';
import { serviceAccounts } from '../service-accounts/schema';
import { cve } from '../cve/schema';
import { tenants } from '../tenants';
import { users } from '../users';
import { OBSERVATION_JOURNAL_FIELD_VALUES } from './observation-journal';
import { ASSET_CRITICALITY_RULE_VALUES, ASSET_RELATION_KIND_VALUES, ASSET_RELATION_SOURCE_VALUES, DEFAULT_EVIDENCE_STATE, EVIDENCE_SOURCE_ORIGIN_VALUES, EXPECTATION_FUNCTION_VALUES, FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH, FINDING_DEFINITION_KIND_VALUES, FINDING_SOURCE_PUSH_IDENTITY_VALUES, OBSERVATION_CVSS_MAX, OBSERVATION_METADATA_TYPES, OBSERVATION_RESULT_VALUES, OBSERVATION_SEVERITY_LEVELS, OBSERVATION_SOURCE_ASSET_ID_MAX_BYTES, OBSERVATION_STATUS_VALUES, REPORTED_CWE_IDS_MAX, TECHNIQUE_ROLE_VALUES, TEST_FINDING_KIND_VALUES } from './constants';

export {
  AI_TARGET_MODALITY_VALUES,
  AI_TARGET_PROVIDER_VALUES,
  ASSET_CATEGORY_VALUES,
  ASSET_CRITICALITY_RULE_VALUES,
  ASSET_CRITICALITY_VALUES,
  ASSET_IDENTITY_PROVIDER_VALUES,
  ASSET_MANUAL_ATTRIBUTE_VALUES,
  ASSET_RELATION_KIND_VALUES,
  ASSET_RELATION_SOURCE_VALUES,
  ASSET_SORT_KEYS,
  ASSET_SOURCE_ORIGIN_VALUES,
  ASSET_SUBCATEGORY_VALUES,
  CLOUD_PROVIDER_VALUES,
  ENDPOINT_ARCH_VALUES,
  EXPECTATION_TYPE_VALUES,
  SUBCATEGORY_TO_CATEGORY,
} from './constants';
export type { AiTargetModality, AiTargetProvider, AssetCategory, AssetCriticality, AssetCriticalityRule, AssetIdentityProvider, AssetManualAttribute, AssetRelationKind, AssetRelationSource, AssetSortKey, AssetSourceOrigin, AssetSubcategory, CloudProvider, EndpointArch, EvidenceHistoryOrigin, EvidenceState, ExpectationType } from './constants';

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export type SupportingAssetExposure = 'internet_facing' | 'internal' | 'unknown';
export type DeclaredExposure = Exclude<SupportingAssetExposure, 'unknown'>;

export const ASSET_EVIDENCE_UNIQUE = 'asset_evidence_uq';
export const MANUAL_OBSERVATION_UNIQUE = 'asset_evidence_sources_manual_uq';
/**
 * The columns of `asset_evidence_uq`, in its order, each with its type: what the sync's upsert
 * conflicts on and dedupes by, and the order findings are locked in (`finding-lock-order.ts`).
 * `finding-lock-order.test.ts` checks it against the constraint.
 */
export const ASSET_EVIDENCE_KEY = [
  { column: 'supportingAssetId', type: 'uuid' },
  { column: 'definitionId', type: 'uuid' },
] as const;
export const TAG_NAME_UNIQUE = 'tags_tenant_name_uq';
const EVIDENCE_HISTORY_TENANT_FK = 'asset_evidence_history_evidence_tenant_fk';

/**
 * The canonical asset: one row per real machine, whatever number of connectors report it.
 * `name`/`exposure`/`categoryId`/`criticality`/`firstSeenAt`/`lastSeenAt` are derived values,
 * materialised here from `supportingAssetSources` by `reprojectSupportingAssets` so every
 * existing reader (CRQ, finding scores, dashboards) keeps reading the consolidated estate
 * without being rewritten. A value a user set by hand is recorded in
 * `supportingAssetManualValues` and outranks the derivation.
 */
export const supportingAssets = pgTable('supporting_assets', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name'),
  description: text('description'),
  ownerId: uuid('owner_id').references(() => users.id),
  /** Who set `owner_id`: `manual` (a person) or `resolved` (a push matched an owner name); null without an owner. */
  ownerSource: text('owner_source').$type<AssetOwnerSource>(),
  exposure: text('exposure').$type<SupportingAssetExposure>().notNull().default('unknown'),
  categoryId: text('category_id').notNull().$type<AssetCategory>(),
  subcategoryId: text('subcategory_id').$type<AssetSubcategory>(),
  criticality: text('criticality').notNull().default('unknown').$type<AssetCriticality>(),
  /** The id the customer's own system gave the asset (OpenAEV's `asset_external_reference`). */
  externalReference: text('external_reference'),
  /**
   * Two fields OpenAEV carries on the asset itself rather than on a category block, and shows in
   * its own generic Information card: the address a web-facing asset answers on, and the person an
   * identity asset stands for. Descriptive only — no matcher tier reads either, which is why they
   * live here rather than in a per-family property table.
   */
  url: text('url'),
  linkedPerson: text('linked_person'),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  /** A name deduced from the resolved properties, kept whether or not `name` is set; never a person's or a connector's own word. */
  derivedName: text('derived_name'),
  /**
   * The OpenCRQ markings the asset carries, by STIX id (CTEM marking parity, G2): a person reads it
   * only when they are cleared for all of them (`nativeMarkingPolicy`). Unmarked by default.
   */
  markingRefs: text('marking_refs').array().notNull().default(sql`'{}'::text[]`),
  /** What lists sort and search on: `name`, or the derived one when the asset has none. */
  displayName: text('display_name').generatedAlwaysAs(sql`coalesce(name, derived_name)`),
  /** `display_name` folded for search and order; a generated column cannot read another one, hence the repeated expression. */
  displayNameFolded: text('display_name_folded').generatedAlwaysAs(sql`fold_text(coalesce(name, derived_name))`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  // Redundant with the primary key, and what a composite foreign key naming the tenant can point at.
  unique('supporting_assets_id_tenant_id_uq').on(table.id, table.tenantId),
  // Every list of the estate is one tenant's, ordered by folded display name and tied on the id: the whole
  // order comes from this index instead of sorting the park.
  index('supporting_assets_tenant_display_name_idx').on(table.tenantId, table.displayNameFolded, sql`${table.displayName} collate "C"`, table.id),
]);

defineSecurityPolicies(supportingAssets, tenantIsolationPolicy, nativeMarkingPolicy);

/**
 * One row per connector reporting an asset. This table carries the identity that used to sit
 * on `supporting_assets` itself: `(tenantId, connectorId, sourceAssetId)` is the per-source key
 * ingestion upserts on, and the normalised identity columns are what the matcher in
 * `asset-identity.ts` reads to decide whether two observations describe the same machine.
 * A hand-created asset has no row here.
 */
export const supportingAssetSources = pgTable('supporting_asset_sources', {
  id: uuid('id').primaryKey(),
  supportingAssetId: uuid('supporting_asset_id').notNull().references(() => supportingAssets.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'set null' }),
  /**
   * What produced this row: a connector's own observation, or a person's manual entry.
   *
   * `connectorId IS NULL` cannot answer this: deleting a connector sets it null too (`onDelete:
   * 'set null'`), so a null `connectorId` reads the same for a hand-typed row and for an
   * observation whose connector no longer exists. Same reasoning as `EvidenceHistoryOrigin`.
   */
  origin: text('origin').notNull().default('connector').$type<AssetSourceOrigin>(),
  sourceAssetId: text('source_asset_id').notNull(),
  reportedName: text('reported_name'),
  reportedCategoryId: text('reported_category_id').notNull().$type<AssetCategory>(),
  reportedSubcategoryId: text('reported_subcategory_id').$type<AssetSubcategory>(),
  reportedDescription: text('reported_description'),
  reportedExposure: text('reported_exposure').$type<SupportingAssetExposure>().notNull().default('unknown'),
  reportedCriticality: text('reported_criticality').$type<AssetCriticality>().notNull().default('unknown'),
  /** The rule that produced `reportedCriticality`; null when the source states no reason, or no reading. */
  reportedCriticalityRule: text('reported_criticality_rule').$type<AssetCriticalityRule>(),
  /** The id the customer's own system gave the asset (OpenAEV's `asset_external_reference`) — the only cross-family identifier a source may report. */
  externalReference: text('external_reference'),
  reportedUrl: text('reported_url'),
  reportedLinkedPerson: text('reported_linked_person'),
  /**
   * The markings the source states on the asset, as STIX marking ids (CTEM marking parity, G4): an
   * OpenAEV asset's `asset_markings`, each resolved to the STIX id of its definition. The asset
   * carries the union of its sources' markings (`marking_refs`), so a source that restricts it
   * restricts the fused asset. Empty for a source that states none.
   */
  reportedMarkingRefs: text('reported_marking_refs').array().notNull().default(sql`'{}'::text[]`),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('supporting_asset_sources_tenant_source_uq').on(table.tenantId, table.connectorId, table.sourceAssetId).nullsNotDistinct(),
  index('supporting_asset_sources_asset_idx').on(table.supportingAssetId),
  index('supporting_asset_sources_tenant_source_asset_idx').on(table.tenantId, table.sourceAssetId),
  index('supporting_asset_sources_tenant_external_reference_idx').on(table.tenantId, table.externalReference),
  check('supporting_asset_sources_criticality_rule_ck', sql`${table.reportedCriticalityRule} IN (${literals(ASSET_CRITICALITY_RULE_VALUES)})`),
]);

// No marking policy: a read joins views.supportingAssets instead, a policy here measured far slower (domain-modules deep-dive).
defineSecurityPolicies(supportingAssetSources, tenantIsolationPolicy);

/**
 * What one connector observed about a `machine`-family asset: host, container workload, cloud
 * resource, mobile device, network device or IoT/OT device. One-to-one with its
 * `supportingAssetSources` row — `id` reuses that row's own id (see the migration) rather than a
 * freshly generated one, since the two are always written and read together.
 *
 * `tenantId` is denormalised from the parent row so this table can carry `tenantIsolationPolicy`
 * directly and keep its own tenant-scoped indexes, which is what the identity matcher queries.
 */
export const supportingAssetMachineProperties = pgTable('supporting_asset_machine_properties', {
  id: uuid('id').primaryKey(),
  // Explicit, short constraint names below: the default ones drizzle would generate share one
  // 63-character truncated prefix (table name + column name are both long) and collide in Postgres.
  supportingAssetSourceId: uuid('supporting_asset_source_id').notNull(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  // Identity, normalised at ingestion time (see normalization.ts): lower-cased hostname,
  // separator-stripped lower-cased MACs, denylisted values dropped before they reach here.
  hostname: text('hostname'),
  ipAddresses: text('ip_addresses').array(),
  macAddresses: text('mac_addresses').array(),
  /** The single address the connector last observed the asset reachable on — OpenAEV's `asset_seen_ip`, distinct from the full `ipAddresses` set. */
  seenIp: text('seen_ip'),
  hardwareUuid: text('hardware_uuid'),
  directoryDeviceId: text('directory_device_id'),
  cloudVmId: text('cloud_vm_id'),
  cloudResourceId: text('cloud_resource_id'),
  /**
   * What hosts a cloud resource, as OpenAEV's own *Cloud* card reads it. Descriptive, unlike the
   * two cloud ids above: thousands of assets share one provider and one region, so no matcher tier
   * reads them. They sit here because `cloud_resource` is a `machine`-family category and the
   * identifiers they describe are already on this row.
   */
  cloudProvider: text('cloud_provider').$type<CloudProvider>(),
  cloudNativeType: text('cloud_native_type'),
  cloudRegion: text('cloud_region'),
  platform: text('platform'),
  arch: text('arch').$type<EndpointArch>(),
  /** Hardware maker and product, as the connector words them: descriptive, no matcher tier reads either. */
  vendor: text('vendor'),
  model: text('model'),
  /** The release as people name it ("Windows 11 25H2"), beside the family `platform` the matcher reads. */
  operatingSystem: text('operating_system'),
  osVersion: text('os_version'),
  isEol: boolean('is_eol'),
  agentExternalReference: text('agent_external_reference'),
  agentExecutorType: text('agent_executor_type'),
}, (table) => [
  unique('supporting_asset_machine_properties_source_unique').on(table.supportingAssetSourceId),
  foreignKey({ name: 'supporting_asset_machine_properties_source_fk', columns: [table.supportingAssetSourceId], foreignColumns: [supportingAssetSources.id] }).onDelete('cascade'),
  index('supporting_asset_machine_properties_tenant_hostname_idx').on(table.tenantId, table.hostname),
  index('supporting_asset_machine_properties_tenant_hw_uuid_idx').on(table.tenantId, table.hardwareUuid),
  index('supporting_asset_machine_properties_tenant_agent_ref_idx').on(table.tenantId, table.agentExternalReference),
  index('supporting_asset_machine_properties_tenant_directory_device_idx').on(table.tenantId, table.directoryDeviceId),
  index('supporting_asset_machine_properties_tenant_cloud_vm_idx').on(table.tenantId, table.cloudVmId),
  index('supporting_asset_machine_properties_tenant_cloud_resource_idx').on(table.tenantId, table.cloudResourceId),
  // Probed once per MAC sent: a pending list would be read again by every probe.
  index('supporting_asset_machine_properties_macs_idx').using('gin', table.macAddresses).with({ fastupdate: false }),
]);

defineSecurityPolicies(supportingAssetMachineProperties, tenantIsolationPolicy);

/**
 * What one connector observed about an `ai_target`-family asset: an LLM model, AI
 * agent, MCP server or RAG pipeline. One-to-one with its `supportingAssetSources` row, on the same
 * id-reuse and denormalised-`tenantId` conventions as `supportingAssetMachineProperties`.
 */
export const supportingAssetAiTargetProperties = pgTable('supporting_asset_ai_target_properties', {
  id: uuid('id').primaryKey(),
  supportingAssetSourceId: uuid('supporting_asset_source_id').notNull(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  provider: text('provider').$type<AiTargetProvider>(),
  endpointUrl: text('endpoint_url'),
  /** `normalizeEndpointUrl(endpointUrl)`, stored rather than computed at read time so the matcher's index is built directly from it. */
  normalizedEndpointUrl: text('normalized_endpoint_url'),
  model: text('model'),
  modality: text('modality').$type<AiTargetModality>(),
  systemPrompt: text('system_prompt'),
}, (table) => [
  unique('supporting_asset_ai_target_properties_source_unique').on(table.supportingAssetSourceId),
  foreignKey({ name: 'supporting_asset_ai_target_properties_source_fk', columns: [table.supportingAssetSourceId], foreignColumns: [supportingAssetSources.id] }).onDelete('cascade'),
  index('supporting_asset_ai_target_properties_tenant_endpoint_idx').on(table.tenantId, table.normalizedEndpointUrl),
]);

defineSecurityPolicies(supportingAssetAiTargetProperties, tenantIsolationPolicy);

/**
 * What one connector observed about an `identity`-family asset: a user account, a service account,
 * a service principal or a managed identity. One-to-one with its `supportingAssetSources` row, on
 * the same id-reuse and denormalised-`tenantId` conventions as `supportingAssetMachineProperties`.
 *
 * The three identifier columns are kept beside the parent's `sourceAssetId` rather than derived
 * from it: that key is the Entra object id for a directory record and a SID for an account first
 * seen in a logon event, so only these columns let the matcher join the two shapes onto one asset.
 *
 * `department` and `jobTitle` are descriptive. No rule reads them — an identity's criticality is
 * technical privilege, and business role is a question this model does not answer.
 */
export const supportingAssetIdentityProperties = pgTable('supporting_asset_identity_properties', {
  id: uuid('id').primaryKey(),
  supportingAssetSourceId: uuid('supporting_asset_source_id').notNull(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  /** The Entra object id (`IdentityInfo.AccountObjectId`), absent on an account known only from logon events. */
  directoryObjectId: text('directory_object_id'),
  cloudSid: text('cloud_sid'),
  onPremSid: text('on_prem_sid'),
  userPrincipalName: text('user_principal_name'),
  accountDomain: text('account_domain'),
  accountName: text('account_name'),
  /** The vendor's own `IdentityInfo.Type`, kept verbatim: `subcategoryId` is the aligned vocabulary and this is the precision it rounds off. */
  directoryType: text('directory_type'),
  identityProvider: text('identity_provider').$type<AssetIdentityProvider>(),
  department: text('department'),
  jobTitle: text('job_title'),
  isEnabled: boolean('is_enabled'),
  assignedRoles: text('assigned_roles').array(),
  privilegedPimRoles: text('privileged_pim_roles').array(),
}, (table) => [
  unique('supporting_asset_identity_properties_source_unique').on(table.supportingAssetSourceId),
  foreignKey({ name: 'supporting_asset_identity_properties_source_fk', columns: [table.supportingAssetSourceId], foreignColumns: [supportingAssetSources.id] }).onDelete('cascade'),
  index('supporting_asset_identity_properties_tenant_object_idx').on(table.tenantId, table.directoryObjectId),
  index('supporting_asset_identity_properties_tenant_cloud_sid_idx').on(table.tenantId, table.cloudSid),
  index('supporting_asset_identity_properties_tenant_onprem_sid_idx').on(table.tenantId, table.onPremSid),
]);

defineSecurityPolicies(supportingAssetIdentityProperties, tenantIsolationPolicy);

/**
 * The canonical tag vocabulary, brought across rather than one row per asset: manual tagging and
 * filtering are the announced next step and both need a closed list to offer. Identity is the name
 * within the tenant: filtering on "production" must return everything tagged production
 * whatever reported it, which a per-reporter row could not do. What each reporter calls the tag,
 * and under what id, lives in `tagSources`.
 */
export const tags = pgTable('tags', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /**
   * The tag this one is merged into, nullable for a root. A merge only moves this pointer, so the
   * asset links and origins stay where they were and unmerging restores them exactly; readers
   * follow the pointer to the root. The cascade makes deleting a root delete what was merged into it.
   */
  mergedIntoTagId: uuid('merged_into_tag_id').references((): AnyPgColumn => tags.id, { onDelete: 'cascade' }),
  mergedAt: timestamp('merged_at', { withTimezone: true }),
}, (table) => [
  unique(TAG_NAME_UNIQUE).on(table.tenantId, table.name),
  // Redundant with the primary key, and what a composite foreign key naming the tenant can point at.
  unique('tags_id_tenant_id_uq').on(table.id, table.tenantId),
  index('tags_merged_into_idx').on(table.mergedIntoTagId),
  check('tags_merged_pair_ck', sql`(${table.mergedIntoTagId} IS NULL) = (${table.mergedAt} IS NULL)`),
]);

defineSecurityPolicies(tags, tenantIsolationPolicy);

/**
 * One row per origin of a canonical tag: a connector's own vocabulary entry, or a person's manual
 * tag (`connectorId` null). `sourceTagId` is the id that origin gives the tag — null for a manual
 * origin, which has none — and is what a resync matches on so a rename is resolved by splitting or
 * merging instead of creating a duplicate. `reportedColor` is the hex the origin reports, and is
 * what a chip paints: the newest origin reporting one wins, so a tag reads the same in both
 * products. It lives here rather than on the canonical row because two origins can disagree on it.
 */
export const tagSources = pgTable('tag_sources', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'set null' }),
  sourceTagId: text('source_tag_id'),
  reportedName: text('reported_name').notNull(),
  reportedColor: text('reported_color'),
  /**
   * True for the origin an XTM One push gave the tag (#3152, section 2): like a manual origin it has
   * no connector and no source-given id, and this flag is what tells the two apart, so a tag pushed
   * by XTM One reads as XTM One's and not as a person's.
   */
  pushedByXtmOne: boolean('pushed_by_xtm_one').notNull().default(false),
}, (table) => [
  // The id an origin gives a tag designates at most one canonical tag (invariant): a
  // second row for the same (connector, source tag id) would make the id-based lookup ambiguous.
  // A manual origin's null connectorId/sourceTagId never collides here — Postgres never considers
  // two NULLs equal in a unique index.
  unique('tag_sources_tenant_connector_source_uq').on(table.tenantId, table.connectorId, table.sourceTagId),
  // At most one manual origin and one XTM One origin per tag (invariant): both are identified by
  // having no source-given id, which survives its connector being deleted (connectorId is set null
  // then, but sourceTagId is untouched) — so a former connector origin never masquerades as manual here.
  uniqueIndex('tag_sources_manual_per_tag_uq').on(table.tagId, table.pushedByXtmOne).where(sql`${table.sourceTagId} IS NULL`),
  index('tag_sources_tag_idx').on(table.tagId),
]);

defineSecurityPolicies(tagSources, tenantIsolationPolicy);

/**
 * One row per **author** asserting a tag on an asset — not one per (asset, tag): two connectors
 * (or a connector and a person) can each assert the same tag on the same asset, and each keeps its
 * own row, or the second sync would overwrite the first's authorship on every run and a split could
 * not tell which asserter's link belongs on which resulting tag. `connectorId` is who
 * asserted it — null for a manual link — so a resync can replace only the links its own connector
 * made. A reader rendering an asset's tags dedupes on `tagId`: several authors of the same tag must
 * still show as one.
 */
export const supportingAssetTags = pgTable('supporting_asset_tags', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  tagId: uuid('tag_id').notNull(),
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'set null' }),
  /**
   * True for a link an XTM One push asserted (#3152, section 2): it has no connector either, and a
   * person's edit and an XTM One push each replace only their own links, never the other's.
   */
  pushedByXtmOne: boolean('pushed_by_xtm_one').notNull().default(false),
}, (table) => [
  // Nulls distinct (not `nullsNotDistinct`): connector deletion sets `connectorId` null here, and a
  // pre-existing manual link on the same (asset, tag) must not make that deletion fail on a unique
  // violation. The orphaned row and the manual one coexist until the next `setAssetTagsBatch` with no
  // connector sweeps both together.
  unique('supporting_asset_tags_asset_tag_connector_uq').on(table.supportingAssetId, table.tagId, table.connectorId, table.pushedByXtmOne),
  index('supporting_asset_tags_asset_idx').on(table.supportingAssetId),
  // The tag counts read a tag's assets across the tenant, in order, from this index alone.
  index('supporting_asset_tags_tenant_tag_idx').on(table.tenantId, table.tagId, table.supportingAssetId),
  foreignKey({
    name: 'supporting_asset_tags_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'supporting_asset_tags_tag_tenant_fk',
    columns: [table.tagId, table.tenantId],
    foreignColumns: [tags.id, tags.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(supportingAssetTags, tenantIsolationPolicy);

/** Who asserted an asset's membership of a group: a person, a connector's sync, or an XTM One push. */
export const ASSET_GROUP_MEMBER_SOURCE_VALUES = ['manual', 'connector', 'xtm_one'] as const;
export type AssetGroupMemberSource = typeof ASSET_GROUP_MEMBER_SOURCE_VALUES[number];

/**
 * A named set of supporting assets (#3152, section 2): OpenAEV's asset groups, and the groups an XTM
 * One push names. `connectorId` and `sourceGroupId` say which connector reported the group and under
 * what id, so a resync updates the same row instead of creating a duplicate; both are null for a group
 * a person or XTM One created, which is matched by `name` or `externalReference` instead.
 */
export const assetGroups = pgTable('asset_groups', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  /** The id the customer's own system gave the group, what an XTM One push matches on before the name. */
  externalReference: text('external_reference'),
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'set null' }),
  sourceGroupId: text('source_group_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  // Redundant with the primary key, and what a composite foreign key naming the tenant can point at.
  unique('asset_groups_id_tenant_id_uq').on(table.id, table.tenantId),
  // The id a connector gives a group designates at most one group; nulls stay distinct for the groups no connector reported.
  unique('asset_groups_tenant_connector_source_uq').on(table.tenantId, table.connectorId, table.sourceGroupId),
  index('asset_groups_tenant_name_idx').on(table.tenantId, table.name),
]);

defineSecurityPolicies(assetGroups, tenantIsolationPolicy);

/**
 * One row per author asserting an asset's static membership of a group, as `supportingAssetTags` keeps
 * one per author of a tag: a connector resync replaces only the rows of its own connector, so it never
 * removes a member a person or XTM One added. A dynamic OpenAEV group is stored with the members its
 * filter resolved at sync time, authored by that connector. A reader listing a group's members dedupes
 * on the asset.
 */
export const assetGroupMembers = pgTable('asset_group_members', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetGroupId: uuid('asset_group_id').notNull(),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  source: text('source').notNull().$type<AssetGroupMemberSource>(),
  /** The connector that asserted it, set exactly when `source` is `connector`; its rows go with it. */
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'cascade' }),
  /** The person who added it by hand, or on whose behalf XTM One pushed it; null for a connector. */
  authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  // One row per (group, asset, author): a manual or XTM One row has no connector, hence nulls not distinct.
  unique('asset_group_members_group_asset_author_uq').on(table.assetGroupId, table.supportingAssetId, table.source, table.connectorId).nullsNotDistinct(),
  index('asset_group_members_asset_idx').on(table.supportingAssetId),
  index('asset_group_members_tenant_group_idx').on(table.tenantId, table.assetGroupId, table.supportingAssetId),
  check('asset_group_members_source_ck', sql`${table.source} IN ('manual', 'connector', 'xtm_one')`),
  check('asset_group_members_connector_ck', sql`(${table.source} = 'connector') = (${table.connectorId} IS NOT NULL)`),
  foreignKey({
    name: 'asset_group_members_group_tenant_fk',
    columns: [table.assetGroupId, table.tenantId],
    foreignColumns: [assetGroups.id, assetGroups.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'asset_group_members_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(assetGroupMembers, tenantIsolationPolicy);

/**
 * A value a person set on a consolidated asset, outranking every resolution rule until the
 * asset is resynced with its connectors. One row per attribute the user has touched.
 */
export const supportingAssetManualValues = pgTable('supporting_asset_manual_values', {
  supportingAssetId: uuid('supporting_asset_id').notNull().references(() => supportingAssets.id, { onDelete: 'cascade' }),
  attribute: text('attribute').notNull().$type<AssetManualAttribute>(),
  /** The value the person set, stored here so resolution stays a pure function of its inputs. */
  value: text('value').notNull(),
  setByUserId: uuid('set_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.supportingAssetId, table.attribute] }),
]);

defineSecurityPolicies(supportingAssetManualValues, supportingAssetTenantIsolationPolicy);

/**
 * A link a connector observed between two assets, one row per (connector, from, to, kind). Both
 * ends are foreign keys on `(id, tenant_id)`, so a relation can never join two tenants' assets.
 * The connector owns its relations and reconciles them, which is why they go with it.
 */
export const supportingAssetRelations = pgTable('supporting_asset_relations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  fromAssetId: uuid('from_asset_id').notNull(),
  toAssetId: uuid('to_asset_id').notNull(),
  kind: text('kind').notNull().$type<AssetRelationKind>(),
  source: text('source').notNull().$type<AssetRelationSource>(),
  /** What showed the relation at its last report, when the source names one: the OpenAEV simulation of an attack-path hop. */
  evidenceRef: text('evidence_ref'),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
  lastReportedAt: timestamp('last_reported_at', { withTimezone: true }).notNull(),
}, (table) => [
  unique('supporting_asset_relations_uq').on(table.tenantId, table.connectorId, table.fromAssetId, table.toAssetId, table.kind),
  foreignKey({
    name: 'supporting_asset_relations_from_fk',
    columns: [table.fromAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'supporting_asset_relations_to_fk',
    columns: [table.toAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  check('supporting_asset_relations_kind_ck', sql`${table.kind} IN (${literals(ASSET_RELATION_KIND_VALUES)})`),
  check('supporting_asset_relations_source_ck', sql`${table.source} IN (${literals(ASSET_RELATION_SOURCE_VALUES)})`),
  index('supporting_asset_relations_from_idx').on(table.tenantId, table.fromAssetId),
  index('supporting_asset_relations_to_idx').on(table.tenantId, table.toAssetId),
]);

defineSecurityPolicies(supportingAssetRelations, tenantIsolationPolicy);

/**
 * The band a device takes from the identity it is assigned to, one below that identity's, written by
 * the criticality lift job alone and folded by every reprojection beside the connectors' readings.
 * The identity is not cascaded: a lift that vanished with it would leave the device's band lifted,
 * since nothing would reproject it, where a lift left behind is one the job sees and removes.
 */
export const supportingAssetCriticalityLifts = pgTable('supporting_asset_criticality_lifts', {
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  criticality: text('criticality').$type<AssetCriticality>().notNull(),
  fromAssetId: uuid('from_asset_id'),
}, (table) => [
  // `tenantId` leads, so the job's upsert can name the key as a certified `onConflictDoOverwrite` target.
  primaryKey({ name: 'supporting_asset_criticality_lifts_pk', columns: [table.tenantId, table.supportingAssetId] }),
  // The key leads with `tenantId`: a cascade from either asset is checked on its column alone.
  index('supporting_asset_criticality_lifts_asset_idx').on(table.supportingAssetId),
  index('supporting_asset_criticality_lifts_from_idx').on(table.fromAssetId),
  foreignKey({
    name: 'supporting_asset_criticality_lifts_asset_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  // On `id` alone, unlike the device's key: a composite `set null` would null `tenant_id` with it,
  // and Drizzle cannot name the one column `ON DELETE SET NULL (from_asset_id)` clears. Only the
  // job writes a lift, from relations whose two ends already share the tenant.
  foreignKey({
    name: 'supporting_asset_criticality_lifts_from_fk',
    columns: [table.fromAssetId],
    foreignColumns: [supportingAssets.id],
  }).onDelete('set null'),
]);

defineSecurityPolicies(supportingAssetCriticalityLifts, tenantIsolationPolicy);

/**
 * What a finding observes, once per tenant whatever number of assets carry it, filed by the batch
 * that writes the finding.
 */
export const findingDefinitions = pgTable('finding_definitions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull().$type<FindingDefinitionKind>(),
  /** The code, or when there is none the name folded (`findingDefinitionIdentifier`). */
  identifier: text('identifier').notNull(),
  code: text('code'),
  /** Taken from the finding that filed it: the first spelling of a weakness seen. */
  name: text('name').notNull(),
  /** The longer text of the message that filed it, when that message gave one. */
  description: text('description'),
  /** What a test tests, from the finding that filed it and never rewritten; null on any other kind. */
  testsTechniques: text('tests_techniques').array(),
  testsFunction: text('tests_function').$type<ExpectationFunction>(),
  testsFamily: text('tests_family'),
  /**
   * The cell an attack is recognized by: a control, then a function, a technique and a procedure, each
   * level below the function set only under the one above it. The control is null on an attack naming
   * none the catalogue holds. Null on any other kind.
   */
  attackCapabilityId: uuid('attack_capability_id').references(() => controlCapabilities.id),
  attackFunction: text('attack_function').$type<ExpectationFunction>(),
  attackTechnique: text('attack_technique'),
  /** The source's id of the procedure, prefixed by its tool, and the name shown for it. */
  attackProcedureId: text('attack_procedure_id'),
  attackProcedureName: text('attack_procedure_name'),
  /** A vulnerability's definition takes the id of its `cve` row: the purge of a CVE nothing carries takes its definition with it. */
  cveId: uuid('cve_id').generatedAlwaysAs(sql`CASE WHEN kind = 'vulnerability' THEN id END`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('finding_definitions_identity_uq').on(table.tenantId, table.kind, table.identifier),
  // Redundant with the primary key, and what a composite foreign key naming the tenant can point at.
  unique('finding_definitions_id_tenant_id_uq').on(table.id, table.tenantId),
  index('finding_definitions_cve_idx').on(table.cveId).where(sql`${table.cveId} IS NOT NULL`),
  check('finding_definitions_kind_ck', sql`${table.kind} IN (${literals(FINDING_DEFINITION_KIND_VALUES)})`),
  check('finding_definitions_description_ck', sql`char_length(${table.description}) <= ${sql.raw(String(FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH))}`),
  check('finding_definitions_tests_function_ck', sql`${table.testsFunction} IN (${literals(EXPECTATION_FUNCTION_VALUES)})`),
  check('finding_definitions_tests_ck', sql`${table.kind} IN (${literals(TEST_FINDING_KIND_VALUES)}) OR (${table.testsTechniques} IS NULL AND ${table.testsFunction} IS NULL AND ${table.testsFamily} IS NULL)`),
  check('finding_definitions_attack_function_ck', sql`${table.attackFunction} IN (${literals(EXPECTATION_FUNCTION_VALUES)})`),
  check('finding_definitions_attack_ck', sql`(${table.kind} = 'attack_simulation' OR num_nonnulls(${table.attackCapabilityId}, ${table.attackFunction}, ${table.attackTechnique}, ${table.attackProcedureId}, ${table.attackProcedureName}) = 0)
    AND (${table.attackTechnique} IS NULL OR ${table.attackFunction} IS NOT NULL)
    AND (${table.attackProcedureId} IS NULL OR ${table.attackTechnique} IS NOT NULL)
    AND (${table.attackProcedureId} IS NULL) = (${table.attackProcedureName} IS NULL)`),
  index('finding_definitions_attack_capability_idx').on(table.attackCapabilityId).where(sql`${table.attackCapabilityId} IS NOT NULL`),
  foreignKey({
    name: 'finding_definitions_cve_tenant_fk',
    columns: [table.cveId, table.tenantId],
    foreignColumns: [cve.id, cve.tenantId],
  }).onDelete('cascade'),
]);

// No marking policy: a definition carries none, and is read beside the findings that carry theirs.
defineSecurityPolicies(findingDefinitions, tenantIsolationPolicy);

/**
 * What a source last said a definition is: one row per source and tool behind it, replaced by that
 * source's latest message. A definition's own `description` stays what its first message said.
 */
export const findingDefinitionDescriptions = pgTable('finding_definition_descriptions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  definitionId: uuid('definition_id').notNull(),
  source: text('source').notNull().$type<ObservationSource>(),
  subSource: text('sub_source'),
  description: text('description').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('finding_definition_descriptions_uq').on(table.definitionId, table.source, table.subSource).nullsNotDistinct(),
  check('finding_definition_descriptions_description_ck', sql`char_length(${table.description}) <= ${sql.raw(String(FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH))}`),
  foreignKey({
    name: 'finding_definition_descriptions_definition_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }).onDelete('cascade'),
]);

// Read through the definition a caller already reads (`views.findingDefinitions`), never alone.
defineSecurityPolicies(findingDefinitionDescriptions, tenantIsolationPolicy);

export const assetEvidence = pgTable('asset_evidence', {
  id: uuid('id').primaryKey(),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  cveId: uuid('cve_id'),
  mitreTechniqueId: uuid('mitre_technique_id').references(() => mitreTechniques.id, { onDelete: 'cascade' }),
  // null when cveId is set; 'detection' or 'prevention' when mitreTechniqueId is set
  expectationType: text('expectation_type').$type<ExpectationType>(),
  /** The check that found the misconfiguration, set with its kind and on a misconfiguration only. */
  misconfigurationCheck: text('misconfiguration_check').$type<MisconfigurationCheck>(),
  misconfigurationKind: text('misconfiguration_kind').$type<MisconfigurationKind>(),
  /** The cell of an attack, as its definition holds it: the shape of the identity, see `asset_evidence_fk_exclusive_chk`. */
  attackCapabilityId: uuid('attack_capability_id').references(() => controlCapabilities.id),
  attackFunction: text('attack_function').$type<ExpectationFunction>(),
  attackTechnique: text('attack_technique'),
  attackProcedureId: text('attack_procedure_id'),
  /** A compliance check's name, folded as its definition's identifier is. */
  checkName: text('check_name'),
  /**
   * What the check named the defect in its own words, when its kind alone does not tell two defects
   * apart: the code, else the name, a source gave a `reported-weakness` finding. Null on every other finding.
   */
  misconfigurationDetail: text('misconfiguration_detail'),
  definitionId: uuid('definition_id').notNull(),
  securityPlatformType: text('security_platform_type'),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true }),
  /** The campaign the finding's test was first played in, by id and name, null on a defect. */
  sourceScenarioId: text('source_scenario_id'),
  sourceScenarioName: text('source_scenario_name'),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  /**
   * The OpenCRQ markings the finding carries, by STIX id (CTEM marking parity, G2): a person reads it
   * only when they are cleared for all of them and can read its supporting asset. Unmarked by default.
   */
  markingRefs: text('marking_refs').array().notNull().default(sql`'{}'::text[]`),
  /**
   * The finding's latest history row, re-derived from its whole history (`asset_evidence_derived_state`)
   * by `asset_evidence_history_refresh_state` after every insert into or delete from
   * `asset_evidence_history`: the state it is in, the date of that row, and when the state was entered
   * (a date `historyRowEnteredAt` computes with the same function, for one history list). A change of
   * cause alone moves the date, never the entry. A finding with no history reads the defaults.
   */
  currentState: text('current_state').notNull().default(DEFAULT_EVIDENCE_STATE).$type<EvidenceState>(),
  currentStateChangedAt: timestamp('current_state_changed_at', { withTimezone: true }).notNull().defaultNow(),
  currentStateSince: timestamp('current_state_since', { withTimezone: true }).notNull().defaultNow(),
  /**
   * Re-derived with the state above. The cause of the latest history row, null with no history: what
   * splits the dismissed state into the findings lists' states, on every row they filter and count.
   */
  currentStateOrigin: text('current_state_origin').$type<EvidenceHistoryOrigin>(),
  /**
   * Re-derived with the state above. How many times a source reported the finding exposed again after
   * a source had closed it: a run proving it held, or its silence. A repeated verdict writes no history
   * row, so a run does not count.
   */
  reappearanceCount: integer('reappearance_count').notNull().default(0),
  /**
   * The finding's latest test verdict (latest `recorded_at`, then `observed_at`, then `id` of
   * `asset_evidence_verdicts`), re-read by `asset_evidence_verdicts_refresh_latest` after every insert
   * into that table. Both are null while no line is logged: a finding a person entered holds the line
   * their entry logged until a source reports on it. The exposure alone is null when the latest test
   * could not tell.
   */
  latestVerdictExposed: boolean('latest_verdict_exposed'),
  latestVerdictObservedAt: timestamp('latest_verdict_observed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  // A finding is a CVE, a technique a defence was tested on, a misconfiguration, an attack on a cell
  // naming no technique, or a check by its name: exactly one of the five. A technique test that is an
  // attack's cell carries its function and technique twice, as the technique readers and as the cell,
  // and its control when the catalogue holds it.
  check(
    'asset_evidence_fk_exclusive_chk',
    sql`(${table.cveId} IS NOT NULL AND ${table.mitreTechniqueId} IS NULL AND ${table.expectationType} IS NULL AND ${table.misconfigurationCheck} IS NULL AND ${table.misconfigurationKind} IS NULL AND num_nonnulls(${table.attackCapabilityId}, ${table.attackFunction}, ${table.attackTechnique}, ${table.attackProcedureId}, ${table.checkName}) = 0)
    OR (${table.cveId} IS NULL AND ${table.mitreTechniqueId} IS NOT NULL AND ${table.expectationType} IS NOT NULL AND ${table.misconfigurationCheck} IS NULL AND ${table.misconfigurationKind} IS NULL AND ${table.checkName} IS NULL
      AND (num_nonnulls(${table.attackCapabilityId}, ${table.attackFunction}, ${table.attackTechnique}, ${table.attackProcedureId}) = 0
        OR (${table.attackFunction} IS NOT NULL AND ${table.attackTechnique} IS NOT NULL)))
    OR (${table.cveId} IS NULL AND ${table.mitreTechniqueId} IS NULL AND ${table.expectationType} IS NULL AND ${table.misconfigurationCheck} IS NOT NULL AND ${table.misconfigurationKind} IS NOT NULL AND num_nonnulls(${table.attackCapabilityId}, ${table.attackFunction}, ${table.attackTechnique}, ${table.attackProcedureId}, ${table.checkName}) = 0)
    OR (num_nonnulls(${table.cveId}, ${table.mitreTechniqueId}, ${table.expectationType}, ${table.misconfigurationCheck}, ${table.misconfigurationKind}, ${table.misconfigurationDetail}, ${table.attackTechnique}, ${table.attackProcedureId}, ${table.checkName}) = 0
      AND ${table.attackCapabilityId} IS NOT NULL)
    OR (num_nonnulls(${table.cveId}, ${table.mitreTechniqueId}, ${table.expectationType}, ${table.misconfigurationCheck}, ${table.misconfigurationKind}, ${table.misconfigurationDetail}, ${table.attackCapabilityId}, ${table.attackFunction}, ${table.attackTechnique}, ${table.attackProcedureId}) = 0
      AND ${table.checkName} IS NOT NULL)`,
  ),
  check('asset_evidence_attack_function_ck', sql`${table.attackFunction} IN (${literals(EXPECTATION_FUNCTION_VALUES)})`),
  // A scenario or a connector is an observation of the finding, never a finding of its own.
  unique(ASSET_EVIDENCE_UNIQUE).on(table.supportingAssetId, table.definitionId),
  // The CVE and technique pages read the findings of one flaw. A CVE row belongs to one tenant; a
  // technique is shared by every tenant, hence the tenant beside it. They prefix the state indexes
  // below and stay: a count of one flaw's findings reads them, and is dearer on the wider ones.
  index('asset_evidence_cve_idx').on(table.cveId).where(sql`${table.cveId} IS NOT NULL`),
  index('asset_evidence_technique_tenant_idx').on(table.mitreTechniqueId, table.tenantId).where(sql`${table.mitreTechniqueId} IS NOT NULL`),
  // A unique finding's members are looked up by its technique and expectation type, which the unique key above leads with the asset.
  index('asset_evidence_technique_expectation_idx').on(table.mitreTechniqueId, table.expectationType),
  // The affected-assets pages cut a page of one flaw's findings in the order of its state or of its
  // last change. The id closes each key, so a backward scan serves the descending order too.
  index('asset_evidence_cve_state_idx').on(table.cveId, table.currentState, table.id).where(sql`${table.cveId} IS NOT NULL`),
  index('asset_evidence_cve_changed_idx').on(table.cveId, table.currentStateChangedAt, table.id).where(sql`${table.cveId} IS NOT NULL`),
  index('asset_evidence_technique_state_idx').on(table.mitreTechniqueId, table.tenantId, table.currentState, table.id).where(sql`${table.mitreTechniqueId} IS NOT NULL`),
  // A tenant's findings read whole: the finding's asset rule names no tenant, so no index of the
  // asset leads to them, and a small tenant would otherwise scan every tenant's findings.
  index('asset_evidence_tenant_idx').on(table.tenantId, table.id),
  // The findings list narrowed to misconfigurations, which no flaw table indexes.
  index('asset_evidence_misconfiguration_tenant_idx').on(table.tenantId, table.misconfigurationKind).where(sql`${table.misconfigurationKind} IS NOT NULL`),
  index('asset_evidence_attack_capability_idx').on(table.attackCapabilityId).where(sql`${table.attackCapabilityId} IS NOT NULL`),
  index('asset_evidence_technique_changed_idx').on(table.mitreTechniqueId, table.tenantId, table.currentStateChangedAt, table.id).where(sql`${table.mitreTechniqueId} IS NOT NULL`),
  // Redundant with the primary key, and what a composite foreign key naming the tenant can point at.
  unique('asset_evidence_id_tenant_id_uq').on(table.id, table.tenantId),
  foreignKey({
    name: 'asset_evidence_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'asset_evidence_cve_tenant_fk',
    columns: [table.cveId, table.tenantId],
    foreignColumns: [cve.id, cve.tenantId],
  }).onDelete('cascade'),
  index('asset_evidence_definition_idx').on(table.definitionId),
  foreignKey({
    name: 'asset_evidence_definition_tenant_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }),
]);

// A finding carries its own markings and follows its asset's (CTEM marking parity, G2 slice 3c).
defineSecurityPolicies(assetEvidence, tenantIsolationPolicy, nativeMarkingPolicy, supportingAssetMarkingPolicy);

/**
 * One observation of a finding by one source: a connector, an XTM One push, or the person who added
 * the finding by hand (`origin` `manual`, one row carrying its author), with its own first seen, last
 * seen and reported severity, per CAP-4/CAP-5.
 */
export const assetEvidenceSources = pgTable('asset_evidence_sources', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceId: uuid('asset_evidence_id').notNull(),
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'set null' }),
  /**
   * Stable across replays, unlike the ids OpenAEV hands out: a scenario rerun builds new injects,
   * so its `finding_id` and `inject_expectation_id` change every time and would insert a new row
   * here instead of refreshing this one.
   */
  sourceFindingId: text('source_finding_id'),
  /**
   * Who reports it: a connector of this instance, an XTM One push (no connector, `sourceFindingId`
   * `xtm_one:<source>:<XTM One finding id>`), which stands until XTM One withdraws it, or a person.
   */
  origin: text('origin').notNull().default('connector').$type<EvidenceSourceOrigin>(),
  source: text('source').notNull().$type<ObservationSource>(),
  /** Written by the source's own messages, and closed from its silence only by its statement. */
  status: text('status').notNull().default('open').$type<ObservationStatus>(),
  /** On a test's observation only: `is_exposed` is its exposure read by `exposureOf`, false on a warning. */
  result: text('result').$type<ObservationResult>(),
  /** When the source made the observation: `evaluatedAt`, or the sync that sent it when the source dates none. */
  observedAt: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
  /** The person who added the finding by hand, on its `manual` observation only. */
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  /** The message's sub-source: the tool behind its source (`tenable` behind XTM One, `tls-pqc` behind OpenAEV), null when it names none. */
  subSource: text('sub_source'),
  /** Whether the source reads installed versions, so its look at the asset counts as patch coverage. */
  readsVersion: boolean('reads_version').notNull().default(false),
  /** When XTM One withdrew its report: the source then no longer stands behind any verdict. */
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  /**
   * Which repeated probe made this assertion, the scope a statement names: the scenario for
   * OpenAEV, empty for a connector whose sync walks an asset whole. An XTM One push takes its
   * `subSource`, which groups a scanner's observations.
   */
  scope: text('scope').notNull().default(''),
  /**
   * What this connector last asserted, which the canonical state aggregates: a source that says
   * the finding is gone must not be confused with one that stopped talking about it, and only the
   * first is an assertion the connector stands behind.
   */
  isExposed: boolean('is_exposed').notNull().default(true),
  /** The connector's own wording of that verdict, which the history row it causes carries. */
  reason: text('reason'),
  /** Where the source shows its result, as its latest message gave it: every link to the source on screen is this one. */
  link: text('link'),
  /**
   * The campaign a test was played in, part of the observation's key: one test played in two
   * campaigns is two observations. Null when the message names none.
   */
  campaignId: text('campaign_id'),
  /** The campaign's name as the latest message gave it. */
  campaignName: text('campaign_name'),
  reportedDescription: text('reported_description'),
  reportedSeverity: text('reported_severity'),
  severityLevel: text('severity_level').$type<ObservationSeverityLevel>(),
  cvssScore: doublePrecision('cvss_score'),
  remediation: text('remediation'),
  tags: text('tags').array(),
  /** Shown with the source, read by no computation, as are the next three. */
  reportedCweIds: text('reported_cwe_ids').array(),
  /** The version the source saw on the asset, as it wrote it: no product name comes with it to file it as software. */
  installedVersion: text('installed_version'),
  fixedVersion: text('fixed_version'),
  /** Null when the source does not say. */
  fixAvailable: boolean('fix_available'),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  /** The sync clock, unlike `lastSeenAt` which carries the connector's own observation time. */
  lastReportedAt: timestamp('last_reported_at', { withTimezone: true }).notNull().defaultNow(),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('asset_evidence_sources_uq').on(table.assetEvidenceId, table.connectorId, table.sourceFindingId, table.campaignId).nullsNotDistinct(),
  // How a message finds the observation its id is bound to, whichever finding it sits on.
  index('asset_evidence_sources_tenant_source_finding_idx').on(table.tenantId, table.source, table.sourceFindingId),
  check('asset_evidence_sources_origin_ck', sql`${table.origin} IN (${literals(EVIDENCE_SOURCE_ORIGIN_VALUES)})`),
  check('asset_evidence_sources_pushed_ck', sql`${table.origin} = 'connector' OR ${table.connectorId} IS NULL`),
  check('asset_evidence_sources_status_ck', sql`${table.status} IN (${literals(OBSERVATION_STATUS_VALUES)})`),
  check('asset_evidence_sources_result_ck', sql`${table.result} IN (${literals(OBSERVATION_RESULT_VALUES)})`),
  check('asset_evidence_sources_reported_description_ck', sql`char_length(${table.reportedDescription}) <= ${sql.raw(String(FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH))}`),
  check('asset_evidence_sources_reported_cwe_ids_ck', sql`cardinality(${table.reportedCweIds}) <= ${sql.raw(String(REPORTED_CWE_IDS_MAX))}`),
  check('asset_evidence_sources_severity_level_ck', sql`${table.severityLevel} IN (${literals(OBSERVATION_SEVERITY_LEVELS)})`),
  check('asset_evidence_sources_cvss_score_ck', sql`${table.cvssScore} BETWEEN 0 AND ${sql.raw(String(OBSERVATION_CVSS_MAX))}`),
  index('asset_evidence_sources_created_by_idx').on(table.createdBy).where(sql`${table.createdBy} IS NOT NULL`),
  // Redundant with the primary key, and what a composite foreign key naming the tenant can point at.
  unique('asset_evidence_sources_id_tenant_id_uq').on(table.id, table.tenantId),
  // The tenant-wide reads count and join a tenant's findings from this index alone.
  index('asset_evidence_sources_tenant_evidence_idx').on(table.tenantId, table.assetEvidenceId),
  // A finding holds one observation entered by hand, whoever entered it, and a read telling entries apart finds them here.
  uniqueIndex(MANUAL_OBSERVATION_UNIQUE).on(table.tenantId, table.assetEvidenceId).where(sql`${table.origin} = 'manual'`),
  foreignKey({
    name: 'asset_evidence_sources_evidence_tenant_fk',
    columns: [table.assetEvidenceId, table.tenantId],
    foreignColumns: [assetEvidence.id, assetEvidence.tenantId],
  }).onDelete('cascade'),
]);

// No marking policy: a read joins views.assetEvidence instead, a policy here measured far slower (domain-modules deep-dive).
defineSecurityPolicies(assetEvidenceSources, tenantIsolationPolicy);

/** One row per product version a source names as carrying its finding. A source naming no software has none. */
export const assetEvidenceSourceSoftware = pgTable('asset_evidence_source_software', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  vendor: text('vendor'),
  name: text('name').notNull(),
  version: text('version').notNull(),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_source_software_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  unique('asset_evidence_source_software_uq')
    .on(table.assetEvidenceSourceId, table.vendor, table.name, table.version)
    .nullsNotDistinct(),
]);

defineSecurityPolicies(assetEvidenceSourceSoftware, tenantIsolationPolicy);

/**
 * What the source says about the observation beyond the contract, one row per entry of its last
 * message, in the order it sent them. Read by no computation: a port, a protocol or an agent is shown
 * on its observation and names, groups or counts nothing.
 */
export const assetEvidenceSourceMetadata = pgTable('asset_evidence_source_metadata', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  position: integer('position').notNull(),
  label: text('label').notNull(),
  /** The value as text, read back through `type`. */
  value: text('value').notNull(),
  type: text('type').notNull().$type<ObservationMetadataType>(),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_source_metadata_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  unique('asset_evidence_source_metadata_label_uq').on(table.assetEvidenceSourceId, table.label),
  check('asset_evidence_source_metadata_type_ck', sql`${table.type} IN (${literals(OBSERVATION_METADATA_TYPES)})`),
]);

defineSecurityPolicies(assetEvidenceSourceMetadata, tenantIsolationPolicy);

/**
 * One line per change of what an observation says, each value as `encodeJournalValue` writes it, and
 * one line with no field for its first message. The sender has no foreign key: deleting a person or an
 * account would otherwise rewrite the line.
 */
export const assetEvidenceSourceEvents = pgTable('asset_evidence_source_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  /** Null on a line naming only its sender (`SENDER_LINE`). */
  field: text('field').$type<ObservationJournalField>(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  userId: uuid('user_id'),
  serviceAccountId: uuid('service_account_id'),
  /** The date of the message, or of the closing, reopening or merge that wrote the line. */
  observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
  /** The observation a fold handed this line over from, the one it was written for. */
  handedOverFrom: uuid('handed_over_from'),
  createdAt: journalCreatedAt(),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_source_events_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  index('asset_evidence_source_events_source_idx').on(table.assetEvidenceSourceId, table.createdAt, table.id),
  check('asset_evidence_source_events_one_actor_ck', sql`num_nonnulls(${table.userId}, ${table.serviceAccountId}) = 1`),
  check('asset_evidence_source_events_field_ck', sql`${table.field} IN (${literals(OBSERVATION_JOURNAL_FIELD_VALUES)})`),
  check('asset_evidence_source_events_sender_line_ck', sql`${table.field} IS NOT NULL OR (${table.oldValue} IS NULL AND ${table.newValue} IS NULL)`),
]);

defineSecurityPolicies(assetEvidenceSourceEvents, tenantIsolationPolicy);

/**
 * What an observation's last message says a bad outcome touches, one row per control or layer and
 * per technique opened through one. Read by `apply_mapping_rules` while the observation is open.
 */
export const assetEvidenceSourceEffects = pgTable('asset_evidence_source_effects', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  function: text('function').$type<CatalogueEdgeFunction>(),
  /** The procedure an attack played on the technique, by its source's id, and the role the technique takes. */
  procedureId: text('procedure_id'),
  techniqueRole: text('technique_role').$type<TechniqueRole>(),
  /** On the control or layer row of a test only: a pass speaks for `reach` of its asset. */
  measures: boolean('measures').notNull().default(false),
  reach: doublePrecision('reach'),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_source_effects_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  unique('asset_evidence_source_effects_value_uq')
    .on(table.assetEvidenceSourceId, table.capabilityId, table.techniqueExternalId, table.function, table.procedureId, table.techniqueRole)
    .nullsNotDistinct(),
  index('asset_evidence_source_effects_capability_idx').on(table.capabilityId),
  // What lets an update of observations skip the mapping when its tenant holds no effects at all.
  index('asset_evidence_source_effects_tenant_idx').on(table.tenantId),
  check('asset_evidence_source_effects_function_ck', sql`${table.function} IN (${literals(CATALOGUE_EDGE_FUNCTIONS)})`),
  check('asset_evidence_source_effects_technique_ck', sql`(${table.techniqueExternalId} IS NULL) = (${table.function} IS NULL)`),
  check('asset_evidence_source_effects_technique_role_ck', sql`${table.techniqueRole} IN (${literals(TECHNIQUE_ROLE_VALUES)})`),
  check('asset_evidence_source_effects_procedure_ck', sql`(${table.procedureId} IS NULL AND ${table.techniqueRole} IS NULL) OR ${table.techniqueExternalId} IS NOT NULL`),
  check('asset_evidence_source_effects_reach_ck', sql`CASE WHEN ${table.measures} THEN ${table.techniqueExternalId} IS NULL AND coalesce(${table.reach} BETWEEN 0 AND 1, false) ELSE ${table.reach} IS NULL END`),
]);

defineSecurityPolicies(assetEvidenceSourceEffects, tenantIsolationPolicy);

/**
 * The techniques an observation's last message names, each with the role it takes in what the
 * finding touches. Kept and shown: no computation reads them.
 */
export const assetEvidenceSourceTechniques = pgTable('asset_evidence_source_techniques', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  techniqueExternalId: text('technique_external_id').notNull(),
  role: text('role').notNull().$type<TechniqueRole>(),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_source_techniques_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  unique('asset_evidence_source_techniques_uq').on(table.assetEvidenceSourceId, table.techniqueExternalId, table.role),
  index('asset_evidence_source_techniques_tenant_idx').on(table.tenantId),
  check('asset_evidence_source_techniques_role_ck', sql`${table.role} IN (${literals(TECHNIQUE_ROLE_VALUES)})`),
]);

defineSecurityPolicies(assetEvidenceSourceTechniques, tenantIsolationPolicy);

/**
 * The recommendations of a standard a check's last message says it covers, by the standard's name, the
 * recommendation's id and the standard's version. Kept and shown: no computation reads them, since a
 * new version of a standard renumbers its recommendations without changing the check.
 */
export const assetEvidenceSourceStandards = pgTable('asset_evidence_source_standards', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  name: text('name').notNull(),
  standardId: text('standard_id').notNull(),
  version: text('version'),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_source_standards_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  unique('asset_evidence_source_standards_uq').on(table.assetEvidenceSourceId, table.name, table.standardId, table.version).nullsNotDistinct(),
  index('asset_evidence_source_standards_tenant_idx').on(table.tenantId),
]);

defineSecurityPolicies(assetEvidenceSourceStandards, tenantIsolationPolicy);

/**
 * What the mapping rules enabled when an observation's last message entered added to it, one row per
 * control or layer and per technique opened through one, apart from what its source declared. A row
 * outlives its rule, whose id and name it keeps as they were.
 */
export const observationRuleEffects = pgTable('observation_rule_effects', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceSourceId: uuid('asset_evidence_source_id').notNull(),
  ruleId: uuid('rule_id').notNull(),
  ruleName: text('rule_name').notNull(),
  /** A `replace` rule sets aside what the observation's source declared, for as long as the row stands. */
  ruleMode: text('rule_mode').notNull().$type<MappingRuleMode>(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  function: text('function').$type<CatalogueEdgeFunction>(),
  /** The procedure an attack played on the technique, by its source's id, and the role the technique takes. */
  procedureId: text('procedure_id'),
  techniqueRole: text('technique_role').$type<TechniqueRole>(),
  measures: boolean('measures').notNull().default(false),
  reach: doublePrecision('reach'),
}, (table) => [
  foreignKey({
    name: 'observation_rule_effects_source_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }).onDelete('cascade'),
  unique('observation_rule_effects_value_uq')
    .on(table.assetEvidenceSourceId, table.ruleId, table.capabilityId, table.techniqueExternalId, table.function, table.procedureId, table.techniqueRole)
    .nullsNotDistinct(),
  index('observation_rule_effects_capability_idx').on(table.capabilityId),
  // What lets an update of observations skip the mapping when its tenant holds no effects at all.
  index('observation_rule_effects_tenant_idx').on(table.tenantId),
  check('observation_rule_effects_mode_ck', sql`${table.ruleMode} IN (${literals(MAPPING_RULE_MODES)})`),
  check('observation_rule_effects_function_ck', sql`${table.function} IN (${literals(CATALOGUE_EDGE_FUNCTIONS)})`),
  check('observation_rule_effects_technique_ck', sql`(${table.techniqueExternalId} IS NULL) = (${table.function} IS NULL)`),
  check('observation_rule_effects_technique_role_ck', sql`${table.techniqueRole} IN (${literals(TECHNIQUE_ROLE_VALUES)})`),
  check('observation_rule_effects_procedure_ck', sql`(${table.procedureId} IS NULL AND ${table.techniqueRole} IS NULL) OR ${table.techniqueExternalId} IS NOT NULL`),
  check('observation_rule_effects_reach_ck', sql`CASE WHEN ${table.measures} THEN ${table.techniqueExternalId} IS NULL AND coalesce(${table.reach} BETWEEN 0 AND 1, false) ELSE ${table.reach} IS NULL END`),
]);

defineSecurityPolicies(observationRuleEffects, tenantIsolationPolicy);

/**
 * Who may send observations, and whether it sends its closings itself: a connector of this
 * instance, written with it by `integration_settings_register_finding_source`, a push identity,
 * written at its first push, or an outside source a person registers, whose service account alone
 * authenticates it.
 */
export const findingSourceRegistrations = pgTable('finding_source_registrations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id'),
  pushIdentity: text('push_identity').$type<FindingSourcePushIdentity>(),
  source: text('source').notNull().$type<ObservationSource>(),
  /** The source sends its closings, and never a statement. */
  closesItself: boolean('closes_itself').notNull(),
  /** The account an outside source calls with, or the one XTM One first pushed with. */
  serviceAccountId: uuid('service_account_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('finding_source_registrations_connector_uq').on(table.tenantId, table.connectorId),
  unique('finding_source_registrations_push_identity_uq').on(table.tenantId, table.pushIdentity),
  unique('finding_source_registrations_service_account_uq').on(table.tenantId, table.serviceAccountId),
  // Redundant with the primary key, and what the composite foreign keys of a source's activity point at.
  unique('finding_source_registrations_id_tenant_id_uq').on(table.id, table.tenantId),
  // Two connections of one type are one source, but a source no connector sends is registered once.
  uniqueIndex('finding_source_registrations_source_uq').on(table.tenantId, table.source).where(sql`${table.connectorId} IS NULL`),
  check('finding_source_registrations_sender_ck', sql`(${table.connectorId} IS NULL) <> (${table.pushIdentity} IS NULL AND ${table.serviceAccountId} IS NULL)`),
  check('finding_source_registrations_push_identity_ck', sql`${table.pushIdentity} IN (${literals(FINDING_SOURCE_PUSH_IDENTITY_VALUES)})`),
  foreignKey({
    name: 'finding_source_registrations_connector_tenant_fk',
    columns: [table.connectorId, table.tenantId],
    foreignColumns: [integrationSettings.id, integrationSettings.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'finding_source_registrations_service_account_tenant_fk',
    columns: [table.serviceAccountId, table.tenantId],
    foreignColumns: [serviceAccounts.id, serviceAccounts.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(findingSourceRegistrations, tenantIsolationPolicy);

/**
 * The asset an outside source's own id for it was matched to, once, by the hints of a message: its
 * later messages are resolved by the id alone, whatever their hints. Kept apart from
 * `supporting_asset_sources`, since an outside source reports nothing of the asset itself.
 */
export const findingSourceAssetPairings = pgTable('finding_source_asset_pairings', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  registrationId: uuid('registration_id').notNull(),
  sourceAssetId: text('source_asset_id').notNull(),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('finding_source_asset_pairings_source_asset_uq').on(table.tenantId, table.registrationId, table.sourceAssetId),
  index('finding_source_asset_pairings_asset_idx').on(table.supportingAssetId, table.tenantId),
  check('finding_source_asset_pairings_source_asset_id_ck', sql`octet_length(${table.sourceAssetId}) <= ${sql.raw(String(OBSERVATION_SOURCE_ASSET_ID_MAX_BYTES))}`),
  foreignKey({
    name: 'finding_source_asset_pairings_registration_tenant_fk',
    columns: [table.registrationId, table.tenantId],
    foreignColumns: [findingSourceRegistrations.id, findingSourceRegistrations.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'finding_source_asset_pairings_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(findingSourceAssetPairings, tenantIsolationPolicy);

/**
 * When a connector last walked one asset's findings whole, which is what turns its silence about a
 * finding into evidence that the finding is gone. A run does not always walk the whole estate —
 * OpenAEV mostly reads the observations changed since its cursor — so this is recorded per asset
 * and never per connector. The scope splits it further where a run only probes part of an asset:
 * an OpenAEV scenario says nothing about what another scenario found, so it enumerates under its
 * own scenario id.
 */
export const assetEnumerations = pgTable('asset_enumerations', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  supportingAssetId: uuid('supporting_asset_id').notNull().references(() => supportingAssets.id, { onDelete: 'cascade' }),
  scope: text('scope').notNull().default(''),
  lastReportedAt: timestamp('last_reported_at', { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.connectorId, table.supportingAssetId, table.scope] }),
  // The primary key leads with the connector, so it cannot serve the cascade from a deleted asset.
  index('asset_enumerations_supporting_asset_idx').on(table.supportingAssetId),
]);

defineSecurityPolicies(assetEnumerations, tenantIsolationPolicy);

/**
 * A finding's state, one row per change of its state or cause. A row is dated when the change was
 * learned, never back-dated: a history once shown is never rewritten.
 */
export const assetEvidenceHistory = pgTable('asset_evidence_history', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceId: uuid('asset_evidence_id').notNull(),
  stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull(),
  /**
   * When the test behind a sync row was made, which a late result puts before `stateChangedAt`.
   * Null on a person's row and a handover, which no test caused.
   */
  observedAt: timestamp('observed_at', { withTimezone: true }),
  state: text('state').notNull().$type<EvidenceState>(),
  /** The free-text rationale, mandatory when a person sets a finding aside and never a code. */
  reason: text('reason'),
  /** Set only on a dismissed row a person wrote; a connector verdict carries neither half. */
  dismissalType: text('dismissal_type').$type<DismissalType>(),
  dismissalReasonCode: text('dismissal_reason_code').$type<DismissalReasonCode>(),
  changedByUserId: uuid('changed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  origin: text('origin').notNull().$type<EvidenceHistoryOrigin>(),
  /**
   * The observation a row came from when its finding was merged into another: a finding's rows read
   * apart from the other merged findings' when counting its reappearances and replaying its past. Null
   * on every other row.
   */
  assetEvidenceSourceId: uuid('asset_evidence_source_id'),
}, (table) => [
  foreignKey({
    name: EVIDENCE_HISTORY_TENANT_FK,
    columns: [table.assetEvidenceId, table.tenantId],
    foreignColumns: [assetEvidence.id, assetEvidence.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'asset_evidence_history_source_tenant_fk',
    columns: [table.assetEvidenceSourceId, table.tenantId],
    foreignColumns: [assetEvidenceSources.id, assetEvidenceSources.tenantId],
  }),
  index('asset_evidence_history_tenant_source_idx').on(table.tenantId, table.assetEvidenceSourceId).where(sql`${table.assetEvidenceSourceId} IS NOT NULL`),
  // Leads with the tenant the views filter on, and holds every column the tenant-wide reads take, so
  // they read the index alone rather than a finding's rows scattered across the heap.
  index('asset_evidence_history_tenant_evidence_idx')
    .on(table.tenantId, table.assetEvidenceId, table.stateChangedAt.desc().nullsFirst(), table.id.desc().nullsFirst(), table.state, table.origin, table.observedAt),
]);

defineSecurityPolicies(assetEvidenceHistory, tenantIsolationPolicy);

/**
 * The test results behind a finding, one row each time one of its sources changed verdict, and on a
 * check one row per run: what control validation, the test tallies and the proven posture measure,
 * apart from the state the history derives from the sources. A late result older than its source's
 * current verdict is not logged.
 */
export const assetEvidenceVerdicts = pgTable('asset_evidence_verdicts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  assetEvidenceId: uuid('asset_evidence_id').notNull(),
  /** Null on a verdict logged before sources were told apart, and once the connector is deleted. */
  connectorId: uuid('connector_id').references(() => integrationSettings.id, { onDelete: 'set null' }),
  sourceFindingId: text('source_finding_id'),
  /** Null for a test that ran and could not tell (`warning`), which argues for no state. */
  isExposed: boolean('is_exposed'),
  /** When the test was made. */
  observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
  /** When the sync delivered it: what a reading of the past at a given instant filters on. */
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  /** The campaign of the observation the verdict comes from, null when it names none. */
  campaignId: text('campaign_id'),
}, (table) => [
  foreignKey({
    name: 'asset_evidence_verdicts_evidence_tenant_fk',
    columns: [table.assetEvidenceId, table.tenantId],
    foreignColumns: [assetEvidence.id, assetEvidence.tenantId],
  }).onDelete('cascade'),
  index('asset_evidence_verdicts_evidence_recorded_idx')
    .on(table.assetEvidenceId, table.recordedAt.desc().nullsFirst()),
  // A check's latest run, by when its test was made.
  index('asset_evidence_verdicts_evidence_observed_idx').on(table.assetEvidenceId, table.observedAt.desc().nullsFirst(), table.recordedAt.desc().nullsFirst(), table.id.desc().nullsFirst()),
]);

defineSecurityPolicies(assetEvidenceVerdicts, tenantIsolationPolicy);
