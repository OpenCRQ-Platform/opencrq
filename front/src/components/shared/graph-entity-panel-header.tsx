import { Button, Icon, IconButton, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { GraphEntityNode, GraphFact } from './graph-entity-types';
import type { GraphActionPlace } from './use-graph-action-context';
import { useTheme } from '../../providers/theme-provider';
import { AnyIcon } from '../ui/gap-icon';
import { badgeColor, badgesOfNode } from './graph-badges';
import { cssGraphColor } from './graph-entity-paint';
import { GraphEntitySwatch } from './graph-entity-swatch';
import { resolveEntity } from './graph-entity-types';
import { graphNodeActionsFor } from './graph-node-actions';
import { useGraphActionContext } from './use-graph-action-context';

/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SECTION_RULE = '1px solid var(--fds-border-elevation-subtle-soft)';

interface GraphEntityPanelHeaderProps {
  node: GraphEntityNode,
  /** Which graph and page the actions run on. */
  place: GraphActionPlace,
  onClose: () => void,
  /** Facts the type's data does not hold, which the panel reads from elsewhere. */
  facts?: ReadonlyArray<GraphFact>,
}

/**
 * The top of the details panel, which belongs to the entity's type and reads the same on every graph:
 * its look, type and name, its facts, its badges, and its registered actions. What the graph adds
 * comes under it.
 */
export const GraphEntityPanelHeader: FunctionComponent<GraphEntityPanelHeaderProps> = ({ node, place, onClose, facts }) => {
  const { effectiveTheme } = useTheme();
  const entity = resolveEntity(node);
  if (entity === null) {
    return null;
  }
  const badges = badgesOfNode(node);
  const allFacts = [...entity.type.facts(node.data), ...(facts ?? [])];
  return (
    <>
      <div className="flex items-start gap-2 p-3.5">
        <GraphEntitySwatch look={entity.look} size="md" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Text as="span" variant="content-compact" className="text-default-secondary">{entity.type.label()}</Text>
          <Text as="span" variant="title-sm" className="break-words text-default-primary">{entity.name}</Text>
        </span>
        <IconButton priority="tertiary" className="shrink-0" aria-label={t`Close the panel`} icon={<Icon name="x" size={16} />} onClick={onClose} />
      </div>
      {allFacts.length > 0 && (
        <dl className="m-0 flex flex-col px-3.5 pb-3">
          {allFacts.map((fact) => (
            <Text as="div" key={fact.label} variant="content-compact" className="flex min-h-7 items-center justify-between gap-3">
              <dt className="text-default-secondary">{fact.label}</dt>
              <dd className="m-0 min-w-0 text-right break-words text-default-primary">{fact.value}</dd>
            </Text>
          ))}
        </dl>
      )}
      {badges.length > 0 && (
        <ul aria-label={t`States`} className="m-0 flex list-none flex-col gap-1 px-3.5 pb-3">
          {badges.map((badge) => (
            <Text as="li" key={badge.key} variant="content-compact" className="flex items-center gap-2 text-default-primary">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: cssGraphColor(badgeColor(badge), effectiveTheme) }} />
              {badge.label}
            </Text>
          ))}
        </ul>
      )}
      <GraphEntityActions node={node} place={place} />
    </>
  );
};

/** The registered actions of an entity's type, the first one a labelled button and the others icons. */
export const GraphEntityActions: FunctionComponent<Pick<GraphEntityPanelHeaderProps, 'node' | 'place'>> = ({ node, place }) => {
  const context = useGraphActionContext(place);
  const [first, ...others] = graphNodeActionsFor(node, context);
  if (first === undefined) {
    return null;
  }
  const firstReason = first.disabledReason?.(node, context);
  return (
    <div className="flex items-center gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
      <Button priority="primary" className="min-w-0 flex-1" disabled={firstReason !== undefined} title={firstReason} onClick={() => first.onSelect(node, context)}>
        <AnyIcon name={first.icon} size={16} className="size-3.5" />
        {first.label()}
      </Button>
      {others.map((action) => {
        const reason = action.disabledReason?.(node, context);
        return (
          <IconButton
            key={action.id}
            priority="secondary"
            aria-label={action.label()}
            title={reason ?? action.label()}
            disabled={reason !== undefined}
            icon={<AnyIcon name={action.icon} size={16} />}
            onClick={() => action.onSelect(node, context)}
          />
        );
      })}
    </div>
  );
};
