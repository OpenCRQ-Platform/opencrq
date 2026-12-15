import type { EventOrigin } from '@app/module';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAdminUser, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);
const authOrigin: EventOrigin = { type: 'auth' };

describe('Auth Service', () => {
  beforeEach(async () => {
    await truncateAllTables(db);
  });

  describe('sessions', () => {
    it('should create and validate a session', async () => {
      const { userId } = await createAdminUser(services);

      const expiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1 hour
      const sessionId = await services.withOrigin(authOrigin)
        .auth.createSession(userId, expiresAt);
      expect(sessionId).toBeTruthy();

      const result = await services.withOrigin(authOrigin)
        .auth.validateSession(sessionId);
      expect(result).not.toBeNull();
      expect(result!.user.id).toBe(userId);
      expect(result!.session.id).toBe(sessionId);
    });

    it('should invalidate a session (sign out)', async () => {
      const { userId } = await createAdminUser(services);

      const expiresAt = new Date(Date.now() + 1000 * 60 * 60);
      const sessionId = await services.withOrigin(authOrigin)
        .auth.createSession(userId, expiresAt);

      await services.withOrigin(authOrigin).auth.invalidateSession(sessionId);

      const result = await services.withOrigin(authOrigin)
        .auth.validateSession(sessionId);
      expect(result).toBeNull();
    });

    it('should return null for expired session', async () => {
      const { userId } = await createAdminUser(services);

      const expiresAt = new Date(Date.now() - 1000); // Already expired
      const sessionId = await services.withOrigin(authOrigin)
        .auth.createSession(userId, expiresAt);

      const result = await services.withOrigin(authOrigin)
        .auth.validateSession(sessionId);
      expect(result).toBeNull();
    });

    it('should return null for non-existent session', async () => {
      const result = await services.withOrigin(authOrigin)
        .auth.validateSession(uuidv7());
      expect(result).toBeNull();
    });
  });

  describe('tenant reaching pairs', () => {
    it('should keep only the pairs whose user is a member of an existing tenant or the super administrator', async () => {
      const { tenantId, userId: memberId } = await createTenantWithAdmin(services);
      const { tenantId: otherTenantId, userId: otherMemberId } = await createTenantWithAdmin(services);
      const superAdminId = (await createUser(db)).userId;
      await db.execute(sql`UPDATE users SET is_super_admin = true WHERE id = ${superAdminId}`);
      const strangerId = (await createUser(db)).userId;
      const deletedTenantId = uuidv7();

      const reaching = await services.withOrigin(authOrigin).auth.listTenantReachingPairs([
        { userId: memberId, tenantId },
        { userId: memberId, tenantId: otherTenantId },
        { userId: otherMemberId, tenantId: otherTenantId },
        { userId: superAdminId, tenantId },
        { userId: superAdminId, tenantId: deletedTenantId },
        { userId: strangerId, tenantId },
      ]);

      expect(reaching).toEqual(expect.arrayContaining([
        { userId: memberId, tenantId },
        { userId: otherMemberId, tenantId: otherTenantId },
        { userId: superAdminId, tenantId },
      ]));
      expect(reaching).toHaveLength(3);
    });

    it('should drop a pair once its membership is removed', async () => {
      const { tenantId, userId: memberId } = await createTenantWithAdmin(services);

      await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);

      await expect(services.withOrigin(authOrigin).auth.listTenantReachingPairs([{ userId: memberId, tenantId }])).resolves.toEqual([]);
    });
  });
});
