import type { StrengthRung } from '../controls/capability/constants';

export interface TopRungRow {
  currentStrength: StrengthRung,
  upgradedStrength: StrengthRung,
  mean: number | null,
  p10: number | null,
  p90: number | null,
}

/**
 * A measured control's move to its top strength rung on one scenario, as its run priced it.
 * `not-offered` is a run that computed the control's levers with the control absent or already at its
 * top rung, so it priced no move; `no-ale` one with no TEF or no loss estimate.
 */
export type TopRungLever =
  | { state: 'amount', currentStrength: StrengthRung, upgradedStrength: StrengthRung, mean: number, p10: number | null, p90: number | null }
  | { state: 'zero', currentStrength: StrengthRung, upgradedStrength: StrengthRung }
  | { state: 'not-offered' }
  | { state: 'no-ale' }
  | { state: 'not-computed' };

/** `source` is the run that computed the control's levers, null when none did; `row` its lever row. */
export const topRungLever = (
  { row, source }: { row: TopRungRow | null, source: { withoutAle: boolean } | null },
): TopRungLever => {
  if (source === null) {
    return { state: 'not-computed' };
  }
  if (source.withoutAle) {
    return { state: 'no-ale' };
  }
  if (row === null) {
    return { state: 'not-offered' };
  }
  if (row.mean === null) {
    return { state: 'no-ale' };
  }
  const step = { currentStrength: row.currentStrength, upgradedStrength: row.upgradedStrength };
  return row.mean > 0
    ? { state: 'amount', ...step, mean: row.mean, p10: row.p10, p90: row.p90 }
    : { state: 'zero', ...step };
};
