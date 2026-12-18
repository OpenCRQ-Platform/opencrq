import type { CatalogueEdgeFunction } from '@app/module/client';
import { CATALOGUE_EDGE_FUNCTIONS } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { FilterPill, FilterPillCheckboxItem } from '../../../components/ui/filter-pill';
import { edgeFunctionLabel } from '../../controls/capability/ui/function-badge';
import { toggleTechniqueFunction } from './technique-function-utils';

interface TechniqueFunctionFilterProps {
  /** Never empty. */
  value: ReadonlyArray<CatalogueEdgeFunction>,
  onChange: (kept: Array<CatalogueEdgeFunction>) => void,
}

/** What counts in the verdicts: a misconfiguration by its function, a test by the function it tests. */
export const TechniqueFunctionFilter: FunctionComponent<TechniqueFunctionFilterProps> = ({ value, onChange }) => (
  <FilterPill
    label={t`Function`}
    valueLabel={value.length === CATALOGUE_EDGE_FUNCTIONS.length ? t`All functions` : value.map(edgeFunctionLabel).join(', ')}
  >
    {CATALOGUE_EDGE_FUNCTIONS.map((fn) => (
      <FilterPillCheckboxItem key={fn} checked={value.includes(fn)} onToggle={() => onChange(toggleTechniqueFunction(value, fn))}>
        {edgeFunctionLabel(fn)}
      </FilterPillCheckboxItem>
    ))}
  </FilterPill>
);
