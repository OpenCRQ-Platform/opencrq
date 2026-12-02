import { plural, t } from '@lingui/core/macro';
import { Earth, Layers, Shapes } from 'lucide-react';
import type { ColumnGraphStatus } from '../../../components/shared/column-graph-notice';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { FunctionComponent, ReactNode } from 'react';
import type { AssetRelationKind, SupportToPrimaryLinkRole } from '@app/module/client';
import type { Box, Curve } from '../../../components/shared/column-graph-geometry';
import type { GlyphPrimitive, LabelDetail } from '../../../components/shared/column-graph-paint';
import type { ColumnGraphArrangement, ColumnGraphFocusHopsProps, ColumnGraphLayout, ColumnGraphLinkDrawing, ColumnGraphLinkLabel, ColumnGraphLinkTarget, ColumnGraphNodeAction, ColumnGraphReading, ColumnGraphView, LinkDirection, PlacedNode } from '../../../components/shared/column-graph';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { LinkRoute } from '../../../components/shared/graph-layered-layout';
import type { GraphNodeLook } from '../../../components/shared/graph-node-card';
import type { GraphImageCaption } from '../../../components/shared/graph-image-export';
import type { GraphBadge } from '../../../components/shared/graph-badges';
import type { GraphColor, ResolvedEntity } from '../../../components/shared/graph-entity-types';
import type { GraphActionContext } from '../../../components/shared/graph-node-actions';
import type { GraphReading } from '../../../components/shared/graph-reading';
import type {
  DependencyFocus,
  DependencyGraphEdge,
  DependencyGraphModel,
  DependencyGraphNode,
  DependencyGraphSelection,
  DrawnEdge,
  GraphGrammar,
  PrimaryNeighbour,
} from '../dependency-graph-utils';
import type { AssetRelationDirection } from '../../supporting-assets/asset-relations-utils';
import { traceRoute } from '../../../components/shared/graph-layered-layout';
import { useTheme } from '../../../providers/theme-provider';
import { ColumnGraph, columnGraphLinkItem, columnGraphNodeItem } from '../../../components/shared/column-graph';
import { isLitBeside, neighbourIndex } from '../../../components/shared/column-graph-utils';
import { GraphNodeCard } from '../../../components/shared/graph-node-card';
import { assetGraphSelectionLabels } from '../graph-selection-labels';
import { boxesOverlap, endTangent, startTangent, trimCurve } from '../../../components/shared/column-graph-geometry';
import {
  captionUnit,
  fadedAlpha,
  GLYPH_SIZE,
  HALO_ALPHA,
  HALO_GAP,
  HALO_WIDTH,
  LABEL_OFFSET,
  LINK_COLOR_PROPERTY,
  LINK_INK_ALPHA,
  LINK_WIDTH,
  linkInk,
  MARKED_HALO_ALPHA,
  NODE_RADIUS,
  nodeCaptionBox,
  paintArrowHead,
  paintGlyphPrimitives,
  paintHalo,
  paintNodeCaption,
  readCanvasColor,
  SUBLABEL_TEXT,
  TINT_ALPHA,
} from '../../../components/shared/column-graph-paint';
import { badgeColor, badgesOfNode, drawnBadges } from '../../../components/shared/graph-badges';
import { entityScaleStep, resolveEntity } from '../../../components/shared/graph-entity-types';
import { dependentCounts, withDependentCount } from '../../../components/shared/graph-dependents-utils';
import { graphLinkType, linkScaleStep } from '../../../components/shared/graph-link-types';
import { graphNodeActionsFor } from '../../../components/shared/graph-node-actions';
import { entityReach, paintBadgeRow, paintEntityNode, paintTechnicalNode, resolveGraphColor, RING_GAP, RING_WIDTH, SHAPE_HALF_SIZE, shapeCorner } from '../../../components/shared/graph-entity-paint';
import { AGGREGATE_NODE, EARTH_GLYPH, GROUP_NODE, INTERNET_EXPOSURE_LINK, INTERNET_NODE, isTechnicalNode, LAYERS_GLYPH } from '../../../components/shared/graph-technical-nodes';
import { NEUTRAL_READING } from '../../../components/shared/graph-reading';
import {
  drawnEdges,
  edgeLift,
  focusOnEdge,
  focusOnNode,
  isDirectedEdge,
  isMutualEdge,
  isRelationLinkKind,
  isSelectableEdge,
  mostCriticalMembers,
  nodeNeighbours,
  primaryNeighbours,
  ringAlpha,
} from '../dependency-graph-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { getAssetCriticalityLabel } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { assetRelationGroupLine, assetRelationSentence } from '../../supporting-assets/asset-relation-labels';
import { hiddenCountLabel } from '../graph-expand-utils';
import { fallenMemberCount, isFoldGroupId, isMoreNode, nextPageSize } from '../supporting-asset-folds-utils';
import { groupNodeName } from './node-group-labels';

/** A name is painted only where it overlaps nothing, so the fit may go under the shared `MIN_ZOOM` to show a large estate whole. */
const LOWEST_ZOOM = 0.1;
const INTERNET_RADIUS = 30;
/** In screen pixels, so the bubble reads at any zoom. */
const BUBBLE_HEIGHT_PX = 14;
const BUBBLE_MIN_WIDTH_PX = 16;
const BUBBLE_PADDING_PX = 4;
const BUBBLE_TEXT_PX = 10;
const BUBBLE_INSET_X = 12;
const BUBBLE_TOP = 24;
/** The marked node's halo is always drawn, so its links and labels stop short of it. */
const MARKED_EXTRA_REACH = HALO_GAP + HALO_WIDTH / 2;
/** Screen pixels from its centre a node that expands on a click is hit at, whatever the zoom: a 24 px target. */
const EXPANDING_NODE_HIT_PX = 12;
const FOCUSED_LINK_WIDTH = 2.2;
const SELECTED_LINK_WIDTH = 2.8;
/** Graph units two nodes of one column are kept apart by, sized for a node and its two label lines. */
const COLUMN_GAP = 120;
/** The same, with a tag as a third line under the labels. */
const COLUMN_GAP_WITH_TAG = 145;
const TAG_GAP = 4;
const TAG_HEIGHT = 16;
const TAG_PADDING = 6;
const TAG_DOT_RADIUS = 3;
const TAG_TEXT = 10;
const TAG_GLYPH_SIZE = 10;
const TAG_GLYPH_STROKE = 3;
/** The tag's wash under its ink, as a chip reads. */
const TAG_WASH_ALPHA = 0.2;
const GROUP_PREVIEW_SIZE = 5;
/** Past every ring a selection reaches, so a node outside its chain claims its name's room last. */
const NO_RING_RANK = 100;
const DASHED = [5, 4];

