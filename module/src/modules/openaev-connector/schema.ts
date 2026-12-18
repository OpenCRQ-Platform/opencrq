import { sql } from 'drizzle-orm';
import { boolean, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { integrationSettings } from '../integration-settings/schema';
import { supportingAssets } from '../supporting-assets/schema';
import { tenants } from '../tenants';

/** What a finished vulnerability scan found on an asset: nothing (`clean`), or at least one vulnerability (`findings`). */
const SCAN_RESULTS = ['clean', 'findings'] as const;
export type ScanResult = (typeof SCAN_RESULTS)[number];

export const OPENAEV_STREAMS = ['attack', 'vulnerability'] as const;
export type OpenaevStream = (typeof OPENAEV_STREAMS)[number];

/**
 * The finished `tls-pqc` checks, read through the inject routes rather than a snapshot stream: its
 * row's cursor is the instant the last completed reading started, which a fallback off the snapshot
 * routes keeps.
 */
export const TLS_PQC_STREAM = 'tls-pqc';
export type OpenaevSyncStreamName = OpenaevStream | typeof TLS_PQC_STREAM;

export const isOpenaevSnapshotStream = (stream: OpenaevSyncStreamName): stream is OpenaevStream => stream !== TLS_PQC_STREAM;

// One row per (connector, OpenAEV tenant, snapshot stream): where the differential read resumes and
// where the weekly full walk stands. The three walk timestamps are the full walk's only memory, so it
// survives a crashed or aborted run.
export const openaevSyncStreams = pgTable('openaev_sync_streams', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  openaevTenantId: text('openaev_tenant_id').notNull(),
  stream: text('stream').notNull().$type<OpenaevSyncStreamName>(),
  cursor: text('cursor'),
  // Non-null for as long as a full walk is in progress.
  fullWalkStartedAt: timestamp('full_walk_started_at', { withTimezone: true, mode: 'date' }),
  lastFullWalkCompletedAt: timestamp('last_full_walk_completed_at', { withTimezone: true, mode: 'date' }),
  lastFullWalkAttemptedAt: timestamp('last_full_walk_attempted_at', { withTimezone: true, mode: 'date' }),
  // Start of the oldest run whose reads of this stream have not been reconciled into evidence yet;
  // null once everything read has been.
  unreconciledSince: timestamp('unreconciled_since', { withTimezone: true, mode: 'date' }),
  // The tls-pqc stream only.
  leftOutInjectIds: text('left_out_inject_ids').array().notNull().default(sql`'{}'`),
  refusedAssetIds: text('refused_asset_ids').array().notNull().default(sql`'{}'`),
  inventoryAskedAt: timestamp('inventory_asked_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('openaev_sync_streams_connector_tenant_stream_idx').on(table.connectorId, table.openaevTenantId, table.stream),
]);

defineSecurityPolicies(openaevSyncStreams, tenantIsolationPolicy);

// Minimal local copy of the attack observations OpenAEV serves, one row per document: just enough to
// tell which documents are still current for an (asset, scenario) once the differential stream
// carries no deletion. `evidenceWrittenAt` and `evidencePlatformTypes` say when, and on which
// controls (empty for a test naming none), the document's evidence was last written; the upsert of a
// document leaves both alone, so a replay in progress keeps the controls of the last `FINISHED` verdict.
export const openaevAttackObservations = pgTable('openaev_attack_observations', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  openaevTenantId: text('openaev_tenant_id').notNull(),
  observationId: text('observation_id').notNull(),
  sourceAssetId: text('source_asset_id').notNull(),
  scenarioId: text('scenario_id').notNull(),
  attackPatternExternalId: text('attack_pattern_external_id').notNull(),
  expectationType: text('expectation_type').notNull(),
  simulationStartDate: timestamp('simulation_start_date', { withTimezone: true, mode: 'date' }),
  simulationStatus: text('simulation_status').notNull(),
  lastReportedAt: timestamp('last_reported_at', { withTimezone: true, mode: 'date' }).notNull(),
  evidenceWrittenAt: timestamp('evidence_written_at', { withTimezone: true, mode: 'date' }),
  evidencePlatformTypes: text('evidence_platform_types').array(),
}, (table) => [
  primaryKey({ name: 'openaev_attack_observations_pk', columns: [table.connectorId, table.observationId] }),
  index('openaev_attack_observations_asset_scenario_idx').on(table.connectorId, table.sourceAssetId, table.scenarioId),
  index('openaev_attack_observations_tenant_reported_idx').on(table.connectorId, table.openaevTenantId, table.lastReportedAt),
]);

defineSecurityPolicies(openaevAttackObservations, tenantIsolationPolicy);

