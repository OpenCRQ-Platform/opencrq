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
 * all).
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
 * Leads each read check: an empty array is the column's most common value, so its statistics price
 * this case, where the bypass and the clearance, both computed inside the statement, are priced at
 * half the rows whatever the data. It adds no row, an empty array being within every clearance.
 */
const unmarked = (markingRefs: SQL | PgColumn): SQL => sql`${markingRefs} = '{}'::text[]`;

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
      : sql`(${unmarked(table.markingRefs)} or ${userIsSuperAdmin(reader.userId)} or ${table.markingRefs} <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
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

type TableWithSupportingAssetId = PgTableWithColumns<any> & { supportingAssetId: PgUUID<any> };

/**
 * A row hanging off a supporting asset (a finding) follows its asset: a person who cannot read the
 * asset, its markings being out of their clearance, does not read the row either, so a CVE or a
 * technique page never reveals a hidden asset through its findings. The asset is named in raw SQL,
 * as `threatAnalysisMarkingPolicy` names its threat, since the asset schema imports this module.
 * `update` and `delete` fall back to `read`; jobs and connectors are not narrowed.
 *
 * The row's asset is looked up in the set of the assets the reader may read: a correlated `exists`
 * ORed beside the bypass runs as one hashed set but is priced as one probe per finding, which plans a
 * tenant-wide read past the JIT thresholds, while this `in`, ANDed with the row's other conditions, is
 * a semi-join priced as it runs. The bypass sits inside the set, since an `in` under an `or` cannot
 * become a semi-join. The set names no tenant, not even the row's own, from which PostgreSQL would
 * carry the tenant policy's constant over to the asset and price it as a second, independent cut of
 * the rows: `asset_evidence_asset_tenant_fk` already keeps the asset in the row's tenant.
 */
export const supportingAssetMarkingPolicy: SecurityPolicyRule<TableWithSupportingAssetId> = {
  read: (origin, table): GatekeeperResult => {
    const reader = nativeClearanceReader(origin);
    return reader === undefined
      ? undefined
      : sql`${table.supportingAssetId} in (select marked_asset.id from supporting_assets as marked_asset where ${unmarked(sql`marked_asset.marking_refs`)} or ${userIsSuperAdmin(reader.userId)} or marked_asset.marking_refs <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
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
      : sql`(${unmarked(table.markingRefs)} or ${userIsSuperAdmin(reader.userId)} or ${tenantDefinedMarkings(table.markingRefs, reader.tenantId)} <@ ${clearedMarkings(reader.userId, reader.tenantId)})`;
  },
};

/* eslint-enable @typescript-eslint/no-explicit-any */
