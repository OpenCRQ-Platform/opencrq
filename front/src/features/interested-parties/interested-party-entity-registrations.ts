import { plural, t } from '@lingui/core/macro';
import { ArrowUpRight, ExternalLink, Users } from 'lucide-react';
import type { GlyphPrimitive } from '../../components/shared/column-graph-paint';
import type { GraphActionContext } from '../../components/shared/graph-node-actions';
import type { GraphEntityNode } from '../../components/shared/graph-entity-types';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { registerGraphNodeAction } from '../../components/shared/graph-node-actions';

export const INTERESTED_PARTY_TYPE = 'interested-party';

export interface InterestedPartyEntity {
  id: string,
  name: string,
}

/* eslint-disable lingui/no-unlocalized-strings -- SVG path data and a CSS property name, not copy */
/** Lucide's `users`, on its own 24x24 box (`lucide-react`, ISC). */
export const PARTY_GLYPH: ReadonlyArray<GlyphPrimitive> = [
  { shape: 'path', d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' },
  { shape: 'circle', cx: 9, cy: 7, r: 4 },
  { shape: 'path', d: 'M22 21v-2a4 4 0 0 0-3-3.87' },
  { shape: 'path', d: 'M16 3.13a4 4 0 0 1 0 7.75' },
];
const PARTY_INK = { property: '--fds-color-entities-cases', fallback: '#d1460b' };
/* eslint-enable lingui/no-unlocalized-strings */

export const registerInterestedPartyGraphType = (): void => {
  registerGraphEntityType<InterestedPartyEntity>({
    key: INTERESTED_PARTY_TYPE,
    label: () => t`Interested party`,
    countLabel: (count) => plural(count, { one: '# interested party', other: '# interested parties' }),
    look: { shape: 'disc', icon: Users, glyph: PARTY_GLYPH, color: PARTY_INK },
    text: (party) => ({ name: party.name }),
    facts: () => [],
  });
  const openParty = (node: GraphEntityNode, { tenantId, organizationId, openRoute }: GraphActionContext, inNewTab: boolean): void =>
    openRoute({ to: '/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId', params: { tenantId, organizationId, interestedPartyId: node.id } }, inNewTab);
  const isAvailable = (_node: GraphEntityNode, context: GraphActionContext): boolean => context.organizationId !== undefined;
  registerGraphNodeAction({
    id: 'open-interested-party',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the interested party`,
    appliesTo: [INTERESTED_PARTY_TYPE],
    isAvailable,
    onSelect: (node, context) => openParty(node, context, false),
  });
  registerGraphNodeAction({
    id: 'open-interested-party-in-new-tab',
    order: 11,
    icon: ExternalLink,
    label: () => t`Open in a new tab`,
    appliesTo: [INTERESTED_PARTY_TYPE],
    isAvailable,
    onSelect: (node, context) => openParty(node, context, true),
  });
};
