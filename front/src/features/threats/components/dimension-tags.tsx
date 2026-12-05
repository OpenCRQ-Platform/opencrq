import { countryIsoAlpha2OfName } from '@app/module/client';
import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactElement } from 'react';
import { CountryTag } from '../../../components/shared/country-flag';
import { EmptyValue } from '../../../components/ui/empty-value';
import { cn } from '../../../utils';

export type DimensionKind = 'country' | 'sector';

interface DimensionTagsProps {
  values: Array<string>,
  matchedValues: ReadonlyArray<string>,
  kind: DimensionKind,
  variant?: 'table' | 'panel',
}

/**
 * How many tags the cell prints before it closes with a counter. The backend already returns the
 * matched values first, so the values the counter hides are the ones that did not match, unless
 * more of them match than the cell shows.
 */
const MAX_VISIBLE_TAGS = 2;

const matchPhrase = (kind: DimensionKind, value: string): string => (kind === 'country'
  ? t`${value}, which matches one of your risk scope's countries`
  : t`${value}, which matches your risk scope's sector`);

// eslint-disable-next-line lingui/no-unlocalized-strings -- Tailwind class list, not copy
const TAG_CLASS = 'shrink-0 rounded border px-1.5 py-0.5';

/** A targeted country with its flag, a match of the scope's countries in the match tone with a check, the rest neutral. */
const CountryValue: FunctionComponent<{ value: string, matched: boolean }> = ({ value, matched }) => (
  <>
    <span aria-hidden={matched ? true : undefined} className="contents">
      <CountryTag name={value} isoAlpha2={countryIsoAlpha2OfName(value)} tone={matched ? 'matched' : 'other'} />
    </span>
    {matched && <span className="sr-only">{matchPhrase('country', value)}</span>}
  </>
);

/**
 * Country or sector values as tags, the matched ones first and marked, the rest plain. Position
 * states the match before any decoration does, so the fade at the end of the cell can never swallow
 * the finding.
 */
export const DimensionTags: FunctionComponent<DimensionTagsProps> = ({ values, matchedValues, kind, variant }): ReactElement => {
  const selectedVariant = variant ?? 'table';
  if (values.length === 0) {
    return <EmptyValue />;
  }
  if (selectedVariant === 'panel') {
    return (
      <span className="flex flex-wrap items-center gap-2">
        {values.map((value) => {
          const isMatched = matchedValues.includes(value);
          if (kind === 'country') {
            return <CountryValue key={value} value={value} matched={isMatched} />;
          }
          if (!isMatched) {
            return <Chip key={value} label={value} />;
          }
          return (
            <span key={value} className="contents">
              <Chip
                aria-hidden="true"
                label={value}
                startIcon={<Icon name="check" size={16} />}
              />
              <span className="sr-only">{matchPhrase(kind, value)}</span>
            </span>
          );
        })}
      </span>
    );
  }
  const visible = values.slice(0, MAX_VISIBLE_TAGS);
  const hiddenCount = values.length - visible.length;
  return (
    <span className="flex items-center gap-1 overflow-hidden">
      {/* The fade covers the tags only. Applied to the row it would swallow the counter, which is
          the one part that must survive: it is what says the cell is not showing everything. */}
      <span
        className={cn(
          'flex items-center gap-1 overflow-hidden',
          hiddenCount > 0 && '[mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)]',
        )}
      >
        {visible.map((value) => {
          const isMatched = matchedValues.includes(value);
          if (kind === 'country') {
            return <span key={value} className="flex min-w-0 max-w-36 shrink-0"><CountryValue value={value} matched={isMatched} /></span>;
          }
          return (
            <Text
              as="span"
              variant="content-compact"
              key={value}
              className={cn(
                TAG_CLASS,
                isMatched
                  ? 'border-filigran-brand-primary text-filigran-brand-primary bg-filigran-brand-primary/10'
                  : 'border-elevation-subtle text-default-secondary',
              )}
            >
              {isMatched
                ? (
                  <>
                    <span aria-hidden="true">{value}</span>
                    <span className="sr-only">{matchPhrase(kind, value)}</span>
                  </>
                )
                : value}
            </Text>
          );
        })}
      </span>
      {hiddenCount > 0 && (
        <Text as="span" variant="content-compact" className="shrink-0 text-default-secondary">+{hiddenCount}</Text>
      )}
    </span>
  );
};
