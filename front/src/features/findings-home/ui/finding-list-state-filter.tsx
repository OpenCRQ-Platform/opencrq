import type { FindingDefinitionKind, FindingListState } from '@app/module/client';
import { FINDING_LIST_STATES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { FilterPill, FilterPillCheckboxItem } from '../../../components/ui/filter-pill';
import { findingListStateFilterLabel } from '../../finding-detail/dismissal-vocabulary';
import { toggleFindingListState, typeCanPass } from '../../../utils';

interface FindingListStateFilterProps {
  /** Never empty. */
  value: ReadonlyArray<FindingListState>,
  /** `undefined` while the list loads: the rows then show no count rather than a zero. */
  counts: Record<FindingListState, number> | undefined,
  /** The type the list is filtered on, every type when omitted. Under a type that cannot pass, Passed and Undetermined stay listed, greyed. */
  type?: FindingDefinitionKind | 'all',
  onChange: (states: Array<FindingListState>) => void,
}

const unreachableHint = (state: FindingListState): string =>
  (state === 'undetermined' ? t`Only an attack simulation or a compliance check can be undetermined` : t`Only an attack simulation or a compliance check passes`);

export const FindingListStateFilter: FunctionComponent<FindingListStateFilterProps> = ({ value, counts, type, onChange }) => {
  const listedType = type ?? 'all';
  return (
    <FilterPill label={t`State`} valueLabel={value.map((state) => findingListStateFilterLabel(state, listedType)).join(', ')}>
      {FINDING_LIST_STATES.map((state) => {
        const unreachable = (state === 'passed' || state === 'undetermined') && !typeCanPass(listedType);
        return (
          <FilterPillCheckboxItem
            key={state}
            checked={value.includes(state)}
            disabled={unreachable}
            hint={unreachable ? unreachableHint(state) : undefined}
            onToggle={() => onChange(toggleFindingListState(value, state))}
          >
            <span className="flex items-center gap-1.5">
              {findingListStateFilterLabel(state, listedType)}
              {counts !== undefined && !unreachable && <span className="text-default-secondary">({counts[state]})</span>}
            </span>
          </FilterPillCheckboxItem>
        );
      })}
    </FilterPill>
  );
};
