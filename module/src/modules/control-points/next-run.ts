const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

interface FieldSpec {
  min: number,
  max: number,
  names?: ReadonlyArray<string>,
  /** The first name's value: day names start at 0, month names at 1. */
  nameBase?: number,
}

const SECOND: FieldSpec = { min: 0, max: 59 };
const MINUTE: FieldSpec = { min: 0, max: 59 };
const HOUR: FieldSpec = { min: 0, max: 23 };
const DAY_OF_MONTH: FieldSpec = { min: 1, max: 31 };
const MONTH: FieldSpec = { min: 1, max: 12, names: MONTH_NAMES, nameBase: 1 };
// 7 is Sunday as well as 0, as in every cron dialect.
const DAY_OF_WEEK: FieldSpec = { min: 0, max: 7, names: DAY_NAMES, nameBase: 0 };

/** One recurrence field: the values it allows, null when it allows any (`*` or `?`). */
type FieldValues = Set<number> | null;

const valueOf = (token: string, spec: FieldSpec): number | null => {
  const named = spec.names?.indexOf(token.toUpperCase()) ?? -1;
  if (named >= 0) {
    return named + (spec.nameBase ?? 0);
  }
  if (!/^\d+$/.test(token)) {
    return null;
  }
  const value = Number(token);
  return value >= spec.min && value <= spec.max ? value : null;
};

/** The values a field allows, `undefined` for a syntax this reading does not know (`L`, `W`, `#`). */
const parseField = (field: string, spec: FieldSpec): FieldValues | undefined => {
  if (field === '*' || field === '?') {
    return null;
  }
  const values = new Set<number>();
  for (const part of field.split(',')) {
    const [range, stepText, extra] = part.split('/');
    if (range === undefined || extra !== undefined) {
      return undefined;
    }
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) {
      return undefined;
    }
    let from: number | null;
    let to: number | null;
    if (range === '*') {
      from = spec.min;
      to = spec.max;
    } else if (range.includes('-')) {
      const [low, high] = range.split('-');
      from = low === undefined ? null : valueOf(low, spec);
      to = high === undefined ? null : valueOf(high, spec);
    } else {
      from = valueOf(range, spec);
      to = stepText === undefined ? from : spec.max;
    }
    if (from === null || to === null || from > to) {
      return undefined;
    }
    for (let value = from; value <= to; value += step) {
      values.add(value);
    }
  }
  return values;
};

const allows = (values: FieldValues, value: number): boolean => values === null || values.has(value);

const SEARCH_DAYS = 366 * 5;

/**
 * The first time at or after `from` an OpenAEV recurrence fires, in UTC, as OpenAEV schedules it:
 * a cron of six fields, seconds first. Null for a recurrence this reading cannot parse, one ended
 * before that time, or one with no firing within five years.
 */
export const nextRunOf = (
  recurrence: string | null,
  window: { start: Date | null, end: Date | null },
  from: Date,
): Date | null => {
  if (recurrence === null) {
    return null;
  }
  const fields = recurrence.trim().split(/\s+/);
  if (fields.length !== 6) {
    return null;
  }
  const [secondField = '', minuteField = '', hourField = '', dayField = '', monthField = '', weekdayField = ''] = fields;
  const seconds = parseField(secondField, SECOND);
  const minutes = parseField(minuteField, MINUTE);
  const hours = parseField(hourField, HOUR);
  const days = parseField(dayField, DAY_OF_MONTH);
  const months = parseField(monthField, MONTH);
  const weekdays = parseField(weekdayField, DAY_OF_WEEK);
  if (seconds === undefined || minutes === undefined || hours === undefined || days === undefined || months === undefined || weekdays === undefined) {
    return null;
  }
  const sorted = (values: FieldValues, spec: FieldSpec): Array<number> =>
    (values === null ? Array.from({ length: spec.max - spec.min + 1 }, (_, index) => spec.min + index) : [...values].sort((one, other) => one - other));
  const secondList = sorted(seconds, SECOND);
  const minuteList = sorted(minutes, MINUTE);
  const hourList = sorted(hours, HOUR);

  const earliest = window.start !== null && window.start > from ? window.start : from;
  const startMs = Math.ceil(earliest.getTime() / 1000) * 1000;
  const dayStart = new Date(startMs);
  dayStart.setUTCHours(0, 0, 0, 0);
  for (let offset = 0; offset < SEARCH_DAYS; offset++) {
    const day = new Date(dayStart.getTime() + offset * 86_400_000);
    const weekday = day.getUTCDay();
    if (!allows(months, day.getUTCMonth() + 1) || !allows(days, day.getUTCDate())
      || !(allows(weekdays, weekday) || (weekday === 0 && allows(weekdays, 7)))) {
      continue;
    }
    for (const hour of hourList) {
      for (const minute of minuteList) {
        for (const second of secondList) {
          const at = day.getTime() + ((hour * 60 + minute) * 60 + second) * 1000;
          if (at >= startMs) {
            return window.end !== null && at > window.end.getTime() ? null : new Date(at);
          }
        }
      }
    }
  }
  return null;
};
