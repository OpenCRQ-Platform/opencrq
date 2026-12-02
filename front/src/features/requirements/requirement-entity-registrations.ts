import { plural, t } from '@lingui/core/macro';
import { ArrowUpRight, ExternalLink, ScrollText } from 'lucide-react';
import type { GraphActionContext } from '../../components/shared/graph-node-actions';
import type { GraphEntityNode, GraphFact } from '../../components/shared/graph-entity-types';
import type { RequirementEntity } from './requirement-entity-type';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { registerGraphBadgeProvider } from '../../components/shared/graph-badges';
import { registerGraphLinkType } from '../../components/shared/graph-link-types';
import { registerGraphNodeAction } from '../../components/shared/graph-node-actions';
import { formatNumber } from '../../utils/format-number';
import { interestedPartiesText } from '../interested-parties/interested-parties-utils';
import { GLYPHS, REQUIREMENT_GLYPH } from '../asset-dependencies/dependency-graph-painter';
import { criteriaText, criterionInitial } from '../asset-dependencies/requirement-layer-labels';
import { CARRIED_BY_LINK, OWED_TO_LINK, REQUIREMENT_TARGETS_LINK, REQUIREMENT_TYPE } from './requirement-entity-type';

const REQUIREMENT_INK = { property: '--fds-color-entities-victimology', fallback: '#6600f5' };

const openRequirement = (node: GraphEntityNode, { tenantId, organizationId, openRoute }: GraphActionContext, inNewTab: boolean): void =>
  openRoute({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params: { tenantId, organizationId, requirementId: node.id } }, inNewTab);

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- registered for requirements alone, whose nodes carry one as their data.
const requirementOf = (node: GraphEntityNode): RequirementEntity => node.data as RequirementEntity;

const requirementFacts = (requirement: RequirementEntity): Array<GraphFact> => [
  ...(requirement.interestedParties === undefined ? [] : [{ label: t`Interested party`, value: interestedPartiesText(requirement.interestedParties) }]),
  ...(requirement.criteria === undefined ? [] : [{ label: t`Criteria`, value: criteriaText(requirement.criteria) }]),
  ...(requirement.targetCount === undefined ? [] : [{ label: t`Targets`, value: formatNumber(requirement.targetCount) }]),
];

export const registerRequirementGraphTypes = (): void => {
  registerGraphEntityType<RequirementEntity>({
    key: REQUIREMENT_TYPE,
    label: () => t`Requirement`,
    countLabel: (count) => plural(count, { one: '# requirement', other: '# requirements' }),
    look: { shape: 'square', icon: ScrollText, glyph: GLYPHS[REQUIREMENT_GLYPH], color: REQUIREMENT_INK },
    text: (requirement) => ({ name: requirement.name }),
    facts: requirementFacts,
    facets: [{
      id: 'broken',
      label: () => t`State`,
      valueOf: (requirement) => (requirement.broken === true ? 'broken' : 'not_broken'),
      options: () => [{ value: 'broken', label: t`Broken by a scenario` }, { value: 'not_broken', label: t`Broken by no scenario` }],
    }],
  });
  const appliesTo = [REQUIREMENT_TYPE];
  registerGraphBadgeProvider({
    id: 'requirement-broken',
    order: 10,
    appliesTo,
    badgesFor: (node) => (requirementOf(node).broken === true
      ? [{ key: 'broken', tone: 'error', label: t`Broken by at least one scenario`, legendLabel: t({ message: 'Broken', context: 'a requirement' }) }]
      : []),
  });
  registerGraphBadgeProvider({
    id: 'requirement-criteria',
    order: 20,
    appliesTo,
    badgesFor: (node) => {
      const { criteria } = requirementOf(node);
      if (criteria === undefined || criteria.length === 0) {
        return [];
      }
      const protectedText = criteriaText(criteria);
      return [{ key: 'criteria', tone: 'accent', value: criteria.map(criterionInitial).join(' '), label: t`Protects ${protectedText}`, legendLabel: t`Criteria protected` }];
    },
  });
  const isAvailable = (_node: GraphEntityNode, context: GraphActionContext): boolean => context.organizationId !== undefined;
  const ownPageReason = (node: GraphEntityNode, context: GraphActionContext): string | undefined =>
    (node.id === context.currentId ? t`This page is the requirement's own` : undefined);
  registerGraphNodeAction({
    id: 'open-requirement',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the requirement`,
    appliesTo,
    isAvailable,
    disabledReason: ownPageReason,
    onSelect: (node, context) => openRequirement(node, context, false),
  });
  registerGraphNodeAction({
    id: 'open-requirement-in-new-tab',
    order: 11,
    icon: ExternalLink,
    label: () => t`Open in a new tab`,
    appliesTo,
    isAvailable,
    disabledReason: ownPageReason,
    onSelect: (node, context) => openRequirement(node, context, true),
  });
  registerGraphLinkType({ key: REQUIREMENT_TARGETS_LINK, label: () => t`requirement targets`, reads: (requirement, target) => t`${requirement} covers ${target}` });
  registerGraphLinkType({ key: CARRIED_BY_LINK, label: () => t`carried by`, reads: (resource, asset) => t`${resource} is carried by ${asset}` });
  registerGraphLinkType({ key: OWED_TO_LINK, label: () => t`owed to`, reads: (party, requirement) => t`${requirement} is owed to ${party}` });
};
