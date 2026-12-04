/*
 * Drizzle ORM's table type system requires `any` in generic type parameters
 * (e.g., PgTableWithColumns<any>). These are structural requirements of the Drizzle API surface,
 * not unsafe runtime usages.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn, PgTableWithColumns, PgUUID } from 'drizzle-orm/pg-core';
import type { EventOrigin, GatekeeperResult, SecurityPolicyRule } from '../policy';
import { userIsSuperAdmin } from './super-admin-policies';

/**
 * The person whose OpenCRQ clearance narrows a read (CTEM marking parity, G2): a person reading for
 * themselves in a tenant. A job, a job run borrowing a person's origin, a connector and an internal
 * read are not narrowed, so a score still blends every object (OpenAEV ADR-009: background jobs see
 * all; derived and aggregate figures are a stated limit).
 */
export const nativeClearanceReader = (origin: EventOrigin): { userId: string, tenantId: string } | undefined =>
  (origin.type === 'client' && origin.job === undefined ? { userId: origin.userId, tenantId: origin.tenantId } : undefined);

/**
 * The STIX ids of the markings a member of the tenant is cleared for, as a SQL array: the union over
 * their groups of `group_marking_definitions`, each held marking expanded to the markings of its type
 * ranked at or below it (`order`), as OpenCTI and OpenAEV expand a clearance. A marking nobody ranked
 * (`order` null) covers only itself and is covered only when held directly. It names no column of
 * the row being filtered, so Postgres evaluates it once per statement. A member of no cleared group
 * is cleared for nothing and reads only unmarked rows.
 */
export const clearedMarkings = (userId: string, tenantId: string): SQL => sql`array(select cleared.stix_id from marking_definitions as cleared where cleared.tenant_id = ${tenantId} and exists(select 1 from group_marking_definitions as clearance inner join marking_definitions as held on held.id = clearance.marking_definition_id and held.tenant_id = clearance.tenant_id inner join group_users as member on member.group_id = clearance.group_id where clearance.tenant_id = ${tenantId} and member.user_id = ${userId} and (held.id = cleared.id or (held.definition_type = cleared.definition_type and held."order" >= cleared."order"))))`;

/**
 * The markings of an imported row the tenant defines, as a SQL array: a STIX file names whatever
 * markings its producer used (the MITRE ATT&CK copyright statement on every MITRE object), and only
 * a marking the tenant defines, created here or synced from its OpenCTI, can be held by a group.
 */
export const tenantDefinedMarkings = (markingRefs: SQL | PgColumn, tenantId: string): SQL =>
  sql`array(select imported_ref from unnest(coalesce(${markingRefs}, '{}'::text[])) as imported_ref where exists(select 1 from marking_definitions as defined_marking where defined_marking.tenant_id = ${tenantId} and defined_marking.stix_id = imported_ref))`;

const textArray = (values: ReadonlyArray<string>): SQL =>
  (values.length === 0
    ? sql`'{}'::text[]`
    : sql`array[${sql.join(values.map((value) => sql`${value}`), sql`, `)}]::text[]`);

type TableWithNativeMarkings = PgTableWithColumns<any> & { markingRefs: PgColumn };

/**
 * A tenant object carrying OpenCRQ markings (`marking_refs`, STIX ids): a person reads it only when
 * every marking it carries is in their clearance (multi-marking is AND; an unmarked row is visible to
 * all; a marking the tenant does not define is never cleared, so its rows are hidden), as OpenAEV
 * ADR-009 and OpenCTI decide. A row out of clearance is absent, so a direct read answers not found,
 * never forbidden. The super administrator reads everything. `update` and `delete` fall back to
 * `read`: nobody changes a row they cannot see. `create` refuses a marking the creator does not hold.
 */
export const nativeMarkingPolicy: SecurityPolicyRule<TableWithNativeMarkings> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`(${userIsSuperAdmin(reader.userId)} or ${table.markingRefs} <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
  },
  create: (origin, values): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    const assigned = (values as { markingRefs?: ReadonlyArray<string> | null }).markingRefs ?? [];
    if (reader === undefined || assigned.length === 0) {
      return undefined;
    }
    return sql`(${userIsSuperAdmin(reader.userId)} or ${textArray(assigned)} <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
  },
};

type TableWithSupportingAssetId = PgTableWithColumns<any> & { supportingAssetId: PgUUID<any>, tenantId: PgUUID<any> };

