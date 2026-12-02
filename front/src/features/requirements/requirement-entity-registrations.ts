import { plural, t } from '@lingui/core/macro';
import { ArrowUpRight, ExternalLink, ScrollText } from 'lucide-react';
import type { GraphActionContext } from '../../components/shared/graph-node-actions';
import type { GraphEntityNode } from '../../components/shared/graph-entity-types';
import type { GraphRequirement } from '../risk-scenarios/graph/scenario-graph-utils';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { registerGraphNodeAction } from '../../components/shared/graph-node-actions';
import { interestedPartiesText } from '../interested-parties/interested-parties-utils';
import { GLYPHS, REQUIREMENT_GLYPH } from '../asset-dependencies/dependency-graph-painter';
import { REQUIREMENT_TYPE } from './requirement-entity-type';

const REQUIREMENT_INK = { property: '--fds-color-entities-victimology', fallback: '#6600f5' };

const openRequirement = (node: GraphEntityNode, { tenantId, organizationId, openRoute }: GraphActionContext, inNewTab: boolean): void =>
  openRoute({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params: { tenantId, organizationId, requirementId: node.id } }, inNewTab);

export const registerRequirementGraphTypes = (): void => {
  registerGraphEntityType<GraphRequirement>({
    key: REQUIREMENT_TYPE,
    label: () => t`Requirement`,
    countLabel: (count) => plural(count, { one: '# requirement', other: '# requirements' }),
    look: { shape: 'square', icon: ScrollText, glyph: GLYPHS[REQUIREMENT_GLYPH], color: REQUIREMENT_INK },
    text: (requirement) => ({ name: requirement.name }),
    facts: (requirement) => [{ label: t`Interested party`, value: interestedPartiesText(requirement.interestedParties) }],
  });
  const appliesTo = [REQUIREMENT_TYPE];
  const isAvailable = (_node: GraphEntityNode, context: GraphActionContext): boolean => context.organizationId !== undefined;
  registerGraphNodeAction({
    id: 'open-requirement',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the requirement`,
    appliesTo,
    isAvailable,
    onSelect: (node, context) => openRequirement(node, context, false),
  });
  registerGraphNodeAction({
    id: 'open-requirement-in-new-tab',
    order: 11,
    icon: ExternalLink,
    label: () => t`Open in a new tab`,
    appliesTo,
    isAvailable,
    onSelect: (node, context) => openRequirement(node, context, true),
  });
};
