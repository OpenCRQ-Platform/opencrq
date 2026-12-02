import { Earth, Layers, Shapes } from 'lucide-react';
import type { FunctionComponent } from 'react';
import type { GraphSwatchSize } from '../../../components/shared/graph-entity-swatch';
import type { DependencyGraphNode } from '../dependency-graph-utils';
import { GraphEntitySwatch } from '../../../components/shared/graph-entity-swatch';
import { resolveEntity } from '../../../components/shared/graph-entity-types';
import { AGGREGATE_NODE, GROUP_NODE, INTERNET_NODE } from '../../../components/shared/graph-technical-nodes';

const MUTED = 'var(--fds-text-default-secondary)';

/** A node's look in the DOM, as the canvas draws it: its entity type's, a group's members', or the engine's own. */
export const DependencyGraphNodeBadge: FunctionComponent<{ node: DependencyGraphNode, size: GraphSwatchSize }> = ({ node, size }) => {
  if (node.type === INTERNET_NODE) {
    return <GraphEntitySwatch look={{ shape: 'disc', icon: Earth, color: MUTED }} size={size} dashed />;
  }
  if (node.type === AGGREGATE_NODE) {
    return <GraphEntitySwatch look={{ shape: 'disc', icon: Layers, color: MUTED }} size={size} dashed />;
  }
  const type = node.type === GROUP_NODE ? node.memberType : node.type;
  const resolved = type === undefined ? null : resolveEntity({ type, data: node.data });
  return <GraphEntitySwatch look={resolved?.look ?? { shape: 'disc', icon: Shapes, color: MUTED }} size={size} />;
};
