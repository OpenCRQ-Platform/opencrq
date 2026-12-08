import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { MisconfigurationKind } from '../supporting-assets/constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { integrationSettings } from '../integration-settings/schema';
import { MISCONFIGURATION_DEFECT_KIND_VALUES } from '../supporting-assets/constants';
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
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('openaev_sync_streams_connector_tenant_stream_idx').on(table.connectorId, table.openaevTenantId, table.stream),
]);

defineSecurityPolicies(openaevSyncStreams, tenantIsolationPolicy);

// Minimal local copy of the attack observations OpenAEV serves, one row per document: just enough to
// tell which documents are still current for an (asset, scenario) once the differential stream
// carries no deletion. `evidenceWrittenAt` and `evidencePlatformTypes` say when, and with which
// security platform types, the document's evidence was last written; the upsert of a document
// leaves both alone, so a replay in progress keeps the types of the last `FINISHED` verdict.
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
  observationId: text('observation_id').notNull(),
  // The security platform types that reported the scan (the scanner), `unknown` when none did.
  platformTypes: text('platform_types').array().notNull(),
  result: text('result').notNull().$type<ScanResult>(),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true, mode: 'date' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: 'openaev_scan_measurements_pk', columns: [table.connectorId, table.supportingAssetId, table.scenarioId] }),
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

/** The OpenAEV checks a per-asset verdict is read from. */
export const OPENAEV_CHECK_NAMES = ['tls-pqc'] as const;
export type OpenaevCheckName = (typeof OPENAEV_CHECK_NAMES)[number];

export const CHECK_VERDICTS = ['passed', 'failed', 'skipped'] as const;
export type CheckVerdict = (typeof CHECK_VERDICTS)[number];

/** What says the check reached the asset: its own trace on it, or the inject's targets and findings. */
export const CHECK_VERDICT_SOURCES = ['trace', 'deduction'] as const;
export type CheckVerdictSource = (typeof CHECK_VERDICT_SOURCES)[number];

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/**
 * The verdict of one finished OpenAEV check inject on one OpenAEV asset, one row per (asset, inject):
 * the rows of an asset are its history, the latest `checked_at` its current verdict. A trace's verdict
 * is never replaced by a deduction on the same inject.
 */
export const openaevCheckVerdicts = pgTable('openaev_check_verdicts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull().references(() => integrationSettings.id, { onDelete: 'cascade' }),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
  // Two OpenAEV assets the matcher folds onto one supporting asset are checked apart.
  openaevAssetId: text('openaev_asset_id').notNull(),
  checkName: text('check_name').notNull().$type<OpenaevCheckName>(),
  injectId: text('inject_id').notNull(),
  simulationId: text('simulation_id'),
  // The OpenAEV scenario the simulation was launched from, null for an atomic testing: a one-off test.
  openaevScenarioId: text('openaev_scenario_id'),
  verdict: text('verdict').notNull().$type<CheckVerdict>(),
  source: text('source').notNull().$type<CheckVerdictSource>(),
  // The defects the run reported on the asset, each kind once; null when the reading that wrote the
  // row did not keep them.
  misconfigurationKinds: text('misconfiguration_kinds').array().$type<Array<MisconfigurationKind>>(),
  // The inject's finish date.
  checkedAt: timestamp('checked_at', { withTimezone: true, mode: 'date' }).notNull(),
  // When a sync found the inject deleted in OpenAEV, which a relaunch of an atomic testing does.
  injectGoneAt: timestamp('inject_gone_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('openaev_check_verdicts_inject_asset_idx').on(table.connectorId, table.openaevAssetId, table.checkName, table.injectId),
  foreignKey({
    name: 'openaev_check_verdicts_supporting_asset_tenant_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  index('openaev_check_verdicts_asset_latest_idx').on(
    table.tenantId,
    table.supportingAssetId,
    table.checkName,
    table.checkedAt.desc().nullsFirst(),
    table.id.desc().nullsFirst(),
  ),
  check('openaev_check_verdicts_check_name_ck', sql`${table.checkName} IN (${literals(OPENAEV_CHECK_NAMES)})`),
  check('openaev_check_verdicts_verdict_ck', sql`${table.verdict} IN (${literals(CHECK_VERDICTS)})`),
  check('openaev_check_verdicts_source_ck', sql`${table.source} IN (${literals(CHECK_VERDICT_SOURCES)})`),
  check('openaev_check_verdicts_misconfiguration_kinds_ck', sql`${table.misconfigurationKinds} <@ ARRAY[${literals(MISCONFIGURATION_DEFECT_KIND_VALUES)}]::text[]`),
]);

defineSecurityPolicies(openaevCheckVerdicts, tenantIsolationPolicy);
