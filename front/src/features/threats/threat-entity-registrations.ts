import { plural, t } from '@lingui/core/macro';
import { ArrowUpRight, ExternalLink } from 'lucide-react';
import type { ThreatEntityType } from '@app/module/client';
import type { GraphActionContext } from '../../components/shared/graph-node-actions';
import type { GraphEntityNode } from '../../components/shared/graph-entity-types';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { registerGraphLinkType } from '../../components/shared/graph-link-types';
import { registerGraphNodeAction } from '../../components/shared/graph-node-actions';
import { THREAT_GLYPHS, THREAT_TYPE_GLYPH } from './components/threat-attribution-graph-glyphs';
import { threatEntityTypeLabel } from './components/threat-type-badge';
import { THREAT_TYPE_ICONS } from './components/threat-type-icon';

/** A threat as every graph hands it to the registries; its type is also the node's. */
export interface ThreatEntity {
  id: string,
  name: string,
  entityType: ThreatEntityType,
}

const THREAT_TYPES: ReadonlyArray<ThreatEntityType> = ['intrusion-set', 'threat-actor', 'campaign'];
export const ATTRIBUTED_TO_LINK = 'attributed_to';

const THREAT_INK = { property: '--fds-color-entities-all-threats', fallback: '#ff9800' };

const threatCount = (entityType: ThreatEntityType, count: number): string => {
  switch (entityType) {
    case 'campaign':
      return plural(count, { one: '# campaign', other: '# campaigns' });
    case 'intrusion-set':
      return plural(count, { one: '# intrusion set', other: '# intrusion sets' });
    case 'threat-actor':
      return plural(count, { one: '# threat actor', other: '# threat actors' });
  }
};

const openThreat = (node: GraphEntityNode, { tenantId, organizationId, openRoute }: GraphActionContext, inNewTab: boolean): void =>
  openRoute({ to: '/$tenantId/{-$organizationId}/threat-center/threats/$threatId', params: { tenantId, organizationId, threatId: node.id } }, inNewTab);

const ownPageReason = (node: GraphEntityNode, context: GraphActionContext): string | undefined =>
  (node.id === context.currentId ? t`This page is the threat's own` : undefined);

export const registerThreatGraphTypes = (): void => {
  for (const entityType of THREAT_TYPES) {
    registerGraphEntityType<ThreatEntity>({
      key: entityType,
      label: () => threatEntityTypeLabel(entityType),
      countLabel: (count) => threatCount(entityType, count),
      look: { shape: 'disc', icon: THREAT_TYPE_ICONS[entityType], glyph: THREAT_GLYPHS[THREAT_TYPE_GLYPH[entityType]], color: THREAT_INK },
      text: (threat) => ({ name: threat.name }),
      facts: () => [],
    });
  }
  registerGraphLinkType({ key: ATTRIBUTED_TO_LINK, label: () => t`Attributed to`, text: () => t`Attributed to`, reads: (source, target) => t`${source} is attributed to ${target}` });
  registerGraphNodeAction({
    id: 'open-threat',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the threat`,
    appliesTo: THREAT_TYPES,
    disabledReason: ownPageReason,
    onSelect: (node, context) => openThreat(node, context, false),
  });
  registerGraphNodeAction({
    id: 'open-threat-in-new-tab',
    order: 11,
    icon: ExternalLink,
    label: () => t`Open in a new tab`,
    appliesTo: THREAT_TYPES,
    disabledReason: ownPageReason,
    onSelect: (node, context) => openThreat(node, context, true),
  });
};
