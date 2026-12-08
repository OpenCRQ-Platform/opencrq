import type { StrengthRung } from '../../controls/capability/constants';
import type { Range, RansomwareConstants, RansomwarePatchDelays } from './types';

/** The `p` quantile of a sorted list, interpolated between its two nearest values. */
const quantileOf = (sorted: ReadonlyArray<number>, p: number): number => {
  const position = (sorted.length - 1) * p;
  const below = Math.floor(position);
  const above = Math.min(below + 1, sorted.length - 1);
  return sorted[below] + (position - below) * (sorted[above] - sorted[below]);
};

/**
 * The remediation window the observed flaws measure, their tenth, fiftieth and ninetieth percentiles;
 * null below `minCves` fixed flaws. A flaw still open counts at its age, so the window is a lower bound;
 * the minimum counts the fixed ones alone, since a first sync sees only the flaws still open.
 */
export const measuredRemediationRange = (delays: RansomwarePatchDelays, minCves: number): Range | null => {
  if (delays.closedDays.length === 0 || delays.closedDays.length < minCves) {
    return null;
  }
  const sorted = [...delays.closedDays, ...delays.openAgesDays].sort((left, right) => left - right);
  return { min: quantileOf(sorted, 0.1), likely: quantileOf(sorted, 0.5), max: quantileOf(sorted, 0.9) };
};

/**
 * The share of the flaws fixed within the likely window of the declared rung. A flaw still open
 * within it is not judged yet; null for an unrated Patch Management or with no flaw to judge.
 */
export const patchOperatingEffectivenessOf = (delays: RansomwarePatchDelays, rung: StrengthRung, constants: RansomwareConstants): number | null => {
  if (rung === 'L0') {
    return null;
  }
  const target = constants.patchRemediationDays.value[rung].likely;
  const onTime = delays.closedDays.filter((days) => days <= target).length;
  const late = delays.closedDays.length - onTime + delays.openAgesDays.filter((days) => days > target).length;
  return onTime + late === 0 ? null : onTime / (onTime + late);
};
