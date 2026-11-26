import { t } from '@lingui/core/macro';
import type { ColumnGraphLegendRow } from '../../../components/shared/column-graph-legend';
import type { RequirementsGraphModel, RequirementsLinkKind } from '../requirements-graph-utils';
import { LineSample } from '../../asset-dependencies/components/dependency-graph-legend';
import { SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { requirementsLinkKindCounts } from '../requirements-graph-utils';
import { PARTY_INK_PROPERTY, REQUIREMENT_INK_PROPERTY } from './requirements-graph';

const kindLabel = (kind: RequirementsLinkKind): string => {
  switch (kind) {
    case 'targets': return t`requirement targets`;
    case 'depends-on': return t`depends on`;
    case 'owed-to': return t`owed to`;
    case 'hits': return t`risk scenario targets`;
    case 'breaks': return t`breaks`;
  }
};

const kindInk = (kind: RequirementsLinkKind): string => {
  switch (kind) {
    case 'targets': return `var(${REQUIREMENT_INK_PROPERTY})`;
    case 'owed-to': return `var(${PARTY_INK_PROPERTY})`;
    case 'depends-on': return 'var(--fds-text-default-secondary)';
    case 'hits':
    case 'breaks': return `var(${SCENARIO_INK_PROPERTY})`;
  }
};

/** One legend row per kind of link drawn, which fades those links, as OpenCTI's legend fades a relationship type. */
export const requirementsLinkRows = (
  model: RequirementsGraphModel,
  faded: ReadonlySet<RequirementsLinkKind>,
  onToggle: (kind: RequirementsLinkKind) => void,
): Array<ColumnGraphLegendRow> => requirementsLinkKindCounts(model).map(({ kind, count }) => ({
  id: kind,
  label: kindLabel(kind),
  swatch: <LineSample color={kindInk(kind)} width={kind === 'hits' || kind === 'breaks' ? SCENARIO_LINK_WIDTH : undefined} />,
  count,
  faded: faded.has(kind),
  onToggleFaded: () => onToggle(kind),
}));
