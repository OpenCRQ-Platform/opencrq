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
 * What fixing a misconfiguration of one asset is worth: its share of the lever, or `asset-passes`
 * when the asset's latest verdict of the check passed. The verdict is the key-exchange fact the lever
 * moves, so a misconfiguration left on a passing asset changes nothing of it.
 */
export type FixAssetGain = FailingFixLever | { state: 'asset-passes' };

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
