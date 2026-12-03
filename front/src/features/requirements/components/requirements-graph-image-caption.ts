import { plural, t } from '@lingui/core/macro';
import { SECURITY_NEED_LEVELS } from '@app/module/client';
import type { GraphImageCaption, GraphImageLegendEntry, GraphImageLegendSection } from '../../../components/shared/graph-image-export';
import type { RequirementsGraphModel } from '../requirements-graph-utils';
import type { RequirementCriterion } from '../requirements-utils';
import { readCanvasColor } from '../../../components/shared/column-graph-paint';
import { overallLevelColorProperty, overallLevelLabel } from '../../asset-dependencies/components/primary-asset-graph';
import { primaryAssetGraphFilterLines } from '../../asset-dependencies/components/primary-asset-graph-image-caption';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { isBroken } from '../requirements-graph-utils';
import { protectedCriteria, REQUIREMENT_CRITERIA } from '../requirements-utils';
import { BROKEN_INK_PROPERTY, REQUIREMENT_INK_PROPERTY } from './requirements-graph';

export interface RequirementsGraphImageFilters {
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
  /** The list's search, which the requirements drawn already answer to. */
  search: string,
}

/** The requirements, resources and primary assets the graph draws, each counted, and the filters that narrowed them, for an exported image of it. */
export const requirementsGraphImageCaption = (model: RequirementsGraphModel, { hiddenCriteria, search }: RequirementsGraphImageFilters): GraphImageCaption => {
  const requirements = model.nodes.flatMap((node) => (node.kind === 'requirement' ? [node] : []));
  const resources = model.nodes.filter((node) => node.kind === 'resource');
  const assets = model.nodes.flatMap((node) => (node.kind === 'asset' ? [node] : []));
  const brokenCount = requirements.filter(isBroken).length;
  const assetCount = assets.length;
  const totals = [
    plural(requirements.length, { one: '# requirement', other: '# requirements' }),
    ...(brokenCount > 0 ? [plural(brokenCount, { one: '# broken', other: '# broken' })] : []),
    plural(assetCount, { one: '# primary asset targeted', other: '# primary assets targeted' }),
  ].join(' · ');

  const term = search.trim();
  const filters = [
    ...(term === '' ? [] : [t`Search: ${term}`]),
    ...primaryAssetGraphFilterLines({ hiddenStrengths: [], hiddenResourceTypeNames: [], hiddenCriteria }),
  ];

  const requirementInk = readCanvasColor(REQUIREMENT_INK_PROPERTY, '#6600f5');
  const kinds: Array<GraphImageLegendEntry> = [
    ...(requirements.length > 0 ? [{ label: t`Requirement`, swatch: { kind: 'square', color: requirementInk }, count: requirements.length } satisfies GraphImageLegendEntry] : []),
    ...(brokenCount > 0
      ? [{ label: t({ message: 'Broken', context: 'a requirement' }), swatch: { kind: 'square', color: readCanvasColor(BROKEN_INK_PROPERTY, '#e51e10') }, count: brokenCount } satisfies GraphImageLegendEntry]
      : []),
    ...(resources.length > 0
      ? [{ label: t`Business resource`, swatch: { kind: 'disc', color: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8') }, count: resources.length } satisfies GraphImageLegendEntry]
      : []),
  ];
  const criteria: Array<GraphImageLegendEntry> = REQUIREMENT_CRITERIA.flatMap((criterion) => {
    const count = requirements.filter((node) => protectedCriteria(node.requirement).includes(criterion)).length;
    return count === 0 ? [] : [{ label: securityCriterionLabel(criterion), swatch: { kind: 'square', color: requirementInk }, count }];
  });
  const levels: Array<GraphImageLegendEntry> = [...[...SECURITY_NEED_LEVELS].reverse(), null].flatMap((level) => {
    const count = assets.filter((node) => node.overallLevel === level).length;
    return count === 0 ? [] : [{ label: overallLevelLabel(level), swatch: { kind: 'square', color: readCanvasColor(overallLevelColorProperty(level), '#7a7c85') }, count }];
  });

  const legend: Array<GraphImageLegendSection> = [
    ...(kinds.length > 0 ? [{ title: t`Nodes`, entries: kinds }] : []),
    ...(criteria.length > 0 ? [{ title: t`Protects`, entries: criteria }] : []),
    ...(levels.length > 0 ? [{ title: t`Overall level`, entries: levels }] : []),
  ];
  return { title: t`Requirements and the primary assets they target`, lines: [totals, ...(filters.length > 0 ? [filters.join(' · ')] : [])], legend };
};
