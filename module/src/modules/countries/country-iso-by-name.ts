import { countriesData } from './data/countries-data';

const ISO_ALPHA_2_BY_NAME = new Map(countriesData.flatMap((country) => (country.isoAlpha2 ? [[country.name.toLowerCase(), country.isoAlpha2] as const] : [])));

/**
 * A country's ISO alpha-2 code from its name as the OpenCTI geography dataset spells it, case
 * aside: the name a threat's targeted location carries. `null` for any other spelling.
 */
export const countryIsoAlpha2OfName = (name: string): string | null => ISO_ALPHA_2_BY_NAME.get(name.toLowerCase()) ?? null;
