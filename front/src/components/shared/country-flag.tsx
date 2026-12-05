import { compareText } from '@app/utils/text-fold';
import { Chip, Icon } from '@filigran/design-system';
import type { FunctionComponent } from 'react';
import { EmptyValue } from '../ui/empty-value';

// Each flag is emitted as an asset of its own, never inlined, and fetched only when a tag shows it,
// so the bundle carries a table of URLs and not the drawings.
const FLAG_URL_BY_ISO_ALPHA_2 = new Map(Object.entries(import.meta.glob<string>('../../../../node_modules/flag-icons/flags/4x3/*.svg', {
  query: '?no-inline',
  import: 'default',
  eager: true,
})).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length).toUpperCase(), url]));

/** A country's flag, 16 px wide, or a globe for a code the flag set does not draw or no code at all. */
export const CountryFlag: FunctionComponent<{ isoAlpha2: string | null | undefined }> = ({ isoAlpha2 }) => {
  const flagUrl = isoAlpha2 ? FLAG_URL_BY_ISO_ALPHA_2.get(isoAlpha2.toUpperCase()) : undefined;
  return flagUrl === undefined
    ? <Icon name="earth" size={16} />
    : <img src={flagUrl} alt="" width={16} height={12} className="shrink-0 rounded-[2px]" />;
};

/**
 * `location` is a country of the scope itself. Among a threat's targets, `matched` is one of the
 * scope's countries and `other` the rest, drawn neutral so the matches stand out.
 */
export type CountryTagTone = 'location' | 'matched' | 'other';

interface CountryTagProps {
  name: string,
  isoAlpha2: string | null | undefined,
  tone?: CountryTagTone,
}

/** One country as a tag, truncated to its container with its full name on hover. */
export const CountryTag: FunctionComponent<CountryTagProps> = ({ name, isoAlpha2, tone }) => {
  const chip = (
    <Chip
      label={name}
      title={name}
      {...(tone === 'matched' ? { severity: 'info' as const } : (tone === 'other' ? { severity: 'neutral' as const } : { entity: 'location' as const }))}
      className="min-w-0 max-w-full"
      startIcon={<CountryFlag isoAlpha2={isoAlpha2} />}
    />
  );
  if (tone !== 'matched') {
    return chip;
  }
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-0.5">
      {chip}
      <Icon name="check" size={16} className="shrink-0 text-filigran-brand-primary" />
    </span>
  );
};

/** Countries as tags in alphabetical order. */
export const CountryTags: FunctionComponent<{ countries: ReadonlyArray<{ id: string, name: string, isoAlpha2: string }> }> = ({ countries }) => {
  if (countries.length === 0) {
    return <EmptyValue />;
  }
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5">
      {countries.toSorted((first, second) => compareText(first.name, second.name)).map((country) => (
        <CountryTag key={country.id} name={country.name} isoAlpha2={country.isoAlpha2} />
      ))}
    </span>
  );
};
