import type { DrizzleDB } from '@app/module';
import { INTEGRATION_SOURCES, schema } from '@app/module';
import type { SQL } from 'drizzle-orm';
import { and, count, eq, gte, isNotNull, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { WORKER_HEARTBEAT_STALE_AFTER_MS } from '../../config-schema';

/**
 * Computed gauges: aggregate, cross-tenant totals only. Never per-tenant
 * breakdowns (tenant identity is customer data), no names, no content.
 *
 * Names carry no product prefix: the analytics warehouse adds it from the
 * collector the export reached, so renaming the product never renames a series.
 *
 * The optional `filter` restricts the count to a non-customer dimension
 * (a status, a connector source) - it must never slice by tenant or by any
 * customer-provided value.
 */
export interface CountGaugeDefinition {
  name: string,
  description: string,
  table: PgTable,
  /** A function when the filter reads the configuration, which the caller hands over. */
  filter?: SQL | ((context: InventoryContext) => SQL),
}

export interface InventoryContext {
  workerStaleAfterSeconds: number,
}

// `users` holds people only: service accounts are their own table, so they never count as active.
const activeUsersSince = (days: number): SQL => and(
  isNotNull(schema.users.xtmSubject),
  gte(schema.users.lastSignedInAt, sql`now() - make_interval(days => ${days})`),
) ?? sql`false`;

const heartbeatIsRecent = ({ workerStaleAfterSeconds }: InventoryContext): SQL =>
  sql`${schema.workers.heartbeatAt} > now() - make_interval(secs => ${workerStaleAfterSeconds})`;

export const EDITION_GAUGE = {
  name: 'is_enterprise_edition',
  description: 'Whether the platform is an Enterprise Edition instance',
} as const;

export const COUNT_GAUGES: Array<CountGaugeDefinition> = [
  // Platform
  { name: 'total_users_count', description: 'Total number of users', table: schema.users },
  {
    name: 'active_users_7d_count',
    description: 'Users who signed in or renewed their session in the last 7 days; pending accounts are not counted',
    table: schema.users,
    filter: () => activeUsersSince(7),
  },
  {
    name: 'active_users_30d_count',
    description: 'Users who signed in or renewed their session in the last 30 days; pending accounts are not counted',
    table: schema.users,
    filter: () => activeUsersSince(30),
  },
  { name: 'service_accounts_count', description: 'Total number of service accounts', table: schema.serviceAccounts },
  { name: 'total_tenants_count', description: 'Total number of tenants', table: schema.tenants },
  { name: 'organizations_count', description: 'Total number of organizations', table: schema.organizations },
  { name: 'groups_count', description: 'Total number of groups', table: schema.groups },
  { name: 'roles_count', description: 'Total number of tenant roles', table: schema.roles },
  { name: 'platform_roles_count', description: 'Total number of platform roles', table: schema.platformRoles },
  // Controls and findings
  { name: 'control_capabilities_count', description: 'Total number of control capabilities', table: schema.controlCapabilities },
  { name: 'control_capability_assessments_count', description: 'Total number of capability assessments', table: schema.controlCapabilityAssessments },
  { name: 'findings_count', description: 'Total number of findings', table: schema.assetEvidence },
  // Risk / CRQ
  { name: 'risk_scenarios_count', description: 'Total number of risk scenarios', table: schema.riskScenarios },
  { name: 'crq_indicator_runs_count', description: 'Number of CRQ indicator runs stored; a result equal to the latest stores none, and retention thins the history past a year', table: schema.crqIndicatorRuns },
  { name: 'loss_drivers_count', description: 'Total number of loss drivers', table: schema.lossDrivers },
  { name: 'attack_outcomes_count', description: 'Total number of attack outcomes', table: schema.attackOutcomes },
  { name: 'scenario_loss_estimates_count', description: 'Total number of scenario loss estimates', table: schema.scenarioLossEstimates },
  // Assets
  { name: 'primary_assets_count', description: 'Total number of primary assets', table: schema.primaryAssets },
  { name: 'supporting_assets_count', description: 'Total number of supporting assets', table: schema.supportingAssets },
  { name: 'attack_surfaces_count', description: 'Total number of attack surfaces', table: schema.attackSurfaces },
  { name: 'support_to_primary_links_count', description: 'Total number of supporting-to-primary asset dependencies', table: schema.supportToPrimaryLinks },
  { name: 'support_to_support_links_count', description: 'Total number of supporting-to-supporting asset dependencies', table: schema.supportToSupportLinks },
  {
    name: 'running_workers_count',
    description: 'Processes running jobs with a recent heartbeat; the single process of the monolith profile is one, an http process never is',
    table: schema.workers,
    filter: heartbeatIsRecent,
  },
  // Connectors: the source is a product dimension, not customer data
  { name: 'integration_settings_count', description: 'Total number of configured connector integrations', table: schema.integrationSettings },
  {
    name: 'opencti_connections_count',
    description: 'Tenants whose OpenCTI connection is enabled; one refused by OpenCTI is not',
    table: schema.openctiConnectorSettings,
    filter: eq(schema.openctiConnectorSettings.enabled, true),
  },
  ...INTEGRATION_SOURCES.map((source) => ({
    name: `integration_${source}_count`,
    description: `Number of configured ${source} integrations`,
    table: schema.integrationSettings,
    filter: eq(schema.integrationSettings.source, source),
  })),
];

export interface InventoryCount {
  name: string,
  description: string,
  value: number,
  /** Set on a labelled gauge, whose name then carries one count per combination. */
  attributes?: Record<string, string>,
}

/**
 * Counts every gauge just before an export. Each count is individually guarded: a failed read
 * leaves that gauge out of this export rather than zeroing it or aborting the others.
 */
export const readInventory = async (
  db: DrizzleDB,
  onError?: (error: unknown, gaugeName: string) => void,
  context: InventoryContext = { workerStaleAfterSeconds: WORKER_HEARTBEAT_STALE_AFTER_MS / 1000 },
): Promise<Array<InventoryCount>> => {
  const counts: Array<InventoryCount> = [];
  for (const { name, description, table, filter } of COUNT_GAUGES) {
    try {
      const query = db.select({ value: count() }).from(table);
      const [row] = filter ? await query.where(typeof filter === 'function' ? filter(context) : filter) : await query;
      counts.push({ name, description, value: row?.value ?? 0 });
    } catch (error) {
      onError?.(error, name);
    }
  }
  return counts;
};
