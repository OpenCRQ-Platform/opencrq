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
  onChange: (states: Array<FindingListState>) => void,
}

export const FindingListStateFilter: FunctionComponent<FindingListStateFilterProps> = ({ value, counts, onChange }) => (
  <FilterPill label={t`State`} valueLabel={value.map(findingListStateLabel).join(', ')}>
    {FINDING_LIST_STATES.map((state) => (
      <FilterPillCheckboxItem key={state} checked={value.includes(state)} onToggle={() => onChange(toggleFindingListState(value, state))}>
        <span className="flex items-center gap-1.5">
          {findingListStateLabel(state)}
          {counts !== undefined && <span className="text-default-secondary">({counts[state]})</span>}
        </span>
      </FilterPillCheckboxItem>
    ))}
  </FilterPill>
);
