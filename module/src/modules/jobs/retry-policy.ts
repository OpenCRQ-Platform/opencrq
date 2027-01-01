import { UpstreamUnavailableError } from './types';

export interface RetryPolicy {
  baseDelayMs: number,
  maxDelayMs: number,
  exponentBase: number,
  jitterMin: number,
  jitterMax: number,
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  baseDelayMs: 1_000,
  maxDelayMs: 5 * 60 * 1_000,
  exponentBase: 2,
  jitterMin: 0.5,
  jitterMax: 1.5,
};

const MAX_SAFE_ATTEMPT = 20;

export const computeRetryDelayMs = (
  attempt: number,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): number => {
  const safeAttempt = Math.max(0, Math.min(attempt, MAX_SAFE_ATTEMPT));
  const exponential = policy.baseDelayMs * (policy.exponentBase ** safeAttempt);
  const jitter = policy.jitterMin + Math.random() * (policy.jitterMax - policy.jitterMin);
  // Cap applied after jitter so jitterMax can't push past maxDelayMs.
  return Math.min(Math.floor(exponential * jitter), policy.maxDelayMs);
};

const MINUTE_MS = 60 * 1_000;

/** The wait after each failure in a row; the last one repeats for every failure past the list. */
const UPSTREAM_RETRY_WAITS_MS: ReadonlyArray<number> = [1, 5, 15, 30, 60].map((minutes) => minutes * MINUTE_MS);

/** A longer `Retry-After` is cut to this, so a wrong header cannot park a run for days. */
export const UPSTREAM_RETRY_AFTER_CAP_MS = 6 * 60 * MINUTE_MS;

// Only ever lengthens the wait, so that `Retry-After` holds and tenants sharing an address spread out.
const UPSTREAM_RETRY_JITTER = 0.1;

/**
 * @param attempt the attempt that failed, counted from 1
 * @param retryAfterMs the wait the API asked for, which can lengthen the run's own wait but not shorten it
 */
export const upstreamRetryDelayMs = (attempt: number, retryAfterMs: number = 0): number => {
  const index = Math.min(Math.max(attempt, 1), UPSTREAM_RETRY_WAITS_MS.length) - 1;
  const waitMs = Math.max(UPSTREAM_RETRY_WAITS_MS[index], Math.min(retryAfterMs, UPSTREAM_RETRY_AFTER_CAP_MS));
  return Math.floor(waitMs * (1 + Math.random() * UPSTREAM_RETRY_JITTER));
};

/** The waits a failed run takes, from the error that failed it. */
export const retryDelayFor = (err: unknown): ((attempt: number) => number) =>
  (err instanceof UpstreamUnavailableError
    ? (attempt) => upstreamRetryDelayMs(attempt, err.retryAfterMs)
    : (attempt) => computeRetryDelayMs(attempt));

export const computeNextRunAfter = (
  attempt: number,
  now: Date = new Date(),
  policy?: RetryPolicy,
): Date => new Date(now.getTime() + computeRetryDelayMs(attempt, policy));

/**
 * A deferred run waits a quarter of its age, counted from its first start, between `minDelayMs`
 * and `maxDelayMs`: inputs a few seconds away are met within seconds, and a long wait costs a few
 * dozen claims rather than one every `minDelayMs`.
 */
export interface DeferralPolicy {
  minDelayMs: number,
  maxDelayMs: number,
  /** Past this age, counted from the run's first start, the run is no longer deferred. */
  maxWaitMs: number,
}

// The awaited job's own time once booked: its wait in the queue and its run.
const AWAITED_JOB_ALLOWANCE_MS = 5 * 60 * 1_000;

/** `bookingCapMs` is the longest the dispatcher takes to book the job a deferred run waits for. */
export const deferralPolicyFor = (bookingCapMs: number): DeferralPolicy => ({
  minDelayMs: 2_000,
  maxDelayMs: 30_000,
  maxWaitMs: bookingCapMs + AWAITED_JOB_ALLOWANCE_MS,
});

export const deferralDelayMs = (ageMs: number, policy: DeferralPolicy): number =>
  Math.ceil(Math.min(policy.maxDelayMs, Math.max(policy.minDelayMs, ageMs / 4)));
