import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { FleetPair } from './asset-protection';
import { sql } from 'drizzle-orm';

type TechniquePair = FleetPair & { techniqueId: string };

const keyOf = ({ techniqueId, definitionId, platformTypeKey, expectationType }: TechniquePair): string =>
  [techniqueId, definitionId, platformTypeKey, expectationType].join('|');

/**
 * A set of one technique's (definition, family, expectation type) pairs held as a bit string as wide
 * as the technique with the most pairs, one bit per pair numbered within its technique from the left,
 * which `bit_or` folds and `group by` compares in one pass, with no sort per asset.
 * `setOf` is a result's pair as a set of one in SQL, null for a pair not given, `empty` the set of
 * none, and `pairsIn` reads a technique's set back from the string of 0s and 1s Postgres sends.
 */
export const fleetPairSet = (pairs: ReadonlyArray<TechniquePair>) => {
  const byTechnique = Map.groupBy(pairs, (pair) => pair.techniqueId);
  const keys: Array<string> = [];
  const bits: Array<number> = [];
  for (const own of byTechnique.values()) {
    own.forEach((pair, bit) => {
      keys.push(keyOf(pair));
      bits.push(bit);
    });
  }
  const width = sql.raw(String(Math.max(1, ...[...byTechnique.values()].map((own) => own.length))));
  const empty = sql`repeat('0', ${width})::bit(${width})`;
  return {
    empty,
    setOf: (techniqueId: SQLWrapper, definitionId: SQLWrapper, platformTypeKey: SQLWrapper, expectationType: SQLWrapper): SQL =>
      sql`set_bit(${empty}, (${sql.param(bits)}::int[])[array_position(${sql.param(keys)}::text[],
        concat_ws('|', ${techniqueId}::text, ${definitionId}::text, ${platformTypeKey}, ${expectationType}::text))], 1)`,
    pairsIn: (techniqueId: string, pairSet: string): Array<FleetPair> => (byTechnique.get(techniqueId) ?? [])
      .filter((_, bit) => pairSet[bit] === '1')
      .map(({ definitionId, platformTypeKey, expectationType }) => ({ definitionId, platformTypeKey, expectationType })),
  };
};
