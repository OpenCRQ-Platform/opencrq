import type { RegionData } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';

export interface CountryRef {
  id: string,
  name: string,
  isoAlpha3: string,
}

export interface RegionOption {
  name: string,
  /** 0 for a continent, 1 for a sub-region listed under it. */
  depth: 0 | 1,
}

/** Continents sorted by name, each followed by its own sub-regions sorted by name. */
export const regionOptionsFrom = (regions: ReadonlyArray<RegionData>): Array<RegionOption> => {
  const byName = (first: RegionData, second: RegionData): number => compareText(first.name, second.name);
  const continents = regions.filter((region) => region.parent === null).toSorted(byName);
  const known = new Set(continents.map((continent) => continent.name));
  const options: Array<RegionOption> = [];
  for (const continent of continents) {
    options.push({ name: continent.name, depth: 0 });
    for (const child of regions.filter((region) => region.parent === continent.name).toSorted(byName)) {
      options.push({ name: child.name, depth: 1 });
    }
  }
  for (const orphan of regions.filter((region) => region.parent !== null && !known.has(region.parent)).toSorted(byName)) {
    options.push({ name: orphan.name, depth: 1 });
  }
  return options;
};

/** Ids of the tenant's countries that a region holds, in the region's order. A region the dataset does not know gives none. */
export const regionCountryIds = (
  regionName: string,
  regions: ReadonlyArray<RegionData>,
  countries: ReadonlyArray<CountryRef>,
): Array<string> => {
  const region = regions.find((candidate) => candidate.name === regionName);
  if (region === undefined) {
    return [];
  }
  const idByIso = new Map(countries.map((country) => [country.isoAlpha3, country.id]));
  return region.isoAlpha3s.flatMap((iso) => {
    const id = idByIso.get(iso);
    return id === undefined ? [] : [id];
  });
};

/** The selection with a region's countries added, keeping the order already chosen and never repeating an id. */
export const addRegionToSelection = (
  selected: ReadonlyArray<string>,
  regionName: string,
  regions: ReadonlyArray<RegionData>,
  countries: ReadonlyArray<CountryRef>,
): Array<string> => {
  const seen = new Set(selected);
  const added = regionCountryIds(regionName, regions, countries).filter((id) => !seen.has(id));
  return [...selected, ...added];
};

/** The comma-separated names, alphabetical whatever order the selection was made in, that a table cell shows and sorts on. */
export const joinCountryNames = (countries: ReadonlyArray<{ name: string }>): string =>
  countries.map((country) => country.name).toSorted(compareText).join(', ');
