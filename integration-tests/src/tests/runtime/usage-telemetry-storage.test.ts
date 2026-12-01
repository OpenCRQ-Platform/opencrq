import { schema } from '@app/module';
import { createPostgresUsageStorage } from '@app/back/src/services/usage-telemetry/usage-storage-postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '../../setup/db';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { truncateAllTables } from '../../setup/test-context';

const storage = createPostgresUsageStorage(db);
const SERIES = 'user_sign_ins_by_day';

const utcDayOffset = (offset: number) => sql`(now() at time zone 'utc')::date + ${offset}::integer`;

const seedDay = async (series: string, offset: number, value: number) => {
  await db.insert(schema.usageTelemetryCounters).values({ series, day: utcDayOffset(offset), value });
};

const readRows = (series: string) => db.select().from(schema.usageTelemetryCounters).where(eq(schema.usageTelemetryCounters.series, series));

const utcToday = () => new Date().toISOString().slice(0, 10);

describe('Usage telemetry storage (PostgreSQL)', () => {
  const sessions: Array<pg.Pool> = [];

  beforeEach(async () => {
    await truncateAllTables(db);
  });

  afterAll(async () => {
    await Promise.all(sessions.map((session) => session.end()));
  });

  describe('counters', () => {
    it('should add each event to the row of its day, whichever connection records it', async () => {
      const other = createPostgresUsageStorage(drizzle(pool, { schema }));

      await Promise.all(Array.from({ length: 20 }, (_, index) => (index % 2 === 0 ? storage : other).increment(SERIES)));

      const rows = await readRows(SERIES);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.value).toBe(20);
    });

    it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])('should count an event on its UTC day whatever the time zone of the database session (%s)', async (timeZone) => {
      const session = new pg.Pool({ ...pgConfig, database: getWorkerDbName(), options: `-c timezone=${timeZone}`, max: 1 });
      sessions.push(session);
      const before = utcToday();

      await createPostgresUsageStorage(drizzle(session, { schema })).increment(SERIES);

      const after = utcToday();
      const [row] = await readRows(SERIES);
      expect([before, after]).toContain(row?.day);
    });

    it('should keep one row per label, add `by` to it, and give an unlabelled row no label', async () => {
      await storage.increment(SERIES, { label: '/risks' });
      await storage.increment(SERIES, { label: '/risks' });
      await storage.increment(SERIES, { label: '/assets', by: 5 });
      await storage.increment(SERIES, { label: '/assets', by: 2 });
      await storage.increment(SERIES);

      const days = await storage.readDays(SERIES, 30);

      expect(days.map(({ label, value }) => [label ?? null, value])).toEqual([[null, 1], ['/assets', 7], ['/risks', 2]]);
      expect(days[0]).not.toHaveProperty('label');
      expect((await readRows(SERIES)).map(({ label }) => label).toSorted()).toEqual(['', '/assets', '/risks']);
    });

    it('should read the last 30 UTC days, today included, oldest first', async () => {
      await seedDay(SERIES, -30, 1);
      await seedDay(SERIES, -29, 2);
      await seedDay(SERIES, -1, 3);
      await seedDay(SERIES, 0, 4);
      await seedDay('other_series', 0, 9);

      const days = await storage.readDays(SERIES, 30);

      expect(days.map(({ value }) => value)).toEqual([2, 3, 4]);
      expect(days[2]?.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('should drop the days older than the retention and keep the others', async () => {
      await seedDay(SERIES, -41, 1);
      await seedDay(SERIES, -40, 2);
      await seedDay(SERIES, -39, 3);

      await storage.deleteDaysBeyond(40);

      expect((await readRows(SERIES)).map(({ value }) => value).sort()).toEqual([2, 3]);
    });
  });

  describe('lease', () => {
    it('should hand the lease to one caller among many', async () => {
      const taken = await Promise.all(Array.from({ length: 10 }, () => storage.takeLease(60_000)));

      expect(taken.filter(Boolean)).toHaveLength(1);
    });

    it('should not hand an unexpired lease over, and hand it over once it has expired', async () => {
      expect(await storage.takeLease(60_000)).toBe(true);
      expect(await storage.takeLease(60_000)).toBe(false);

      await db.update(schema.platformMetadata)
        .set({ value: sql`to_char(now() - interval '1 second', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` })
        .where(eq(schema.platformMetadata.key, 'usage_telemetry_lease_expires_at'));

      expect(await storage.takeLease(60_000)).toBe(true);
    });

    it('should keep the lease for the interval it was taken for', async () => {
      await storage.takeLease(3 * 60 * 60 * 1000);

      const [{ hours }] = (await db.execute<{ hours: number }>(sql`
        SELECT extract(epoch FROM (value::timestamptz - now())) / 3600 AS hours
        FROM platform_metadata WHERE key = 'usage_telemetry_lease_expires_at'`)).rows;

      expect(Number(hours)).toBeGreaterThan(2.99);
      expect(Number(hours)).toBeLessThanOrEqual(3);
    });
  });

  describe('status', () => {
    it('should read nothing before the first attempt', async () => {
      expect(await storage.readStatus()).toBeUndefined();
    });

    it('should keep the date of the last success through an attempt that fails', async () => {
      const sent = new Date('2026-12-01T06:00:00.000Z');
      const failed = new Date('2026-12-01T12:00:00.000Z');

      await storage.recordAttempt('sent', sent);
      expect(await storage.readStatus()).toEqual({ outcome: 'sent', attemptedAt: sent.toISOString(), lastSuccessAt: sent.toISOString() });

      await storage.recordAttempt('unreachable', failed);
      expect(await storage.readStatus()).toEqual({ outcome: 'unreachable', attemptedAt: failed.toISOString(), lastSuccessAt: sent.toISOString() });
    });

    it('should read a failed attempt back as such, and keep the date of the last success', async () => {
      const sent = new Date('2026-12-01T06:00:00.000Z');
      const failed = new Date('2026-12-01T12:00:00.000Z');

      await storage.recordAttempt('sent', sent);
      await storage.recordAttempt('failed', failed);

      expect(await storage.readStatus()).toEqual({ outcome: 'failed', attemptedAt: failed.toISOString(), lastSuccessAt: sent.toISOString() });
    });

    it('should carry no success date while none has reached the collector', async () => {
      await storage.recordAttempt('unreachable', new Date('2026-12-01T06:00:00.000Z'));

      expect(await storage.readStatus()).toEqual({ outcome: 'unreachable', attemptedAt: '2026-12-01T06:00:00.000Z' });
    });
  });
});
