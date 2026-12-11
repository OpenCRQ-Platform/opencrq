/**
 * The days an export carries, and the days a counter row is kept: the export catches a missed one up.
 * A row is deleted once its day is more than `RETAINED_DAYS` before today, so today and the 40 days
 * before it, 41 UTC days, are kept.
 */
export const EXPORTED_DAYS = 30;
export const RETAINED_DAYS = 40;