/** A third caption line the place showing the graph puts under a node's name, such as an asset's criticality band. */
export interface DependencyGraphCaptionTag {
  label: string,
  color: GraphColor,
  /** Drawn after the label, such as the arrow of a band an asset was given. */
  glyph?: ReadonlyArray<GlyphPrimitive>,
}

interface DependencyGraphProps {
  model: DependencyGraphModel,
  selection: DependencyGraphSelection | null,
  onSelect: (selection: DependencyGraphSelection | null) => void,
  /** Called with the nodes picked, in the order picked, whenever they change. */
  onPick?: (nodeIds: ReadonlyArray<string>) => void,
  /** What an aggregate node's expand link does: the assets behind it only exist one depth further. */
  onExpand: () => void,
  /** Draws the assets a group node stands for in its place. */
  onExpandGroup?: (groupId: string) => void,
  canExpand: boolean,
  /** Bumped by the recentre button; every new value refits the view to the whole drawing. */
  fitSignal: number,
  /** Where the reader's team pinned the nodes, kept between visits. */
  arrangement?: ColumnGraphArrangement,
  /** Names this graph among the others of its page, see `ColumnGraph`. */
  instanceKey?: string,
  isFullScreen: boolean,
  onToggleFullScreen: () => void,
  /** Left out when the container sizes the graph itself, which is what full screen does. */
  height?: number,
  /** The node the page is about, haloed and reachable from the controls, since the walk can put it in any column. */
  markedNodeId?: string,
  grammar?: GraphGrammar,
  /** What the page lends the actions its entity types register; without it a node's menu offers the page's own alone. */
  actionContext?: GraphActionContext,
  /** What a node's context menu offers past its type's actions, copying its name and pinning it. */
  nodeActions?: (node: DependencyGraphNode) => Array<ColumnGraphNodeAction>,
  /** What a link's context menu offers past showing its details. */
  linkActions?: (edge: DrawnEdge) => Array<ColumnGraphNodeAction>,
  /** The nodes the group nodes of `model` stand for, which a group's card names. */
  groupedNodes?: ReadonlyArray<DependencyGraphNode>,
  /** The assets an outage would bring down, so a group says how many of its own are among them. */
  fallenIds?: ReadonlySet<string>,
  /** The nodes and drawn edges a filter leaves out, drawn faded where they are rather than removed. */
  fadedIds?: ReadonlySet<string>,
  /** How many neighbours of each node are not drawn, which a bubble on it counts. */
  hiddenCounts?: ReadonlyMap<string, number>,
  /** Offers to draw what a node keeps folded: on a double-click, and from the text equivalent. */
  onExpandNode?: (nodeId: string) => void,
  /** Added to the card of the hovered node, `null` for nothing. */
  nodeHint?: (node: DependencyGraphNode) => ReactNode,
  /** Free by default; layered draws the same picture for the same graph. */
  layout?: Extract<ColumnGraphLayout, 'free' | 'layered'>,
  /** Left out where the reader cannot write links: a drag from a node to another declares one. */
  linkDrawing?: ColumnGraphLinkDrawing<DependencyGraphNode>,
  /** Bumped once a dependency is declared, so its link appears without moving the drawing. */
  holdPlacesSignal?: number,
  imageCaption?: () => GraphImageCaption,
  toolbar?: ColumnGraphToolbarSlots,
  /** What the selected nodes can be given to, after what the graph offers itself. */
  extraSelectionActions?: (nodeIds: ReadonlyArray<string>) => ReadonlyArray<ColumnGraphNodeAction>,
  onFocusBlastRadius?: (nodeIds: ReadonlyArray<string>, hops: FocusHops) => void,
  focusHops?: ColumnGraphFocusHopsProps,
  focusOn?: ReadonlyArray<string>,
  keepsStateAs?: string,
  status?: ColumnGraphStatus,
  /** Offered in the Select menu, each selecting the nodes it lists. */
  readings?: ReadonlyArray<ColumnGraphReading>,
  /** What the links' colour and the nodes' size carry: neutral and uniform when left out. */
  reading?: GraphReading,
  /** A third caption line under the nodes the place tags, `null` for none. */
  captionTag?: (node: DependencyGraphNode) => DependencyGraphCaptionTag | null,
}

/**
 * Everything the canvas paints from the node objects, not the shape alone: a refetch that renames an
 * asset or moves its posture band leaves the ids untouched, and a signature made of those would
 * keep the old ink. A link's roles are read from the model at paint time instead, so saving them
 * repaints the pill without laying the graph out again.
 *
 * Both are sorted: the payload's rows come in no stated order, and an updated row can move in it.
 */
const graphSignature = (model: DependencyGraphModel, reading: GraphReading): string => [
  `${reading.linkColor ?? ''}:${reading.nodeSize ?? ''}`,
  ...model.nodes.map((node) => [node.id, node.type, node.label, node.hiddenProviderCount, node.foldedBy ?? '', JSON.stringify(node.data ?? null)].join(':')),
  ...model.links.map((link) => `${link.id}:${link.kind}:${link.strength ?? ''}`),
].sort().join('|');

/** Ids alone: what the simulation has to lay out again, as opposed to what it only has to repaint. */
const shapeSignature = (model: DependencyGraphModel): string =>
  `${model.nodes.map((node) => node.id).sort().join()}|${model.links.map((link) => link.id).sort().join()}`;

/** An aggregate node's name is the count it stands for, which no plural of the model can hold. */
const nodeName = (node: DependencyGraphNode): string => {
  if (node.group !== undefined) {
    return groupNodeName(node.group, node.hiddenProviderCount, isMoreNode(node));
  }
  if (node.type !== AGGREGATE_NODE) {
    return node.label;
  }
  return node.primaryFoldSide === undefined
    ? plural(node.hiddenProviderCount, { one: '# asset', other: '# assets' })
    : plural(node.hiddenProviderCount, { one: '# primary asset', other: '# primary assets' });
};

