import type { EventOrigin } from '@app/module';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPlatformAdmin, createTenant, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const onPlatform = (userId: string): EventOrigin => ({ type: 'platform', userId });
const inTenant = (userId: string, tenantId: string): EventOrigin => ({ type: 'client', userId, tenantId });

const nobodyHasAccessYet = (origin: EventOrigin) => services.withOrigin(origin).platformCapabilities.nobodyHasAccessYet();

/** A fresh platform: one tenant created by XTM One's platform administrator, who is a member of nothing. */
describe('Nobody has access yet', () => {
  let superAdminId: string;
  let tenantA: string;
  let tenantB: string;
  let strangerId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    superAdminId = (await createUser(db, 'xtm-admin@example.com')).userId;
    await db.execute(sql`UPDATE users SET is_super_admin = true WHERE id = ${superAdminId}`);
    tenantA = await createTenant(services, superAdminId);
    tenantB = await createTenant(services, superAdminId);
    strangerId = (await createUser(db, 'stranger@example.com')).userId;
  });

  it('should be true while no one belongs to a tenant or a platform group, the super administrator included', async () => {
    expect(await nobodyHasAccessYet(onPlatform(strangerId))).toBe(true);
    expect(await nobodyHasAccessYet(onPlatform(superAdminId))).toBe(true);
  });

  it('should be false for a user with no access once a tenant they cannot see has a member', async () => {
    const memberId = (await createUser(db)).userId;
    await services.withOrigin(inTenant(superAdminId, tenantB)).tenants.addTenantUser(tenantB, memberId);

    expect(await services.withOrigin(onPlatform(strangerId)).tenants.getTenants()).toEqual([]);
    expect(await nobodyHasAccessYet(onPlatform(strangerId))).toBe(false);
  });

  it('should be false once someone belongs to a platform group only', async () => {
    await createPlatformAdmin(db);

    expect(await nobodyHasAccessYet(onPlatform(strangerId))).toBe(false);
  });

  it('should give the same answer whatever tenant the origin names', async () => {
    const memberId = (await createUser(db)).userId;
    await services.withOrigin(inTenant(superAdminId, tenantB)).tenants.addTenantUser(tenantB, memberId);

    expect(await nobodyHasAccessYet(inTenant(strangerId, tenantA))).toBe(false);
    expect(await nobodyHasAccessYet(inTenant(memberId, tenantA))).toBe(false);
  });
});
