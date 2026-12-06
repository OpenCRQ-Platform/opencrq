const DAY_MS = 86_400_000;
const NICE_STEPS = [1, 2, 2.5, 5, 10];
const DAY_STEPS = [1, 2, 3, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6, 12];
const YEAR_STEPS = [1, 2, 5, 10, 20, 50];
/** Below this span the axis is marked by days, above it by month starts. */
const DAY_TICKS_MAX_SPAN_MS = 62 * DAY_MS;

/**
 * Round y ticks from `min` covering `max` in at most `count` steps, the last tick at or above it.
 * A flat or empty series still gets an axis of one step.
 */
export const niceTicks = (min: number, max: number, count: number): Array<number> => {
  const span = max - min;
  if (!(span > 0)) {
    return [min, min + 1];
  }
  const rough = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = (NICE_STEPS.find((candidate) => candidate * magnitude >= rough) ?? 10) * magnitude;
  const start = Math.floor(min / step) * step;
  const steps = Math.ceil((max - start) / step - 1e-9);
  return Array.from({ length: Math.max(steps, 1) + 1 }, (_, index) => start + index * step);
};

const utcMonthStart = (timestamp: number): Date => {
  const date = new Date(timestamp);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
};

/**
 * Ticks of a UTC time axis between `min` and `max`, at most `maxCount` of them: whole days on a
 * window of two months or less, month starts beyond it, the step widened until they fit, then
 * round years when even a yearly month step does not.
 */
export const timeTicks = (min: number, max: number, maxCount: number): Array<number> => {
  if (!(max > min) || maxCount < 1) {
    return [];
  }
  if (max - min <= DAY_TICKS_MAX_SPAN_MS) {
    const firstDay = Math.ceil(min / DAY_MS) * DAY_MS;
    const days = Math.floor((max - firstDay) / DAY_MS) + 1;
    const step = DAY_STEPS.find((candidate) => Math.ceil(days / candidate) <= maxCount) ?? Math.ceil(days / maxCount);
    return Array.from({ length: Math.ceil(days / step) }, (_, index) => firstDay + index * step * DAY_MS).filter((tick) => tick <= max);
  }
  const start = utcMonthStart(min);
  const first = start.getTime() < min ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)) : start;
  const months: Array<number> = [];
  for (let month = 0; ; month += 1) {
    const tick = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + month, 1);
    if (tick > max) {
      break;
    }
    months.push(tick);
  }
  const step = MONTH_STEPS.find((candidate) => Math.ceil(months.length / candidate) <= maxCount);
  if (step !== undefined) {
    return months.filter((_, index) => index % step === 0);
  }
  const januaries = months.filter((tick) => new Date(tick).getUTCMonth() === 0);
  const yearStep = YEAR_STEPS.find((candidate) => Math.ceil(januaries.length / candidate) <= maxCount) ?? Math.ceil(januaries.length / maxCount);
  return januaries.filter((tick) => new Date(tick).getUTCFullYear() % yearStep === 0);
};

/** A UTC timestamp written in `locale`, so the axis names its months in the application language. */
export const formatTimeTick = (timestamp: number, locale: string, format: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(locale, { ...format, timeZone: 'UTC' }).format(timestamp);

/** Index of the value of `xs` closest to `x`, -1 when `xs` is empty. */
export const nearestIndex = (xs: ReadonlyArray<number>, x: number): number => {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  xs.forEach((value, index) => {
    const distance = Math.abs(value - x);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
};

/**
 * Right margin of the plot: the default, or a gutter wide enough for the longest rule label drawn
 * right of the plot (`charPx` per character, `gapPx` before and after it), so the label follows its
 * length and locale and never sits over a column.
 */
export const rightGutter = (labels: ReadonlyArray<string | undefined>, defaultPx: number, charPx: number, gapPx: number): number => {
  const longest = Math.max(0, ...labels.map((label) => label?.length ?? 0));
  return longest > 0 ? Math.max(defaultPx, longest * charPx + 2 * gapPx) : defaultPx;
};
