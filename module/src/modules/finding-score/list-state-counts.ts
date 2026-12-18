import type { FindingListState } from '../supporting-assets/constants';
import { FINDING_LIST_STATES } from '../supporting-assets/constants';

/** Every list state, a state no finding stands in at zero. */
export const tallyListStates = (rows: ReadonlyArray<{ state: FindingListState, value: number }>): Record<FindingListState, number> => {
  const counts: Record<FindingListState, number> = { applicable: 0, undetermined: 0, passed: 0, resolved: 0, set_aside: 0 };
  for (const { state, value } of rows) {
    counts[state] += Number(value);
  }
  return counts;
};

/** What a list narrowed to these states holds; null narrows to none of them. */
export const listedTotal = (counts: Record<FindingListState, number>, states: ReadonlyArray<FindingListState> | null): number =>
  (states ?? FINDING_LIST_STATES).reduce((total, state) => total + counts[state], 0);