/**
 * A row hanging off a supporting asset (a finding) follows its asset: a person who cannot read the
 * asset, its markings being out of their clearance, does not read the row either, so a CVE or a
 * technique page never reveals a hidden asset through its findings. The asset is named in raw SQL,
 * as `threatAnalysisMarkingPolicy` names its threat, since the asset schema imports this module.
 * `update` and `delete` fall back to `read`; jobs and connectors are not narrowed.
 *
 * The row's asset and tenant are looked up in the set of the assets the reader may read: a correlated
 * `exists` ORed beside the bypass runs as one hashed set but is priced as one probe per finding, which
 * plans a tenant-wide read past the JIT thresholds, while this `in`, ANDed with the row's other
 * conditions, is a semi-join priced as it runs. The bypass sits inside the set, since an `in` under an
 * `or` cannot become a semi-join. The set names no tenant: the row's own tenant, which its tenant
 * policy already fixes, keeps the asset in it, and a tenant written in the set as well would be
 * priced as a second, independent cut of the rows.
 */
export const supportingAssetMarkingPolicy: SecurityPolicyRule<TableWithSupportingAssetId> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`(${table.supportingAssetId}, ${table.tenantId}) in (select marked_asset.id, marked_asset.tenant_id from supporting_assets as marked_asset where ${userIsSuperAdmin(reader.userId)} or marked_asset.marking_refs <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
  },
};

/**
 * An uploaded file follows the markings of the threats it created, as those threats do
 * (`readableImportedThreat`): a person reads it only when every one of its markings that the tenant
 * defines is in their clearance, so a marking defined after the upload restricts it from the next
 * read and a deleted one no longer does. A job reading it on the uploader's behalf is not narrowed,
 * and records the markings as that job. `update` and `delete` fall back to `read`.
 */
export const storedFileMarkingPolicy: SecurityPolicyRule<TableWithNativeMarkings> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`(${userIsSuperAdmin(reader.userId)} or ${tenantDefinedMarkings(table.markingRefs, reader.tenantId)} <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
  },
};

type TableWithRiskScenarioId = PgTableWithColumns<any> & { riskScenarioId: PgUUID<any> };
type TableWithRunId = PgTableWithColumns<any> & { runId: PgUUID<any> };
type TableWithFrozenScenarioMarkings = TableWithRiskScenarioId & { scenarioMarkingRefs: PgColumn };

/** Whether the scenario named by `scenarioId` exists and is in the reader's clearance. */
const scenarioInClearance = (scenarioId: PgUUID<any>, reader: { userId: string, tenantId: string }): SQL =>
  sql`exists(select 1 from risk_scenarios as marked_scenario where marked_scenario.id = ${scenarioId} and marked_scenario.marking_refs <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;

/**
 * A row hanging off a risk scenario (its runs, its loss and frequency inputs) follows its scenario: a
 * person who cannot read the scenario, its markings being out of their clearance, reads none of what
 * was computed for it, so its id alone never returns an annual loss. The scenario is named in raw SQL,
 * as `supportingAssetMarkingPolicy` names its asset, since the scenario schema imports this module.
 * `update` and `delete` fall back to `read`; jobs and connectors are not narrowed, so a figure still
 * blends every scenario.
 */
export const riskScenarioMarkingPolicy: SecurityPolicyRule<TableWithRiskScenarioId> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`(${userIsSuperAdmin(reader.userId)} or ${scenarioInClearance(table.riskScenarioId, reader)})`;
  },
};

/**
 * A row frozen from a scenario that may be deleted since (`risk_scenario_id` set null) follows the
 * live scenario while it exists, and the markings frozen on the row (`scenario_marking_refs`) once it
 * is gone, as `storedFileMarkingPolicy` applies them: only the markings the tenant defines restrict,
 * so a deleted marking no longer hides the row.
 */
export const frozenScenarioMarkingPolicy: SecurityPolicyRule<TableWithFrozenScenarioMarkings> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`(${userIsSuperAdmin(reader.userId)} or case when ${table.riskScenarioId} is null then ${tenantDefinedMarkings(table.scenarioMarkingRefs, reader.tenantId)} <@ ${clearedMarkings(reader.userId, reader.tenantId)} else ${scenarioInClearance(table.riskScenarioId, reader)} end)`;
  },
};

/**
 * A row hanging off a simulation run follows the markings of the run's scenario, as
 * `riskScenarioMarkingPolicy`. The super administrator is tested inside the array of readable
 * scenarios, built once per statement, rather than ORed beside the `exists`: under an `or` the
 * `exists` cannot become a semi-join and stays a subplan priced at every row read, a price that
 * steers the planner to far worse plans than the work it costs.
 */
export const crqIndicatorRunMarkingPolicy: SecurityPolicyRule<TableWithRunId> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`exists(select 1 from crq_indicator_runs as marked_run where marked_run.id = ${table.runId} and marked_run.risk_scenario_id = any(array(select marked_scenario.id from risk_scenarios as marked_scenario where marked_scenario.tenant_id = ${reader.tenantId} and (${userIsSuperAdmin(reader.userId)} or marked_scenario.marking_refs <@ ${clearedMarkings(reader.userId, reader.tenantId)}))))`;
  },
};

/* eslint-enable @typescript-eslint/no-explicit-any */
