import type { EventOrigin } from '@app/module';
import { graphArrangementsRepository, graphNodePositions } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const byNode = (positions: ReadonlyArray<{ nodeId: string, x: number, y: number }>) =>
  positions.toSorted((first, second) => first.nodeId.localeCompare(second.nodeId));

describe('Graph arrangements', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;
  let subjectId: string;

  const arrangementOf = (origin: EventOrigin, surface: 'dependencies' | 'blast-radius' = 'dependencies', subject = subjectId) =>
    services.withOrigin(origin).graphArrangements.getGraphArrangement(surface, subject).then(byNode);

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    subjectId = uuidv7();
  });

  describe('saving and resetting', () => {
    it('should read back the positions saved for a graph', async () => {
      await services.withOrigin(adminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [
        { nodeId: 'a', x: 10, y: -20 },
        { nodeId: 'b', x: 0, y: 5 },
      ]);

      expect(await arrangementOf(adminOrigin)).toEqual([{ nodeId: 'a', x: 10, y: -20 }, { nodeId: 'b', x: 0, y: 5 }]);
    });

    it('should replace the saved positions, rewriting only the nodes that moved', async () => {
      const arrangements = services.withOrigin(adminOrigin).graphArrangements;
      await arrangements.saveGraphArrangement('dependencies', subjectId, [
        { nodeId: 'kept', x: 1, y: 1 },
        { nodeId: 'moved', x: 2, y: 2 },
        { nodeId: 'released', x: 3, y: 3 },
      ]);
      const keptRowId = (await db.select().from(graphNodePositions).where(eq(graphNodePositions.nodeId, 'kept')))[0].id;

      await arrangements.saveGraphArrangement('dependencies', subjectId, [
        { nodeId: 'kept', x: 1, y: 1 },
        { nodeId: 'moved', x: 20, y: 20 },
        { nodeId: 'new', x: 4, y: 4 },
      ]);

      expect(await arrangementOf(adminOrigin)).toEqual([
        { nodeId: 'kept', x: 1, y: 1 },
        { nodeId: 'moved', x: 20, y: 20 },
        { nodeId: 'new', x: 4, y: 4 },
      ]);
      expect((await db.select().from(graphNodePositions).where(eq(graphNodePositions.nodeId, 'kept')))[0].id).toBe(keptRowId);
    });

    it('should keep the last position given for a node named twice', async () => {
      await services.withOrigin(adminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [
        { nodeId: 'a', x: 1, y: 1 },
        { nodeId: 'a', x: 9, y: 9 },
      ]);

      expect(await arrangementOf(adminOrigin)).toEqual([{ nodeId: 'a', x: 9, y: 9 }]);
    });

    it('should clear the arrangement on a reset, and leave another graph of the same subject alone', async () => {
      const arrangements = services.withOrigin(adminOrigin).graphArrangements;
      await arrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 1, y: 1 }]);
      await arrangements.saveGraphArrangement('blast-radius', subjectId, [{ nodeId: 'a', x: 5, y: 5 }]);

      await arrangements.resetGraphArrangement('dependencies', subjectId);

      expect(await arrangementOf(adminOrigin)).toEqual([]);
      expect(await arrangementOf(adminOrigin, 'blast-radius')).toEqual([{ nodeId: 'a', x: 5, y: 5 }]);
    });

    it('should keep the arrangement of each subject apart', async () => {
      const otherSubjectId = uuidv7();
      await services.withOrigin(adminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 1, y: 1 }]);

      expect(await arrangementOf(adminOrigin, 'dependencies', otherSubjectId)).toEqual([]);
    });
  });

  describe('security policy', () => {
    it('should share the arrangement with every member of the tenant, who may rearrange it too', async () => {
      await services.withOrigin(adminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 1, y: 1 }]);
      const member = await createTenantUser(services, db, adminOrigin);

      expect(await arrangementOf(member.origin)).toEqual([{ nodeId: 'a', x: 1, y: 1 }]);

      await services.withOrigin(member.origin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 7, y: 7 }]);

      expect(await arrangementOf(adminOrigin)).toEqual([{ nodeId: 'a', x: 7, y: 7 }]);
    });

    it('should refuse a position written for another tenant', async () => {
      const otherTenantId = await createTenant(services, adminUserId);

      await expect(graphArrangementsRepository.insertNodePositions(repositoryContextOf(db, adminOrigin), [
        { id: uuidv7(), tenantId: otherTenantId, surface: 'dependencies', subjectId, nodeId: 'a', x: 1, y: 1 },
      ])).rejects.toThrow('Cannot create for another tenant');
    });
  });

  describe('tenant isolation', () => {
    it('should keep each tenant on its own arrangement of the same graph', async () => {
      const otherTenantId = await createTenant(services, adminUserId);
      const otherOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };
      await services.withOrigin(adminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 1, y: 1 }]);

      expect(await arrangementOf(otherOrigin)).toEqual([]);

      await services.withOrigin(otherOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 2, y: 2 }]);
      await services.withOrigin(otherOrigin).graphArrangements.resetGraphArrangement('dependencies', subjectId);

      expect(await arrangementOf(adminOrigin)).toEqual([{ nodeId: 'a', x: 1, y: 1 }]);
    });

    it('should not let a user outside a tenant read, save or reset its arrangement by forging the tenant id', async () => {
      const outsider = await createTenantUser(services, db, adminOrigin);
      const otherTenantId = await createTenant(services, adminUserId);
      const otherAdminOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };
      await services.withOrigin(otherAdminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 1, y: 1 }]);
      const forgedOrigin: EventOrigin = { type: 'client', userId: outsider.userId, tenantId: otherTenantId };

      expect(await arrangementOf(forgedOrigin)).toEqual([]);

      await services.withOrigin(forgedOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 9, y: 9 }]).catch(() => undefined);
      await services.withOrigin(forgedOrigin).graphArrangements.resetGraphArrangement('dependencies', subjectId);

      expect(await arrangementOf(otherAdminOrigin)).toEqual([{ nodeId: 'a', x: 1, y: 1 }]);
    });

    it('should drop the arrangement with its tenant', async () => {
      await services.withOrigin(adminOrigin).graphArrangements.saveGraphArrangement('dependencies', subjectId, [{ nodeId: 'a', x: 1, y: 1 }]);

      await services.withOrigin({ type: 'platform', userId: adminUserId }).tenants.deleteTenants([tenantId]);

      expect(await db.select().from(graphNodePositions).where(eq(graphNodePositions.tenantId, tenantId))).toHaveLength(0);
    });
  });
});
