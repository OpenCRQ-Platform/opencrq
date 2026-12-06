interface ArrivalHorizon {
  years: number,
  middle: number,
  pessimistic: number,
  optimistic: number,
}

/** January 1st of `year` in UTC, where the arrival chart places that year. */
export const yearTimestamp = (year: number): number => Date.UTC(year, 0, 1);

/** The last year the survey reads: past it, an arrival never comes. */
export const curveEndYear = (surveyYear: number, curve: ReadonlyArray<ArrivalHorizon>): number =>
  surveyYear + (curve.at(-1)?.years ?? 0);

/** Where the end of sensitivity is marked: data sensitive forever, or past the survey, sits at the end of the curve. */
export const markerYear = (surveyYear: number, curve: ReadonlyArray<ArrivalHorizon>, sensitivityEndYear: number | null): number =>
  Math.min(sensitivityEndYear ?? Number.POSITIVE_INFINITY, curveEndYear(surveyYear, curve));

/** The share of the worlds the survey's last timeframe leaves without an arrival. */
export const neverShare = (curve: ReadonlyArray<ArrivalHorizon>): number => 1 - (curve.at(-1)?.middle ?? 0);

/** Whether a label at `year` reads leftward, so that it stays inside the plot near its right edge. */
export const labelReadsLeft = (year: number, fromYear: number, toYear: number): boolean =>
  toYear > fromYear && (year - fromYear) / (toYear - fromYear) > 0.75;

/** A share of the worlds said as a count: "1 in 3" below a half, "7 in 10" above it. */
export type WorldOdds =
  | { kind: 'none' }
  | { kind: 'one-in', worlds: number }
  | { kind: 'in-ten', worlds: number }
  | { kind: 'nearly-all' };

export const worldOdds = (share: number): WorldOdds => {
  if (share <= 0) {
    return { kind: 'none' };
  }
  if (share < 0.5) {
    return { kind: 'one-in', worlds: Math.round(1 / share) };
  }
  const tenths = Math.round(share * 10);
  return tenths >= 10 ? { kind: 'nearly-all' } : { kind: 'in-ten', worlds: tenths };
};
