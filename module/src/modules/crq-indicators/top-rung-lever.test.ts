import { describe, expect, it } from 'vitest';
import { topRungLever } from './top-rung-lever';

const row = { currentStrength: 'L1' as const, upgradedStrength: 'L3' as const, mean: 1200, p10: 100, p90: 3000 };
const priced = { withoutAle: false };

describe('topRungLever', () => {
  it('reads not computed while no run priced the control levers', () => {
    expect(topRungLever({ row: null, source: null })).toEqual({ state: 'not-computed' });
  });

  it('reads no ALE for a run without a TEF or a loss estimate, whatever its row', () => {
    expect(topRungLever({ row, source: { withoutAle: true } })).toEqual({ state: 'no-ale' });
    expect(topRungLever({ row: { ...row, mean: null }, source: priced })).toEqual({ state: 'no-ale' });
  });

  it('reads not offered for a run that held the control absent or at its top rung', () => {
    expect(topRungLever({ row: null, source: priced })).toEqual({ state: 'not-offered' });
  });

  it('carries the step and its gain, and a move worth nothing as zero', () => {
    expect(topRungLever({ row, source: priced })).toEqual({ state: 'amount', currentStrength: 'L1', upgradedStrength: 'L3', mean: 1200, p10: 100, p90: 3000 });
    expect(topRungLever({ row: { ...row, mean: 0 }, source: priced })).toEqual({ state: 'zero', currentStrength: 'L1', upgradedStrength: 'L3' });
  });
});
