import type { FindingType } from '@app/module/client';
import { FINDING_TYPE_VALUES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { configurationCheckTypeLabel } from '../../finding-detail/misconfiguration-vocabulary';

export const findingTypeLabel = (type: FindingType): string => {
  switch (type) {
    case 'vulnerability': return t`Vulnerability`;
    case 'technique': return t`Control Response`;
    case 'misconfiguration': return configurationCheckTypeLabel();
    default: return type satisfies never;
  }
};

interface FindingTypeFilterProps {
  value: FindingType | 'all',
  onChange: (value: FindingType | 'all') => void,
}

export const FindingTypeFilter: FunctionComponent<FindingTypeFilterProps> = ({ value, onChange }) => (
  <FilterPill label={t`Type`} valueLabel={value === 'all' ? undefined : findingTypeLabel(value)}>
    {(['all', ...FINDING_TYPE_VALUES] as const).map((type) => (
      <FilterPillItem key={type} selected={value === type} onSelect={() => onChange(type)}>
        {type === 'all' ? <Trans>All types</Trans> : findingTypeLabel(type)}
      </FilterPillItem>
    ))}
  </FilterPill>
);
