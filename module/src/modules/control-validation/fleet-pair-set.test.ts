import { describe, expect, it } from 'vitest';
import { fleetPairSet } from './fleet-pair-set';

const T1 = 'technique-1';
const T2 = 'technique-2';

const pair = (techniqueId: string, definitionId: string, platformTypeKey = 'EDR', expectationType: 'prevention' | 'detection' = 'prevention') =>
  ({ techniqueId, definitionId, platformTypeKey, expectationType });

const pairsOf = (techniqueId: string, count: number) => Array.from({ length: count }, (_, index) => pair(techniqueId, `definition-${index}`));

const setWith = (width: number, bits: ReadonlyArray<number>): string =>
  Array.from({ length: width }, (_, bit) => (bits.includes(bit) ? '1' : '0')).join('');

describe('fleet pair set', () => {
  it('reads a set back in the order its technique\'s pairs were given', () => {
    const { pairsIn } = fleetPairSet([pair(T1, 'definition-a'), pair(T1, 'definition-b', 'XDR', 'detection'), pair(T1, 'definition-c')]);

    expect(pairsIn(T1, '101')).toEqual([
      { definitionId: 'definition-a', platformTypeKey: 'EDR', expectationType: 'prevention' },
      { definitionId: 'definition-c', platformTypeKey: 'EDR', expectationType: 'prevention' },
    ]);
    expect(pairsIn(T1, '000')).toEqual([]);
  });

  it('numbers each technique\'s pairs on their own, a narrower technique read from the shared width', () => {
    const { pairsIn } = fleetPairSet([pair(T1, 'definition-a'), pair(T1, 'definition-b'), pair(T1, 'definition-c'), pair(T2, 'definition-d')]);

    expect(pairsIn(T1, '100')).toEqual([{ definitionId: 'definition-a', platformTypeKey: 'EDR', expectationType: 'prevention' }]);
    expect(pairsIn(T2, '100')).toEqual([{ definitionId: 'definition-d', platformTypeKey: 'EDR', expectationType: 'prevention' }]);
    expect(pairsIn('technique-unknown', '100')).toEqual([]);
  });

  it('reads back exactly a technique with far more pairs than a bigint holds bits', () => {
    const { pairsIn } = fleetPairSet([...pairsOf(T1, 1000), ...pairsOf(T2, 2)]);

    expect(pairsIn(T1, setWith(1000, [0, 62, 63, 64, 999])).map((read) => read.definitionId))
      .toEqual(['definition-0', 'definition-62', 'definition-63', 'definition-64', 'definition-999']);
    expect(pairsIn(T2, setWith(1000, [1])).map((read) => read.definitionId)).toEqual(['definition-1']);
  });
});
