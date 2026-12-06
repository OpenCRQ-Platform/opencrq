export interface FailingFixRow {
  failingAssets: number,
  mean: number | null,
  p10: number | null,
  p90: number | null,
}

/**
 * A measured control's "fix every failing asset" lever on one scenario, as its run priced it.
 * `none-failing` is a run that computed the control's levers and counted no failing asset of the
 * scenario, so it priced none; `no-ale` one with no TEF or no loss estimate.
 */
export type FailingFixLever =
  | { state: 'amount', failingAssets: number, mean: number, p10: number | null, p90: number | null }
  | { state: 'zero', failingAssets: number }
  | { state: 'none-failing' }
  | { state: 'no-ale' }
  | { state: 'not-computed' };

/** `source` is the run that computed the control's levers, null when none did; `row` its lever row. */
export const failingFixLever = (
  { row, source }: { row: FailingFixRow | null, source: { withoutAle: boolean } | null },
): FailingFixLever => {
  if (source === null) {
    return { state: 'not-computed' };
  }
  if (source.withoutAle) {
    return { state: 'no-ale' };
  }
  if (row === null) {
    return { state: 'none-failing' };
  }
  if (row.mean === null) {
    return { state: 'no-ale' };
  }
  return row.mean > 0
    ? { state: 'amount', failingAssets: row.failingAssets, mean: row.mean, p10: row.p10, p90: row.p90 }
    : { state: 'zero', failingAssets: row.failingAssets };
};

/**
 * What fixing a misconfiguration of one asset is worth: its share of the lever of the measured control
 * its kind counts against, or `asset-passes` when the asset's latest verdict of the check passed, the
 * verdict being the fact the lever moves. `not-measured`: its kind counts against a control no check
 * measures, whose tested efficacy it lowers on the scope with no lever per asset. `no-rule`: no rule
 * counts its kind against any control, so fixing it moves no figure.
 */
export type FixAssetGain = FailingFixLever | { state: 'asset-passes' } | { state: 'not-measured' } | { state: 'no-rule' };

/**
 * One failing asset's share of the lever: the lever divided by the failing assets the run counted.
 * Blind to which of them carries the most sensitive data, it ranks fixes and never sums to an exact
 * evaluation of one asset.
 */
export const fixAssetShare = (lever: FailingFixLever, assetPasses = false): FixAssetGain => {
  if (assetPasses) {
    return { state: 'asset-passes' };
  }
  if (lever.state !== 'amount') {
    return lever;
  }
  const share = (value: number | null) => (value === null ? null : value / lever.failingAssets);
  return { ...lever, mean: lever.mean / lever.failingAssets, p10: share(lever.p10), p90: share(lever.p90) };
};

/** The euros a lever or a share is worth, for ordering: nothing priced counts as 0. */
export const failingFixAmount = (lever: FixAssetGain): number => (lever.state === 'amount' ? lever.mean : 0);
