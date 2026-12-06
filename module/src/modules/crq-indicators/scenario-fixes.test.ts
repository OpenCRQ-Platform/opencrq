import { describe, expect, it } from 'vitest';
import type { FixRank, RankedFix } from './scenario-fixes';
import { compareFixRanks, leverRank, pageOfFixes } from './scenario-fixes';

interface Fix { id: string, rank: FixRank }

const ranked = (prefix: string, ranks: ReadonlyArray<FixRank>): Array<Fix> =>
  ranks.map((rank, index) => ({ id: `${prefix}${index}`, rank })).sort((one, other) => compareFixRanks(one.rank, other.rank));

const idOf = (fix: RankedFix<Fix, Fix>) => (fix.kind === 'lever' ? fix.lever.id : fix.cve.id);

/** Every CVE read at once, merged by a stable sort where a lever wins a tie. */
const wholeList = (levers: ReadonlyArray<Fix>, cves: ReadonlyArray<Fix>): Array<string> =>
  [...levers.map((fix) => ({ ...fix, lever: 0 })), ...cves.map((fix) => ({ ...fix, lever: 1 }))]
    .map((fix, index) => ({ ...fix, index }))
    .sort((one, other) => compareFixRanks(one.rank, other.rank) || one.lever - other.lever || one.index - other.index)
    .map((fix) => fix.id);

const fetcher = (cves: ReadonlyArray<Fix>) => (offset: number, limit: number) => Promise.resolve({ rows: cves.slice(offset, offset + limit), total: cves.length });

describe('pageOfFixes', () => {
  it('ranks the levers among the CVEs by gain, a lever first between equal gains', async () => {
    const levers = ranked('L', [300, 50, null]);
    const cves = ranked('C', [400, 300, 100, 50, 10, null, null]);
    const page = await pageOfFixes(levers, { offset: 0, limit: 20 }, fetcher(cves));
    expect(page.items.map(idOf)).toEqual(['C0', 'L0', 'C1', 'C2', 'L1', 'C3', 'C4', 'L2', 'C5', 'C6']);
  });

  it('cuts every page out of the whole merged list', async () => {
    const shapes: Array<{ levers: Array<FixRank>, cves: Array<FixRank> }> = [
      { levers: [900, 800, 5, null], cves: [1000, 700, 600, 500, 400, 300, 200, 100, 50, 5, 1, null, null] },
      { levers: [1, 1, null, null], cves: [10, 9, 8, 7, 6, 5, 4, 3, 2] },
      { levers: [100, 90], cves: [] },
      { levers: [], cves: [3, 2, 1, null] },
      { levers: [null, null, null], cves: [null, null, null, null, null] },
      { levers: [5000, 4000, 3000], cves: [10, 9, 8, 7, 6, 5] },
    ];
    for (const shape of shapes) {
      const levers = ranked('L', shape.levers);
      const cves = ranked('C', shape.cves);
      const whole = wholeList(levers, cves);
      for (const limit of [1, 2, 3, 5]) {
        for (let offset = 0; offset <= whole.length + limit; offset += limit) {
          const page = await pageOfFixes(levers, { offset, limit }, fetcher(cves));
          expect(page.items.map(idOf)).toEqual(whole.slice(offset, offset + limit));
          expect(page.total).toBe(whole.length);
        }
      }
    }
  });

  it('reads at most the page and as many CVEs as there are levers', async () => {
    const reads: Array<{ offset: number, limit: number }> = [];
    const cves = ranked('C', Array.from({ length: 100 }, (_, index) => 1000 - index));
    await pageOfFixes(ranked('L', [500, 10]), { offset: 40, limit: 10 }, (offset, limit) => {
      reads.push({ offset, limit });
      return Promise.resolve({ rows: cves.slice(offset, offset + limit), total: cves.length });
    });
    expect(reads).toEqual([{ offset: 38, limit: 12 }]);
  });
});

describe('leverRank', () => {
  it('ranks a priced lever by its gain, a zero at nothing and the unpriced states last', () => {
    expect(leverRank({ state: 'amount', failingAssets: 2, mean: 120, p10: null, p90: null })).toBe(120);
    expect(leverRank({ state: 'zero', failingAssets: 2 })).toBe(0);
    expect(leverRank({ state: 'not-computed' })).toBeNull();
    expect(leverRank({ state: 'none-failing' })).toBeNull();
  });
});
