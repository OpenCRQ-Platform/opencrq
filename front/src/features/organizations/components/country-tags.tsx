import { Chip, Icon } from '@filigran/design-system';
import { compareText } from '@app/utils/text-fold';
import type { FunctionComponent } from 'react';
import { EmptyValue } from '../../../components/ui/empty-value';

// Each flag is emitted as an asset of its own and fetched only when a tag shows it, so the bundle
// carries a table of URLs and not the drawings.
const FLAG_URL_BY_ISO_ALPHA_2 = new Map(Object.entries(import.meta.glob<string>('../../../../../node_modules/flag-icons/flags/4x3/*.svg', {
  query: '?no-inline',
  import: 'default',
  eager: true,
})).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length).toUpperCase(), url]));

interface CountryTag {
  id: string,
  name: string,
  isoAlpha2: string,
}

/** A scope's countries as tags in alphabetical order, each with its flag, or a globe for a country the flag set does not draw. */
export const CountryTags: FunctionComponent<{ countries: ReadonlyArray<CountryTag> }> = ({ countries }) => {
  if (countries.length === 0) {
    return <EmptyValue />;
  }
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5">
      {countries.toSorted((first, second) => compareText(first.name, second.name)).map((country) => {
        const flagUrl = FLAG_URL_BY_ISO_ALPHA_2.get(country.isoAlpha2.toUpperCase());
        return (
          <Chip
            key={country.id}
            label={country.name}
            title={country.name}
            entity="location"
            className="min-w-0 max-w-full"
            startIcon={flagUrl === undefined
              ? <Icon name="earth" size={16} />
              : <img src={flagUrl} alt="" width={16} height={12} className="rounded-[2px]" />}
          />
        );
      })}
    </span>
  );
};
