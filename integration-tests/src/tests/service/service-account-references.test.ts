import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { schema } from '@app/module';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const FOREIGN_KEY_VIOLATION = '23503';

/** Every nullable actor column naming a service account, with the SQL that inserts a row of the tenant naming it. */
const ACTOR_COLUMNS: Array<{ table: string, column: string, insert: (row: Ids) => ReturnType<typeof sql> }> = [
  {
    table: 'compliance_assessments',
    column: 'created_by_service_account_id',
    insert: ({ tenantId, accountId, frameworkId }) => sql`INSERT INTO compliance_assessments (id, tenant_id, framework_id, name, created_by_service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${frameworkId}, 'Assessment', ${accountId})`,
  },
  {
    table: 'compliance_assessments',
    column: 'published_by_service_account_id',
    insert: ({ tenantId, accountId, frameworkId }) => sql`INSERT INTO compliance_assessments (id, tenant_id, framework_id, name, published_by_service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${frameworkId}, 'Published', ${accountId})`,
  },
  {
    table: 'stored_files',
    column: 'created_by_service_account_id',
    insert: ({ tenantId, accountId }) => sql`INSERT INTO stored_files (id, tenant_id, storage_key, original_name, mime_type, size_bytes, created_by_service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${uuidv7()}, 'report.pdf', 'application/pdf', 1, ${accountId})`,
  },
  {
    table: 'integration_settings',
    column: 'service_account_id',
    insert: ({ tenantId, accountId }) => sql`INSERT INTO integration_settings (id, tenant_id, source, service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, 'microsoft_graph', ${accountId})`,
  },
  {
    table: 'opencti_connector_settings',
    column: 'service_account_id',
    insert: ({ tenantId, accountId }) => sql`INSERT INTO opencti_connector_settings (id, tenant_id, service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${accountId})`,
  },
  {
    table: 'organization_identity_events',
    column: 'service_account_id',
    insert: ({ tenantId, accountId, organizationId }) => sql`INSERT INTO organization_identity_events (id, tenant_id, organization_id, field, service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${organizationId}, 'name', ${accountId})`,
  },
  {
    table: 'organization_asset_mapping_events',
    column: 'service_account_id',
    insert: ({ tenantId, accountId, organizationId }) => sql`INSERT INTO organization_asset_mapping_events (id, tenant_id, organization_id, added_count, removed_count, service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${organizationId}, 1, 0, ${accountId})`,
  },
  {
    table: 'financial_profile_events',
    column: 'service_account_id',
    insert: ({ tenantId, accountId, organizationId }) => sql`INSERT INTO financial_profile_events (id, tenant_id, organization_id, field, service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${organizationId}, 'ransomPaymentPosture', ${accountId})`,
  },
  {
    table: 'declared_estate',
    column: 'set_by_service_account_id',
    insert: ({ tenantId, accountId, organizationId }) => sql`INSERT INTO declared_estate (tenant_id, organization_id, kind, low, high, set_by_service_account_id)
      VALUES (${tenantId}, ${organizationId}, 'host', 1, 2, ${accountId})`,
  },
  {
    table: 'declared_estate_events',
    column: 'service_account_id',
    insert: ({ tenantId, accountId, organizationId }) => sql`INSERT INTO declared_estate_events (id, tenant_id, organization_id, kind, service_account_id)
      VALUES (${uuidv7()}, ${tenantId}, ${organizationId}, 'host', ${accountId})`,
  },
];

type Ids = { tenantId: string, accountId: string, organizationId: string, frameworkId: string };

const insertToken = (tenantId: string, accountId: string) => sql`INSERT INTO service_account_tokens (id, service_account_id, tenant_id, name, token_id, token_hash)
  VALUES (${uuidv7()}, ${accountId}, ${tenantId}, 'Token', ${uuidv7()}, 'hash')`;

describe('service account references', () => {
  let tenantId: string;
  let ids: Ids;
  let frameworkId: string | undefined;

  beforeEach(async () => {
    frameworkId = undefined;
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    tenantId = setup.tenantId;
    const scoped = services.withOrigin(setup.origin);
    const accountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: accountId, name: 'Bot' });
    const organizationId = uuidv7();
    await scoped.organizations.createOrganizations([{ id: organizationId, name: 'Scope' }]);
    const newFrameworkId = uuidv7();
    await db.execute(sql`INSERT INTO compliance_frameworks (id, key, title, version, oscal_catalog_uuid)
      VALUES (${newFrameworkId}, ${`framework-${newFrameworkId}`}, 'Framework', '1', ${uuidv7()})`);
    frameworkId = newFrameworkId;
    ids = { tenantId, accountId, organizationId, frameworkId };
  });

  // The catalogue tables survive truncateAllTables, and an empty framework sorting before the
  // bundled ones would be the first one every later file on this worker database finds.
  afterEach(async () => {
    await truncateAllTables(db);
    if (frameworkId !== undefined) {
      await db.delete(schema.complianceFrameworks).where(eq(schema.complianceFrameworks.id, frameworkId));
    }
  });

  describe('deleting a service account', () => {
    it.each(ACTOR_COLUMNS)('should null $table.$column and keep the row in its tenant', async ({ table, column, insert }) => {
      await db.execute(insert(ids));

      await db.delete(schema.serviceAccounts);

      const rows = await db.execute<{ actor: string | null, tenant_id: string }>(
        sql`SELECT ${sql.identifier(column)} AS actor, tenant_id FROM ${sql.identifier(table)}`,
      );
      expect(rows.rows).toEqual([{ actor: null, tenant_id: tenantId }]);
    });

    it('should delete the tokens of the service account', async () => {
      await db.execute(insertToken(tenantId, ids.accountId));

      await db.delete(schema.serviceAccounts);

      expect((await db.execute(sql`SELECT 1 FROM service_account_tokens`)).rows).toEqual([]);
    });
  });

  describe('naming another tenant\'s service account', () => {
    let otherAccountId: string;

    beforeEach(async () => {
      const other = await createTenantWithAdmin(services);
      otherAccountId = uuidv7();
      await services.withOrigin(other.origin).serviceAccounts.createServiceAccount({ id: otherAccountId, name: 'Other bot' });
    });

    it.each(ACTOR_COLUMNS)('should be refused by the database on $table.$column', async ({ insert }) => {
      await expect(db.execute(insert({ ...ids, accountId: otherAccountId })))
        .rejects.toMatchObject({ cause: { code: FOREIGN_KEY_VIOLATION } });
    });

    it('should be refused by the database on a token', async () => {
      await expect(db.execute(insertToken(tenantId, otherAccountId)))
        .rejects.toMatchObject({ cause: { code: FOREIGN_KEY_VIOLATION } });
    });
  });
});
