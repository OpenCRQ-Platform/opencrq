import type { FindingDefinitionKind } from '@app/module/client';
import { FINDING_DEFINITION_KIND_VALUES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';

export const findingTypeLabel = (type: FindingDefinitionKind): string => {
  switch (type) {
    case 'vulnerability': return t`Vulnerability`;
    case 'misconfiguration': return t`Misconfiguration`;
    case 'attack_simulation': return t`Attack simulation`;
    case 'compliance_check': return t`Compliance check`;
    default: return type satisfies never;
  }
};

interface FindingTypeFilterProps {
  value: FindingDefinitionKind | 'all',
  onChange: (value: FindingDefinitionKind | 'all') => void,
}

export const FindingTypeFilter: FunctionComponent<FindingTypeFilterProps> = ({ value, onChange }) => (
  <FilterPill label={t`Type`} valueLabel={value === 'all' ? undefined : findingTypeLabel(value)}>
    {(['all', ...FINDING_DEFINITION_KIND_VALUES] as const).map((type) => (
      <FilterPillItem key={type} selected={value === type} onSelect={() => onChange(type)}>
        {type === 'all' ? <Trans>All types</Trans> : findingTypeLabel(type)}
      </FilterPillItem>
    ))}
  </FilterPill>
);
