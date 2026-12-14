import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { FleetPair } from './asset-protection';
import { newError } from '@app/utils';
import { sql } from 'drizzle-orm';

// The 64th bit of a bigint is its sign.
const MAX_PAIRS = 63;

type TechniquePair = FleetPair & { techniqueId: string };

const keyOf = ({ techniqueId, definitionId, platformTypeKey, expectationType }: TechniquePair): string =>
  [techniqueId, definitionId, platformTypeKey, expectationType].join('|');

/**
 * A set of one technique's (definition, family, expectation type) pairs held as a bigint, one bit per
 * pair numbered within its technique, which groups and sorts far cheaper than a jsonb set of them.
 * `setOf` is a result's pair as a set of one in SQL, to `bit_or` together, none for a pair not given,
 * and `pairsIn` reads a technique's set back from the decimal string Postgres sends for it.
 */
export const fleetPairSet = (pairs: ReadonlyArray<TechniquePair>) => {
  const byTechnique = Map.groupBy(pairs, (pair) => pair.techniqueId);
  const keys: Array<string> = [];
  const bits: Array<number> = [];
  for (const [techniqueId, own] of byTechnique) {
    if (own.length > MAX_PAIRS) {
      throw newError('A fleet pair set holds at most 63 pairs of one technique', { techniqueId, pairs: own.length });
    }
    own.forEach((pair, bit) => {
      keys.push(keyOf(pair));
      bits.push(bit);
    });
  }
  return {
    setOf: (techniqueId: SQLWrapper, definitionId: SQLWrapper, platformTypeKey: SQLWrapper, expectationType: SQLWrapper): SQL =>
      sql`1::bigint << (${sql.param(bits)}::int[])[array_position(${sql.param(keys)}::text[],
        concat_ws('|', ${techniqueId}::text, ${definitionId}::text, ${platformTypeKey}, ${expectationType}::text))]`,
    pairsIn: (techniqueId: string, pairSet: string): Array<FleetPair> => {
      const set = BigInt(pairSet);
      return (byTechnique.get(techniqueId) ?? [])
        .filter((_, bit) => ((set >> BigInt(bit)) & 1n) === 1n)
        .map(({ definitionId, platformTypeKey, expectationType }) => ({ definitionId, platformTypeKey, expectationType }));
    },
  };
};
