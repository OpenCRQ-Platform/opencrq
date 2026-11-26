import { plural, t } from '@lingui/core/macro';
import { Building2, Earth, Layers, PencilLine, ScrollText, Shapes, TriangleAlert } from 'lucide-react';
import type { ColumnGraphStatus } from '../../../components/shared/column-graph-notice';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { DependencyGraphView } from '../graph-view-options';
import type { FunctionComponent, ReactNode } from 'react';
import type { AssetCriticality, AssetRelationKind, SeverityBand, SupportToPrimaryLinkRole } from '@app/module/client';
import type { Box, Curve } from '../../../components/shared/column-graph-geometry';
import type { LabelDetail } from '../../../components/shared/column-graph-paint';
import type { ColumnGraphArrangement, ColumnGraphFocusHopsProps, ColumnGraphLayout, ColumnGraphLinkDrawing, ColumnGraphLinkLabel, ColumnGraphLinkTarget, ColumnGraphNodeAction, ColumnGraphReading, ColumnGraphView, LinkDirection, PlacedNode } from '../../../components/shared/column-graph';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { LinkRoute } from '../../../components/shared/graph-layered-layout';
import type { GraphNodeLook } from '../../../components/shared/graph-node-card';
import type { GraphImageCaption } from '../../../components/shared/graph-image-export';
import type {
  CategoryGlyph,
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
import { postureSeverityBand } from '@app/module/client';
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
  paintHalo,
  paintNodeCaption,
  paintTintedDisc,
  readCanvasColor,
  SUBLABEL_TEXT,
  TINT_ALPHA,
} from '../../../components/shared/column-graph-paint';
import {
  AGGREGATE_GLYPH,
  ANTENNA_GLYPH,
  CROWN_GLYPH,
  INTERNET_GLYPH,
  LIFT_GLYPH,
  paintGlyph,
  PRIMARY_ASSET_GLYPH,
  REQUIREMENT_GLYPH,
  SHIELD_GLYPH,
} from '../dependency-graph-painter';
import {
  assetDomain,
  assetDomainColor,
  categoryGlyph,
  criticalityRingProperty,
  drawnEdges,
  edgeLift,
  findingPills,
  focusOnEdge,
  focusOnNode,
  isDirectedEdge,
  isMutualEdge,
  isScenarioLinkKind,
  isSelectableEdge,
  isStoredLinkKind,
  isUnknownStrengthEdge,
  mostCriticalMembers,
  nodeNeighbours,
  nodePins,
  PRIMARY_LINK_COLOR_PROPERTY,
  primaryEdgeAlpha,
  primaryNeighbours,
  ringAlpha,
  strengthCountsOf,
  UNKNOWN_STRENGTH_COLOR_PROPERTY,
} from '../dependency-graph-utils';
import { canDrawDependencyAt } from '../drawn-dependency-utils';
import { scenarioCardFacts } from '../../risk-scenarios/graph/scenario-graph-labels';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { REQUIREMENT_INK_PROPERTY } from '../../requirements/components/requirements-graph';
import { paintScenarioNode, SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH, SCENARIO_REACH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { getLinkRoleLabel } from '../link-role-labels';
import { criticalImportantLabel, getLinkStrengthLabel } from '../link-strength-labels';
import { getAssetCategoryLabel, getAssetCriticalityLabel } from '../../../utils';
import { assetRelationGroupLine, assetRelationKindLabel, assetRelationSentence } from '../../supporting-assets/asset-relation-labels';
import { hiddenCountLabel } from '../graph-expand-utils';
import { fallenMemberCount, isFoldGroupId, isMoreNode, nextPageSize } from '../supporting-asset-folds-utils';
import { GLYPH_ICON } from './dependency-graph-node-badge';
import { groupNodeName } from './node-group-labels';
import { findingCountLabel, postureScoreLabel } from './asset-findings-labels';

/** Graph units, not pixels: the view is fitted to the drawing, so these only set relative sizes. */
/** A name is painted only where it overlaps nothing, so the fit may go under the shared `MIN_ZOOM` to show a large estate whole. */
const LOWEST_ZOOM = 0.1;
const PRIMARY_HALF_SIZE = 23;
const PRIMARY_CORNER = 9;
const INTERNET_RADIUS = 30;
/** In screen pixels, so the pins and the finding pills read at any zoom. */
const PIN_SIZE_PX = 15;
const PIN_GAP_PX = 4;
const PIN_OFFSET_PX = 5;
const PIN_STROKE = 2.25;
const FINDING_PILL_HEIGHT_PX = 14;
const FINDING_PILL_MIN_WIDTH_PX = 16;
const FINDING_PILL_PADDING_PX = 4;
const FINDING_PILL_TEXT_PX = 10;
const FINDING_PILL_GAP_PX = 2;
const FINDING_PILL_INSET_X = 12;
const FINDING_PILL_TOP = 24;
/** The marked asset's halo is always drawn, so its links and labels stop short of it. */
const MARKED_REACH = NODE_RADIUS + HALO_GAP + HALO_WIDTH / 2;
/** Screen pixels from its centre a node that expands on a click is hit at, whatever the zoom: a 24 px target. */
const EXPANDING_NODE_HIT_PX = 12;
const FOCUSED_LINK_WIDTH = 2.2;
const SELECTED_LINK_WIDTH = 2.8;
const PRIMARY_LINK_WIDTH_FACTOR = 1.5;
/** Graph units two nodes of one column are kept apart by, sized for a node and its two label lines. */
const COLUMN_GAP = 120;
/** The same, with the criticality pill as a third line under the labels. */
const COLUMN_GAP_WITH_CRITICALITY = 145;
const CRITICALITY_PILL_GAP = 4;
const CRITICALITY_PILL_HEIGHT = 16;
const CRITICALITY_PILL_PADDING = 6;
const CRITICALITY_DOT_RADIUS = 3;
const CRITICALITY_TEXT = 10;
const LIFT_GLYPH_SIZE = 10;
const LIFT_GLYPH_STROKE = 3;
/** The pill's wash under its band's ink, as the criticality chip on the asset's header reads. */
const CRITICALITY_WASH_ALPHA = 0.2;
const GROUP_PREVIEW_SIZE = 5;
/** A group is a box, drawn at this half size and corner. */
const GROUP_HALF_SIZE = 21;
const GROUP_CORNER = 8;
/** The "+ n more" rest of a group is a box as tall as an asset node and wide enough for its count. */
const MORE_HALF_WIDTH = 30;
const MORE_HALF_HEIGHT = NODE_RADIUS;
const MORE_TEXT = 10;
/** Past every ring a selection reaches, so a node outside its chain claims its name's room last. */
const NO_RING_RANK = 100;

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
  /** The supporting asset the page is about, haloed and reachable from the controls, since the walk can put it in any column. */
  markedNodeId?: string,
  grammar?: GraphGrammar,
  /** What a node's context menu offers past copying its name and pinning it. */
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
  /** Left out where the reader cannot write dependencies: a drag from an asset to another declares one. */
  onDrawDependency?: (fromId: string, toId: string) => void,
  /** Bumped once a dependency is declared, so its link appears without moving the drawing. */
  holdPlacesSignal?: number,
  imageCaption?: () => GraphImageCaption,
  toolbar?: ColumnGraphToolbarSlots<DependencyGraphView>,
  /** What else the selected nodes can be given to, after what the graph offers itself. */
  extraSelectionActions?: (nodeIds: ReadonlyArray<string>) => ReadonlyArray<ColumnGraphNodeAction>,
  onFocusBlastRadius?: (nodeIds: ReadonlyArray<string>, hops: FocusHops) => void,
  focusHops?: ColumnGraphFocusHopsProps,
  focusOn?: ReadonlyArray<string>,
  keepsStateAs?: string,
  status?: ColumnGraphStatus,
  /** Offered in the Select menu, each selecting the nodes it lists. */
  readings?: ReadonlyArray<ColumnGraphReading>,
}