/** The registered entity a node stands for; `null` for a node the engine draws on its own, or a type no feature registered. */
const entityOf = (node: DependencyGraphNode): ResolvedEntity | null => (isTechnicalNode(node.type) ? null : resolveEntity(node));

/** A group is drawn as one of its members, as a grouped entity type is. */
const memberEntityOf = (node: DependencyGraphNode): ResolvedEntity | null =>
  (node.memberType === undefined ? null : resolveEntity({ type: node.memberType, data: node.data }));

const badgesOf = (node: DependencyGraphNode): Array<GraphBadge> => (isTechnicalNode(node.type) ? [] : badgesOfNode({ id: node.id, type: node.type, data: node.data }));

/** "12 of 118 fall": the members of a group an outage reaches, out of the ones it stands for. */
const fallingLabel = (fallen: number, total: number): string => t`${fallen} of ${total} fall`;

const primaryNeighbourName = (neighbour: PrimaryNeighbour): string => {
  const name = nodeName(neighbour.node);
  if (neighbour.strength === null) {
    return name;
  }
  const strength = getLinkStrengthLabel(neighbour.strength);
  return t`${name} (${strength})`;
};

/** The names of the nodes at the other end of the links of `kind` that `otherEnd` picks, as a list. */
const linkedNames = (
  model: DependencyGraphModel,
  kind: string,
  otherEnd: (link: DependencyGraphEdge) => string | undefined,
): string => {
  const byId = new Map(model.nodes.map((candidate) => [candidate.id, candidate]));
  return model.links
    .filter((link) => link.kind === kind)
    .flatMap((link) => {
      const other = otherEnd(link);
      return other === undefined ? [] : [byId.get(other)?.label ?? ''];
    })
    .join(', ');
};

const relationLines = (node: DependencyGraphNode, model: DependencyGraphModel): Array<string> => {
  const byId = new Map(model.nodes.map((candidate) => [candidate.id, candidate]));
  const groups = new Map<string, { kind: AssetRelationKind, direction: AssetRelationDirection, names: Array<string> }>();
  for (const link of model.links) {
    const direction = link.source === node.id ? 'outgoing' : link.target === node.id ? 'incoming' : null;
    const other = byId.get(direction === 'outgoing' ? link.target : link.source);
    if (direction === null || other === undefined || !isRelationLinkKind(link.kind)) {
      continue;
    }
    const key = `${link.kind}:${direction}`;
    const group = groups.get(key) ?? { kind: link.kind, direction, names: [] };
    group.names.push(nodeName(other));
    groups.set(key, group);
  }
  return [...groups.values()].map(({ kind, direction, names }) => assetRelationGroupLine(kind, direction, names.join(', ')));
};

/**
 * What the canvas draws, said in words. A canvas has no nodes to focus and no relations to announce,
 * so the same selection is driven from a list of buttons that only a keyboard or a reader reaches.
 */
const nodeSentence = (node: DependencyGraphNode, model: DependencyGraphModel, grammar: GraphGrammar): string => {
  const entity = entityOf(node);
  const name = nodeName(node);
  const said = [entity === null
    ? name
    : [
      name,
      entity.subtitle,
      ...entity.type.facts(node.data).flatMap(({ label, value }) => (typeof value === 'string' ? [t`${label}: ${value}`] : [])),
      ...badgesOf(node).map((badge) => badge.label),
    ].join(', ')];
  if (grammar === 'access_relations') {
    return `${[...said, ...relationLines(node, model)].join('. ')}.`;
  }
  const { dependsOn, dependedOnBy } = primaryNeighbours(model, node.id);
  const { providers, dependents } = nodeNeighbours(model, node.id);
  const listed = (names: ReadonlyArray<string>, line: (named: string) => string): void => {
    if (names.length > 0) {
      said.push(line(names.join(', ')));
    }
  };
  listed(dependsOn.map(primaryNeighbourName), (named) => t`Depends on ${named}`);
  listed(dependedOnBy.map(primaryNeighbourName), (named) => t`Depended on by ${named}`);
  listed(providers.map(nodeName), (named) => t`Supported by ${named}`);
  listed(dependents.map(nodeName), (named) => t`Supporting ${named}`);
  const named = (kind: string, otherEnd: (link: DependencyGraphEdge) => string | undefined): Array<string> => {
    const names = linkedNames(model, kind, otherEnd);
    return names === '' ? [] : [names];
  };
  listed(named('scenario_target', (link) => (link.source === node.id ? link.target : undefined)), (scenarios) => t`Targeted by ${scenarios}`);
  listed(named('scenario_target', (link) => (link.target === node.id ? link.source : undefined)), (targets) => t`Targets ${targets}`);
  listed(named('scenario_break', (link) => (link.target === node.id ? link.source : undefined)), (broken) => t`Breaks ${broken}`);
  return `${said.join('. ')}.`;
};

/** The canvas has no edges to focus either, so each selectable one is a button of the same list. */
const edgeSentence = (edge: DrawnEdge, model: DependencyGraphModel): string => {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  return edge.links.map((link) => {
    if (isRelationLinkKind(link.kind)) {
      const lift = edgeLift(byId, link);
      return assetRelationSentence(
        link.kind,
        byId.get(link.target)?.label ?? '',
        byId.get(link.source)?.label ?? '',
        lift === null ? null : getAssetCriticalityLabel(lift),
      );
    }
    const supported = byId.get(link.source)?.label ?? '';
    const supporting = byId.get(link.target)?.label ?? '';
    const said = t`${supporting} supports ${supported}`;
    if (link.strength !== undefined) {
      const strength = getLinkStrengthLabel(link.strength);
      return `${said}: ${strength}.`;
    }
    if (link.roles === null) {
      return `${said}.`;
    }
    const roles = link.roles.map((role: SupportToPrimaryLinkRole) => getLinkRoleLabel(role)).join(', ');
    return `${said}: ${roles}.`;
  }).join(' ');
};

/** A group or a fold, drawn small and expanded by a double click on it or on its name. */
const isExpandingNode = (node: DependencyGraphNode): boolean => node.type === GROUP_NODE || node.type === AGGREGATE_NODE;

/** By theme and colour: a token is read from the document once, not once a node a frame. */
const resolvedColors = new Map<string, string>();

