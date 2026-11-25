import { plural, t } from '@lingui/core/macro';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import type { PrimaryGraphModel } from '../primary-asset-graph-utils';
import type { GraphImageCaption, GraphImageLegendEntry, GraphImageLegendSection } from '../../../components/shared/graph-image-export';
import { readCanvasColor } from '../../../components/shared/column-graph-paint';
import { PRIMARY_LINK_COLOR_PROPERTY, PRIMARY_LINK_STRENGTH_ALPHA, UNKNOWN_STRENGTH_COLOR_PROPERTY } from '../dependency-graph-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { overallLevelColorProperty, overallLevelLabel } from './primary-asset-graph';

/** The primary assets, their links and the requirements the graph draws, each counted, for an exported image of it. */
export const primaryAssetGraphImageCaption = (model: PrimaryGraphModel): GraphImageCaption => {
  const links = model.edges.flatMap((edge) => edge.links);
  const totals = [
    plural(model.nodes.length, { one: '# primary asset', other: '# primary assets' }),
    plural(links.length, { one: '# link', other: '# links' }),
    ...(model.requirements.length > 0 ? [plural(model.requirements.length, { one: '# requirement', other: '# requirements' })] : []),
  ].join(' · ');

  const levels: Array<GraphImageLegendEntry> = [...[...SECURITY_NEED_LEVELS].reverse(), null].flatMap((level) => {
    const count = model.nodes.filter((node) => node.overallLevel === level).length;
    return count === 0 ? [] : [{ label: overallLevelLabel(level), swatch: { kind: 'square', color: readCanvasColor(overallLevelColorProperty(level), '#7a7c85') }, count }];
  });
  const strengths: Array<GraphImageLegendEntry> = PRIMARY_TO_PRIMARY_LINK_STRENGTHS.flatMap((strength) => {
    const count = links.filter((link) => link.strength === strength).length;
    return count === 0 ? [] : [{
      label: getLinkStrengthLabel(strength),
      swatch: {
        kind: 'line',
        color: readCanvasColor(strength === 'unknown' ? UNKNOWN_STRENGTH_COLOR_PROPERTY : PRIMARY_LINK_COLOR_PROPERTY, '#1fa9a9'),
        dashed: strength === 'unknown',
        alpha: PRIMARY_LINK_STRENGTH_ALPHA[strength],
        width: 3,
      },
      count,
    }];
  });

  const legend: Array<GraphImageLegendSection> = [
    ...(levels.length > 0 ? [{ title: t`Overall level`, entries: levels }] : []),
    ...(strengths.length > 0 ? [{ title: t`Between primary assets`, entries: strengths }] : []),
  ];
  return { title: t`Dependencies between primary assets`, lines: [totals], legend };
};