/**
 * Everything the canvas paints from the node objects, not the shape alone: a refetch that renames an
 * asset or moves its posture band leaves the ids untouched, and a signature made of those would
 * keep the old ink. A link's roles are read from the model at paint time instead, so saving them
 * repaints the pill without laying the graph out again.
 *
 * Both are sorted: the payload's rows come in no stated order, and an updated row can move in it.
 */
const graphSignature = (model: DependencyGraphModel): string => [
  ...model.nodes.map((node) => [
    node.id, node.kind, node.label, node.hiddenProviderCount, node.foldedBy ?? '',
    node.asset?.categoryId ?? '', node.asset?.criticality ?? '', node.asset?.postureScore ?? '',
    node.asset?.criticalFindingCount ?? '', node.asset?.highFindingCount ?? '', node.asset?.criticalityLift?.fromAssetId ?? '',
  ].join(':')),
  ...model.links.map((link) => `${link.id}:${link.kind}`),
].sort().join('|');

/** Ids alone: what the simulation has to lay out again, as opposed to what it only has to repaint. */
const shapeSignature = (model: DependencyGraphModel): string =>
  `${model.nodes.map((node) => node.id).sort().join()}|${model.links.map((link) => link.id).sort().join()}`;

/** An aggregate node's name is the count it stands for, which no plural of the model can hold. */
const nodeName = (node: DependencyGraphNode): string => {
  if (node.group !== undefined) {
    return groupNodeName(node.group, node.hiddenProviderCount, isMoreNode(node));
  }
  if (node.kind !== 'aggregate') {
    return node.label;
  }
  return node.primaryFoldSide === undefined
    ? plural(node.hiddenProviderCount, { one: '# asset', other: '# assets' })
    : plural(node.hiddenProviderCount, { one: '# primary asset', other: '# primary assets' });
};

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

/**
 * What the canvas draws, said in words. A canvas has no nodes to focus and no relations to announce,
 * so the same selection is driven from a list of buttons that only a keyboard or a reader reaches.
 */
const nodeSentence = (node: DependencyGraphNode, model: DependencyGraphModel, grammar: GraphGrammar): string => {
  if (node.scenario !== undefined) {
    return scenarioSentence(model, node, node.scenario.name);
  }
  if (node.requirement !== undefined) {
    const name = node.requirement.name;
    const party = interestedPartiesText(node.requirement.interestedParties);
    return `${t`Requirement ${name}`}. ${t`Interested party ${party}`}.`;
  }
  const { providers, dependents } = nodeNeighbours(model, node.id);
  const name = nodeName(node);
  const { asset } = node;
  const said = [
    asset === null ? name : [
      name,
      getAssetCriticalityLabel(asset.criticality),
      ...(asset.postureScore === null ? [] : [postureScoreLabel(asset.postureScore)]),
      ...findingPills(asset).map(findingCountLabel),
    ].join(', '),
  ];
  if (grammar === 'access_relations') {
    return `${[...said, ...relationLines(node, model)].join('. ')}.`;
  }
  const { dependsOn, dependedOnBy } = primaryNeighbours(model, node.id);
  if (dependsOn.length > 0) {
    const named = dependsOn.map(primaryNeighbourName).join(', ');
    said.push(t`Depends on ${named}`);
  }
  if (dependedOnBy.length > 0) {
    const named = dependedOnBy.map(primaryNeighbourName).join(', ');
    said.push(t`Depended on by ${named}`);
  }
  if (providers.length > 0) {
    const named = providers.map(nodeName).join(', ');
    said.push(t`Supported by ${named}`);
  }
  if (dependents.length > 0) {
    const named = dependents.map(nodeName).join(', ');
    said.push(t`Supporting ${named}`);
  }
  const scenarios = scenarioNames(model, 'scenario_target', (link) => (link.source === node.id ? link.target : undefined));
  if (scenarios !== '') {
    said.push(t`Targeted by ${scenarios}`);
  }
  return `${said.join('. ')}.`;
};

