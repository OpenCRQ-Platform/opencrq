import { describe, expect, it } from 'vitest';
import { countryIsoAlpha2OfName } from './country-iso-by-name';

describe('countryIsoAlpha2OfName', () => {
  it('reads a country by its dataset name, case aside', () => {
    expect(countryIsoAlpha2OfName('France')).toBe('FR');
    expect(countryIsoAlpha2OfName('united states of america')).toBe('US');
  });

  it('answers null for a name the dataset does not spell, such as a region', () => {
    expect(countryIsoAlpha2OfName('Western Europe')).toBeNull();
  });
});
