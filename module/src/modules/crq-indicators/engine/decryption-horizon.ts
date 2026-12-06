/**
 * When a quantum computer able to break today's public-key exchange arrives: the default
 * distribution each world draws its arrival year from.
 *
 * Source: Global Risk Institute, Quantum Threat Timeline Report 2025 (M. Mosca and M. Piani,
 * evolutionQ, published March 2026), a survey of 26 experts on the likelihood that a quantum
 * computer factors a 2048-bit RSA modulus in under 24 hours within 5, 10, 15, 20 and 30 years.
 * The counts below are its raw responses (appendix A.4). The report averages them twice, every
 * answer read at the top of its likelihood bin (optimistic) then at the bottom (pessimistic): 28 %
 * and 49 % within 10 years, 51 % and 70 % within 15. Each timeframe here reads the middle of the
 * two, the report's own mid-point estimate.
 *
 * A policy deadline (a date by which a migration must be done) is not a forecast and does not
 * enter it.
 */

/** The timeframes count from the year the experts answered in. */
export const DECRYPTION_HORIZON_SURVEY_YEAR = 2025;

/** The survey as a reader is told about it: its publisher and title, and its month of publication (ISO 8601). */
export const DECRYPTION_HORIZON_SOURCE = {
  label: 'Global Risk Institute, Quantum Threat Timeline Report 2025',
  publishedOn: '2026-03',
} as const;

/**
 * The report's likelihood bins, least likely first, each with the cumulative probability its
 * optimistic and its pessimistic reading assign.
 */
const LIKELIHOOD_BINS = [
  { optimistic: 0.01, pessimistic: 0 },
  { optimistic: 0.05, pessimistic: 0.01 },
  { optimistic: 0.3, pessimistic: 0.05 },
  { optimistic: 0.7, pessimistic: 0.3 },
  { optimistic: 0.95, pessimistic: 0.7 },
  { optimistic: 0.99, pessimistic: 0.95 },
  { optimistic: 1, pessimistic: 0.99 },
] as const;

/** Per timeframe in years, the number of experts who picked each bin, in the order of `LIKELIHOOD_BINS`. */
const SURVEY_RESPONSES: ReadonlyArray<{ readonly years: number, readonly counts: ReadonlyArray<number> }> = [
  { years: 5, counts: [13, 5, 6, 1, 1, 0, 0] },
  { years: 10, counts: [3, 4, 6, 7, 4, 1, 1] },
  { years: 15, counts: [0, 3, 5, 3, 9, 4, 2] },
  { years: 20, counts: [0, 0, 2, 6, 6, 4, 8] },
  { years: 30, counts: [0, 0, 1, 3, 5, 5, 12] },
];

export interface SurveyAverage {
  readonly years: number,
  readonly optimistic: number,
  readonly pessimistic: number,
}

const respondentsOf = (counts: ReadonlyArray<number>): number => counts.reduce((total, count) => total + count, 0);

/** How many experts answered, every timeframe having the same respondents. */
export const DECRYPTION_HORIZON_RESPONDENTS = respondentsOf(SURVEY_RESPONSES[0].counts);

export const surveyAverages = (): Array<SurveyAverage> => SURVEY_RESPONSES.map(({ years, counts }) => {
  const respondents = respondentsOf(counts);
  const averageOf = (reading: 'optimistic' | 'pessimistic'): number =>
    counts.reduce((total, count, bin) => total + count * LIKELIHOOD_BINS[bin][reading], 0) / respondents;
  return { years, optimistic: averageOf('optimistic'), pessimistic: averageOf('pessimistic') };
});

/** The cumulative probability of an arrival as each reading gives it; the worlds draw from `middle`. */
export interface DecryptionArrivalReadings {
  readonly middle: number,
  readonly pessimistic: number,
  readonly optimistic: number,
}

export type DecryptionArrivalHorizon = DecryptionArrivalReadings & { readonly years: number };

/**
 * The readings on the survey year and at each timeframe after it. Linear between two of them, a
 * choice of OpenCRQ's: the report gives the timeframes only.
 */
const CUMULATIVE: ReadonlyArray<DecryptionArrivalHorizon> = [
  { years: 0, middle: 0, pessimistic: 0, optimistic: 0 },
  ...surveyAverages().map(({ years, optimistic, pessimistic }) => ({ years, middle: (optimistic + pessimistic) / 2, pessimistic, optimistic })),
];

export const decryptionArrivalCurve = (): ReadonlyArray<DecryptionArrivalHorizon> => CUMULATIVE;

const readingAt = (years: number, reading: keyof DecryptionArrivalReadings): number => {
  if (years <= 0) {
    return 0;
  }
  for (let index = 1; index < CUMULATIVE.length; index += 1) {
    const upper = CUMULATIVE[index];
    if (years <= upper.years) {
      const lower = CUMULATIVE[index - 1];
      return lower[reading] + (upper[reading] - lower[reading]) * (years - lower.years) / (upper.years - lower.years);
    }
  }
  return CUMULATIVE[CUMULATIVE.length - 1][reading];
};

/** The three readings of an arrival within `years` of the survey; past the last timeframe, those of the last. */
export const decryptionArrivalReadings = (years: number): DecryptionArrivalReadings => ({
  middle: readingAt(years, 'middle'),
  pessimistic: readingAt(years, 'pessimistic'),
  optimistic: readingAt(years, 'optimistic'),
});

/** The probability that the arrival falls within `years` of the survey. */
export const decryptionArrivalProbability = (years: number): number => readingAt(years, 'middle');

/**
 * The arrival year a world whose uniform is `uniform` reads, as a fractional calendar year. Past
 * the last timeframe the survey's answer is "more than 30 years, if ever", which names no year:
 * that share of the worlds reads `Infinity`, an arrival that never comes.
 */
export const decryptionArrivalYear = (uniform: number): number => {
  for (let index = 1; index < CUMULATIVE.length; index += 1) {
    const upper = CUMULATIVE[index];
    if (uniform <= upper.middle) {
      const lower = CUMULATIVE[index - 1];
      const years = lower.years + (upper.years - lower.years) * (uniform - lower.middle) / (upper.middle - lower.middle);
      return DECRYPTION_HORIZON_SURVEY_YEAR + years;
    }
  }
  return Number.POSITIVE_INFINITY;
};
