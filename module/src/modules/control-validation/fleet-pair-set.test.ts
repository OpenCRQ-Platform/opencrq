import { describe, expect, it } from 'vitest';
import { fleetPairSet } from './fleet-pair-set';

const T1 = 'technique-1';
const T2 = 'technique-2';

const pair = (techniqueId: string, definitionId: string, platformTypeKey = 'EDR', expectationType: 'prevention' | 'detection' = 'prevention') =>
  ({ techniqueId, definitionId, platformTypeKey, expectationType });

const pairsOf = (techniqueId: string, count: number) => Array.from({ length: count }, (_, index) => pair(techniqueId, `definition-${index}`));

describe('fleet pair set', () => {
  it('reads a set back in the order its technique\'s pairs were given', () => {
    const { pairsIn } = fleetPairSet([pair(T1, 'definition-a'), pair(T1, 'definition-b', 'XDR', 'detection'), pair(T1, 'definition-c')]);

    expect(pairsIn(T1, '5')).toEqual([
      { definitionId: 'definition-a', platformTypeKey: 'EDR', expectationType: 'prevention' },
      { definitionId: 'definition-c', platformTypeKey: 'EDR', expectationType: 'prevention' },
    ]);
    expect(pairsIn(T1, '0')).toEqual([]);
  });

  it('numbers each technique\'s pairs on their own, so one technique\'s bit names its own pair', () => {
    const { pairsIn } = fleetPairSet([pair(T1, 'definition-a'), pair(T2, 'definition-b')]);

    expect(pairsIn(T1, '1')).toEqual([{ definitionId: 'definition-a', platformTypeKey: 'EDR', expectationType: 'prevention' }]);
    expect(pairsIn(T2, '1')).toEqual([{ definitionId: 'definition-b', platformTypeKey: 'EDR', expectationType: 'prevention' }]);
    expect(pairsIn('technique-unknown', '1')).toEqual([]);
  });

  it('reads the last pair of the largest set past what a JavaScript number holds exactly', () => {
    const { pairsIn } = fleetPairSet(pairsOf(T1, 63));

    expect(pairsIn(T1, (1n << 62n).toString())).toEqual([{ definitionId: 'definition-62', platformTypeKey: 'EDR', expectationType: 'prevention' }]);
  });

  it('holds 63 pairs on each technique, and refuses a 64th on one', () => {
    expect(() => fleetPairSet([...pairsOf(T1, 63), ...pairsOf(T2, 63)])).not.toThrow();
    expect(() => fleetPairSet(pairsOf(T1, 64))).toThrow('A fleet pair set holds at most 63 pairs of one technique');
  });
});
