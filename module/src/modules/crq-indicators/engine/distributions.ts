const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

export const logGamma = (value: number): number => {
  if (value < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * value)) - logGamma(1 - value);
  }
  const shifted = value - 1;
  const series = LANCZOS.reduce((sum, coefficient, index) => sum + coefficient / (shifted + index + 1), 0.99999999999980993);
  const t = shifted + LANCZOS.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(series);
};

/** Lentz's continued fraction for the incomplete beta, converging for `x < (a+1)/(a+b+2)`. */
const betaContinuedFraction = (alpha: number, beta: number, x: number): number => {
  const tiny = 1e-30;
  const qab = alpha + beta;
  let c = 1;
  let d = 1 - (qab * x) / (alpha + 1);
  d = Math.abs(d) < tiny ? tiny : d;
  d = 1 / d;
  let fraction = d;
  for (let m = 1; m <= 200; m += 1) {
    const even = (m * (beta - m) * x) / ((alpha + 2 * m - 1) * (alpha + 2 * m));
    const odd = -((alpha + m) * (qab + m) * x) / ((alpha + 2 * m) * (alpha + 2 * m + 1));
    for (const numerator of [even, odd]) {
      d = 1 + numerator * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + numerator / (Math.abs(c) < tiny ? tiny : c);
      fraction *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-14) {
      break;
    }
  }
  return fraction;
};

/** `I_x(a, b)`, the Beta cumulative distribution function. */
export const regularizedIncompleteBeta = (alpha: number, beta: number, x: number): number => {
  if (x <= 0) {
    return 0;
  }
  if (x >= 1) {
    return 1;
  }
  const front = Math.exp(logGamma(alpha + beta) - logGamma(alpha) - logGamma(beta)
    + alpha * Math.log(x) + beta * Math.log(1 - x));
  return x < (alpha + 1) / (alpha + beta + 2)
    ? (front * betaContinuedFraction(alpha, beta, x)) / alpha
    : 1 - (front * betaContinuedFraction(beta, alpha, 1 - x)) / beta;
};

/**
 * The Beta quantile, by bisection.
 *
 * The engine draws its PERT ranges by inverse transform rather than by rejection, so a draw is a
 * monotone function of one stratified uniform and its marginal is exact.
 */
export const betaQuantile = (alpha: number, beta: number, probability: number): number => {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step += 1) {
    const middle = (low + high) / 2;
    if (regularizedIncompleteBeta(alpha, beta, middle) < probability) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
};

const pertShape = (min: number, likely: number, max: number): { alpha: number, beta: number } => ({
  alpha: 1 + 4 * (likely - min) / (max - min),
  beta: 1 + 4 * (max - likely) / (max - min),
});

/** The PERT quantile on `[min, max]`: a scaled Beta with mode `likely`, inverted rather than drawn. */
export const pertQuantile = (min: number, likely: number, max: number, probability: number): number => {
  if (max <= min) {
    return min;
  }
  const { alpha, beta } = pertShape(min, likely, max);
  return min + (max - min) * betaQuantile(alpha, beta, probability);
};

/** `P(X < value)` for `X` the PERT on `[min, max]`, a step at that value for a range held to one value. */
export const pertBelow = (min: number, likely: number, max: number, value: number): number => {
  if (max <= min) {
    return min < value ? 1 : 0;
  }
  const { alpha, beta } = pertShape(min, likely, max);
  return regularizedIncompleteBeta(alpha, beta, (value - min) / (max - min));
};

const ACKLAM_A = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
const ACKLAM_B = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
const ACKLAM_C = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
const ACKLAM_D = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
const ACKLAM_TAIL = 0.02425;
/** Past this the erf series loses digits to cancellation, and the rational form alone is already accurate in the tail. */
const REFINEMENT_LIMIT = 3.5;

/** The `z` with `P(Z < z) = 0.95` for a standard normal, to the digits of a double. */
const Z_95 = 1.6448536269514722;

const erfSeries = (x: number): number => {
  let term = x;
  let sum = x;
  for (let n = 1; n < 80; n += 1) {
    term *= -(x * x) / n;
    sum += term / (2 * n + 1);
  }
  return (2 / Math.sqrt(Math.PI)) * sum;
};

/** The standard normal quantile: Acklam's rational form, refined by one Halley step against the cumulative function. */
export const normalQuantile = (probability: number): number => {
  if (probability <= 0 || probability >= 1) {
    throw new RangeError('A normal quantile is defined on the open interval (0, 1)');
  }
  const [a, b, c, d] = [ACKLAM_A, ACKLAM_B, ACKLAM_C, ACKLAM_D];
  let x: number;
  if (probability < ACKLAM_TAIL || probability > 1 - ACKLAM_TAIL) {
    const q = Math.sqrt(-2 * Math.log(probability < ACKLAM_TAIL ? probability : 1 - probability));
    const tail = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    x = probability < ACKLAM_TAIL ? tail : -tail;
  } else {
    const q = probability - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q)
      / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  if (Math.abs(x) < REFINEMENT_LIMIT) {
    const error = 0.5 * (1 + erfSeries(x / Math.SQRT2)) - probability;
    const step = error * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
    x -= step / (1 + (x * step) / 2);
  }
  return x;
};

/** The log-normal whose 5 % and 95 % quantiles are `p5` and `p95`; `p5 === p95` gives `sigma = 0`. */
export const logNormalFromP5P95 = (p5: number, p95: number): { mu: number, sigma: number } => {
  if (p5 <= 0 || p95 < p5) {
    throw new RangeError(`A log-normal needs 0 < p5 <= p95, got p5=${p5} and p95=${p95}`);
  }
  return { mu: (Math.log(p5) + Math.log(p95)) / 2, sigma: (Math.log(p95) - Math.log(p5)) / (2 * Z_95) };
};

export const logNormalQuantile = (mu: number, sigma: number, probability: number): number =>
  Math.exp(mu + sigma * normalQuantile(probability));
