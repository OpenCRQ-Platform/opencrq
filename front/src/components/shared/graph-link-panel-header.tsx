import { IconButton, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { X } from 'lucide-react';
import type { FunctionComponent } from 'react';
import type { GraphEntityNode } from './graph-entity-types';
import { LINK_INK } from './column-graph-paint';
import { GraphEntitySwatch } from './graph-entity-swatch';
import { resolveEntity } from './graph-entity-types';
import { graphLinkType } from './graph-link-types';

/** One end of a link: the entity its node stands for, `null` for a node no type was registered for. */
export interface GraphLinkEnd {
  node: GraphEntityNode | null,
  name: string,
  /** Selects that end, which opens its own panel. */
  onSelect?: () => void,
}

interface GraphLinkPanelHeaderProps {
  /** The link type's key in the registry. */
  type: string,
  /** The name of a type no feature registered. */
  fallbackLabel?: string,
  source: GraphLinkEnd,
  target: GraphLinkEnd,
  onClose: () => void,
}

/** The name of a link's end, a button selecting it when it can be. */
export const GraphLinkEndName: FunctionComponent<{ end: GraphLinkEnd }> = ({ end }) => {
  const entity = end.node === null ? null : resolveEntity(end.node);
  const content = (
    <>
      {entity !== null && <GraphEntitySwatch look={entity.look} size="xs" />}
      <span className="min-w-0 break-words">{end.name}</span>
    </>
  );
  return end.onSelect === undefined
    ? <span className="flex items-center justify-end gap-1.5">{content}</span>
    : (
      <button type="button" className="flex items-center justify-end gap-1.5 border-0 bg-transparent p-0 text-right text-default-primary hover:underline" onClick={end.onSelect}>
        {content}
      </button>
    );
};

/**
 * The top of a link's details panel, which belongs to the link's type and reads the same on every
 * graph: the type, the link said as a sentence, its two ends and whether it was recorded or computed.
 * What the graph knows of the link comes under it.
 */
export const GraphLinkPanelHeader: FunctionComponent<GraphLinkPanelHeaderProps> = ({ type, fallbackLabel, source, target, onClose }) => {
  const linkType = graphLinkType(type);
  const derived = linkType?.derived === true;
  const sentence = linkType?.reads?.(source.name, target.name);
  return (
    <>
      <div className="flex items-start gap-2 p-3.5">
        <svg aria-hidden width="20" height="20" className="mt-1 shrink-0">
          <line x1="0" y1="10" x2="20" y2="10" strokeWidth={2} strokeDasharray={derived ? '5 3' : undefined} style={{ stroke: LINK_INK }} />
        </svg>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Text as="span" variant="content-compact" className="text-default-secondary">{t({ message: 'Link', context: 'the kind of element a details panel shows' })}</Text>
          <Text as="span" variant="title-sm" className="break-words text-default-primary">{linkType?.label() ?? fallbackLabel ?? type}</Text>
        </span>
        <IconButton priority="tertiary" className="shrink-0" aria-label={t`Close the panel`} icon={<X className="size-4" aria-hidden />} onClick={onClose} />
      </div>
      {sentence !== undefined && <Text variant="content-compact" className="m-0 px-3.5 pb-2 text-default-primary">{sentence}</Text>}
      <dl className="m-0 flex flex-col px-3.5 pb-3">
        <Text as="div" variant="content-compact" className="flex min-h-7 items-center justify-between gap-3">
          <dt className="text-default-secondary">{t({ message: 'From', context: 'the start of a link' })}</dt>
          <dd className="m-0 min-w-0 text-default-primary"><GraphLinkEndName end={source} /></dd>
        </Text>
        <Text as="div" variant="content-compact" className="flex min-h-7 items-center justify-between gap-3">
          <dt className="text-default-secondary">{t({ message: 'To', context: 'the end of a link' })}</dt>
          <dd className="m-0 min-w-0 text-default-primary"><GraphLinkEndName end={target} /></dd>
        </Text>
        <Text as="div" variant="content-compact" className="flex min-h-7 items-center justify-between gap-3">
          <dt className="text-default-secondary">{t`Origin`}</dt>
          <dd className="m-0 min-w-0 text-right text-default-primary">{derived ? t`Computed from other data` : t`Recorded`}</dd>
        </Text>
      </dl>
    </>
  );
};