/** The names of the nodes at the other end of the links of `kind` that `otherEnd` picks, as a list. */
const scenarioNames = (
  model: DependencyGraphModel,
  kind: 'scenario_target' | 'scenario_break',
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

const scenarioSentence = (model: DependencyGraphModel, node: DependencyGraphNode, name: string): string => {
  const targets = scenarioNames(model, 'scenario_target', (link) => (link.target === node.id ? link.source : undefined));
  const broken = scenarioNames(model, 'scenario_break', (link) => (link.target === node.id ? link.source : undefined));
  const said = [t`Risk scenario ${name}`, t`Targets ${targets}`, ...(broken === '' ? [] : [t`Breaks ${broken}`])];
  return `${said.join('. ')}.`;
};

const relationLines = (node: DependencyGraphNode, model: DependencyGraphModel): Array<string> => {
  const byId = new Map(model.nodes.map((candidate) => [candidate.id, candidate]));
  const groups = new Map<string, { kind: AssetRelationKind, direction: AssetRelationDirection, names: Array<string> }>();
  for (const link of model.links) {
    const direction = link.source === node.id ? 'outgoing' : link.target === node.id ? 'incoming' : null;
    const other = byId.get(direction === 'outgoing' ? link.target : link.source);
    if (direction === null || other === undefined || !isStoredLinkKind(link.kind) || link.kind === 'depends_on') {
      continue;
    }
    const key = `${link.kind}:${direction}`;
    const group = groups.get(key) ?? { kind: link.kind, direction, names: [] };
    group.names.push(nodeName(other));
    groups.set(key, group);
  }
  return [...groups.values()].map(({ kind, direction, names }) => assetRelationGroupLine(kind, direction, names.join(', ')));
};

/** The canvas has no edges to focus either, so each selectable one is a button of the same list. */
const edgeSentence = (edge: DrawnEdge, model: DependencyGraphModel): string => {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  return edge.links.map((link) => {
    if (link.kind !== 'depends_on' && isStoredLinkKind(link.kind)) {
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
    const roles = link.roles.map(getLinkRoleLabel).join(', ');
    return `${said}: ${roles}.`;
  }).join(' ');
};

const groupCard = (
  node: DependencyGraphNode,
  groupedNodes: ReadonlyArray<DependencyGraphNode>,
  look: GraphNodeLook,
  fallenIds: ReadonlySet<string> | undefined,
): ReactNode => {
  const { shown, more } = mostCriticalMembers(groupedNodes, node.groupMemberIds ?? [], GROUP_PREVIEW_SIZE);
  const title = node.group === undefined ? '' : groupNodeName(node.group, node.hiddenProviderCount, false);
  const total = node.groupTotal ?? node.hiddenProviderCount;
  const drawnCount = total - node.hiddenProviderCount;
  const fallen = fallenIds === undefined ? 0 : fallenMemberCount(node.groupMemberIds ?? [], fallenIds);
  const subtitle = drawnCount > 0 ? t`${drawnCount} of ${total} already drawn` : undefined;
  return (
    <GraphNodeCard title={title} subtitle={subtitle} look={look} facts={fallenIds === undefined || fallen === 0 ? [] : [{ label: t`Blast radius`, value: fallingLabel(fallen, node.hiddenProviderCount) }]}>
      <ul className="flex flex-col gap-0.5">
        {shown.map((member) => (
          <li key={member.id} className="flex justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">{member.label}</span>
            {member.asset !== null && <span className="shrink-0 text-default-secondary">{getAssetCriticalityLabel(member.asset.criticality)}</span>}
          </li>
        ))}
        {more > 0 && <li className="text-default-secondary">{plural(more, { one: 'and # more', other: 'and # more' })}</li>}
      </ul>
    </GraphNodeCard>
  );
};

/** A link carries a strength between two primary assets alone, so only a primary asset's card counts them. */
const nodeCardFacts = (node: DependencyGraphNode, model: DependencyGraphModel): Array<{ label: string, value: string }> => {
  if (node.scenario !== undefined) {
    return scenarioCardFacts(node.scenario);
  }
  if (node.requirement !== undefined) {
    return [{ label: t`Interested party`, value: interestedPartiesText(node.requirement.interestedParties) }];
  }
  if (node.kind === 'primary') {
    const { upstream, downstream } = strengthCountsOf(model.links, node.id);
    return [
      { label: t`Depends on`, value: criticalImportantLabel(upstream) },
      { label: t`Depend on it`, value: criticalImportantLabel(downstream) },
    ];
  }
  if (node.asset === null) {
    return [];
  }
  return [
    { label: t`Type`, value: getAssetCategoryLabel(node.asset.categoryId) },
    { label: t`Criticality`, value: getAssetCriticalityLabel(node.asset.criticality) },
    { label: t`Supports`, value: plural(node.asset.supportedPrimaryAssetCount, { one: '# primary asset', other: '# primary assets' }) },
    ...(node.asset.ownerName === null ? [] : [{ label: t`Owner`, value: node.asset.ownerName }]),
  ];
};

/** A group or a fold, drawn small and expanded by a double click on it or on its name. */
const isExpandingNode = (node: DependencyGraphNode): boolean => node.kind === 'group' || node.kind === 'aggregate';

/** How far a node's ink reaches from its centre, which is where a line touching it must stop. */
const nodeReach = (node: DependencyGraphNode, markedNodeId: string | undefined): number => {
  if (node.kind === 'primary') {
    return node.id === markedNodeId ? PRIMARY_HALF_SIZE + HALO_GAP + HALO_WIDTH / 2 : PRIMARY_HALF_SIZE;
  }
  if (node.kind === 'requirement') {
    return PRIMARY_HALF_SIZE;
  }
  if (node.kind === 'internet') {
    return INTERNET_RADIUS;
  }
  if (node.kind === 'scenario') {
    return SCENARIO_REACH;
  }
  if (node.kind === 'group') {
    return isMoreNode(node) ? MORE_HALF_WIDTH : GROUP_HALF_SIZE;
  }
  return node.id === markedNodeId ? MARKED_REACH : NODE_RADIUS;
};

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

const roleLabel = (roles: Array<SupportToPrimaryLinkRole> | null): string | null => {
  if (roles === null || roles.length === 0) {
    return null;
  }
  const [first] = roles;
  const more = roles.length - 1;
  return more > 0 ? `${getLinkRoleLabel(first)} +${more}` : getLinkRoleLabel(first);
};

/** A link a type group merged says how many it stands for, as "supports (3)". */
const rolesText = (link: DependencyGraphEdge): string | null => {
  const label = roleLabel(link.roles);
  const merged = link.mergedCount ?? 1;
  if (merged < 2) {
    return label;
  }
  const named = label ?? t`supports`;
  return t`${named} (${merged})`;
};

const linkText = (link: DependencyGraphEdge, nodesById: ReadonlyMap<string, DependencyGraphNode>): string | null => {
  if (link.kind === 'primary_dependency') {
    return t`depends on`;
  }
  if (link.kind === 'scenario_target') {
    return t`targets`;
  }
  if (link.kind === 'scenario_break') {
    return t`breaks`;
  }
  if (link.kind !== 'depends_on' && isStoredLinkKind(link.kind)) {
    const kind = assetRelationKindLabel(link.kind);
    const lift = edgeLift(nodesById, link);
    return lift === null ? kind : `${kind} · ${getAssetCriticalityLabel(lift)}`;
  }
  return rolesText(link);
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
  onDrawDependency,
  holdPlacesSignal,
  imageCaption,
  toolbar,
  readings,
}) => {
  const drawsCriticality = grammar === 'access_relations';
  const nodesById = new Map(model.nodes.map((node) => [node.id, node]));
  const columnGap = drawsCriticality ? COLUMN_GAP_WITH_CRITICALITY : COLUMN_GAP;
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
    primaryEdge: readCanvasColor(PRIMARY_LINK_COLOR_PROPERTY, '#1fa9a9'),
    unknownStrength: readCanvasColor(UNKNOWN_STRENGTH_COLOR_PROPERTY, '#7a7c85'),
    scenario: readCanvasColor(SCENARIO_INK_PROPERTY, '#e51e10'),
    requirement: readCanvasColor(REQUIREMENT_INK_PROPERTY, '#6600f5'),
    /** The neutral chip's own wash, laid over the surface like the tint. */
    pill: readCanvasColor('--fds-color-feedback-neutral-secondary', '#62636a'),
    icon: readCanvasColor('--fds-icon-default', '#0b0b0b'),
    pillInk: readCanvasColor('--fds-text-negative-primary', '#18191b'),
    severity: {
      critical: readCanvasColor('--fds-color-feedback-error-primary', '#e51e10'),
      high: readCanvasColor('--fds-color-feedback-warning-primary', '#e6700f'),
      medium: readCanvasColor('--fds-color-feedback-alert-primary', '#b8870a'),
      low: readCanvasColor('--fds-color-feedback-success-primary', '#17ab1f'),
    } satisfies Record<SeverityBand, string>,
    criticality: {
      very_high: readCanvasColor(criticalityRingProperty('very_high'), '#e51e10'),
      high: readCanvasColor(criticalityRingProperty('high'), '#e6700f'),
      medium: readCanvasColor(criticalityRingProperty('medium'), '#b8870a'),
      low: readCanvasColor(criticalityRingProperty('low'), '#17ab1f'),
      unknown: readCanvasColor(criticalityRingProperty('unknown'), '#7a7c85'),
    } satisfies Record<AssetCriticality, string>,
  };

  const selectedId = selection?.kind === 'node' ? selection.id : null;
  const edges = drawnEdges(model);
  const selectedEdge = selection?.kind === 'edge' ? edges.find((edge) => edge.id === selection.id) : undefined;

  const nodeFocus = selectedId === null ? null : focusOnNode(model, selectedId);
  const focus = selectedEdge === undefined ? nodeFocus : focusOnEdge(selectedEdge);
  const neighbours = neighbourIndex(edges);
  const touches = (edge: DrawnEdge, nodeId: string | null): boolean => nodeId === null || edge.source === nodeId || edge.target === nodeId;

  const paintSelectionHalo = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, square: boolean): void =>
    paintHalo(ctx, x, y, radius, square ? PRIMARY_CORNER : null, { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });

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
    if (node.kind === 'primary') {
      return t`Primary asset`;
    }
    if (node.kind === 'internet') {
      return t`Not inventoried`;
    }
    if (node.kind === 'scenario') {
      return t`Risk scenario`;
    }
    if (node.kind === 'requirement') {
      return t`Requirement`;
    }
    if (node.kind === 'group') {
      return groupTypeLabel(node);
    }
    if (node.kind === 'aggregate') {
      if (node.foldedBy === 'width') {
        return t`Too many to draw`;
      }
      return canExpand ? t`Double-click for one more level` : t`Beyond the depth`;
    }
    return node.asset === null ? '' : getAssetCategoryLabel(node.asset.categoryId);
  };

  /** A node a filter fades paints no caption, unless it is the one selected, hovered or marked. */
  const hasCaption = (node: DependencyGraphNode, hoveredNodeId: string | null): boolean =>
    fadedIds?.has(node.id) !== true || node.id === selectedId || node.id === hoveredNodeId || node.id === markedNodeId;

  /** Centred on the node, so as tall above it as its caption and criticality pill run under it, which also covers the pins over it. */
  const nodeBox = (node: DependencyGraphNode): { halfWidth: number, halfHeight: number } => {
    const reach = nodeReach(node, markedNodeId);
    const caption = hasCaption(node, null) ? captionBoxFromTop(nodeName(node), nodeTypeLabel(node)) : null;
    if (caption === null) {
      return { halfWidth: reach, halfHeight: reach };
    }
    const pill = drawsCriticality && node.asset !== null ? CRITICALITY_PILL_GAP + CRITICALITY_PILL_HEIGHT : 0;
    return {
      halfWidth: Math.max(reach, caption.halfWidth),
      halfHeight: reach + LABEL_OFFSET + caption.y + caption.halfHeight + pill,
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
    const box = nodeCaptionBox(ctx, node.x ?? 0, (node.y ?? 0) + nodeReach(node, markedNodeId) + LABEL_OFFSET, unit, caption);
    if (caption.type === '' || !drawsCriticality || node.asset === null) {
      return box;
    }
    const pill = (CRITICALITY_PILL_GAP + CRITICALITY_PILL_HEIGHT) * unit;
    return { ...box, y: box.y + pill / 2, halfHeight: box.halfHeight + pill / 2 };
  };

  const paintName = (node: PlacedNode<DependencyGraphNode>, ctx: CanvasRenderingContext2D, unit: number, detail: LabelDetail): void => {
    const selected = selectedId === node.id;
    const x = node.x ?? 0;
    const caption = captionOf(node, detail);
    const typeTop = paintNodeCaption(ctx, x, (node.y ?? 0) + nodeReach(node, markedNodeId) + LABEL_OFFSET, unit, {
      ...caption,
      nameInk: selected ? palette.surface : palette.label,
      highlight: selected ? palette.accent : null,
      typeInk: node.kind === 'group' || (node.kind === 'aggregate' && expandsOnDoubleClick(node)) ? palette.accent : palette.glyph,
    });
    if (typeTop !== null && drawsCriticality && node.asset !== null) {
      const lifted = node.asset.criticalityLift !== undefined && node.asset.criticalityLift !== null;
      paintCriticalityPill(ctx, x, typeTop + (SUBLABEL_TEXT + CRITICALITY_PILL_GAP) * unit, unit, node.asset.criticality, lifted);
    }
  };

  const paintCriticalityPill = (
    ctx: CanvasRenderingContext2D,
    x: number,
    top: number,
    unit: number,
    criticality: AssetCriticality,
    lifted: boolean,
  ): void => {
    const ink = palette.criticality[criticality];
    const label = getAssetCriticalityLabel(criticality);
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `600 ${CRITICALITY_TEXT * unit}px sans-serif`;
    const padding = CRITICALITY_PILL_PADDING * unit;
    const dot = CRITICALITY_DOT_RADIUS * 2 * unit;
    const gap = 4 * unit;
    const glyph = LIFT_GLYPH_SIZE * unit;
    const labelWidth = ctx.measureText(label).width;
    const width = padding * 2 + dot + gap + labelWidth + (lifted ? gap + glyph : 0);
    const pillHeight = CRITICALITY_PILL_HEIGHT * unit;
    const left = x - width / 2;
    const middle = top + pillHeight / 2;
    const opacity = ctx.globalAlpha;
    ctx.beginPath();
    ctx.roundRect(left, top, width, pillHeight, pillHeight / 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.globalAlpha = opacity * CRITICALITY_WASH_ALPHA;
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(left + padding + dot / 2, middle, dot / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textLeft = left + padding + dot + gap;
    ctx.fillText(label, textLeft, middle);
    if (lifted) {
      paintGlyph(ctx, LIFT_GLYPH, textLeft + labelWidth + gap + glyph / 2, middle, glyph, ink, LIFT_GLYPH_STROKE);
    }
  };

  const paintPins = (node: DependencyGraphNode, ctx: CanvasRenderingContext2D, x: number, y: number, globalScale: number): void => {
    const pins = node.asset === null ? [] : nodePins(node.asset, node.impact);
    if (pins.length === 0) {
      return;
    }
    const screenPx = 1 / globalScale;
    const pinSize = PIN_SIZE_PX * screenPx;
    const gap = PIN_GAP_PX * screenPx;
    const rowWidth = pins.length * pinSize + (pins.length - 1) * gap;
    const centreY = y - nodeReach(node, markedNodeId) - PIN_OFFSET_PX * screenPx - pinSize / 2;
    pins.forEach((pin, index) => {
      const centreX = x - rowWidth / 2 + index * (pinSize + gap) + pinSize / 2;
      if (pin.kind === 'crown') {
        paintGlyph(ctx, CROWN_GLYPH, centreX, centreY, pinSize, palette.severity[pin.band], PIN_STROKE);
      } else if (pin.kind === 'shield') {
        paintGlyph(ctx, SHIELD_GLYPH, centreX, centreY, pinSize, palette.severity[postureSeverityBand(pin.band)], PIN_STROKE);
      } else {
        paintGlyph(ctx, ANTENNA_GLYPH, centreX, centreY, pinSize, palette.icon, PIN_STROKE);
      }
    });
  };

  const paintFindingPills = (node: DependencyGraphNode, ctx: CanvasRenderingContext2D, x: number, y: number, globalScale: number): void => {
    const pills = node.asset === null ? [] : findingPills(node.asset);
    if (pills.length === 0) {
      return;
    }
    const screenPx = 1 / globalScale;
    const pillHeight = FINDING_PILL_HEIGHT_PX * screenPx;
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `700 ${FINDING_PILL_TEXT_PX * screenPx}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let top = y - FINDING_PILL_TOP;
    for (const pill of pills) {
      const label = String(pill.count);
      const width = Math.max(FINDING_PILL_MIN_WIDTH_PX * screenPx, ctx.measureText(label).width + FINDING_PILL_PADDING_PX * 2 * screenPx);
      const left = x - FINDING_PILL_INSET_X - width;
      ctx.beginPath();
      ctx.roundRect(left, top, width, pillHeight, pillHeight / 2);
      ctx.fillStyle = palette.severity[pill.band];
      ctx.fill();
      ctx.fillStyle = palette.pillInk;
      ctx.fillText(label, left + width / 2, top + pillHeight / 2);
      top += pillHeight + FINDING_PILL_GAP_PX * screenPx;
    }
  };

  /** Top right, mirroring the finding pills, in the accent a fold is drawn in. */
  const paintHiddenBubble = (node: DependencyGraphNode, ctx: CanvasRenderingContext2D, x: number, y: number, globalScale: number): void => {
    const count = hiddenCounts?.get(node.id) ?? 0;
    if (count === 0) {
      return;
    }
    const screenPx = 1 / globalScale;
    const pillHeight = FINDING_PILL_HEIGHT_PX * screenPx;
    const label = hiddenCountLabel(count);
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `700 ${FINDING_PILL_TEXT_PX * screenPx}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = Math.max(FINDING_PILL_MIN_WIDTH_PX * screenPx, ctx.measureText(label).width + FINDING_PILL_PADDING_PX * 2 * screenPx);
    const left = x + FINDING_PILL_INSET_X;
    const top = y - FINDING_PILL_TOP;
    ctx.beginPath();
    ctx.roundRect(left, top, width, pillHeight, pillHeight / 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.lineWidth = 1.5 * screenPx;
    ctx.strokeStyle = palette.accent;
    ctx.stroke();
    ctx.fillStyle = palette.accent;
    ctx.fillText(label, left + width / 2, top + pillHeight / 2);
  };

  const paintNode = (
    node: PlacedNode<DependencyGraphNode>,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
  ): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const selected = selectedId === node.id;
    ctx.save();
    ctx.globalAlpha *= inkAlpha(node, hoveredNodeId);

    if (node.kind === 'primary') {
      if (selected) {
        paintSelectionHalo(ctx, x, y, PRIMARY_HALF_SIZE, true);
      } else if (node.id === markedNodeId) {
        paintHalo(ctx, x, y, PRIMARY_HALF_SIZE, PRIMARY_CORNER, { color: palette.label, alpha: MARKED_HALO_ALPHA });
      }
      ctx.beginPath();
      ctx.roundRect(x - PRIMARY_HALF_SIZE, y - PRIMARY_HALF_SIZE, PRIMARY_HALF_SIZE * 2, PRIMARY_HALF_SIZE * 2, PRIMARY_CORNER);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.accent;
      ctx.stroke();
      paintGlyph(ctx, PRIMARY_ASSET_GLYPH, x, y, GLYPH_SIZE + 2, palette.accent);
    } else if (node.kind === 'internet') {
      if (selected) {
        paintSelectionHalo(ctx, x, y, INTERNET_RADIUS, false);
      }
      ctx.beginPath();
      ctx.arc(x, y, INTERNET_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.glyph;
      ctx.stroke();
      ctx.setLineDash([]);
      paintGlyph(ctx, INTERNET_GLYPH, x, y, GLYPH_SIZE + 14, palette.glyph);
    } else if (node.kind === 'scenario') {
      if (selected) {
        paintSelectionHalo(ctx, x, y, SCENARIO_REACH, false);
      }
      paintScenarioNode(ctx, x, y, { ink: palette.scenario, surface: palette.surface, tint: TINT_ALPHA[effectiveTheme] });
    } else if (node.kind === 'requirement') {
      if (selected) {
        paintSelectionHalo(ctx, x, y, PRIMARY_HALF_SIZE, true);
      }
      const opacity = ctx.globalAlpha;
      ctx.beginPath();
      ctx.roundRect(x - PRIMARY_HALF_SIZE, y - PRIMARY_HALF_SIZE, PRIMARY_HALF_SIZE * 2, PRIMARY_HALF_SIZE * 2, PRIMARY_CORNER);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.fillStyle = palette.requirement;
      ctx.globalAlpha = opacity * TINT_ALPHA[effectiveTheme];
      ctx.fill();
      ctx.globalAlpha = opacity;
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.requirement;
      ctx.stroke();
      paintGlyph(ctx, REQUIREMENT_GLYPH, x, y, GLYPH_SIZE, palette.requirement);
    } else if (node.kind === 'group') {
      const color = node.group?.by === 'type' ? assetDomainColor(assetDomain(node.group.categoryId)) : palette.accent;
      const more = isMoreNode(node);
      const halfWidth = more ? MORE_HALF_WIDTH : GROUP_HALF_SIZE;
      const halfHeight = more ? MORE_HALF_HEIGHT : GROUP_HALF_SIZE;
      if (selected) {
        paintSelectionHalo(ctx, x, y, halfWidth, true);
      }
      ctx.beginPath();
      ctx.roundRect(x - halfWidth, y - halfHeight, halfWidth * 2, halfHeight * 2, GROUP_CORNER);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      const opacity = ctx.globalAlpha;
      ctx.fillStyle = color;
      ctx.globalAlpha = opacity * TINT_ALPHA[effectiveTheme];
      ctx.fill();
      ctx.globalAlpha = opacity;
      if (more) {
        ctx.setLineDash([4, 3]);
      }
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.setLineDash([]);
      if (more) {
        // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
        ctx.font = `700 ${MORE_TEXT}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        ctx.fillText(nodeName(node), x, y);
      } else {
        paintGlyph(ctx, node.group?.by === 'type' ? categoryGlyph(node.group.categoryId) : PRIMARY_ASSET_GLYPH, x, y, GLYPH_SIZE, color);
      }
    } else if (node.kind === 'aggregate') {
      ctx.beginPath();
      ctx.arc(x, y, NODE_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.link;
      ctx.stroke();
      ctx.setLineDash([]);
      paintGlyph(ctx, AGGREGATE_GLYPH, x, y, GLYPH_SIZE, palette.glyph);
    } else {
      if (selected) {
        paintSelectionHalo(ctx, x, y, NODE_RADIUS, false);
      } else if (node.id === markedNodeId) {
        paintHalo(ctx, x, y, NODE_RADIUS, null, { color: palette.label, alpha: MARKED_HALO_ALPHA });
      }
      const color = assetDomainColor(node.asset === null ? 'to_classify' : assetDomain(node.asset.categoryId));
      paintTintedDisc(ctx, x, y, NODE_RADIUS, color, palette.surface, TINT_ALPHA[effectiveTheme]);
      const glyph: CategoryGlyph = node.asset === null ? 'shapes' : categoryGlyph(node.asset.categoryId);
      paintGlyph(ctx, glyph, x, y, GLYPH_SIZE, color);
      paintPins(node, ctx, x, y, globalScale);
      paintFindingPills(node, ctx, x, y, globalScale);
    }

    paintHiddenBubble(node, ctx, x, y, globalScale);
    ctx.restore();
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
    const undeclared = edge.kind === 'internet_exposure';
    const betweenPrimaryAssets = edge.kind === 'primary_dependency';
    const toScenario = isScenarioLinkKind(edge.kind);
    const unknownStrength = betweenPrimaryAssets && isUnknownStrengthEdge(edge);

    const selectedLink = selectedEdge?.id === edge.id;
    let baseWidth = SELECTED_LINK_WIDTH;
    if (!selectedLink) {
      baseWidth = (ring === undefined ? (toScenario ? SCENARIO_LINK_WIDTH : LINK_WIDTH) : FOCUSED_LINK_WIDTH) * (betweenPrimaryAssets ? PRIMARY_LINK_WIDTH_FACTOR : 1);
    }
    const ink = linkInk(
      { width: baseWidth, alpha: (focus === null && !hovering ? 1 : ringAlpha(ring)) * (betweenPrimaryAssets ? primaryEdgeAlpha(edge) : LINK_INK_ALPHA) },
      globalScale,
      { emphasised: selectedLink || ring !== undefined, pointed },
    );
    const headLength = ink.arrow?.length ?? 0;
    const line = headed ? trimCurve(curve, headLength, mutual ? headLength : 0) : curve;

    ctx.save();
    ctx.globalAlpha *= ink.alpha;
    if (toScenario) {
      ctx.strokeStyle = palette.scenario;
    } else {
      ctx.strokeStyle = undeclared ? palette.glyph : unknownStrength ? palette.unknownStrength : betweenPrimaryAssets ? palette.primaryEdge : palette.edge;
    }
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = ink.width;
    if (undeclared || unknownStrength || route?.closesLoop === true) {
      ctx.setLineDash([5, 4]);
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
    if (ink.arrow !== null && headed) {
      paintArrowHead(ctx, first.start, startTangent(first), ink.arrow);
    }
    if (ink.arrow !== null && mutual) {
      paintArrowHead(ctx, last.end, endTangent(last), ink.arrow);
    }
    ctx.restore();
  };

  /**
   * The selected, marked and hovered nodes' names are always kept; the others, in order of importance, are
   * left out where they would touch a name already placed or another node.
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
      return node.kind === 'primary' ? 1 : 2;
    };
    const squares = view.nodes.map((node): Box => ({ x: node.x ?? 0, y: node.y ?? 0, halfWidth: nodeReach(node, markedNodeId), halfHeight: nodeReach(node, markedNodeId) }));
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
    const text = linkText(direction === 'backward' ? edge.links[1] : edge.links[0], nodesById);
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
    if (node.kind === 'aggregate') {
      return;
    }
    onSelect(selectedId === node.id ? null : { kind: 'node', id: node.id });
  };

  const activateEdge = (edge: DrawnEdge): void => {
    onSelect(selectedEdge?.id === edge.id ? null : { kind: 'edge', id: edge.id });
  };

  /** The node's own glyph and colour, as its canvas drawing wears them. */
  const lookOf = (node: DependencyGraphNode): GraphNodeLook & { corner: number | null } => {
    if (node.kind === 'primary') {
      return { icon: Building2, color: palette.accent, corner: PRIMARY_CORNER };
    }
    if (node.kind === 'internet') {
      return { icon: Earth, color: palette.glyph, corner: null };
    }
    if (node.kind === 'scenario') {
      return { icon: TriangleAlert, color: palette.scenario, corner: null };
    }
    if (node.kind === 'requirement') {
      return { icon: ScrollText, color: palette.requirement, corner: PRIMARY_CORNER };
    }
    if (node.kind === 'group') {
      if (node.group?.by === 'type') {
        return { icon: GLYPH_ICON[categoryGlyph(node.group.categoryId)], color: assetDomainColor(assetDomain(node.group.categoryId)), corner: GROUP_CORNER };
      }
      return { icon: Building2, color: palette.accent, corner: GROUP_CORNER };
    }
    if (node.kind === 'aggregate') {
      return { icon: Layers, color: palette.glyph, corner: null };
    }
    return {
      icon: node.asset === null ? Shapes : GLYPH_ICON[categoryGlyph(node.asset.categoryId)],
      color: assetDomainColor(node.asset === null ? 'to_classify' : assetDomain(node.asset.categoryId)),
      corner: null,
    };
  };

  const nodeCard = (node: DependencyGraphNode): ReactNode => {
    const hint = nodeHint?.(node);
    const folded = hint === undefined || hint === null ? null : <div className="text-default-secondary">{hint}</div>;
    if (node.kind === 'group') {
      return (
        <div className="flex flex-col gap-2">
          {groupCard(node, groupedNodes ?? model.nodes, lookOf(node), fallenIds)}
          {folded}
        </div>
      );
    }
    const subtitle = node.kind === 'asset' ? t`Supporting asset` : nodeTypeLabel(node);
    return <GraphNodeCard title={nodeName(node)} subtitle={subtitle} look={lookOf(node)} facts={nodeCardFacts(node, model)}>{folded}</GraphNodeCard>;
  };
  const linkDrawing: ColumnGraphLinkDrawing<DependencyGraphNode> | undefined = onDrawDependency === undefined || drawsCriticality
    ? undefined
    : {
      canStartAt: canDrawDependencyAt,
      canEndAt: (_from, to) => canDrawDependencyAt(to),
      onDraw: onDrawDependency,
      editLabel: t`Draw dependencies`,
      editHint: t`Drag from an asset to what it depends on`,
    };

  /** The two assets picked, the first depending on the second, which the form can swap. */
  const declareActions = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    if (linkDrawing === undefined) {
      return [];
    }
    const ends = nodeIds.map((id) => nodesById.get(id));
    const [from, to] = ends;
    const declares = ends.length === 2 && from !== undefined && to !== undefined && canDrawDependencyAt(from) && canDrawDependencyAt(to);
    return [{
      id: 'declare-dependency',
      label: t`Declare a dependency`,
      icon: <PencilLine className="size-4" />,
      onSelect: () => {
        if (declares) {
          linkDrawing.onDraw(from.id, to.id);
        }
      },
      ...(declares ? {} : { disabledReason: t`Select exactly two assets` }),
    }];
  };
  const selectionActions = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => [
    ...declareActions(nodeIds),
    ...(extraSelectionActions?.(nodeIds) ?? []),
  ];

  return (
    <ColumnGraph
      nodes={model.nodes}
      links={edges}
      signature={graphSignature(model)}
      shapeSignature={shapeSignature(model)}
      columnGap={columnGap}
      layout={layout ?? 'free'}
      nodeReach={(node) => nodeReach(node, markedNodeId)}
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
        if (node.kind === 'group') {
          onExpandGroup?.(node.id);
        } else if (node.kind === 'aggregate') {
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
      nodeMenu={nodeActions === undefined ? undefined : (node) => ({ name: nodeName(node), actions: nodeActions(node) })}
      linkMenu={linkActions}
      followedNodeId={selectedId}
      selection={{
        current: selectedEdge === undefined ? (selectedId === null ? null : { kind: 'node', id: selectedId }) : { kind: 'link', id: selectedEdge.id },
        labels: assetGraphSelectionLabels(),
        isSelectable: (node) => node.kind !== 'aggregate',
        actions: selectionActions,
        onPick,
        readings,
        nodeType: (node) => {
          const label = nodeTypeLabel(node);
          return label === '' ? null : { id: node.kind === 'asset' && node.asset !== null ? node.asset.categoryId : node.kind, label };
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
                {(node.kind === 'group' || (node.kind === 'aggregate' && expandsOnDoubleClick(node))) && (
                  <button type="button" onClick={() => (node.kind === 'group' ? onExpandGroup?.(node.id) : onExpand())}>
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
