const MASSES_CACHE_LIMIT = 256;
const massesCache = new Map<string, Float64Array>();

/**
 * The binomial masses, built outward from the mode and normalised there: started at `k = 0`, the
 * first mass `(1 - p)^n` underflows to 0 on a few hundred trials and takes every other one with it.
 */
const binomialMasses = (trials: number, probability: number): Float64Array => {
  const key = `${trials}:${probability}`;
  const cached = massesCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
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
  for (let k = 0; k <= trials; k += 1) {
    masses[k] /= total;
  }
  if (massesCache.size >= MASSES_CACHE_LIMIT) {
    massesCache.clear();
  }
  massesCache.set(key, masses);
  return masses;
};

/**
 * The successes of `trials` independent draws at `probability` that a uniform in (0, 1) reads: the
 * smallest `k` whose cumulative mass reaches it. Nondecreasing in the uniform, the probability and
 * the trials, so a world reading one uniform never loses a success when either grows.
 */
export const binomialQuantile = (trials: number, probability: number, uniform: number): number => {
  if (trials === 0 || probability <= 0) {
    return 0;
  }
  if (probability >= 1) {
    return trials;
  }
  const masses = binomialMasses(trials, probability);
  let cumulative = 0;
  for (let k = 0; k < trials; k += 1) {
    cumulative += masses[k];
    if (uniform <= cumulative) {
      return k;
    }
  }
  return trials;
};