let captionContext: CanvasRenderingContext2D | null | undefined;
/** By name and type, since the forces ask for every node's box at every tick. */
const captionBoxes = new Map<string, Box | null>();

/**
 * The box `paintNodeCaption` fills from a `top` of zero at a text scale of one, and the selected
 * weight, the widest. The forces ask for it outside any paint, so it is measured on a canvas of its
 * own; `null` where there is no canvas to measure on.
 */
const captionBoxFromTop = (name: string, type: string): Box | null => {
  const key = `${name}\n${type}`;
  const known = captionBoxes.get(key);
  if (known !== undefined) {
    return known;
  }
  captionContext ??= document.createElement('canvas').getContext('2d');
  const box = captionContext === null ? null : nodeCaptionBox(captionContext, 0, 0, 1, { name, weight: '600', type });
  captionBoxes.set(key, box);
  return box;
};

const edgeRing = (focus: DependencyFocus, edge: DrawnEdge): number | undefined => {
  const rings = edge.links.flatMap((link) => {
    const ring = focus.linkRings.get(link.id);
    return ring === undefined ? [] : [ring];
  });
  return rings.length === 0 ? undefined : Math.min(...rings);
};

export const DependencyGraph: FunctionComponent<DependencyGraphProps> = ({
  model,
  selection,
  onSelect,
  onPick,
  onExpand,
  onExpandGroup,
  canExpand,
  fitSignal,
  arrangement,
  instanceKey,
  isFullScreen,
  onToggleFullScreen,
  height,
  markedNodeId,
  grammar,
  actionContext,
  nodeActions,
  extraSelectionActions,
  onFocusBlastRadius,
  focusHops,
  focusOn,
  keepsStateAs,
  status,
  linkActions,
  groupedNodes,
  fallenIds,
  fadedIds,
  hiddenCounts,
  onExpandNode,
  nodeHint,
  layout,
  linkDrawing,
  holdPlacesSignal,
  imageCaption,
  toolbar,
  readings,
  reading: givenReading,
  captionTag,
}) => {
  const reading = givenReading ?? NEUTRAL_READING;
  const columnGap = captionTag === undefined ? COLUMN_GAP : COLUMN_GAP_WITH_TAG;
  // Subscribed for the palette below, which is read from the document's own custom properties, and
  // for the tint, whose opacity is the one value that cannot be read from a token.
  const { effectiveTheme } = useTheme();

  /** Canvas takes resolved colours, and the feedback families repoint between the two themes. */
  const palette = {
    surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
    glyph: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    label: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
    link: readCanvasColor('--fds-border-elevation-subtle-soft', '#cfcdc5'),
    accent: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8'),
    edge: readCanvasColor(LINK_COLOR_PROPERTY, '#0079a8'),
    icon: readCanvasColor('--fds-icon-default', '#0b0b0b'),
    pillInk: readCanvasColor('--fds-text-negative-primary', '#18191b'),
  };
  const ink = (color: GraphColor): string => {
    const key = `${effectiveTheme}|${typeof color === 'string' ? color : JSON.stringify(color)}`;
    const known = resolvedColors.get(key);
    if (known !== undefined) {
      return known;
    }
    const resolved = resolveGraphColor(color, effectiveTheme);
    resolvedColors.set(key, resolved);
    return resolved;
  };
  /** The registries are read once a render rather than once a node a frame: a node's data only changes with a new model. */
  const entities = new Map(model.nodes.map((node) => [node.id, node.type === GROUP_NODE ? memberEntityOf(node) : entityOf(node)]));
  const entity = (node: DependencyGraphNode): ResolvedEntity | null => entities.get(node.id) ?? null;
  const nodeBadges = new Map(model.nodes.map((node) => [node.id, badgesOf(node)]));
  const badges = (node: DependencyGraphNode): ReadonlyArray<GraphBadge> => nodeBadges.get(node.id) ?? [];

  const selectedId = selection?.kind === 'node' ? selection.id : null;
  const edges = drawnEdges(model);
  const selectedEdge = selection?.kind === 'edge' ? edges.find((edge) => edge.id === selection.id) : undefined;

  const nodeFocus = selectedId === null ? null : focusOnNode(model, selectedId);
  const focus = selectedEdge === undefined ? nodeFocus : focusOnEdge(selectedEdge);
  const neighbours = neighbourIndex(edges);
  const touches = (edge: DrawnEdge, nodeId: string | null): boolean => nodeId === null || edge.source === nodeId || edge.target === nodeId;

  const fallCounts = dependentCounts(
    model.nodes.map((node) => node.id),
    model.links.filter((link) => link.kind === 'depends_on' || link.kind === 'primary_dependency'),
  );
  /** Times its shape's size, where the reader has the node's size carry a scale its type declares. */
  const scaleOf = (node: DependencyGraphNode): number => {
    if (reading.nodeSize === null || isTechnicalNode(node.type)) {
      return 1;
    }
    return entityScaleStep({ type: node.type, data: withDependentCount(node.data, fallCounts.get(node.id)) }, reading.nodeSize)?.size ?? 1;
  };

  /** How far the node's ink reaches from its centre, its ring included, the marked node's halo left out. */
  const inkReach = (node: DependencyGraphNode): number => {
    if (node.type === INTERNET_NODE) {
      return INTERNET_RADIUS;
    }
    if (node.type === AGGREGATE_NODE) {
      return NODE_RADIUS;
    }
    const resolved = entity(node);
    if (resolved === null) {
      return NODE_RADIUS;
    }
    return node.type === GROUP_NODE ? SHAPE_HALF_SIZE[resolved.look.shape] : entityReach(resolved.look.shape, scaleOf(node), resolved.ring !== null);
  };

  /** How far a node's ink reaches from its centre, which is where a line touching it must stop. */
  const nodeReach = (node: DependencyGraphNode): number => inkReach(node) + (node.id === markedNodeId ? MARKED_EXTRA_REACH : 0);

  const cornerOf = (node: DependencyGraphNode): number | null => {
    const resolved = entity(node);
    if (resolved === null) {
      return null;
    }
    const corner = shapeCorner(resolved.look.shape, node.type === GROUP_NODE ? 1 : scaleOf(node));
    return corner === null || resolved.ring === null || node.type === GROUP_NODE ? corner : corner + RING_GAP + RING_WIDTH;
  };

  const paintSelectionHalo = (ctx: CanvasRenderingContext2D, node: DependencyGraphNode, x: number, y: number): void =>
    paintHalo(ctx, x, y, inkReach(node), cornerOf(node), { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });

  /** Only a fold past the depth hides assets one level deeper; a fold past the width stays one at any depth. */
  const expandsOnDoubleClick = (node: DependencyGraphNode): boolean => canExpand && node.foldedBy !== 'width';

  const groupTypeLabel = (node: DependencyGraphNode): string => {
    const fallen = fallenIds === undefined ? 0 : fallenMemberCount(node.groupMemberIds ?? [], fallenIds);
    if (fallen > 0) {
      return fallingLabel(fallen, node.hiddenProviderCount);
    }
    if (!isFoldGroupId(node.id)) {
      return t`Double-click to unfold`;
    }
    const size = nextPageSize(node.hiddenProviderCount);
    return t`Double-click to draw ${size}`;
  };

  /** The class of node in words, which is what the glyph alone never says. */
  const nodeTypeLabel = (node: DependencyGraphNode): string => {
    if (node.type === INTERNET_NODE) {
      return t`Not inventoried`;
    }
    if (node.type === GROUP_NODE) {
      return groupTypeLabel(node);
    }
    if (node.type === AGGREGATE_NODE) {
      if (node.foldedBy === 'width') {
        return t`Too many to draw`;
      }
      return canExpand ? t`Double-click for one more level` : t`Beyond the depth`;
    }
    return entity(node)?.subtitle ?? '';
  };

  /** A node a filter fades paints no caption, unless it is the one selected, hovered or marked. */
  const hasCaption = (node: DependencyGraphNode, hoveredNodeId: string | null): boolean =>
    fadedIds?.has(node.id) !== true || node.id === selectedId || node.id === hoveredNodeId || node.id === markedNodeId;

  const tagOf = (node: DependencyGraphNode): DependencyGraphCaptionTag | null => captionTag?.(node) ?? null;

  /** Centred on the node, so as tall above it as its caption and tag run under it, which also covers the badges over it. */
  const nodeBox = (node: DependencyGraphNode): { halfWidth: number, halfHeight: number } => {
    const reach = nodeReach(node);
    const caption = hasCaption(node, null) ? captionBoxFromTop(nodeName(node), nodeTypeLabel(node)) : null;
    if (caption === null) {
      return { halfWidth: reach, halfHeight: reach };
    }
    const tag = tagOf(node) === null ? 0 : TAG_GAP + TAG_HEIGHT;
    return {
      halfWidth: Math.max(reach, caption.halfWidth),
      halfHeight: reach + LABEL_OFFSET + caption.y + caption.halfHeight + tag,
    };
  };

  const inkAlpha = (node: DependencyGraphNode, hoveredNodeId: string | null): number => (focus === null
    ? (isLitBeside(neighbours, hoveredNodeId, node.id) ? 1 : ringAlpha(undefined))
    : ringAlpha(focus.nodeRings.get(node.id)));

  const captionOf = (node: DependencyGraphNode, detail: LabelDetail): { name: string, weight: string, type: string } => ({
    name: nodeName(node),
    weight: selectedId === node.id || node.id === markedNodeId ? '600' : '500',
    type: detail.types ? nodeTypeLabel(node) : '',
  });

  const nameBox = (ctx: CanvasRenderingContext2D, node: PlacedNode<DependencyGraphNode>, unit: number, detail: LabelDetail): Box => {
    const caption = captionOf(node, detail);
    const box = nodeCaptionBox(ctx, node.x ?? 0, (node.y ?? 0) + nodeReach(node) + LABEL_OFFSET, unit, caption);
    if (caption.type === '' || tagOf(node) === null) {
      return box;
    }
    const tag = (TAG_GAP + TAG_HEIGHT) * unit;
    return { ...box, y: box.y + tag / 2, halfHeight: box.halfHeight + tag / 2 };
  };

  const paintTag = (ctx: CanvasRenderingContext2D, x: number, top: number, unit: number, tag: DependencyGraphCaptionTag): void => {
    const tagInk = ink(tag.color);
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `600 ${TAG_TEXT * unit}px sans-serif`;
    const padding = TAG_PADDING * unit;
    const dot = TAG_DOT_RADIUS * 2 * unit;
    const gap = 4 * unit;
    const glyph = TAG_GLYPH_SIZE * unit;
    const labelWidth = ctx.measureText(tag.label).width;
    const width = padding * 2 + dot + gap + labelWidth + (tag.glyph === undefined ? 0 : gap + glyph);
    const tagHeight = TAG_HEIGHT * unit;
    const left = x - width / 2;
    const middle = top + tagHeight / 2;
    const opacity = ctx.globalAlpha;
    ctx.beginPath();
    ctx.roundRect(left, top, width, tagHeight, tagHeight / 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.fillStyle = tagInk;
    ctx.globalAlpha = opacity * TAG_WASH_ALPHA;
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(left + padding + dot / 2, middle, dot / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textLeft = left + padding + dot + gap;
    ctx.fillText(tag.label, textLeft, middle);
    if (tag.glyph !== undefined) {
      paintGlyphPrimitives(ctx, tag.glyph, textLeft + labelWidth + gap + glyph / 2, middle, glyph, tagInk, TAG_GLYPH_STROKE);
    }
  };

  const paintName = (node: PlacedNode<DependencyGraphNode>, ctx: CanvasRenderingContext2D, unit: number, detail: LabelDetail): void => {
    const selected = selectedId === node.id;
    const x = node.x ?? 0;
    const caption = captionOf(node, detail);
    const typeTop = paintNodeCaption(ctx, x, (node.y ?? 0) + nodeReach(node) + LABEL_OFFSET, unit, {
      ...caption,
      nameInk: selected ? palette.surface : palette.label,
      highlight: selected ? palette.accent : null,
      typeInk: node.type === AGGREGATE_NODE && expandsOnDoubleClick(node) ? palette.accent : palette.glyph,
    });
    const tag = tagOf(node);
    if (typeTop !== null && tag !== null) {
      paintTag(ctx, x, typeTop + (SUBLABEL_TEXT + TAG_GAP) * unit, unit, tag);
    }
  };

  /** Top right, in the accent a fold is drawn in. */
  const paintHiddenBubble = (node: DependencyGraphNode, ctx: CanvasRenderingContext2D, x: number, y: number, globalScale: number): void => {
    const count = hiddenCounts?.get(node.id) ?? 0;
    if (count === 0) {
      return;
    }
    const screenPx = 1 / globalScale;
    const bubbleHeight = BUBBLE_HEIGHT_PX * screenPx;
    const label = hiddenCountLabel(count);
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `700 ${BUBBLE_TEXT_PX * screenPx}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = Math.max(BUBBLE_MIN_WIDTH_PX * screenPx, ctx.measureText(label).width + BUBBLE_PADDING_PX * 2 * screenPx);
    const left = x + BUBBLE_INSET_X;
    const top = y - BUBBLE_TOP;
    ctx.beginPath();
    ctx.roundRect(left, top, width, bubbleHeight, bubbleHeight / 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.lineWidth = 1.5 * screenPx;
    ctx.strokeStyle = palette.accent;
    ctx.stroke();
    ctx.fillStyle = palette.accent;
    ctx.fillText(label, left + width / 2, top + bubbleHeight / 2);
  };

  const paintNode = (
    node: PlacedNode<DependencyGraphNode>,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
  ): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    ctx.save();
    ctx.globalAlpha *= inkAlpha(node, hoveredNodeId);
    if (selectedId === node.id && node.type !== AGGREGATE_NODE) {
      paintSelectionHalo(ctx, node, x, y);
    } else if (node.id === markedNodeId) {
      paintHalo(ctx, x, y, inkReach(node), cornerOf(node), { color: palette.label, alpha: MARKED_HALO_ALPHA });
    }

    const resolved = entity(node);
    if (node.type === INTERNET_NODE) {
      paintTechnicalNode(ctx, x, y, INTERNET_RADIUS, EARTH_GLYPH, { outline: palette.glyph, glyph: palette.glyph, surface: palette.surface, glyphSize: GLYPH_SIZE + 14 });
    } else if (node.type === AGGREGATE_NODE || resolved === null) {
      paintTechnicalNode(ctx, x, y, NODE_RADIUS, LAYERS_GLYPH, { outline: palette.link, glyph: palette.glyph, surface: palette.surface, glyphSize: GLYPH_SIZE });
    } else if (node.type === GROUP_NODE) {
      paintEntityNode(ctx, x, y, {
        shape: resolved.look.shape,
        glyph: resolved.look.glyph,
        color: ink(resolved.look.color),
        surface: palette.surface,
        tint: TINT_ALPHA[effectiveTheme],
        scale: 1,
        ring: null,
        dashed: isMoreNode(node),
      });
    } else {
      paintEntityNode(ctx, x, y, {
        shape: resolved.look.shape,
        glyph: resolved.look.glyph,
        color: ink(resolved.look.color),
        surface: palette.surface,
        tint: TINT_ALPHA[effectiveTheme],
        scale: scaleOf(node),
        ring: resolved.ring?.color === undefined ? null : ink(resolved.ring.color),
      });
      const { drawn, more } = drawnBadges(badges(node));
      paintBadgeRow(ctx, x, y, inkReach(node), drawn.map((badge) => ({ glyph: badge.glyph, value: badge.value, color: ink(badgeColor(badge)) })), more, globalScale, {
        pillText: palette.pillInk,
        surface: palette.surface,
        neutral: palette.icon,
      });
    }

    paintHiddenBubble(node, ctx, x, y, globalScale);
    ctx.restore();
  };

  /** The colour a link takes from the scale the reader chose, where its type declares it. */
  const linkStep = (edge: DrawnEdge): { color: string, dashed: boolean } | null => {
    if (reading.linkColor === null) {
      return null;
    }
    const steps = edge.links.flatMap((link) => {
      const step = linkScaleStep({ type: link.kind, data: link }, reading.linkColor ?? '');
      return step?.color === undefined ? [] : [step];
    });
    const [first] = steps;
    return first?.color === undefined ? null : { color: ink(first.color), dashed: first.dashed === true };
  };

  /** With nothing selected, a node whose card is open keeps its own links lit and fades the rest. */
  const paintLink = (
    edge: DrawnEdge,
    curve: Curve,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
    route?: LinkRoute,
    direction?: LinkDirection,
    pointed = false,
  ): void => {
    const mutual = isMutualEdge(edge) && direction === undefined;
    const hovering = focus === null && hoveredNodeId !== null;
    const hoverRing = touches(edge, hoveredNodeId) ? 1 : undefined;
    const ring = focus === null ? (hovering ? hoverRing : undefined) : edgeRing(focus, edge);
    const headed = isDirectedEdge(edge, grammar ?? 'dependencies');
    const inferred = edge.kind === INTERNET_EXPOSURE_LINK;
    const step = linkStep(edge);
    const derived = graphLinkType(edge.kind)?.derived === true;

    const selectedLink = selectedEdge?.id === edge.id;
    let baseWidth = SELECTED_LINK_WIDTH;
    if (!selectedLink) {
      baseWidth = ring === undefined ? LINK_WIDTH : FOCUSED_LINK_WIDTH;
    }
    const lineInk = linkInk(
      { width: baseWidth, alpha: (focus === null && !hovering ? 1 : ringAlpha(ring)) * LINK_INK_ALPHA },
      globalScale,
      { emphasised: selectedLink || ring !== undefined, pointed },
    );
    const headLength = lineInk.arrow?.length ?? 0;
    const line = headed ? trimCurve(curve, headLength, mutual ? headLength : 0) : curve;

    ctx.save();
    ctx.globalAlpha *= lineInk.alpha;
    ctx.strokeStyle = step?.color ?? (inferred ? palette.glyph : palette.edge);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = lineInk.width;
    if (inferred || derived || step?.dashed === true || route?.closesLoop === true) {
      ctx.setLineDash(DASHED);
    }
    const segments = route?.segments ?? [curve];
    const first = segments[0];
    const last = segments[segments.length - 1];
    if (route === undefined) {
      ctx.beginPath();
      ctx.moveTo(line.start.x, line.start.y);
      ctx.bezierCurveTo(line.c1.x, line.c1.y, line.c2.x, line.c2.y, line.end.x, line.end.y);
    } else {
      traceRoute(ctx, segments, headed ? headLength : 0, headed && mutual ? headLength : 0);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (lineInk.arrow !== null && headed) {
      paintArrowHead(ctx, first.start, startTangent(first), lineInk.arrow);
    }
    if (lineInk.arrow !== null && mutual) {
      paintArrowHead(ctx, last.end, endTangent(last), lineInk.arrow);
    }
    ctx.restore();
  };

  /**
   * The selected, marked and hovered nodes' names are always kept; the others, the larger nodes
   * first, are left out where they would touch a name already placed or another node.
   */
  const paintNames = (
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    view: ColumnGraphView<DependencyGraphNode, DrawnEdge>,
  ): Array<ColumnGraphLinkTarget> => {
    const isPinned = (node: DependencyGraphNode): boolean => node.id === selectedId || node.id === markedNodeId || node.id === view.hoveredNodeId || view.centreIds.has(node.id);
    const rank = (node: DependencyGraphNode): number => {
      if (isPinned(node)) {
        return 0;
      }
      if (focus !== null) {
        return 1 + (focus.nodeRings.get(node.id) ?? NO_RING_RANK);
      }
      return 1 + 1 / (1 + nodeReach(node));
    };
    const squares = view.nodes.map((node): Box => ({ x: node.x ?? 0, y: node.y ?? 0, halfWidth: nodeReach(node), halfHeight: nodeReach(node) }));
    const placed: Array<Box> = [];
    for (const node of [...view.nodes].sort((first, second) => rank(first) - rank(second))) {
      const pinned = isPinned(node);
      const unit = captionUnit(globalScale, node.id === selectedId || node.id === view.hoveredNodeId);
      const detail: LabelDetail = node.id === view.hoveredNodeId ? { names: true, types: true } : view.labels;
      if (!hasCaption(node, view.hoveredNodeId) || (!detail.names && !pinned)) {
        continue;
      }
      const box = nameBox(ctx, node, unit, detail);
      if (!pinned && (placed.some((other) => boxesOverlap(other, box)) || squares.some((square) => boxesOverlap(square, box)))) {
        continue;
      }
      placed.push(box);
      if (isExpandingNode(node)) {
        view.reportCaption(node.id, box);
      } else {
        view.reportName(box);
      }
      ctx.save();
      ctx.globalAlpha *= inkAlpha(node, view.hoveredNodeId);
      if (view.isFaded(node.id) || view.isOutsideSelection(node.id)) {
        ctx.globalAlpha *= fadedAlpha();
      }
      paintName(node, ctx, unit, detail);
      ctx.restore();
    }
    return [];
  };

  /** A link the selection or the hovered node dims says nothing, which keeps its label from competing with the lit ones. */
  const linkLabel = (edge: DrawnEdge, direction: LinkDirection | undefined, hoveredNodeId: string | null, pointed = false): ColumnGraphLinkLabel | null => {
    const ring = focus === null ? undefined : edgeRing(focus, edge);
    if (!pointed && (focus === null ? hoveredNodeId !== null && !touches(edge, hoveredNodeId) : ring === undefined)) {
      return null;
    }
    const link = direction === 'backward' ? edge.links[1] : edge.links[0];
    const text = link === undefined ? null : graphLinkType(link.kind)?.text?.(link) ?? null;
    if (text === null) {
      return null;
    }
    return { text, onPath: ring === 1, heads: isMutualEdge(edge) && direction === undefined ? 'both' : 'start' };
  };

  const activate = (node: DependencyGraphNode | undefined): void => {
    if (node === undefined) {
      onSelect(null);
      return;
    }
    if (node.type === AGGREGATE_NODE) {
      return;
    }
    onSelect(selectedId === node.id ? null : { kind: 'node', id: node.id });
  };

  const activateEdge = (edge: DrawnEdge): void => {
    onSelect(selectedEdge?.id === edge.id ? null : { kind: 'edge', id: edge.id });
  };

  /** The node's own glyph and colour, as its canvas drawing wears them. */
  const lookOf = (node: DependencyGraphNode): GraphNodeLook & { corner: number | null } => {
    if (node.type === INTERNET_NODE) {
      return { icon: Earth, color: palette.glyph, corner: null };
    }
    if (node.type === AGGREGATE_NODE) {
      return { icon: Layers, color: palette.glyph, corner: null };
    }
    const resolved = entity(node);
    return resolved === null
      ? { icon: Shapes, color: palette.glyph, corner: null }
      : { icon: resolved.look.icon, color: ink(resolved.look.color), corner: cornerOf(node) };
  };

  const groupCard = (node: DependencyGraphNode): ReactNode => {
    const { shown, more } = mostCriticalMembers(groupedNodes ?? model.nodes, node.groupMemberIds ?? [], GROUP_PREVIEW_SIZE);
    const title = node.group === undefined ? '' : groupNodeName(node.group, node.hiddenProviderCount, false);
    const total = node.groupTotal ?? node.hiddenProviderCount;
    const drawnCount = total - node.hiddenProviderCount;
    const fallen = fallenIds === undefined ? 0 : fallenMemberCount(node.groupMemberIds ?? [], fallenIds);
    const facts = [
      { label: t`Assets`, value: formatNumber(total) },
      ...(drawnCount > 0 ? [{ label: t`Already drawn`, value: formatNumber(drawnCount) }] : []),
      ...(fallenIds === undefined || fallen === 0 ? [] : [{ label: t`Blast radius`, value: fallingLabel(fallen, node.hiddenProviderCount) }]),
    ];
    return (
      <GraphNodeCard title={title} subtitle={t`Group`} look={lookOf(node)} facts={facts}>
        <ul className="flex flex-col gap-0.5">
          {shown.map((member) => {
            const ring = entityOf(member)?.ring;
            return (
              <li key={member.id} className="flex justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">{member.label}</span>
                {ring !== undefined && ring !== null && <span className="shrink-0 text-default-secondary">{ring.label}</span>}
              </li>
            );
          })}
          {more > 0 && <li className="text-default-secondary">{plural(more, { one: 'and # more', other: 'and # more' })}</li>}
        </ul>
      </GraphNodeCard>
    );
  };

  /** The type's facts and the labels of its badges; the hovered node's hint after them. */
  const nodeCard = (node: DependencyGraphNode): ReactNode => {
    const hint = nodeHint?.(node);
    const folded = hint === undefined || hint === null ? null : <div className="text-default-secondary">{hint}</div>;
    if (node.type === GROUP_NODE) {
      return (
        <div className="flex flex-col gap-2">
          {groupCard(node)}
          {folded}
        </div>
      );
    }
    const resolved = isTechnicalNode(node.type) ? null : entity(node);
    const shownBadges = badges(node);
    return (
      <GraphNodeCard
        title={nodeName(node)}
        subtitle={resolved?.type.label() ?? nodeTypeLabel(node)}
        look={lookOf(node)}
        facts={resolved === null ? [] : resolved.type.facts(node.data)}
      >
        {shownBadges.length > 0 && (
          <ul className="flex flex-col gap-0.5">
            {shownBadges.map((badge) => <li key={badge.key}>{badge.label}</li>)}
          </ul>
        )}
        {folded}
      </GraphNodeCard>
    );
  };

  /** Its type's registered actions, then the page's own. */
  const menuActions = (node: DependencyGraphNode): Array<ColumnGraphNodeAction> => {
    const registered = actionContext === undefined || isTechnicalNode(node.type)
      ? []
      : graphNodeActionsFor({ id: node.id, type: node.type, data: node.data }, actionContext).map((action): ColumnGraphNodeAction => ({
        id: action.id,
        label: action.label(),
        icon: <action.icon className="size-4" />,
        onSelect: () => action.onSelect({ id: node.id, type: node.type, data: node.data }, actionContext),
        disabledReason: action.disabledReason?.({ id: node.id, type: node.type, data: node.data }, actionContext),
      }));
    return [...registered, ...(nodeActions?.(node) ?? [])];
  };

  return (
    <ColumnGraph
      nodes={model.nodes}
      links={edges}
      signature={graphSignature(model, reading)}
      shapeSignature={shapeSignature(model)}
      columnGap={columnGap}
      layout={layout ?? 'free'}
      nodeReach={nodeReach}
      minZoom={LOWEST_ZOOM}
      minNodeHitPx={(node) => (isExpandingNode(node) ? EXPANDING_NODE_HIT_PX : 0)}
      nodeBox={nodeBox}
      nodeName={nodeName}
      paintNode={paintNode}
      paintLink={paintLink}
      paintOverlay={paintNames}
      linkLabel={linkLabel}
      mirroredLink={isMutualEdge}
      isSelectableLink={isSelectableEdge}
      fadedIds={fadedIds}
      onNodeClick={activate}
      onNodeDoubleClick={(node) => {
        if (node.type === GROUP_NODE) {
          onExpandGroup?.(node.id);
        } else if (node.type === AGGREGATE_NODE) {
          if (expandsOnDoubleClick(node)) {
            onExpand();
          }
        } else if ((hiddenCounts?.get(node.id) ?? 0) > 0) {
          onExpandNode?.(node.id);
        }
      }}
      onLinkClick={activateEdge}
      nodeCard={nodeCard}
      nodeHalo={(node) => {
        const { color, corner } = lookOf(node);
        return { color, corner };
      }}
      nodeMenu={nodeActions === undefined && actionContext === undefined ? undefined : (node) => ({ name: nodeName(node), actions: menuActions(node) })}
      linkMenu={linkActions}
      followedNodeId={selectedId}
      selection={{
        current: selectedEdge === undefined ? (selectedId === null ? null : { kind: 'node', id: selectedId }) : { kind: 'link', id: selectedEdge.id },
        labels: assetGraphSelectionLabels(),
        isSelectable: (node) => node.type !== AGGREGATE_NODE,
        actions: extraSelectionActions,
        onPick,
        readings,
        nodeType: (node) => {
          const label = nodeTypeLabel(node);
          if (label === '') {
            return null;
          }
          const resolved = isTechnicalNode(node.type) ? null : entity(node);
          return { id: resolved?.subtype?.key ?? node.type, label };
        },
      }}
      fitSignal={fitSignal}
      arrangement={arrangement}
      instanceKey={instanceKey}
      isFullScreen={isFullScreen}
      onToggleFullScreen={onToggleFullScreen}
      height={height}
      markedNodeId={markedNodeId}
      centreOnMarkedLabel={t`Centre on this asset`}
      linkDrawing={linkDrawing}
      holdPlacesSignal={holdPlacesSignal}
      accessibleLabel={grammar === 'access_relations' ? t`Access relation graph` : t`Dependency graph`}
      imageCaption={imageCaption}
      toolbar={toolbar}
      onFocusBlastRadius={onFocusBlastRadius}
      focusHops={focusHops}
      focusOn={focusOn}
      keepsStateAs={keepsStateAs}
      status={status}
      accessibleItems={(
        <>
          {model.nodes.filter((node) => fadedIds?.has(node.id) !== true).map((node) => {
            const hidden = hiddenCounts?.get(node.id) ?? 0;
            const name = nodeName(node);
            return (
              <li key={node.id}>
                <button
                  type="button"
                  aria-pressed={selectedId === node.id}
                  onClick={() => activate(node)}
                  {...columnGraphNodeItem(node.id)}
                >
                  {nodeSentence(node, model, grammar ?? 'dependencies')}
                </button>
                {(node.type === GROUP_NODE || (node.type === AGGREGATE_NODE && expandsOnDoubleClick(node))) && (
                  <button type="button" onClick={() => (node.type === GROUP_NODE ? onExpandGroup?.(node.id) : onExpand())}>
                    {t`Expand ${name}`}
                  </button>
                )}
                {hidden > 0 && onExpandNode !== undefined && (
                  <button type="button" onClick={() => onExpandNode(node.id)}>
                    {plural(hidden, { one: `Expand ${name}: # neighbour not drawn`, other: `Expand ${name}: # neighbours not drawn` })}
                  </button>
                )}
              </li>
            );
          })}
          {edges.filter((edge) => isSelectableEdge(edge) && fadedIds?.has(edge.id) !== true).map((edge) => (
            <li key={edge.id}>
              <button
                type="button"
                aria-pressed={selectedEdge?.id === edge.id}
                onClick={() => activateEdge(edge)}
                {...columnGraphLinkItem(edge.id)}
              >
                {edgeSentence(edge, model)}
              </button>
            </li>
          ))}
        </>
      )}
    />
  );
};
