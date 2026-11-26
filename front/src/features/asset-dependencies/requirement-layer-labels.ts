import { plural, t } from '@lingui/core/macro';
import type { RequirementCriterion } from '../requirements/requirements-utils';
import type { ChainedRequirement } from './downstream-impact-utils';
import type { GraphBusinessResource, RequirementGraphLink, RequirementReach } from './primary-asset-graph-utils';
import { businessResourceName } from '../business-value-categories/business-resource-labels';
import { securityCriterionLabel } from '../primary-assets/primary-asset-fields-labels';
import { formatList } from '../../utils/format-list';
import { formatNumber } from '../../utils/format-number';
import { getLinkStrengthLabel } from './link-strength-labels';

/** The letter a requirement node marks a criterion with, the initial of its translated name. */
export const criterionInitial = (criterion: RequirementCriterion): string => {
  switch (criterion) {
    case 'confidentiality': return t({ message: 'C', context: 'initial of Confidentiality' });
    case 'integrity': return t({ message: 'I', context: 'initial of Integrity' });
    case 'availability': return t({ message: 'A', context: 'initial of Availability' });
  }
};

export const criteriaText = (criteria: ReadonlyArray<RequirementCriterion>): string => formatList(criteria.map(securityCriterionLabel));

const resourcesText = (resources: ReadonlyArray<GraphBusinessResource>): string => formatList(resources.map(businessResourceName));

/** How a requirement link reaches its asset: the asset named, the business resources it carries, or both. */
export const targetingText = (link: Pick<RequirementGraphLink, 'direct' | 'resources'>): string => {
  const resources = resourcesText(link.resources);
  if (link.resources.length === 0) {
    return t`Targeted directly`;
  }
  return link.direct ? t`Targeted directly and through ${resources}` : t`Targeted through ${resources}`;
};

/** The same as `targetingText`, for a row already labelled "Targeted". */
export const targetingWay = (link: Pick<RequirementGraphLink, 'direct' | 'resources'>): string => {
  const resources = resourcesText(link.resources);
  if (link.resources.length === 0) {
    return t`Directly`;
  }
  return link.direct ? t`Directly and through ${resources}` : t`Through ${resources}`;
};

export const reachText =(reach: RequirementReach, nameOf: (assetId: string) => string): string => {
  if (reach.kind === 'own') {
    return targetingText(reach);
  }
  const asset = nameOf(reach.assetId);
  return t`Through ${asset}`;
};

/** How far the outage reaches a requirement and along how strong a chain; empty on the stopped asset itself. */
export const chainText = (entry: Pick<ChainedRequirement, 'distance' | 'weakest'>): string => {
  if (entry.distance === 0) {
    return '';
  }
  const distance = plural(entry.distance, { one: '# link', other: '# links' });
  if (entry.weakest === null) {
    return t`${distance}, not qualified`;
  }
  const weakest = getLinkStrengthLabel(entry.weakest);
  return t`${distance}, weakest ${weakest}`;
};

export const requirementCardFacts = (
  interestedParty: string,
  criteria: ReadonlyArray<RequirementCriterion>,
  broken: boolean,
  targetCount: number,
): Array<{ label: string, value: string }> => [
  { label: t`Interested party`, value: interestedParty },
  { label: t`Criteria`, value: criteriaText(criteria) },
  { label: t`Targets`, value: formatNumber(targetCount) },
  { label: t`State`, value: broken ? t`Broken by at least one scenario` : t`Broken by no scenario` },
];

export const distanceText = (distance: number): string => (distance === 0 ? '' : plural(distance, { one: '# link', other: '# links' }));

/** The weakest link of a chain by name: empty on the stopped asset itself, "not qualified" when no link of the chain carries a strength. */
export const weakestText = (entry: Pick<ChainedRequirement, 'distance' | 'weakest'>): string => {
  if (entry.distance === 0) {
    return '';
  }
  return entry.weakest === null ? t`Not qualified` : getLinkStrengthLabel(entry.weakest);
};

export const coveringRequirementsText =(count: number, broken: number): string => {
  const total = formatNumber(count);
  return broken === 0 ? total : plural(broken, { one: `${total}, # broken`, other: `${total}, # broken` });
};
