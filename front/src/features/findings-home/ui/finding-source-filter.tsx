import type { FunctionComponent } from 'react';
import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { getConnectorIconBySource, getConnectorNameBySource } from '../../integrations';
import { GapIcon } from '../../../components/ui/gap-icon';

/** Names no connector: a finding attached by hand, with no reporting source at all. */
const NO_SOURCE = 'user';

const sourceFilterLabel = (source: string): string => (source === NO_SOURCE ? t`Set by user` : (getConnectorNameBySource(source) ?? source));

interface FindingSourceFilterProps {
  /** `all` for no filter. */
  value: string,
  /** `undefined` while loading, never as "no source". */
  sourceCounts: Array<{ source: string, findingCount: number }> | undefined,
  onChange: (value: string) => void,
}

export const FindingSourceFilter: FunctionComponent<FindingSourceFilterProps> = ({ value, sourceCounts, onChange }) => (
  <FilterPill label={t`Source`} valueLabel={value === 'all' ? undefined : sourceFilterLabel(value)}>
    <FilterPillItem selected={value === 'all'} onSelect={() => onChange('all')}>
      <Trans>All sources</Trans>
    </FilterPillItem>
    {(sourceCounts ?? []).map(({ source, findingCount }) => {
      const icon = source === NO_SOURCE ? null : getConnectorIconBySource(source);
      return (
        <FilterPillItem key={source} selected={value === source} onSelect={() => onChange(source)}>
          <span className="flex items-center gap-1.5">
            {source === NO_SOURCE && <GapIcon name="user-round" size={16} />}
            {icon !== null && <img src={icon} alt="" className="h-3.5 w-3.5 rounded-full object-contain" />}
            {source !== NO_SOURCE && icon === null && <Icon name="puzzle" size={16} aria-hidden className="size-3.5" />}
            {sourceFilterLabel(source)}
            <span className="text-default-secondary">({findingCount})</span>
          </span>
        </FilterPillItem>
      );
    })}
  </FilterPill>
);
