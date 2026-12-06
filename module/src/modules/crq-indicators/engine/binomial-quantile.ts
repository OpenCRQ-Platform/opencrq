/**
 * The cumulative masses of `Binomial(trials, probability)` at `0 .. trials - 1`, built outward from
 * the mode and normalised there: started at `k = 0`, the first mass `(1 - p)^n` underflows to 0 on a
 * few hundred trials and takes every other one with it.
 */
const binomialCumulative = (trials: number, probability: number): Float64Array => {
  const masses = new Float64Array(trials + 1);
  const mode = Math.min(trials, Math.floor((trials + 1) * probability));
  const odds = probability / (1 - probability);
  masses[mode] = 1;
  for (let k = mode; k < trials; k += 1) {
    masses[k + 1] = masses[k] * ((trials - k) / (k + 1)) * odds;
  }
  for (let k = mode; k > 0; k -= 1) {
    masses[k - 1] = masses[k] * (k / (trials - k + 1)) / odds;
  }
  const total = masses.reduce((sum, mass) => sum + mass, 0);
  const cumulative = new Float64Array(trials);
  let running = 0;
  for (let k = 0; k < trials; k += 1) {
    running += masses[k] / total;
    cumulative[k] = running;
  }
  return cumulative;
};

/** The smallest `k` whose cumulative mass reaches `uniform`, `trials` when none below it does. */
const quantileOf = (cumulative: Float64Array, uniform: number): number => {
  let low = 0;
  let high = cumulative.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (uniform <= cumulative[middle]) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
};

export interface BinomialTables {
  /**
   * The successes of `trials` independent draws at `probability` that a uniform in (0, 1) reads.
   * Nondecreasing in the uniform, the probability and the trials, so a world reading one uniform
   * never loses a success when either grows.
   */
  readonly quantile: (trials: number, probability: number, uniform: number) => number,
}

/**
 * Binomial quantiles over cumulative tables built once per (trials, probability) and kept for the
 * tables' own lifetime: a run holds one, so what it builds goes with it.
 */
export const createBinomialTables = (): BinomialTables => {
  const byTrials = new Map<number, Map<number, Float64Array>>();
  const cumulativeOf = (trials: number, probability: number): Float64Array => {
    let byProbability = byTrials.get(trials);
    if (byProbability === undefined) {
      byProbability = new Map();
      byTrials.set(trials, byProbability);
    }
    let cumulative = byProbability.get(probability);
    if (cumulative === undefined) {
      cumulative = binomialCumulative(trials, probability);
      byProbability.set(probability, cumulative);
    }
    return cumulative;
  };
  return {
    quantile: (trials, probability, uniform) => {
      if (trials === 0 || probability <= 0) {
        return 0;
      }
      if (probability >= 1) {
        return trials;
      }
      return quantileOf(cumulativeOf(trials, probability), uniform);
    },
  };
};
