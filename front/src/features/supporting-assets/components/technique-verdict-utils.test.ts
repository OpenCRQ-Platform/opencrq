import { describe, expect, it } from 'vitest';
import { countVerdicts, countWithHidden, testStatus, VERDICT_ORDER } from './technique-verdict-utils';

const FAILED = { held: 0, total: 8 };
const PARTIAL = { held: 1, total: 8 };
const HELD = { held: 8, total: 8 };

describe('countVerdicts', () => {
  it('should count every verdict, zero for those absent', () => {
    expect(countVerdicts(['exposed', 'exposed', 'out_of_category'])).toEqual({
      exposed: 2, open_untested: 0, not_held: 0, held: 0, not_assessed: 0, out_of_category: 1,
    });
  });

  it('should rank exposed first and out of category last', () => {
    expect(VERDICT_ORDER[0]).toBe('exposed');
    expect(VERDICT_ORDER.at(-1)).toBe('out_of_category');
  });
});

describe('countWithHidden', () => {
  it('should count a hidden cell under its own verdict, in place of the one its row shows', () => {
    const { counts, hiddenCounts } = countWithHidden(
      countVerdicts(['not_assessed', 'not_assessed', 'exposed']),
      [{ verdict: 'open_untested', shownAs: 'not_assessed' }, { verdict: 'exposed', shownAs: null }],
    );
    expect(counts).toEqual({ exposed: 2, open_untested: 1, not_held: 0, held: 0, not_assessed: 1, out_of_category: 0 });
    expect(hiddenCounts).toEqual({ exposed: 1, open_untested: 1, not_held: 0, held: 0, not_assessed: 0, out_of_category: 0 });
  });
});

describe('testStatus', () => {
  it('should tell a tally held in full, in part and not at all', () => {
    expect(testStatus(HELD)).toBe('held');
    expect(testStatus(PARTIAL)).toBe('partial');
    expect(testStatus(FAILED)).toBe('not_held');
  });
});
