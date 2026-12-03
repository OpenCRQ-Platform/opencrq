import { plural, t } from '@lingui/core/macro';
import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import type { PrimaryGraphModel } from '../primary-asset-graph-utils';
import type { GraphImageCaption, GraphImageLegendEntry, GraphImageLegendSection } from '../../../components/shared/graph-image-export';
import { readCanvasColor } from '../../../components/shared/column-graph-paint';
import { PRIMARY_LINK_COLOR_PROPERTY, PRIMARY_LINK_STRENGTH_ALPHA, UNKNOWN_STRENGTH_COLOR_PROPERTY } from '../dependency-graph-utils';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { overallLevelColorProperty, overallLevelLabel } from './primary-asset-graph';

export interface PrimaryAssetGraphFilters {
  hiddenStrengths: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  /** Each type's name, or "No type", as the filter says it. */
  hiddenResourceTypeNames: ReadonlyArray<string>,
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
}

/** The filters that narrow the graph, each in words, none for a graph nothing narrows. */
export const primaryAssetGraphFilterLines = ({ hiddenStrengths, hiddenResourceTypeNames, hiddenCriteria }: PrimaryAssetGraphFilters): Array<string> => {
  const strengths = hiddenStrengths.map(getLinkStrengthLabel).join(', ');
  const resourceTypes = hiddenResourceTypeNames.join(', ');
  const criteria = REQUIREMENT_CRITERIA.filter((criterion) => !hiddenCriteria.includes(criterion)).map(securityCriterionLabel).join(', ');
  return [
    ...(hiddenStrengths.length > 0 ? [t`Strengths faded: ${strengths}`] : []),
    ...(hiddenResourceTypeNames.length > 0 ? [t`Resource types hidden: ${resourceTypes}`] : []),
    ...(hiddenCriteria.length > 0 ? [t`Requirements protecting: ${criteria}`] : []),
  ];
};

export interface PrimaryAssetGraphImageContext {
  /** Set where the graph is the one of a requirement's own page: it names the requirement. */
  requirementName?: string,
  /** What narrows the graph, each said in words. */
  filters: ReadonlyArray<string>,
}

/** The primary assets, their links and the requirements the graph draws, each counted, for an exported image of it. */
export const primaryAssetGraphImageCaption = (model: PrimaryGraphModel, context: PrimaryAssetGraphImageContext): GraphImageCaption => {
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
  const { requirementName } = context;
  const title = requirementName === undefined ? t`Dependencies between primary assets` : t`Dependencies behind ${requirementName}`;
  return { title, lines: [totals, ...(context.filters.length > 0 ? [context.filters.join(' · ')] : [])], legend };
};
