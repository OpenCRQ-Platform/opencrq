/** A share in [0, 1] as a whole percent, rounded half up. */
export const coveragePercent = (coverage: number): number => Math.round(coverage * 100);

/** The annual loss a move would leave, never below zero; null while the scenario has no ALE. */
export const riskLeft = (aleMean: number | null, reduction: number): number | null =>
  (aleMean === null ? null : Math.max(0, aleMean - reduction));

/** A "fix this asset" gain: its lever divided by the failing assets the lever fixes. */
export interface FixShare {
  failingAssets: number,
  mean: number,
}

/** The lever a share divides: fixing every one of its failing assets. */
export interface SharedLever {
  failingAssets: number,
  mean: number,
}

export const leverOfShare = (share: FixShare): SharedLever => ({ failingAssets: share.failingAssets, mean: share.mean * share.failingAssets });

/**
 * The lever every share of a list divides, so a list can name it once; null when two shares divide
 * different levers, or none is priced. Two shares of one lever differ only by rounding.
 */
export const commonLeverOf = (shares: ReadonlyArray<FixShare & { controlName: string | null }>): SharedLever | null => {
  const [first, ...rest] = shares;
  if (first === undefined) {
    return null;
  }
  const lever = leverOfShare(first);
  const sameLever = rest.every((share) => share.controlName === first.controlName
    && share.failingAssets === first.failingAssets
    && Math.abs(leverOfShare(share).mean - lever.mean) <= Math.max(1, Math.abs(lever.mean) * 1e-9));
  return sameLever ? lever : null;
};

export interface RetentionWhatIfInput {
  lifetimeYears: number | null,
  aleMean: number | null,
  levels: ReadonlyArray<{ lifetimeYears: number, mean: number | null, p10: number | null, p90: number | null }>,
}

export type RetentionReading =
  | { state: 'not-computed' }
  | { state: 'empty' }
  | { state: 'invalid' }
  | { state: 'not-shorter' }
  | { state: 'amount', mean: number, p10: number | null, p90: number | null, riskLeft: number };

/**
 * What a shorter lifetime typed by the reader would leave of the scenario's risk. A lifetime the run
 * priced no level for, below the scenario's own, saves nothing: past the last arrival its worlds drew,
 * a lifetime prices as forever does.
 */
export const retentionReading = (whatIf: RetentionWhatIfInput, enteredYears: number | null): RetentionReading => {
  if (whatIf.aleMean === null || whatIf.levels.length === 0) {
    return { state: 'not-computed' };
  }
  if (enteredYears === null) {
    return { state: 'empty' };
  }
  if (!Number.isInteger(enteredYears) || enteredYears < 1) {
    return { state: 'invalid' };
  }
  if (whatIf.lifetimeYears !== null && enteredYears >= whatIf.lifetimeYears) {
    return { state: 'not-shorter' };
  }
  const level = whatIf.levels.find((entry) => entry.lifetimeYears === enteredYears);
  if (level === undefined) {
    return { state: 'amount', mean: 0, p10: 0, p90: 0, riskLeft: whatIf.aleMean };
  }
  if (level.mean === null) {
    return { state: 'not-computed' };
  }
  return { state: 'amount', mean: level.mean, p10: level.p10, p90: level.p90, riskLeft: Math.max(0, whatIf.aleMean - level.mean) };
};

export interface CarrierMisconfigurationCounts {
  misconfigurations: number,
  thirdParties: number,
}

/**
 * What a harvest now, decrypt later scenario lists to fix first on the assets carrying its data, which
 * its vulnerability findings do not count; null for a scenario of another outcome, or with nothing to fix.
 */
export const carrierMisconfigurationCounts = (
  priority: { findings: ReadonlyArray<unknown>, thirdParties: ReadonlyArray<unknown> } | null | undefined,
): CarrierMisconfigurationCounts | null => {
  if (priority == null || (priority.findings.length === 0 && priority.thirdParties.length === 0)) {
    return null;
  }
  return { misconfigurations: priority.findings.length, thirdParties: priority.thirdParties.length };
};
