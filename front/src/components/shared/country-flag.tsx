import { compareText } from '@app/utils/text-fold';
import { Chip, Icon } from '@filigran/design-system';
import type { FunctionComponent } from 'react';
import type { BadgeGroupItem } from '../ui/badge-group';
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

type ScopeCountry = { id: string, name: string, isoAlpha2: string };

const byName = (first: { name: string }, second: { name: string }): number => compareText(first.name, second.name);

/** Countries as the badges of one line, alphabetical, for a `BadgeGroup` that folds the overflow into a counter. */
export const countryBadges = (countries: ReadonlyArray<ScopeCountry>): Array<BadgeGroupItem> =>
  countries.toSorted(byName).map((country) => ({ title: country.name, icon: <CountryFlag isoAlpha2={country.isoAlpha2} />, entity: 'location' }));

interface CountryTagsProps {
  countries: ReadonlyArray<ScopeCountry>,
  /**
   * Keeps the tags on one line, the first `maxVisible` then a counter naming the rest on hover.
   * Fixed rather than measured: a table cell sizes to its content, so a measuring row would chase it.
   */
  maxVisible?: number,
}

/** Countries as tags in alphabetical order. */
export const CountryTags: FunctionComponent<CountryTagsProps> = ({ countries, maxVisible }) => {
  if (countries.length === 0) {
    return <EmptyValue />;
  }
  const sorted = countries.toSorted(byName);
  const visible = maxVisible === undefined ? sorted : sorted.slice(0, maxVisible);
  const hidden = sorted.slice(visible.length);
  return (
    <span className={maxVisible === undefined ? 'flex min-w-0 flex-wrap gap-1.5' : 'flex min-w-0 items-center gap-1.5 overflow-hidden'}>
      {visible.map((country) => (
        <CountryTag key={country.id} name={country.name} isoAlpha2={country.isoAlpha2} />
      ))}
      {hidden.length > 0 && <Chip className="shrink-0" label={`+${hidden.length}`} title={hidden.map((country) => country.name).join(', ')} />}
    </span>
  );
};
