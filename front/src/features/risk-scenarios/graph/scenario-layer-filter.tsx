import { t } from '@lingui/core/macro';
import type { ColumnGraphMultiFilter } from '../../../components/shared/column-graph-filters-utils';

/** The "Risk scenarios" layer of a graph's Filters menu, off by default. */
export const scenariosLayerFilter = (count: number, shown: boolean, ink: string, onToggle: () => void): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'scenarios-layer',
  title: t`Risk scenarios layer`,
  options: [{
    id: 'scenarios',
    label: t`Risk scenarios`,
    count,
    swatch: (
      <svg aria-hidden width="20" height="8" className="shrink-0">
        <line x1="0" y1="4" x2="20" y2="4" strokeWidth="1.6" style={{ stroke: ink }} />
      </svg>
    ),
  }],
  checked: shown ? ['scenarios'] : [],
  defaults: [],
  onToggle,
});
