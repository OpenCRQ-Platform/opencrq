import { createDataChangedHub } from '@app/back/src/features/events/data-changed-hub';
import { eventsRouter } from '@app/back/src/features/events/events-router';
import { protectedProcedure } from '@app/back/src/trpc';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const settle = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

describe('events.onDataChanged tenant access', () => {
  let hub: ReturnType<typeof createDataChangedHub>;
  let shutdown: AbortController;
  let tenantId: string;
  let memberId: string;
  let superAdminId: string;
  let strangerId: string;

  const streamOf = async (userId: string) => {
    const caller = eventsRouter({ protectedProcedure }, db, hub, shutdown.signal, () => ({ procedures: [], all: true }))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only the fields the auth middleware reads are needed here
      .createCaller({ user: { id: userId }, session: { id: uuidv7(), expiresAt: new Date(Date.now() + 3_600_000) } } as never);
    return (await caller.events.onDataChanged({ tenantId }))[Symbol.asyncIterator]();
  };

  // The stream subscribes to the hub only once the access check has passed, so ring until it answers.
  const firstDoorbell = async (stream: AsyncIterator<unknown>) => {
    let answered = false;
    const next = stream.next().finally(() => {
      answered = true;
    });
    void (async () => {
      while (!answered) {
        hub.publish(tenantId, null, null, 'risks');
        await settle(25);
      }
    })();
    return await next;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    hub = createDataChangedHub({ windowMs: 0, jobWindowMs: 0 });
    shutdown = new AbortController();
    const setup = await createTenantWithAdmin(services);
    tenantId = setup.tenantId;
    memberId = setup.userId;
    superAdminId = (await createUser(db, 'xtm-admin@example.com')).userId;
    await db.execute(sql`UPDATE users SET is_super_admin = true WHERE id = ${superAdminId}`);
    strangerId = (await createUser(db)).userId;
  });

  afterEach(async () => {
    shutdown.abort();
    hub.closeAll();
    await listener?.end();
    listener = undefined;
  });

  // The wiring the events feature installs between the tenant_access_changed LISTEN and the hub.
  let listener: pg.Client | undefined;
  const listenForAccessChanges = async () => {
    listener = new pg.Client({ ...pgConfig, database: getWorkerDbName() });
    await listener.connect();
    listener.on('notification', (message) => hub.notifyUserAccessChanged(message.payload ?? ''));
    await listener.query('LISTEN tenant_access_changed');
  };

  // The stream ends either by completing or by the abort tRPC reads as a normal close.
  const endsWithin = async (stream: AsyncIterator<unknown>, ms = 2_000): Promise<boolean> => {
    const outcome = await Promise.race([
      stream.next().then((result) => result.done === true, () => true),
      settle(ms).then(() => false),
    ]);
    return outcome;
  };

  it('should stream a tenant\'s doorbells to a member', async () => {
    const stream = await streamOf(memberId);

    await expect(firstDoorbell(stream)).resolves.toMatchObject({ done: false, value: { tenantId } });
    await stream.return?.();
  });

  it('should stream a tenant\'s doorbells to the super administrator, who is not a member', async () => {
    const stream = await streamOf(superAdminId);

    await expect(firstDoorbell(stream)).resolves.toMatchObject({ done: false, value: { tenantId } });
    await stream.return?.();
  });

  it('should refuse a user with no membership', async () => {
    const stream = await streamOf(strangerId);

    await expect(firstDoorbell(stream)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('should refuse the former super administrator once XTM One stops saying so', async () => {
    await db.execute(sql`UPDATE users SET is_super_admin = false WHERE id = ${superAdminId}`);
    const stream = await streamOf(superAdminId);

    await expect(firstDoorbell(stream)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  describe('once the stream is open', () => {
    beforeEach(listenForAccessChanges);

    it('should end the stream when the member is removed from the tenant', async () => {
      const stream = await streamOf(memberId);
      await firstDoorbell(stream);

      await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);

      await expect(endsWithin(stream)).resolves.toBe(true);
    });

    it('should end the stream when the super administrator flag is withdrawn', async () => {
      const stream = await streamOf(superAdminId);
      await firstDoorbell(stream);

      await db.execute(sql`UPDATE users SET is_super_admin = false WHERE id = ${superAdminId}`);

      await expect(endsWithin(stream)).resolves.toBe(true);
    });

    it('should keep the stream of a user who still reaches the tenant', async () => {
      const otherTenantId = await createTenant(services, memberId);
      const stream = await streamOf(memberId);
      await firstDoorbell(stream);

      await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id = ${otherTenantId} AND user_id = ${memberId}`);

      // return() would queue behind the next() still pending here; the afterEach shutdown ends it.
      await expect(endsWithin(stream, 500)).resolves.toBe(false);
    });

    it('should keep the stream of a super administrator whose flag is untouched by another user losing a membership', async () => {
      const stream = await streamOf(superAdminId);
      await firstDoorbell(stream);

      await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);

      // return() would queue behind the next() still pending here; the afterEach shutdown ends it.
      await expect(endsWithin(stream, 500)).resolves.toBe(false);
    });

    it('should end the stream of a lost access whose notification was dropped, once every watched user is re-checked', async () => {
      await listener?.end();
      listener = undefined;
      const stream = await streamOf(memberId);
      await firstDoorbell(stream);

      await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);
      expect(hub.watchedUserIds()).toEqual([memberId]);
      hub.watchedUserIds().forEach((userId) => hub.notifyUserAccessChanged(userId));

      await expect(endsWithin(stream)).resolves.toBe(true);
    });
  });
});
