import { includesFolded } from '@app/utils/text-fold';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { FilterPill, FilterPillCheckboxItem } from '../../../components/ui/filter-pill';
import { toggleFindingTag } from '../finding-tags-utils';

interface FindingTagFilterProps {
  /** The tags a finding must carry one of; empty for no filter. */
  value: ReadonlyArray<string>,
  /** `undefined` while loading, never as "no tag". */
  tagCounts: ReadonlyArray<{ tag: string, findingCount: number }> | undefined,
  onChange: (tags: Array<string>) => void,
}

/** The tags a finding carries, searched and chosen several at a time, each with the findings it holds. */
export const FindingTagFilter: FunctionComponent<FindingTagFilterProps> = ({ value, tagCounts, onChange }) => {
  const [query, setQuery] = useState('');
  const listed = tagCounts ?? [];
  // A tag chosen in a shared link that no finding carries anymore stays listed, so it can be lifted.
  const known = new Set(listed.map(({ tag }) => tag));
  const options = [...listed, ...value.filter((tag) => !known.has(tag)).map((tag) => ({ tag, findingCount: 0 }))];
  const shown = options.filter(({ tag }) => query.trim() === '' || includesFolded(tag, query));
  return (
    <FilterPill label={t`Tags`} valueLabel={value.length === 0 ? undefined : value.join(', ')}>
      {/* The menu's own typeahead would take the keys typed here. */}
      <div className="px-2 pb-1" onKeyDown={(event) => event.stopPropagation()}>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t`Search tags...`}
          aria-label={t`Search tags`}
          className="w-full rounded border border-elevation-subtle bg-transparent px-2 py-1 font-content-compact text-content-compact"
        />
      </div>
      {shown.map(({ tag, findingCount }) => (
        <FilterPillCheckboxItem key={tag} checked={value.includes(tag)} onToggle={() => onChange(toggleFindingTag(value, tag))}>
          <span className="flex items-center gap-1.5">
            {tag}
            <span className="text-default-secondary">({findingCount})</span>
          </span>
        </FilterPillCheckboxItem>
      ))}
      {tagCounts !== undefined && shown.length === 0 && (
        <div className="px-3 py-2 font-content-compact text-content-compact text-default-secondary">
          <Trans>No tag matches.</Trans>
        </div>
      )}
    </FilterPill>
  );
};
