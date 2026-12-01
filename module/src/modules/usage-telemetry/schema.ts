import { date, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';

/**
 * Usage telemetry's day counters: one row per series and UTC day, platform-wide. No tenant column on
 * purpose, the counts are cross-tenant totals and never per tenant or per user. Left out of the
 * in-place update tables: a few hundred rows rewritten one transaction at a time stay on their page
 * at the default fill factor.
 */
export const usageTelemetryCounters = pgTable('usage_telemetry_counters', {
  series: text('series').notNull(),
  /** A UTC day, `YYYY-MM-DD`. */
  day: date('day', { mode: 'string' }).notNull(),
  /** What a labelled series counts by (a page, say), the empty string for a series without one. */
  label: text('label').notNull().default(''),
  value: integer('value').notNull(),
}, (t) => [
  primaryKey({ name: 'usage_telemetry_counters_pk', columns: [t.series, t.day, t.label] }),
]);
