import { describe, expect, it } from 'vitest';
import { listedTotal, tallyListStates } from './list-state-counts';

describe('tallyListStates', () => {
  it('should give every list state a count, zero where no finding stands', () => {
    expect(tallyListStates([{ state: 'passed', value: 3 }, { state: 'applicable', value: 7 }]))
      .toEqual({ applicable: 7, undetermined: 0, passed: 3, resolved: 0, set_aside: 0 });
  });
});

describe('listedTotal', () => {
  const counts = { applicable: 7, undetermined: 4, passed: 3, resolved: 2, set_aside: 1 };

  it('should add the counts of the selected states only', () => {
    expect(listedTotal(counts, ['applicable', 'resolved'])).toBe(9);
  });

  it('should add every state when the list narrows to none', () => {
    expect(listedTotal(counts, null)).toBe(17);
  });

  it('should hold nothing when no state is selected', () => {
    expect(listedTotal(counts, [])).toBe(0);
  });
});
