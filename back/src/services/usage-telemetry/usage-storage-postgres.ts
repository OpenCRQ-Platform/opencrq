import type { DrizzleDB } from '@app/module';
import { schema } from '@app/module';
import { and, asc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { ExportOutcome, ExportStatus, UsageTelemetryStorage } from './usage-storage';

const LEASE_KEY = 'usage_telemetry_lease_expires_at';
const OUTCOME_KEY = 'usage_telemetry_last_outcome';
const ATTEMPT_KEY = 'usage_telemetry_last_attempt_at';
const SUCCESS_KEY = 'usage_telemetry_last_success_at';

const { platformMetadata, usageTelemetryCounters: counters } = schema;

// The day is cut on the database's clock, in UTC, so that no server or session time zone moves an
// event to its neighbour day.
const utcToday = sql`(now() at time zone 'utc')::date`;

const isOutcome = (value: string | undefined): value is ExportOutcome => value === 'sent' || value === 'unreachable';

// A labelled series stores one row per label under `<series>:<label>`: no series name holds the
// separator, so a key splits at its first one.
const LABEL_SEPARATOR = ':';

const counterKey = (series: string, label: string | undefined): string =>
  (label === undefined ? series : `${series}${LABEL_SEPARATOR}${label}`);

export const createPostgresUsageStorage = (db: DrizzleDB): UsageTelemetryStorage => ({
  increment: async (series, { label, by = 1 } = {}) => {
    await db.insert(counters)
      .values({ series: counterKey(series, label), day: utcToday, value: by })
      .onConflictDoUpdate({ target: [counters.series, counters.day], set: { value: sql`${counters.value} + ${by}::integer` } });
  },

  readDays: async (series, days) => {
    const prefix = `${series}${LABEL_SEPARATOR}`;
    const rows = await db.select({ key: counters.series, day: counters.day, value: counters.value })
      .from(counters)
      .where(and(
        or(eq(counters.series, series), sql`starts_with(${counters.series}, ${prefix})`),
        sql`${counters.day} > ${utcToday} - ${days}::integer`,
      ))
      .orderBy(asc(counters.day), asc(counters.series));
    return rows.map(({ key, day, value }) => (key === series ? { day, value } : { day, value, label: key.slice(prefix.length) }));
  },

  deleteDaysBeyond: async (days) => {
    await db.delete(counters).where(lt(counters.day, sql`${utcToday} - ${days}::integer`));
  },

  takeLease: async (durationMs) => {
    // Only an expired value is overwritten, so the statement returns a row to exactly one caller.
    const taken = await db.insert(platformMetadata)
      .values({
        key: LEASE_KEY,
        value: sql`to_char((now() + ${durationMs}::double precision * interval '1 millisecond') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      })
      .onConflictDoUpdate({
        target: platformMetadata.key,
        set: { value: sql`excluded.value` },
        setWhere: sql`${platformMetadata.value}::timestamptz <= now()`,
      })
      .returning({ key: platformMetadata.key });
    return taken.length > 0;
  },

  recordAttempt: async (outcome, at) => {
    const attemptedAt = at.toISOString();
    const rows = [
      { key: OUTCOME_KEY, value: outcome },
      { key: ATTEMPT_KEY, value: attemptedAt },
      ...(outcome === 'sent' ? [{ key: SUCCESS_KEY, value: attemptedAt }] : []),
    ];
    await db.insert(platformMetadata)
      .values(rows)
      .onConflictDoUpdate({ target: platformMetadata.key, set: { value: sql`excluded.value` } });
  },

  readStatus: async () => {
    const rows = await db.select().from(platformMetadata).where(inArray(platformMetadata.key, [OUTCOME_KEY, ATTEMPT_KEY, SUCCESS_KEY]));
    const byKey = new Map(rows.map(({ key, value }) => [key, value]));
    const outcome = byKey.get(OUTCOME_KEY);
    const attemptedAt = byKey.get(ATTEMPT_KEY);
    if (!isOutcome(outcome) || !attemptedAt) {
      return undefined;
    }
    const status: ExportStatus = { outcome, attemptedAt };
    const lastSuccessAt = byKey.get(SUCCESS_KEY);
    return lastSuccessAt ? { ...status, lastSuccessAt } : status;
  },
});
