// First, so every schema's defineSecurityPolicies runs once the modules <-> security/policies cycle
// has settled: through ../modules/schema alone, the policies register as undefined.
import '../index';
import { is } from 'drizzle-orm';
import type { PgTableWithColumns, TableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig, PgDialect, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { EventOrigin } from './policy';
import * as schema from '../modules/schema';
import { threatAnalysisMarkingPolicy } from './policies/marking-policies';
import { nativeMarkingPolicy, supportingAssetMarkingPolicy } from './policies/native-marking-policies';
import { tenantIsolationPolicy, threatAnalysisTenantIsolationPolicy } from './policies/tenant-policies';
import { getSecurityPolicies } from './policy';

const SHARED_CATALOGUE = 'Reference data every tenant reads alike.';
const PLATFORM_RUNTIME = 'Platform runtime state, outside any tenant.';

/** The tables no policy guards. `views.*` reads them whole, so none may hold a tenant's rows unless every read joins it to a secured table. */
const UNGUARDED_TABLES: Record<string, string> = {
  capabilities: SHARED_CATALOGUE,
  compliance_framework_nodes: SHARED_CATALOGUE,
  compliance_frameworks: SHARED_CATALOGUE,
  compliance_requirement_controls: SHARED_CATALOGUE,
  control_capabilities: SHARED_CATALOGUE,
  control_capability_crosswalk: SHARED_CATALOGUE,
  control_capability_edges: SHARED_CATALOGUE,
  control_capability_protected_families: SHARED_CATALOGUE,
  control_capability_strength_rung_labels: SHARED_CATALOGUE,
  cwe_technique_links: SHARED_CATALOGUE,
  cwe_weaknesses: SHARED_CATALOGUE,
  drata_requirement_controls: 'Written through rawDb() once views.drataRequirements has proved the requirement, and only read joined to the secured requirements and controls.',
  mitre_mitigation_techniques: SHARED_CATALOGUE,
  mitre_mitigations: SHARED_CATALOGUE,
  mitre_tactics: SHARED_CATALOGUE,
  mitre_technique_tactics: SHARED_CATALOGUE,
  mitre_techniques: SHARED_CATALOGUE,
  platform_capabilities: SHARED_CATALOGUE,
  platform_metadata: PLATFORM_RUNTIME,
  security_platform_families: SHARED_CATALOGUE,
  security_platform_family_controls: SHARED_CATALOGUE,
  sessions: PLATFORM_RUNTIME,
  usage_telemetry_counters: PLATFORM_RUNTIME,
  workers: PLATFORM_RUNTIME,
};

const READ_THROUGH_VIEWS = 'Written from rows the writer read through views.* under its own tenant.';
const RECOMPUTED = 'Computed by the tenant\'s own job from rows it read through views.*.';
const CONNECTOR_OF_THE_SYNC = 'Only the syncs write it, with integrationSettings.getConnectorId, which reads the tenant\'s own connector.';
const CONNECTOR_CHECKED = 'Checked through views.integrationSettings before the write.';
const SERVICE_ACCOUNT_OF_THE_ORIGIN = 'Taken from the origin, whose service account the policy proves to belong to the origin\'s tenant.';
const BESIDE_OWN_SOURCE = 'Written beside the tenant\'s own source row, created or read through views.*.';

/**
 * Foreign keys from a table that carries a `tenant_id` to a tenant's data, keyed on the id alone. Such
 * a key only proves the referenced row exists: the database stores a row of one tenant naming another
 * tenant's row, which hides it from its own tenant and blocks the other's deletion. Each
 * one stays only with the reason no write can put another tenant's id in it.
 */
const PLAIN_TENANT_REFERENCES: Record<string, string> = {
  'asset_enumerations.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'asset_enumerations.supporting_asset_id -> supporting_assets': READ_THROUGH_VIEWS,
  'asset_evidence_sources.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'asset_evidence_verdicts.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'asset_group_members.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'asset_groups.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'asset_posture_history.supporting_asset_id -> supporting_assets': RECOMPUTED,
  'asset_posture_history.worst_asset_evidence_id -> asset_evidence': RECOMPUTED,
  'asset_postures.supporting_asset_id -> supporting_assets': RECOMPUTED,
  'asset_technique_scores.asset_evidence_id -> asset_evidence': RECOMPUTED,
  'asset_technique_scores.supporting_asset_id -> supporting_assets': RECOMPUTED,
  'compliance_assessments.created_by_service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'compliance_assessments.published_by_service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'control_capability_assessment_events.organization_id -> organizations': 'Checked through views.organizations in the transaction that writes it.',
  'control_proven_posture_history.organization_id -> organizations': RECOMPUTED,
  'cve_affected_versions.cve_id -> cve': READ_THROUGH_VIEWS,
  'cve_references.cve_id -> cve': READ_THROUGH_VIEWS,
  'cve_source_observations.cve_id -> cve': READ_THROUGH_VIEWS,
  'cve_technique_mapping.cve_id -> cve': READ_THROUGH_VIEWS,
  'cve_technique_mapping.resolution_id -> cve_technique_resolution': 'Minted with the resolution row it names, in the same tenant.',
  'cve_technique_resolution.cve_id -> cve': READ_THROUGH_VIEWS,
  'drata_requirements.framework_id -> drata_frameworks': READ_THROUGH_VIEWS,
  'entry_openings.asset_evidence_id -> asset_evidence': RECOMPUTED,
  'entry_openings.cve_id -> cve': RECOMPUTED,
  'entry_openings.supporting_asset_id -> supporting_assets': RECOMPUTED,
  'declared_estate.set_by_service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'declared_estate_events.service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'financial_profile_events.service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'financial_profiles.organization_id -> organizations': 'The table\'s organizationTenantIsolationPolicy proves the scope\'s tenant on every insert.',
  'finding_score_history.asset_evidence_id -> asset_evidence': RECOMPUTED,
  'finding_scores.asset_evidence_id -> asset_evidence': RECOMPUTED,
  'integration_settings.service_account_id -> service_accounts': 'Checked through views.serviceAccounts by the integrations router before the write.',
  'job_logs.job_id -> jobs': 'Taken with tenant_id from the same job row.',
  'job_step_counts.job_id -> jobs': 'Taken with tenant_id from the same job row.',
  'loss_drivers.loss_category_id -> loss_categories': 'Derived from the row\'s own tenant id, and written by no product path.',
  'openaev_assets.connector_id -> integration_settings': CONNECTOR_CHECKED,
  'openaev_attack_observations.connector_id -> integration_settings': CONNECTOR_CHECKED,
  'openaev_check_runs.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'openaev_pending_links.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'openaev_scan_measurements.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'openaev_sync_streams.connector_id -> integration_settings': CONNECTOR_CHECKED,
  'opencti_connector_settings.service_account_id -> service_accounts': 'Checked through views.serviceAccounts by the OpenCTI router before the write.',
  'organization_asset_mapping_events.service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'organization_identity_events.service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'service_account_tokens.service_account_id -> service_accounts': 'Checked through views.serviceAccounts against the origin\'s tenant before a token is issued.',
  'stored_files.created_by_service_account_id -> service_accounts': SERVICE_ACCOUNT_OF_THE_ORIGIN,
  'supporting_asset_ai_target_properties.supporting_asset_source_id -> supporting_asset_sources': BESIDE_OWN_SOURCE,
  'supporting_asset_criticality_lifts.from_asset_id -> supporting_assets': 'Copied from a relation whose composite key already holds it to the tenant.',
  'supporting_asset_identity_properties.supporting_asset_source_id -> supporting_asset_sources': BESIDE_OWN_SOURCE,
  'supporting_asset_machine_properties.supporting_asset_source_id -> supporting_asset_sources': BESIDE_OWN_SOURCE,
  'supporting_asset_relations.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'supporting_asset_sources.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'supporting_asset_sources.supporting_asset_id -> supporting_assets': 'Checked through views.supportingAssets on an edit, the asset just created on a creation, resolved through views.* by the syncs.',
  'supporting_asset_tags.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'tag_sources.connector_id -> integration_settings': CONNECTOR_OF_THE_SYNC,
  'tag_sources.tag_id -> tags': 'Read through views.tags, or created in the same tenant.',
  'tags.merged_into_tag_id -> tags': 'Checked through views.tags before a merge.',
  'threat_activity_anchors.analysis_id -> threat_analyses': RECOMPUTED,
  'threat_analysis_counts.analysis_id -> threat_analyses': RECOMPUTED,
  'threat_outcome_scores.analysis_id -> threat_analyses': RECOMPUTED,
  'threat_outcome_scores.attack_outcome_id -> attack_outcomes': 'Copied from threat_analysis_outcome_probabilities.attack_outcome_id, which its composite key holds to the tenant.',
  'unique_finding_score_history.cve_id -> cve': 'Copied from asset_evidence.cve_id, which its composite key holds to the tenant.',
  'unique_finding_score_history.organization_id -> organizations': RECOMPUTED,
  'unique_finding_scores.cve_id -> cve': 'Copied from asset_evidence.cve_id, which its composite key holds to the tenant.',
  'unique_finding_scores.organization_id -> organizations': RECOMPUTED,
};

/**
 * Tables that reach their tenant only through a parent, so their policy joins the parent on every
 * read and their other foreign keys are proved by the services alone. A new table carries its own
 * `tenant_id` and composite foreign keys instead.
 */
const PARENT_SCOPED_TABLES = [
  'attack_outcome_mitre_techniques', 'attack_surface_mitre_techniques',
  'budget_review_closed_figures', 'budget_review_closed_postures', 'budget_review_closed_tolerances', 'budget_review_line_controls',
  'budget_review_lines', 'budget_reviews', 'control_capability_scope_overrides', 'crq_budget_review_annual_losses',
  'crq_budget_review_results', 'crq_control_what_if_results', 'crq_cve_what_if_results', 'crq_failing_fix_what_if_results',
  'crq_indicator_group_scores',
  'crq_indicator_run_annual_losses', 'crq_indicator_run_reach_gaps', 'crq_indicator_run_unplayable_obstacles', 'crq_indicator_runs',
  'crq_indicator_tef_inputs', 'crq_plan_what_if_results', 'crq_retention_what_if_results', 'crq_technique_what_if_results',
  'crq_top_rung_what_if_results', 'drata_requirement_controls',
  'group_roles', 'group_users', 'job_errors',
  'loss_driver_activations', 'organization_risk_tolerances', 'primary_asset_business_value_categories',
  'risk_scenario_business_value_categories', 'risk_scenario_primary_assets', 'risk_scenario_risk_tolerances',
  'role_capabilities', 'scenario_loss_estimates', 'service_account_groups',
  'supporting_asset_manual_values',
  'tef_estimates', 'threat_analysis_aliases', 'threat_analysis_attributions', 'threat_analysis_cves',
  'threat_analysis_goals', 'threat_analysis_locations', 'threat_analysis_roles',
  'threat_analysis_secondary_motives', 'threat_analysis_sectors', 'threat_analysis_techniques', 'threat_analysis_threat_actor_types',
  'treatment_plan_moves', 'treatment_plans',
];

/**
 * Tables hanging off a supporting asset or a finding that a reader out of its markings may still
 * read, each with the reason no hidden row, id or name reaches that reader. A count and a figure
 * computed from hidden records need none (domain-modules deep-dive), nor does a read reachable only
 * from a job or a connector, since those read every row whatever its markings.
 * `asset-children-markings.test.ts` reads each guarded statement as a member cleared for nothing.
 */
const ASSET_CHILDREN_WITHOUT_MARKING_POLICY: Record<string, string> = {
  asset_enumerations: 'Read by no member: unread and unwritten since the statement replaced the walk mark, kept until the old columns are dropped.',
  asset_evidence_history: 'Every member read joins views.assetEvidence (findApplicableSpans, latestEvidenceState, findEvidenceStateChanges, the dashboard\'s findingTransitions, ale-change-explain, findValidationEvidenceTimeline) or takes its finding ids from findEvidenceById (getEvidenceDetail, resetEvidenceState).',
  asset_evidence_source_events: 'Written by the findings writer alone. Its one member read, findObservationJournalPage, reads the lines of an observation only once views.assetEvidence has admitted its finding.',
  asset_evidence_source_effects: 'Read only by apply_mapping_rules, which folds it into the mapping of a finding definition: knowledge about the definition, shared in the tenant whatever the markings of the assets it was observed on, as a rule\'s values are, naming a source type and never an asset, an observation or a scope. writeEvidenceSourceEffects reads back only the rows of the observations the sending source is writing.',
  asset_evidence_source_metadata: 'Its one member read, findObservationMetadata, takes its observation ids from findEvidenceObservations in listEvidenceObservations, which joins views.assetEvidence; the held rows writeEvidenceSourceMetadata reads are those of the observations a sender just wrote.',
  asset_evidence_source_software: 'Its one member read, findEvidenceSoftwareByEvidenceIds, takes its finding id from findEvidenceById in getEvidenceDetail, which joins views.assetEvidence; the held rows writeEvidenceSourceSoftware reads are those of the observations a sender just wrote.',
  asset_evidence_source_techniques: 'Its one member read, findEvidenceObservationTechniques, joins views.assetEvidence; the held rows writeEvidenceSourceTechniques reads are those of the observations a sender just wrote, and the merge reads it past the views as it reads the observations it folds.',
  asset_evidence_source_standards: 'Its one member read, findObservationStandards, takes the ids of observations listEvidenceObservations read through views.assetEvidence; the held rows writeEvidenceSourceStandards reads are those of the observations a sender just wrote, and the merge reads it past the views as it reads the observations it folds.',
  asset_evidence_sources: 'Every member read returning rows joins views.assetEvidence or takes its ids from a read that did, and countIngestedRecords counts every finding: a marking policy here made the finding reads 1.4 to 3.3 times slower on the large estate.',
  asset_evidence_verdicts: 'Read only by latestVerdictsOf (latest-evidence-state.ts) and findValidationEvidenceTimeline (control-validation repository), each with an inner join on views.assetEvidence.',
  asset_group_members: 'buildAssetGroupFilter only narrows a read of views.supportingAssets, findGroupsByAssetIds takes its asset ids from the asset page, and countAssetsByGroup counts every asset.',
  asset_posture_history: 'Figures the recompute computes; findAssetPostureHistory joins views.supportingAssets on the asset and takes the worst finding\'s id and name from views.assetEvidence.',
  asset_postures: 'Figures the recompute computes from every finding.',
  asset_technique_scores: 'Figures the recompute computes; findAssetTechniqueScores, which names each score\'s finding, joins views.assetEvidence.',
  dependency_rule_suppressions: 'findDependencyRulePreviewAssets lists only views.supportingAssets rows and countDependencyRuleMatches counts every asset; findRuleSuppressions serves the apply job alone, which refuses any other origin.',
  entry_openings: 'findThreateningOpenings joins views.supportingAssets and views.assetEvidence; findEntryOpenings serves the attack run engine and findEntryOpeningKeyPage the recompute.',
  finding_source_asset_pairings: 'Every member read inner-joins views.supportingAssets (findOutsideSourcePairings, findOutsideSourcePairingsByAssetId); pairings are written only by an external connector, whose origin reads every asset.',
  finding_score_history: 'Figures the recompute computes; findFindingScoreHistory joins views.assetEvidence on the finding.',
  finding_scores: 'Figures the recompute computes, every member read starting from or inner-joining views.assetEvidence.',
  observation_rule_effects: 'Read by apply_mapping_rules, which folds it into the mapping of a finding definition, and by findReplacingRules, which names the rules setting a definition\'s sources aside: knowledge about the definition, naming a rule and never an asset, an observation or a scope. writeObservationRuleEffects reads back only the rows of the observations the sending source is writing.',
  openaev_check_runs: 'Read only by countsForPatch, which narrows which scan measurements count and returns no row of its own.',
  openaev_scan_measurements: 'findLastScan joins views.supportingAssets, and countScanCoverage counts every asset.',
  organization_asset_mapping_event_assets: 'Read only by findAssetMappingEventAssets, which joins views.supportingAssets.',
  organization_assets: 'estateFilter only narrows a column of a secured view, and the mapped asset counts count every asset.',
  primary_asset_reach: 'Member reads join views.supportingAssets or views.assetEvidence (findXtmAssetExposure, scenarioFindings, the dashboard\'s inOrganizationReach) or take their ids from a read that did (findReachWaysIn, findPrimaryAssetsReaching). Its depths are the reach job\'s, walked through every asset.',
  support_to_primary_links: 'Every member read returning rows joins views.supportingAssets or takes its asset ids from a read that did (the graph walks, the scenario\'s reach), and countRuleLinks and countDependencyRuleMatches count every link; findLinkPairsAmong only feeds the suppressions a removal writes.',
  support_to_support_links: 'Every member read returning rows joins views.supportingAssets on the end it returns, and on a typed scope asset (getSupportToSupportLinks, the dependency candidates); countProvidersOf, findProviderIdsOf, findDependentIdsOf and the ways in of findReachWaysIn count every asset; the reach recompute reads it whole.',
  supporting_asset_ai_target_properties: 'Every member read joins views.supportingAssets (selectAssetObservations) or takes its asset id from findSupportingAssetById (findSourcesByAssetIds in getSupportingAsset); the candidate lookup of findCandidateAssetObservationsForIdentities is a connector\'s alone.',
  supporting_asset_criticality_lifts: 'The graph\'s findCriticalityLiftsOf joins views.supportingAssets on the identity, and findCriticalityLiftByAssetId takes the identity\'s id from that view; the lift job reads it whole.',
  supporting_asset_identity_properties: 'Every member read joins views.supportingAssets (selectAssetObservations, and enabledIdentitiesOf, left-joined on that view by each caller) or takes its asset id from findSupportingAssetById (findSourcesByAssetIds in getSupportingAsset); the candidate lookup of findCandidateAssetObservationsForIdentities is a connector\'s alone.',
  supporting_asset_machine_properties: 'Every member read joins views.supportingAssets (selectAssetObservations, findByHostnames, the platforms of the findings page and of findUniqueTechniqueFinding, findEvidenceHealthInputs, the hostname conditions of the dependency rules) or takes its asset id from findSupportingAssetById (findSourcesByAssetIds in getSupportingAsset); findConnectorDeviceIdentifiers and the candidate lookup of findCandidateAssetObservationsForIdentities are a connector\'s alone.',
  supporting_asset_manual_values: 'Member reads take their asset ids from views.supportingAssets (getSupportingAsset, the drawn assets of a relation graph); the reprojection runs under connector and job origins.',
  supporting_asset_relations: 'Every member read returning rows joins views.supportingAssets on the end it returns (findRelationsByAssetId, findRelationsTouchingBatch, findAttackPathHopsFrom), and findRelatedIdsOf counts every asset past the depth; the lift and Graph sync jobs read it whole.',
  supporting_asset_sources: 'Every member read returning rows joins views.supportingAssets or takes its ids from a read that did, and the counts per source count every asset: a marking policy here made the asset reads 3.4 to 21 times slower on the large estate.',
  supporting_asset_tags: 'The rule conditions join views.supportingAssets, the asset detail takes its asset id from that view, and the tag counts count every asset.',
  third_party_assets: 'Every member read returning rows joins views.supportingAssets or takes its asset ids from a read that did (the scenario\'s data carriers, the third party\'s endpoints, the fix gains of an asset findHarvestScenariosCarriedByAssets admits), replaceEndpoints diffs a save against the held endpoints the caller can read, and countEndpointsByThirdParty and countHiddenEndpointsOfThirdParty count every endpoint.',
};

const CLAIMS_OF_ADMITTED_THREATS = 'Read raw by findTargetingClaimPairs and findRelevantForScenario, joined to the threats views.threatAnalyses admitted in the same statement.';

/**
 * Tables read raw, joined in the same statement to the parent rows a secured view admitted, each
 * with the column naming its parent, the policies it carries and the reads that do it. Safe only
 * while those are all its policies and every read rule checks the parent row through that column and
 * nothing of the row itself.
 */
const READ_JOINED_TO_ADMITTED_PARENT: Record<string, { parentKey: string, policies: ReadonlyArray<unknown>, reads: string }> = {
  threat_analysis_locations: { parentKey: 'analysis_id', policies: [threatAnalysisTenantIsolationPolicy, threatAnalysisMarkingPolicy], reads: CLAIMS_OF_ADMITTED_THREATS },
  threat_analysis_sectors: { parentKey: 'analysis_id', policies: [threatAnalysisTenantIsolationPolicy, threatAnalysisMarkingPolicy], reads: CLAIMS_OF_ADMITTED_THREATS },
};

type Table = PgTableWithColumns<TableConfig>;

const tables = Object.values<unknown>(schema).filter((value): value is Table => is(value, PgTable));
const nameOf = (table: PgTable) => getTableConfig(table).name;
const ownsTenant = (table: PgTable) => getTableConfig(table).columns.some((column) => column.name === 'tenant_id');
const referencesOf = (table: PgTable) => getTableConfig(table).foreignKeys.map((foreignKey) => foreignKey.reference());
const policiesOf = (table: Table) => getSecurityPolicies(table).filter((policy) => policy !== undefined);

/** A table holds a tenant's rows through its own `tenant_id`, or a chain of foreign keys up to one. */
const tenantDataTables = (): Set<string> => {
  const found = new Set(tables.filter(ownsTenant).map(nameOf));
  let grown = true;
  while (grown) {
    grown = false;
    for (const table of tables) {
      const reachesTenant = referencesOf(table).some((reference) => found.has(nameOf(reference.foreignTable)) && nameOf(reference.foreignTable) !== 'tenants');
      if (!found.has(nameOf(table)) && reachesTenant) {
        found.add(nameOf(table));
        grown = true;
      }
    }
  }
  return found;
};

const sorted = (names: Iterable<string>) => [...names].sort();

/** The tables reaching one of `parents` through a chain of foreign keys whose read, for a member, never names `marking_refs`. */
const childrenWithoutMarkings = (parents: ReadonlyArray<string>): Array<string> => {
  const reader: EventOrigin = { type: 'client', userId: 'user', tenantId: 'tenant' };
  const dialect = new PgDialect();
  const marked = (table: Table) => policiesOf(table).some((policy) => {
    const predicate = policy.read?.(reader, table);
    return predicate !== undefined && dialect.sqlToQuery(predicate).sql.includes('marking_refs');
  });
  const walked = new Set(parents);
  let reached = new Set(parents);
  const unmarked: Array<string> = [];
  while (reached.size > 0) {
    const next = tables.filter((table) => !walked.has(nameOf(table))
      && referencesOf(table).some((reference) => reached.has(nameOf(reference.foreignTable))));
    next.forEach((table) => walked.add(nameOf(table)));
    unmarked.push(...next.filter((table) => !marked(table)).map(nameOf));
    reached = new Set(next.map(nameOf));
  }
  return unmarked;
};

describe('tenancy conventions', () => {
  it('should guard every table with a policy, but the ones that hold no tenant data', () => {
    const unguarded = tables.filter((table) => policiesOf(table).length === 0).map(nameOf);

    expect(
      sorted(unguarded),
      'A table without a security policy is read whole through views.*, every tenant\'s rows included. Give it a policy, or list it with the reason it holds no tenant\'s rows.',
    ).toEqual(sorted(Object.keys(UNGUARDED_TABLES)));
  });

  it('should filter the reads of every table that carries a tenant_id, without exception', () => {
    expect(tables.filter((table) => ownsTenant(table) && !policiesOf(table).some((policy) => policy.read)).map(nameOf)).toEqual([]);
  });

  it('should name the tenant on both sides of a foreign key between two tenants\' tables', () => {
    const tenantData = tenantDataTables();
    const plain = tables.filter(ownsTenant).flatMap((table) => referencesOf(table)
      .filter((reference) => tenantData.has(nameOf(reference.foreignTable)) && nameOf(reference.foreignTable) !== 'tenants')
      .filter((reference) => {
        const at = reference.columns.findIndex((column) => column.name === 'tenant_id');
        return at === -1 || reference.foreignColumns[at].name !== 'tenant_id';
      })
      .map((reference) => `${nameOf(table)}.${reference.columns.map((column) => column.name).join(',')} -> ${nameOf(reference.foreignTable)}`));

    expect(
      sorted(plain),
      'Declare the key on (column, tenant_id) against a UNIQUE (id, tenant_id) of the referenced table, as risk_scenarios does, so the database refuses another tenant\'s row.',
    ).toEqual(sorted(Object.keys(PLAIN_TENANT_REFERENCES)));
  });

  it('should list every table that reaches its tenant only through a parent', () => {
    const tenantData = tenantDataTables();
    const parentScoped = tables.filter((table) => !ownsTenant(table) && tenantData.has(nameOf(table))).map(nameOf);

    expect(
      sorted(parentScoped),
      'Give the table its own tenant_id and composite foreign keys to its parents, rather than reaching the tenant through them.',
    ).toEqual(sorted(PARENT_SCOPED_TABLES));
  });

  it('should narrow every table hanging off a supporting asset or a finding to its markings, but the ones named', () => {
    expect(
      sorted(childrenWithoutMarkings(['supporting_assets', 'asset_evidence'])),
      'A table keyed on an asset or a finding gives its rows to a reader the asset or the finding hides. Give it a marking policy that follows its asset or finding (supportingAssetMarkingPolicy follows an asset), or list it with the reason no hidden row reaches a member.',
    ).toEqual(sorted(Object.keys(ASSET_CHILDREN_WITHOUT_MARKING_POLICY)));
  });

  it('should keep the asset of an admitted finding read raw only while the finding\'s rules check the asset', () => {
    const assets = schema.supportingAssets;
    const findings = schema.assetEvidence;
    const why = 'findingAsset (supporting-assets/finding-asset.ts) joins a finding\'s asset without its policies, relying on the finding\'s to check it.';

    expect(getSecurityPolicies(assets), `${why} A policy added to the asset would be skipped there: apply it to the finding too, then list it here.`)
      .toEqual([tenantIsolationPolicy, nativeMarkingPolicy]);
    expect(getSecurityPolicies(findings), `${why} The finding must keep the policies that check its tenant and its asset's markings.`)
      .toEqual(expect.arrayContaining([tenantIsolationPolicy, supportingAssetMarkingPolicy]));
    expect(
      getTableConfig(findings).foreignKeys.map((foreignKey) => foreignKey.reference()).filter((reference) => nameOf(reference.foreignTable) === 'supporting_assets')
        .map((reference) => reference.columns.map((column) => column.name)),
      `${why} Neither that join nor the finding's asset rule names the tenant: only the key naming it keeps the asset in the finding's tenant.`,
    ).toEqual([['supporting_asset_id', 'tenant_id']]);

    const access = { userId: 'opencti-user', individualId: null, organizationIds: [], groupIds: ['group'], bypass: false, platformOrganizationId: null };
    const origins: Array<EventOrigin> = [
      { type: 'client', userId: 'user', tenantId: 'tenant' },
      { type: 'client', userId: 'user', tenantId: 'tenant', markings: ['marking'], openctiAccess: access },
      { type: 'connector', serviceAccountId: 'account', tenantId: 'tenant' },
      { type: 'job', tenantId: 'tenant', jobKind: 'noop', interactive: false },
      { type: 'platform', userId: 'user' },
      { type: 'system' },
    ];
    for (const origin of origins) {
      expect(
        supportingAssetMarkingPolicy.read?.(origin, findings) === undefined,
        `${why} The finding's asset rule must narrow exactly the origins the asset's marking rule narrows (${origin.type}).`,
      ).toBe(nativeMarkingPolicy.read?.(origin, assets) === undefined);
    }
  });

  it('should check nothing but the parent row in the read rules of a table read joined to its admitted parent', () => {
    const access = { userId: 'opencti-user', individualId: null, organizationIds: [], groupIds: ['group'], bypass: false, platformOrganizationId: null };
    const readers: Array<EventOrigin> = [
      { type: 'client', userId: 'user', tenantId: 'tenant' },
      { type: 'client', userId: 'user', tenantId: 'tenant', markings: ['marking'], openctiAccess: access },
      { type: 'connector', serviceAccountId: 'account', tenantId: 'tenant' },
      { type: 'job', tenantId: 'tenant', jobKind: 'noop', interactive: false },
    ];
    const dialect = new PgDialect();
    for (const [name, { parentKey, policies }] of Object.entries(READ_JOINED_TO_ADMITTED_PARENT)) {
      const table = tables.find((candidate) => nameOf(candidate) === name)!;
      expect(
        getSecurityPolicies(table),
        `${name} is read raw, joined to its admitted parent, so a policy added to it would be skipped there, even one that names no column of the row. Apply it in the reads, then list it here.`,
      ).toEqual(policies);
      const predicates = readers.flatMap((reader) => policiesOf(table).map((policy) => policy.read?.(reader, table)))
        .filter((predicate) => predicate !== undefined)
        .map((predicate) => dialect.sqlToQuery(predicate).sql);
      const columns = new Set(predicates.flatMap((text) => [...text.matchAll(new RegExp(`"${name}"\\."(\\w+)"`, 'g'))].map((match) => match[1])));

      expect(predicates.length, `${name} has no read rule left to check its parent`).toBeGreaterThan(0);
      expect(
        [...columns],
        `${name} is read raw, joined to its admitted parent, so a read rule that looks at its own row would be skipped there. Apply that rule in the reads, or stop listing the table.`,
      ).toEqual([parentKey]);
    }
  });
});
