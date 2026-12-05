import type { RegionData } from '@app/module/client';
import { describe, expect, it } from 'vitest';
import { addRegionToSelection, joinCountryNames, regionCountryIds, regionOptionsFrom } from './country-select-utils';

const REGIONS: Array<RegionData> = [
  { name: 'Europe', parent: null, isoAlpha3s: ['FRA', 'DEU', 'ESP', 'XXX'] },
  { name: 'Western Europe', parent: 'Europe', isoAlpha3s: ['FRA', 'DEU'] },
  { name: 'Asia', parent: null, isoAlpha3s: ['JPN'] },
  { name: 'Eastern Asia', parent: 'Asia', isoAlpha3s: ['JPN'] },
];
const COUNTRIES = [
  { id: 'c-fra', name: 'France', isoAlpha3: 'FRA' },
  { id: 'c-deu', name: 'Germany', isoAlpha3: 'DEU' },
  { id: 'c-jpn', name: 'Japan', isoAlpha3: 'JPN' },
];

describe('regionOptionsFrom', () => {
  it('lists each continent followed by its sub-regions', () => {
    expect(regionOptionsFrom(REGIONS)).toEqual([
      { name: 'Asia', depth: 0 },
      { name: 'Eastern Asia', depth: 1 },
      { name: 'Europe', depth: 0 },
      { name: 'Western Europe', depth: 1 },
    ]);
  });
});

describe('regionCountryIds', () => {
  it('keeps only the countries the tenant holds', () => {
    expect(regionCountryIds('Europe', REGIONS, COUNTRIES)).toEqual(['c-fra', 'c-deu']);
  });

  it('gives nothing for an unknown region', () => {
    expect(regionCountryIds('Atlantis', REGIONS, COUNTRIES)).toEqual([]);
  });
});

describe('addRegionToSelection', () => {
  it('appends the region countries without repeating a selected one', () => {
    expect(addRegionToSelection(['c-deu', 'c-jpn'], 'Europe', REGIONS, COUNTRIES)).toEqual(['c-deu', 'c-jpn', 'c-fra']);
  });
});

describe('joinCountryNames', () => {
  it('joins the names alphabetically whatever the selection order', () => {
    expect(joinCountryNames([{ name: 'Spain' }, { name: 'Åland Islands' }, { name: 'Belgium' }])).toBe('Åland Islands, Belgium, Spain');
  });
});
