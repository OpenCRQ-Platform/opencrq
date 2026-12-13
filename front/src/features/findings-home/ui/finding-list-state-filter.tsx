import type { FindingListState } from '@app/module/client';
import { FINDING_LIST_STATES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { FilterPill, FilterPillCheckboxItem } from '../../../components/ui/filter-pill';
import { findingListStateLabel } from '../../finding-detail/dismissal-vocabulary';
import { toggleFindingListState } from '../../../utils';

interface FindingListStateFilterProps {
  /** Never empty. */
  value: ReadonlyArray<FindingListState>,
  /** `undefined` while the list loads: the rows then show no count rather than a zero. */
  counts: Record<FindingListState, number> | undefined,
  /** False while the list is narrowed to a type that cannot pass: Passed stays listed, greyed. */
  canPass?: boolean,
  onChange: (states: Array<FindingListState>) => void,
}

export const FindingListStateFilter: FunctionComponent<FindingListStateFilterProps> = ({ value, counts, canPass, onChange }) => (
  <FilterPill label={t`State`} valueLabel={value.map(findingListStateLabel).join(', ')}>
    {FINDING_LIST_STATES.map((state) => {
      const unreachable = state === 'passed' && canPass === false;
      return (
        <FilterPillCheckboxItem
          key={state}
          checked={value.includes(state)}
          disabled={unreachable}
          hint={unreachable ? t`Only an expectation passes` : undefined}
          onToggle={() => onChange(toggleFindingListState(value, state))}
        >
          <span className="flex items-center gap-1.5">
            {findingListStateLabel(state)}
            {counts !== undefined && !unreachable && <span className="text-default-secondary">({counts[state]})</span>}
          </span>
        </FilterPillCheckboxItem>
      );
    })}
  </FilterPill>
);
