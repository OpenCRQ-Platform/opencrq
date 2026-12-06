import type { FailingFixLever } from './failing-fix-lever';

/**
 * A fix of a harvest now, decrypt later scenario besides its CVEs: a measured control's failing assets
 * carrying the scenario's data, the tenant's own or one third party's endpoints, with the lever fixing
 * them all.
 */
export interface ScenarioFixLever {
  /** The control whose page lists the measured control: its own, or its parent's for a layer. */
  controlId: string,
  controlName: string,
  /** The third party to ask, null for the tenant's own assets. */
  thirdParty: { id: string, name: string } | null,
  lever: FailingFixLever,
  /** The failing assets as their latest verdicts count them today, which the lever's run may have counted otherwise. */
  affectedAssets: number,
  olderThanHeadline: boolean,
}

/** What a fix removes from the annual loss, as its list ranks it: null for a fix with no figure, which ranks last. */
export type FixRank = number | null;

export const leverRank = (lever: FailingFixLever): FixRank => {
  switch (lever.state) {
    case 'amount':
      return lever.mean;
    case 'zero':
      return 0;
    case 'none-failing':
    case 'no-ale':
    case 'not-computed':
      return null;
  }
};

/** Ties go to the lever, so where a lever lands depends on the CVE gains alone, never on their order among equals. */
const leverComesFirst = (lever: FixRank, cve: FixRank): boolean => (lever === null ? cve === null : cve === null || lever >= cve);

/** Largest first, the states without a figure last. */
export const compareFixRanks = (one: FixRank, other: FixRank): number => {
  if (one === other) {
    return 0;
  }
  if (one === null || other === null) {
    return one === null ? 1 : -1;
  }
  return other - one;
};

export type RankedFix<Lever, Cve> = { kind: 'lever', lever: Lever } | { kind: 'cve', cve: Cve };

/**
 * One page of a scenario's fixes, its CVEs and its levers ranked together by gain, largest first.
 * `levers` comes ranked with `compareFixRanks`, and `fetchCves` reads the CVEs ranked by gain
 * the same way, from `offset`. Only CVEs fetched are compared, so the levers, a handful per scenario,
 * are placed among the CVEs without reading every CVE: a CVE's place in the merged list is its own
 * index plus the levers ranking above it, at most all of them.
 */
export const pageOfFixes = async <Lever extends { rank: FixRank }, Cve extends { rank: FixRank }>(
  levers: ReadonlyArray<Lever>,
  { offset, limit }: { offset: number, limit: number },
  fetchCves: (offset: number, limit: number) => Promise<{ rows: ReadonlyArray<Cve>, total: number }>,
): Promise<{ items: Array<RankedFix<Lever, Cve>>, total: number }> => {
  const start = Math.max(0, offset - levers.length);
  const { rows: cves, total } = await fetchCves(start, offset + limit - start);
  if (start > 0 && cves.length === 0) {
    return { items: [], total: total + levers.length };
  }
  // Past the first CVE, a lever ranking above the window's first CVE sits before the page.
  const firstLever = start === 0 ? 0 : levers.findIndex((lever) => !leverComesFirst(lever.rank, cves[0].rank));
  let leverIndex = firstLever === -1 ? levers.length : firstLever;
  const firstPosition = start + leverIndex;
  const merged: Array<RankedFix<Lever, Cve>> = [];
  let cveIndex = 0;
  while (firstPosition + merged.length < offset + limit) {
    const lever = levers.at(leverIndex);
    const cve = cves.at(cveIndex);
    if (lever !== undefined && (cve === undefined || leverComesFirst(lever.rank, cve.rank))) {
      merged.push({ kind: 'lever', lever });
      leverIndex += 1;
    } else if (cve !== undefined) {
      merged.push({ kind: 'cve', cve });
      cveIndex += 1;
    } else {
      break;
    }
  }
  return { items: merged.slice(offset - firstPosition), total: total + levers.length };
};
