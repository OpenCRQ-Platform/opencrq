import { t } from '@lingui/core/macro';
import type { ColumnGraphLegendRow } from '../../../components/shared/column-graph-legend';
import type { RequirementsGraphModel, RequirementsLinkKind } from '../requirements-graph-utils';
import { LINK_INK } from '../../../components/shared/column-graph-paint';
import { LineSample } from '../../asset-dependencies/components/dependency-graph-legend';
import { requirementsLinkKindCounts } from '../requirements-graph-utils';

const kindLabel = (kind: RequirementsLinkKind): string => {
  switch (kind) {
    case 'targets': return t`requirement targets`;
    case 'depends-on': return t`depends on`;
    case 'owed-to': return t`owed to`;
    case 'hits': return t`risk scenario targets`;
    case 'breaks': return t`breaks`;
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
  swatch: <LineSample color={LINK_INK} />,
  count,
  faded: faded.has(kind),
  onToggleFaded: () => onToggle(kind),
}));
