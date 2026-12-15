import { createDataChangedHub } from '@app/back/src/features/events/data-changed-hub';
import { eventsRouter } from '@app/back/src/features/events/events-router';
import { watchTenantAccess } from '@app/back/src/features/events/tenant-access-reconcile';
import { protectedProcedure } from '@app/back/src/trpc';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTenant, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db, pool } from '../../setup/db';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

// The LISTEN loop connects through the backend's own config, which the shared setup stubs out.
vi.mock('../../../../back/src/config', () => ({
  config: () => ({
    postgres: { ...pgConfig, database: getWorkerDbName() },
    connectors: {},
    feature_flags: [],
    recompute: { daily_at: '03:00' },
  }),
  pmConfig: {},
  getProcessName: () => 'test',
}));

const services = createTestServices(db);

const LISTEN_QUERY = 'LISTEN tenant_access_changed';

const waitFor = async (predicate: () => boolean | Promise<boolean>, timeoutMs = 5_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error('condition not met in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

const listenerPids = async (): Promise<Array<number>> => {
  const { rows } = await pool.query<{ pid: number }>(
    "SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND query = $1 AND state = 'idle'",
    [LISTEN_QUERY],
  );
  return rows.map((row) => row.pid);
};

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
    await watching;
    watching = undefined;
  });

  let watching: Promise<void> | undefined;
  const watchAccessChanges = async () => {
    watching = watchTenantAccess({
      signal: shutdown.signal,
      hub,
      listTenantReachingPairs: (pairs) => services.withOrigin({ type: 'auth' }).auth.listTenantReachingPairs(pairs),
    });
    await waitFor(async () => (await listenerPids()).length === 1);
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
    beforeEach(watchAccessChanges);

    it('should end the stream when the member is removed from the tenant', async () => {
      const stream = await streamOf(memberId);
      await firstDoorbell(stream);

      await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);

      await expect(endsWithin(stream)).resolves.toBe(true);
    });

    it('should end the stream when the membership moves to another tenant', async () => {
      const { tenantId: otherTenantId } = await createTenantWithAdmin(services);
      const stream = await streamOf(memberId);
      await firstDoorbell(stream);

      await db.execute(sql`UPDATE tenant_users SET tenant_id = ${otherTenantId} WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);

      await expect(endsWithin(stream)).resolves.toBe(true);
    });

    it('should not ring a recheck for an update that leaves the membership where it was', async () => {
      const rang: Array<string> = [];
      hub.watchUserAccess(memberId, tenantId, () => rang.push(memberId));
      hub.watchUserAccess(superAdminId, tenantId, () => rang.push(superAdminId));

      await db.execute(sql`UPDATE tenant_users SET tenant_id = tenant_id, user_id = user_id WHERE tenant_id = ${tenantId} AND user_id = ${memberId}`);
      // Notifications arrive in commit order, so once this later one has rung, the update's would have too.
      await db.execute(sql`UPDATE users SET is_super_admin = false WHERE id = ${superAdminId}`);
      await waitFor(() => rang.includes(superAdminId));

      expect(rang).toEqual([superAdminId]);
    });

    it('should end the stream when the super administrator flag is withdrawn', async () => {
      const stream = await streamOf(superAdminId);
      await firstDoorbell(stream);

      await db.execute(sql`UPDATE users SET is_super_admin = false WHERE id = ${superAdminId}`);

      await expect(endsWithin(stream)).resolves.toBe(true);
    });

    it('should end the stream of the super administrator, who holds no membership, when the tenant is deleted', async () => {
      const stream = await streamOf(superAdminId);
      await firstDoorbell(stream);

      await db.execute(sql`DELETE FROM tenants WHERE id = ${tenantId}`);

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

    it('should end the stream of a lost access whose notification was dropped while the LISTEN reconnected', async () => {
      const stream = await streamOf(memberId);
      await firstDoorbell(stream);

      // The notification fires at commit, so committing once the listener's backend is gone puts the
      // removal inside the reconnect gap.
      const [listenerPid] = await listenerPids();
      const writer = await pool.connect();
      try {
        await writer.query('BEGIN');
        await writer.query('DELETE FROM tenant_users WHERE tenant_id = $1 AND user_id = $2', [tenantId, memberId]);
        await writer.query('SELECT pg_terminate_backend($1)', [listenerPid]);
        await writer.query('COMMIT');
      } finally {
        writer.release();
      }

      await expect(endsWithin(stream, 10_000)).resolves.toBe(true);
    });
  });
});