// The OpenAEV assets the connector has seen, keyed by the id OpenAEV gives them: drives the budget
// of description fetches and tells which OpenAEV tenant an asset belongs to.
export const openaevAssets = pgTable('openaev_assets', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  sourceAssetId: text('source_asset_id').notNull(),
  openaevTenantId: text('openaev_tenant_id').notNull(),
  // The asset's description is only served by `GET /assets/{id}` (the `overview` enrichment route).
  needsDescriptionFetch: boolean('needs_description_fetch').notNull(),
  // Only an endpoint has a page of its own in OpenAEV.
  isEndpoint: boolean('is_endpoint').notNull().default(false),
  descriptionFetchedAt: timestamp('description_fetched_at', { withTimezone: true, mode: 'date' }),
}, (table) => [
  primaryKey({ name: 'openaev_assets_pk', columns: [table.connectorId, table.sourceAssetId] }),
]);

defineSecurityPolicies(openaevAssets, tenantIsolationPolicy);

/**
 * The latest finished vulnerability scan (an OpenAEV `VULNERABILITY` expectation of the attack
 * stream) of each (asset, scenario), one row per pair: when the scanner looked at the asset and
 * whether it found anything. A clean scan writes no finding, so without this row a scanned asset
 * reads exactly like one nobody scans (opencrq #332). It is a measurement, never a finding: it
 * feeds no technique evidence and no CVE row, and it never moves a finding's score by itself.
 */
export const openaevScanMeasurements = pgTable('openaev_scan_measurements', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  scenarioId: text('scenario_id').notNull(),
  scenarioName: text('scenario_name'),
  simulationId: text('simulation_id'),
  /** The inject that raised the expectation, which a check's verdicts carry when the check raised it. */
  injectId: text('inject_id'),
  observationId: text('observation_id').notNull(),
  // The security platform types that reported the scan (the scanner), `unknown` when none did.
  platformTypes: text('platform_types').array().notNull(),
  result: text('result').notNull().$type<ScanResult>(),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true, mode: 'date' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: 'openaev_scan_measurements_pk', columns: [table.connectorId, table.observationId] }),
  // On (asset, tenant), so the database refuses a measurement naming another tenant's asset.
  foreignKey({
    name: 'openaev_scan_measurements_supporting_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  index('openaev_scan_measurements_asset_idx').on(table.supportingAssetId, table.evaluatedAt),
  index('openaev_scan_measurements_tenant_evaluated_idx').on(table.tenantId, table.evaluatedAt),
]);

defineSecurityPolicies(openaevScanMeasurements, tenantIsolationPolicy);

/**
 * The OpenAEV runs that tested a check, or reported a weakness, on an asset: a vulnerability scan
 * they raised says nothing of patching (`countsForPatch`). A run is named by its inject, and by its
 * simulation when OpenAEV no longer names the inject. Kept here because the inject and the
 * simulation are OpenAEV's and stay out of the observation.
 */
export const openaevCheckRuns = pgTable('openaev_check_runs', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  injectId: text('inject_id'),
  simulationId: text('simulation_id'),
}, (table) => [
  unique('openaev_check_runs_uq').on(table.connectorId, table.supportingAssetId, table.injectId, table.simulationId).nullsNotDistinct(),
  foreignKey({
    name: 'openaev_check_runs_supporting_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  index('openaev_check_runs_tenant_inject_idx').on(table.tenantId, table.injectId).where(sql`${table.injectId} IS NOT NULL`),
  index('openaev_check_runs_tenant_simulation_idx').on(table.tenantId, table.simulationId, table.supportingAssetId).where(sql`${table.simulationId} IS NOT NULL`),
  index('openaev_check_runs_asset_idx').on(table.supportingAssetId, table.tenantId),
]);

defineSecurityPolicies(openaevCheckRuns, tenantIsolationPolicy);

/**
 * What an observation held before its message carried a link needs for OpenAEV's: the ids its link
 * is built from, since only a sync knows the address a browser opens OpenAEV at. The sync builds and
 * writes each link, then deletes the row.
 */
export const openaevPendingLinks = pgTable('openaev_pending_links', {
  assetEvidenceSourceId: uuid('asset_evidence_source_id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  openaevTenantId: text('openaev_tenant_id'),
  injectId: text('inject_id'),
  simulationId: text('simulation_id'),
  findingId: text('finding_id'),
  /** Whether the inject's page opens on its Findings tab, which OpenAEV mounts for a technique test's inject and not for a check's. */
  findingsTab: boolean('findings_tab').notNull(),
}, (table) => [
  index('openaev_pending_links_connector_idx').on(table.connectorId),
]);

defineSecurityPolicies(openaevPendingLinks, tenantIsolationPolicy);

/** The OpenAEV checks whose findings a per-asset verdict is derived from. */
export const OPENAEV_CHECK_NAMES = ['tls-pqc'] as const;
export type OpenaevCheckName = (typeof OPENAEV_CHECK_NAMES)[number];

export const CHECK_VERDICTS = ['passed', 'failed', 'skipped'] as const;
export type CheckVerdict = (typeof CHECK_VERDICTS)[number];
