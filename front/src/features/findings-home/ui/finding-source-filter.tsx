import type { FunctionComponent } from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { ReportingSourceIcon, reportingSourceName } from '../../integrations/components/source-stack';
import { GapIcon } from '../../../components/ui/gap-icon';

/** Names no connector: a finding attached by hand, with no reporting source at all. */
const NO_SOURCE = 'user';

const sourceFilterLabel = (source: string): string => (source === NO_SOURCE ? t`Set by user` : reportingSourceName(source));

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
    {(sourceCounts ?? []).map(({ source, findingCount }) => (
      <FilterPillItem key={source} selected={value === source} onSelect={() => onChange(source)}>
        <span className="flex items-center gap-1.5">
          {source === NO_SOURCE ? <GapIcon name="user-round" size={16} /> : <ReportingSourceIcon source={source} size={14} />}
          {sourceFilterLabel(source)}
          <span className="text-default-secondary">({findingCount})</span>
        </span>
      </FilterPillItem>
    ))}
  </FilterPill>
);
