import type { ColumnGraphStatus } from '../../../components/shared/column-graph-notice';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Building2, ScrollText, TriangleAlert } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { GraphNodeLook } from '../../../components/shared/graph-node-card';
import type { Box, Curve } from '../../../components/shared/column-graph-geometry';
import type { ColumnGraphArrangement, ColumnGraphFocusHopsProps, ColumnGraphLinkLabel, ColumnGraphNodeAction, ColumnGraphView, LinkDirection, PlacedNode } from '../../../components/shared/column-graph';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { LinkRoute } from '../../../components/shared/graph-layered-layout';
import type { GraphImageCaption } from '../../../components/shared/graph-image-export';
import type {
  PrimaryGraphEdge,
  PrimaryGraphLink,
  PrimaryGraphModel,
  PrimaryGraphNode,
  RequirementGraphLink,
  RequirementGraphNode,
  ScenarioGraphLink,
  ScenarioGraphNode,
} from '../primary-asset-graph-utils';
import type { DependencyGraphSelection } from '../dependency-graph-utils';
import { traceRoute } from '../../../components/shared/graph-layered-layout';
import { paintScenarioNode, SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH, SCENARIO_REACH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { scenarioCardFacts } from '../../risk-scenarios/graph/scenario-graph-labels';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { ColumnGraph, columnGraphLinkItem, columnGraphNodeItem, LEVEL_DISTANCE } from '../../../components/shared/column-graph';
import { isLitBeside, neighbourIndex } from '../../../components/shared/column-graph-utils';
import { GraphNodeCard } from '../../../components/shared/graph-node-card';
import { boxesOverlap, endTangent, startTangent, trimCurve } from '../../../components/shared/column-graph-geometry';
import { detailsPanelInset } from '../../../components/shared/column-graph-framing';
import {
  CAPTION_HEIGHT,
  captionUnit,
  fadedAlpha,
  GLYPH_SIZE,
  HALO_ALPHA,
  LABEL_OFFSET,
  LINK_COLOR_PROPERTY,
  LINK_WIDTH,
  linkInk,
  nodeCaptionBox,
  paintArrowHead,
  paintHalo,
  paintNodeCaption,
  readCanvasColor,
  SUBLABEL_TEXT,
  TINT_ALPHA,
} from '../../../components/shared/column-graph-paint';
import { useTheme } from '../../../providers/theme-provider';
import { resolveEntity } from '../../../components/shared/graph-entity-types';
import { entityReach, paintEntityNode, resolveGraphColor } from '../../../components/shared/graph-entity-paint';
import { PRIMARY_ASSET_TYPE } from '../asset-entity-types';
import { securityNeedLabel } from '../../primary-assets/primary-asset-fields-labels';
import { criticalityRingProperty, focusOnNode, ringAlpha, strengthCountsOf } from '../dependency-graph-utils';
import { paintGlyph, PRIMARY_ASSET_GLYPH, REQUIREMENT_GLYPH } from '../dependency-graph-painter';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { criticalImportantLabel, getLinkStrengthLabel, takesDownLabel } from '../link-strength-labels';
import { assetGraphSelectionLabels, elementGraphSelectionLabels } from '../graph-selection-labels';
import { captionRank as rankCaption, concentrationStep, COUNTED_STEP, coveringRequirements, edgeStrength, graphFocusLinks, isPinnedCaption, packColumns, withoutFaded } from '../primary-asset-graph-utils';
import { coveringRequirementsText, criteriaText, criterionInitial, requirementCardFacts, targetingText } from '../requirement-layer-labels';

/** Graph units, the same square the dependency graph draws a primary asset as. */
const HALF_SIZE = 23;
const STEP_HALF_SIZES = [HALF_SIZE, 29, 35, 41];
const CORNER = 9;
/** Sized for a node and its two caption lines. */
const COLUMN_GAP = 110;
/** A requirement adds a line of criteria under its two caption lines. */
const LAYER_COLUMN_GAP = 140;
/** Past the column gap, so a name clears the node under it at the zoom a packed drawing fits at. */
const ROW_GAP_MARGIN = 20;
const BROKEN_RING_GAP = 3;
const BROKEN_RING_WIDTH = 2;
const CRITERION_BOX = 14;
const CRITERION_GAP = 3;
/** A name is painted only where it overlaps nothing, so the fit may go under the shared `MIN_ZOOM` to show a large estate whole. */
const LOWEST_ZOOM = 0.1;
/** What the zoom controls cover on the left of the canvas, which the first column's names would run under. */
/** The order names claim their room in, after the selection, the hovered node and the selected chain. */
const LEVEL_RANK: Record<SecurityNeedLevel | 'none', number> = {
  very_high: 0, high: 1, medium: 2, low: 3, not_applicable: 4, none: 4,
};
/** A neighbour outside the list's filters stays legible as context. */
const OUTSIDE_FILTERS_ALPHA = 0.4;
/** Past this many, a search or a filter keeps too much of the graph for each match to be pointed out. */
const MAX_POINTED_MATCHES = 12;
/** Strength is told by ink alone, every line having the same width. */
export const STRENGTH_INK_ALPHA: Record<PrimaryToPrimaryLinkStrength, number> = {
  critical: 1,
  important: 0.55,
  minor: 0.22,
  unknown: 0.7,
};
const SELECTED_LINK_WIDTH = 2.8;

/**
 * The palette step of a requirement's ink, by theme: no semantic token names a hue apart from the
 * dependency links and the levels, and this one reads on both surfaces.
 */
export const REQUIREMENT_INK_PROPERTY = { light: '--fds-purple-500', dark: '--fds-purple-300' } as const;
const REQUIREMENT_INK_FALLBACK = { light: '#651fe5', dark: '#a47af0' } as const;

type GraphNode = PrimaryGraphNode | RequirementGraphNode | ScenarioGraphNode;
type GraphLink = PrimaryGraphEdge | RequirementGraphLink | ScenarioGraphLink;

const isRequirementNode = (node: GraphNode): node is RequirementGraphNode => 'requirement' in node;
const isScenarioNode = (node: GraphNode): node is ScenarioGraphNode => 'scenario' in node;
const isAssetNode = (node: GraphNode): node is PrimaryGraphNode => 'asset' in node;
const isRequirementLink = (link: GraphLink): link is RequirementGraphLink => 'requirementId' in link;
const isScenarioLink = (link: GraphLink): link is ScenarioGraphLink => 'scenarioId' in link;
const isAssetEdge = (link: GraphLink): link is PrimaryGraphEdge => 'links' in link;

interface PrimaryAssetGraphProps {
  /** Everything drawn, the part `fadedIds` holds included: what a filter leaves out stays in place. */
  model: PrimaryGraphModel,
  /** The nodes and links of `model` a filter leaves out, painted faded, without a caption and out of reach of the pointer. */
  fadedIds?: ReadonlySet<string>,
  selection: DependencyGraphSelection | null,
  onSelect: (selection: DependencyGraphSelection | null) => void,
  /** Called with the nodes picked, in the order picked, whenever they change. */
  onPick?: (nodeIds: ReadonlyArray<string>) => void,
  fitSignal: number,
  /** Where the reader's team pinned the nodes, kept between visits. */
  arrangement?: ColumnGraphArrangement,
  /** Names this graph among the others of its page, see `ColumnGraph`. */
  instanceKey?: string,
  isFullScreen: boolean,
  onToggleFullScreen: () => void,
  height?: number,
  /** Keeps the reader's zoom and pan across filters and a visit to another page. */
  viewKey: string,
  /** The canvas's width over its height, which the grid takes the shape of. */
  aspect: number,
  /** What a node's context menu offers past copying its name and pinning it. */
  nodeActions?: (node: PrimaryGraphNode | RequirementGraphNode | ScenarioGraphNode) => Array<ColumnGraphNodeAction>,
  /** What the selected nodes, in the order they were picked, can be given to: offered in the selection bar and the menus. */
  selectionActions?: (nodeIds: ReadonlyArray<string>) => ReadonlyArray<ColumnGraphNodeAction>,
  /** Every link between the primary assets of the scope, whatever the filters keep, which a hover card counts on. */
  allLinks: ReadonlyArray<PrimaryGraphLink>,
  /** How many primary assets fall if each drawn one fails, following the links of `threshold`. */
  fallCounts: ReadonlyMap<string, number>,
  threshold: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  /** Free by default; layered draws the same picture for the same graph. */
  layout?: 'free' | 'layered',
  imageCaption?: () => GraphImageCaption,
  toolbar?: ColumnGraphToolbarSlots,
  onFocusBlastRadius?: (nodeIds: ReadonlyArray<string>, hops: FocusHops) => void,
  focusHops?: ColumnGraphFocusHopsProps,
  focusOn?: ReadonlyArray<string>,
  keepsStateAs?: string,
  status?: ColumnGraphStatus,
}

export const overallLevelLabel = (level: SecurityNeedLevel | null): string => (level === null ? t`Not set` : securityNeedLabel(level));

/** The canvas property of a level's ink: the tones of the level chip of the list. */
/** A need that does not apply is drawn in the neutral tone of an unset one. */
export const overallLevelColorProperty = (level: SecurityNeedLevel | null): string =>
  criticalityRingProperty(level === null || level === 'not_applicable' ? 'unknown' : level);

export const resourceTypeLabel = (link: Pick<PrimaryGraphLink, 'dependencyResourceTypeName'>): string =>
  link.dependencyResourceTypeName ?? t`No type`;

const graphSignature = (model: PrimaryGraphModel, fallCounts: ReadonlyMap<string, number>): string => [
  ...model.nodes.map((node) => [
    node.id, node.level, node.pinnedY ?? '', node.asset.name, node.overallLevel ?? '', node.outsideFilters, fallCounts.get(node.id) ?? 0,
  ].join(':')),
  ...model.edges.map((edge) => [edge.id, ...edge.links.map((link) => `${link.id}:${link.strength}:${link.dependencyResourceTypeName ?? ''}`)].join(':')),
  ...model.requirements.map((node) => [node.id, node.level, node.pinnedY ?? '', node.requirement.name, interestedPartiesText(node.requirement.interestedParties), ...node.criteria, node.broken].join(':')),
  ...model.requirementLinks.map((link) => [link.id, link.direct, ...link.resources.map((resource) => resource.id)].join(':')),
  ...model.scenarios.map((node) => [node.id, node.level, node.pinnedY ?? '', node.scenario.name].join(':')),
  ...model.scenarioLinks.map((link) => link.id),
].sort().join('|');

const shapeSignature = (model: PrimaryGraphModel): string => [
  [...model.nodes, ...model.requirements, ...model.scenarios].map((node) => node.id).sort().join(),
  [...model.edges, ...model.requirementLinks, ...model.scenarioLinks].map((edge) => edge.id).sort().join(),
].join('|');

const isMutual = (edge: GraphLink): boolean => isAssetEdge(edge) && edge.links.length > 1;

const nameIn = (model: PrimaryGraphModel, id: string): string =>
  model.nodes.find((node) => node.id === id)?.asset.name
  ?? model.requirements.find((node) => node.id === id)?.requirement.name
  ?? model.scenarios.find((node) => node.id === id)?.scenario.name
  ?? '';

/** A canvas has no nodes to focus, so the same selection is offered from a list only a keyboard or a reader reaches. */
const nodeSentence = (model: PrimaryGraphModel, node: PrimaryGraphNode, takesDown: string): string => {
  const links = model.edges.flatMap((edge) => edge.links);
  const level = overallLevelLabel(node.overallLevel);
  const dependsOn = links.filter((link) => link.dependentAssetId === node.id).map((link) => nameIn(model, link.providerAssetId)).join(', ');
  const supports = links.filter((link) => link.providerAssetId === node.id).map((link) => nameIn(model, link.dependentAssetId)).join(', ');
  const { name } = node.asset;
  const said = [t`${name}, overall level ${level}`];
  if (node.outsideFilters) {
    said.push(t`Outside the filters`);
  }
  if (dependsOn !== '') {
    said.push(t`Depends on ${dependsOn}`);
  }
  if (supports !== '') {
    said.push(t`Supports ${supports}`);
  }
  said.push(takesDown);
  return `${said.join('. ')}.`;
};

const requirementSentence = (model: PrimaryGraphModel, node: RequirementGraphNode): string => {
  const { name } = node.requirement;
  const interestedParty = interestedPartiesText(node.requirement.interestedParties);
  const criteria = criteriaText(node.criteria);
  const covers = model.requirementLinks.filter((link) => link.requirementId === node.id).map((link) => nameIn(model, link.target)).join(', ');
  const said = [t`Requirement ${name}, owed to ${interestedParty}`, t`Protects ${criteria}`, t`Covers ${covers}`];
  if (node.broken) {
    said.push(t`Broken by at least one scenario`);
  }
  return `${said.join('. ')}.`;
};

const edgeSentence = (model: PrimaryGraphModel, edge: PrimaryGraphEdge): string => edge.links.map((link) => {
  const dependent = nameIn(model, link.dependentAssetId);
  const provider = nameIn(model, link.providerAssetId);
  const strength = getLinkStrengthLabel(link.strength);
  const resource = resourceTypeLabel(link);
  return t`${dependent} depends on ${provider}: ${strength}, runs through ${resource}.`;
}).join(' ');

const scenarioSentence = (model: PrimaryGraphModel, node: ScenarioGraphNode): string => {
  const { name } = node.scenario;
  const targets = model.scenarioLinks.filter((link) => link.scenarioId === node.id && link.kind === 'hits').map((link) => nameIn(model, link.source)).join(', ');
  const breaks = model.scenarioLinks.filter((link) => link.scenarioId === node.id && link.kind === 'breaks').map((link) => nameIn(model, link.source)).join(', ');
  const said = [t`Risk scenario ${name}`, t`Targets ${targets}`];
  if (breaks !== '') {
    said.push(t`Breaks ${breaks}`);
  }
  return `${said.join('. ')}.`;
};

const requirementLinkSentence = (model: PrimaryGraphModel, link: RequirementGraphLink): string => {
  const requirement = nameIn(model, link.source);
  const asset = nameIn(model, link.target);
  const targeting = targetingText(link);
  return t`${requirement} covers ${asset}: ${targeting}.`;
};

/** Counted on `allLinks`, so a link the filters fade still counts. */
const nodeCard = (model: PrimaryGraphModel, node: GraphNode, allLinks: ReadonlyArray<PrimaryGraphLink>, takesDown: string, look: GraphNodeLook): ReactNode => {
  if (isScenarioNode(node)) {
    return <GraphNodeCard title={node.scenario.name} subtitle={t`Risk scenario`} look={look} facts={scenarioCardFacts(node.scenario)} />;
  }
  if (isRequirementNode(node)) {
    const targetCount = model.requirementLinks.filter((link) => link.source === node.id).length;
    const facts = requirementCardFacts(interestedPartiesText(node.requirement.interestedParties), node.criteria, node.broken, targetCount);
    return <GraphNodeCard title={node.requirement.name} subtitle={t`Requirement`} look={look} facts={facts} />;
  }
  const links = allLinks.map((link) => ({ source: link.dependentAssetId, target: link.providerAssetId, strength: link.strength }));
  const { upstream, downstream } = strengthCountsOf(links, node.id);
  const facts = [
    { label: t`Overall level`, value: overallLevelLabel(node.overallLevel) },
    { label: t`Depends on`, value: criticalImportantLabel(upstream) },
    { label: t`Depend on it`, value: criticalImportantLabel(downstream) },
  ];
  if (model.requirements.length > 0) {
    const { count, broken } = coveringRequirements(model, node.id);
    facts.push({ label: t`Requirements`, value: coveringRequirementsText(count, broken) });
  }
  return (
    <GraphNodeCard title={node.asset.name} subtitle={t`Primary asset`} look={look} facts={facts}>
      <div>{takesDown}</div>
    </GraphNodeCard>
  );
};

const assetCaptionType = (node: PrimaryGraphNode, step: number, count: number): string => {
  const level = overallLevelLabel(node.overallLevel);
  return step < COUNTED_STEP ? level : t`${level} · takes down ${count}`;
};

export const PrimaryAssetGraph: FunctionComponent<PrimaryAssetGraphProps> = ({
  model,
  fadedIds,
  selection,
  onSelect,
  onPick,
  fitSignal,
  arrangement,
  instanceKey,
  isFullScreen,
  onToggleFullScreen,
  height,
  viewKey,
  aspect,
  nodeActions,
  selectionActions,
  onFocusBlastRadius,
  focusHops,
  focusOn,
  keepsStateAs,
  status,
  allLinks,
  fallCounts,
  threshold,
  layout,
  imageCaption,
  toolbar,
}) => {
  const { effectiveTheme } = useTheme();
  const largestCount = Math.max(0, ...model.nodes.map((node) => fallCounts.get(node.id) ?? 0));
  const countOf = (node: PrimaryGraphNode): number => fallCounts.get(node.id) ?? 0;
  const stepOf = (node: PrimaryGraphNode): number => concentrationStep(countOf(node), largestCount);
  const halfSizeOf = (node: GraphNode): number => {
    if (isScenarioNode(node)) {
      return SCENARIO_REACH;
    }
    return isRequirementNode(node) ? HALF_SIZE : STEP_HALF_SIZES[stepOf(node)] ?? HALF_SIZE;
  };
  const takesDownOf = (node: PrimaryGraphNode): string => takesDownLabel(countOf(node), threshold);
  const columnGap = model.requirements.length > 0 ? LAYER_COLUMN_GAP : COLUMN_GAP;
  const hasLayers = model.requirements.length + model.scenarios.length > 0;
  const packed = packColumns(model, columnGap + ROW_GAP_MARGIN, LEVEL_DISTANCE, aspect);
  const nodes: Array<GraphNode> = [...packed.requirements, ...packed.nodes, ...packed.scenarios];
  const links: Array<GraphLink> = [...model.edges, ...model.requirementLinks, ...model.scenarioLinks];
  const nodeIds = new Set(nodes.map((node) => node.id));
  /** What the filters keep, which the focus, the hover cards and the accessible list read. */
  const live = fadedIds === undefined ? model : withoutFaded(model, fadedIds);

  const palette = {
    surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
    label: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
    secondary: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    accent: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8'),
    edge: readCanvasColor(LINK_COLOR_PROPERTY, '#0079a8'),
    unknown: readCanvasColor('--fds-color-feedback-neutral-primary', '#7a7c85'),
    border: readCanvasColor('--fds-border-elevation-subtle-soft', '#cfcdc5'),
    requirement: readCanvasColor(REQUIREMENT_INK_PROPERTY[effectiveTheme], REQUIREMENT_INK_FALLBACK[effectiveTheme]),
    broken: readCanvasColor('--fds-color-feedback-error-primary', '#e51e10'),
    scenario: readCanvasColor(SCENARIO_INK_PROPERTY, '#e51e10'),
    level: {
      very_high: readCanvasColor(overallLevelColorProperty('very_high'), '#e51e10'),
      high: readCanvasColor(overallLevelColorProperty('high'), '#e6700f'),
      medium: readCanvasColor(overallLevelColorProperty('medium'), '#b8870a'),
      low: readCanvasColor(overallLevelColorProperty('low'), '#17ab1f'),
      none: readCanvasColor(overallLevelColorProperty(null), '#7a7c85'),
    },
  };
  const levelInk = (level: SecurityNeedLevel | null): string => (level === null || level === 'not_applicable' ? palette.level.none : palette.level[level]);

  /** A primary asset is drawn from its registered type, as on every graph: its type's look, its level as a ring. */
  const assetEntity = (node: PrimaryGraphNode) => resolveEntity({ type: PRIMARY_ASSET_TYPE, data: { id: node.id, name: node.asset.name, overallLevel: node.overallLevel } });
  const lookOf = (node: GraphNode): GraphNodeLook => {
    if (isScenarioNode(node)) {
      return { icon: TriangleAlert, color: palette.scenario };
    }
    if (isRequirementNode(node)) {
      return { icon: ScrollText, color: palette.requirement };
    }
    const look = assetEntity(node)?.look;
    return look === undefined ? { icon: Building2, color: levelInk(node.overallLevel) } : { icon: look.icon, color: resolveGraphColor(look.color, effectiveTheme) };
  };

  const selectedNodeId = selection?.kind === 'node' ? selection.id : null;
  const selectedEdge = selection?.kind === 'edge' ? [...live.edges, ...live.requirementLinks, ...live.scenarioLinks].find((edge) => edge.id === selection.id) : undefined;
  const focus = selectedNodeId !== null && nodeIds.has(selectedNodeId) ? focusOnNode({ links: graphFocusLinks(live) }, selectedNodeId) : null;
  /** The assets a search or a filter kept, when it kept few enough of them for each to be pointed out. */
  const keptAssetIds = live.nodes.filter((node) => !node.outsideFilters).map((node) => node.id);
  const matchedIds = keptAssetIds.length > 0 && keptAssetIds.length < live.nodes.length && keptAssetIds.length <= MAX_POINTED_MATCHES
    ? new Set(keptAssetIds)
    : null;

  const neighbours = neighbourIndex(links);
  /** With nothing selected, a node whose card is open keeps its neighbours and its own links lit and fades the rest. */
  const nodeAlpha = (node: GraphNode, hoveredNodeId: string | null): number => {
    const base = isAssetNode(node) && node.outsideFilters ? OUTSIDE_FILTERS_ALPHA : 1;
    if (selectedEdge !== undefined) {
      return node.id === selectedEdge.source || node.id === selectedEdge.target ? base : ringAlpha(undefined);
    }
    if (focus === null) {
      return isLitBeside(neighbours, hoveredNodeId, node.id) ? base : ringAlpha(undefined);
    }
    return Math.min(base, ringAlpha(focus.nodeRings.get(node.id)));
  };

  const edgeAlpha = (edge: GraphLink, hoveredNodeId: string | null): number => {
    if (selectedEdge !== undefined) {
      return selectedEdge.id === edge.id ? 1 : ringAlpha(undefined);
    }
    if (focus === null) {
      return hoveredNodeId === null || edge.source === hoveredNodeId || edge.target === hoveredNodeId ? 1 : ringAlpha(undefined);
    }
    const reached = isAssetEdge(edge) ? edge.links.some((link) => focus.linkRings.has(link.id)) : focus.linkRings.has(edge.id);
    return ringAlpha(reached ? 1 : undefined);
  };

  const paintSquare = (ctx: CanvasRenderingContext2D, x: number, y: number, half: number, ink: string, outline = ink): void => {
    const opacity = ctx.globalAlpha;
    ctx.beginPath();
    ctx.roundRect(x - half, y - half, half * 2, half * 2, CORNER);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.globalAlpha = opacity * TINT_ALPHA[effectiveTheme];
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.lineWidth = 2;
    ctx.strokeStyle = outline;
    ctx.stroke();
  };

  const paintCriteria = (ctx: CanvasRenderingContext2D, x: number, top: number, unit: number, node: RequirementGraphNode): void => {
    const box = CRITERION_BOX * unit;
    const gap = CRITERION_GAP * unit;
    const left = x - (REQUIREMENT_CRITERIA.length * box + (REQUIREMENT_CRITERIA.length - 1) * gap) / 2;
    const opacity = ctx.globalAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `600 ${SUBLABEL_TEXT * unit}px sans-serif`;
    REQUIREMENT_CRITERIA.forEach((criterion, index) => {
      const boxX = left + index * (box + gap);
      const on = node.criteria.includes(criterion);
      ctx.beginPath();
      ctx.roundRect(boxX, top, box, box, 3 * unit);
      if (on) {
        ctx.fillStyle = palette.requirement;
        ctx.globalAlpha = opacity * 0.3;
        ctx.fill();
        ctx.globalAlpha = opacity;
        ctx.fillStyle = palette.label;
      } else {
        ctx.lineWidth = unit;
        ctx.strokeStyle = palette.border;
        ctx.stroke();
        ctx.fillStyle = palette.secondary;
      }
      ctx.fillText(criterionInitial(criterion), boxX + box / 2, top + box / 2 + unit / 2);
    });
  };

  const paintRequirement = (node: PlacedNode<RequirementGraphNode>, ctx: CanvasRenderingContext2D, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const selected = selectedNodeId === node.id;
    ctx.save();
    ctx.globalAlpha *= nodeAlpha(node, hoveredNodeId);
    if (selected) {
      paintHalo(ctx, x, y, HALF_SIZE + (node.broken ? BROKEN_RING_GAP + BROKEN_RING_WIDTH : 0), CORNER, {
        color: palette.accent,
        alpha: HALO_ALPHA[effectiveTheme],
      });
    }
    paintSquare(ctx, x, y, HALF_SIZE, palette.requirement, node.broken ? palette.broken : palette.requirement);
    if (node.broken) {
      const outer = HALF_SIZE + BROKEN_RING_GAP + BROKEN_RING_WIDTH / 2;
      ctx.beginPath();
      ctx.roundRect(x - outer, y - outer, outer * 2, outer * 2, CORNER + BROKEN_RING_GAP);
      ctx.lineWidth = BROKEN_RING_WIDTH;
      ctx.strokeStyle = palette.broken;
      ctx.stroke();
    }
    paintGlyph(ctx, REQUIREMENT_GLYPH, x, y, GLYPH_SIZE, palette.requirement);
    ctx.restore();
  };

  const paintAsset = (node: PlacedNode<PrimaryGraphNode>, ctx: CanvasRenderingContext2D, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const selected = selectedNodeId === node.id;
    const ink = levelInk(node.overallLevel);
    const half = halfSizeOf(node);
    const entity = assetEntity(node);
    ctx.save();
    ctx.globalAlpha *= nodeAlpha(node, hoveredNodeId);
    if (selected || matchedIds?.has(node.id) === true) {
      paintHalo(ctx, x, y, nodeReach(node), CORNER, { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
    }
    if (entity === null) {
      paintSquare(ctx, x, y, half, ink);
      paintGlyph(ctx, PRIMARY_ASSET_GLYPH, x, y, GLYPH_SIZE + 2 + (half - HALF_SIZE) / 2, ink);
    } else {
      paintEntityNode(ctx, x, y, {
        shape: entity.look.shape,
        glyph: entity.look.glyph,
        color: resolveGraphColor(entity.look.color, effectiveTheme),
        surface: palette.surface,
        tint: TINT_ALPHA[effectiveTheme],
        scale: half / HALF_SIZE,
        ring: entity.ring?.color === undefined ? null : resolveGraphColor(entity.ring.color, effectiveTheme),
      });
    }
    ctx.restore();
  };

  const paintScenario = (node: PlacedNode<ScenarioGraphNode>, ctx: CanvasRenderingContext2D, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    ctx.save();
    ctx.globalAlpha *= nodeAlpha(node, hoveredNodeId);
    if (selectedNodeId === node.id) {
      paintHalo(ctx, x, y, SCENARIO_REACH, null, { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
    }
    paintScenarioNode(ctx, x, y, { ink: palette.scenario, surface: palette.surface, tint: TINT_ALPHA[effectiveTheme] });
    ctx.restore();
  };

  const paintNode = (node: PlacedNode<GraphNode>, ctx: CanvasRenderingContext2D, _globalScale: number, hoveredNodeId: string | null): void => {
    if (isScenarioNode(node)) {
      paintScenario(node, ctx, hoveredNodeId);
    } else if (isRequirementNode(node)) {
      paintRequirement(node, ctx, hoveredNodeId);
    } else {
      paintAsset(node, ctx, hoveredNodeId);
    }
  };

  const nameOf = (node: GraphNode): string => {
    if (isScenarioNode(node)) {
      return node.scenario.name;
    }
    return isRequirementNode(node) ? node.requirement.name : node.asset.name;
  };

  const nodeReach = (node: GraphNode): number => {
    if (isRequirementNode(node)) {
      return node.broken ? HALF_SIZE + BROKEN_RING_GAP + BROKEN_RING_WIDTH : HALF_SIZE;
    }
    const entity = isAssetNode(node) ? assetEntity(node) : null;
    return entity === null ? halfSizeOf(node) : entityReach(entity.look.shape, halfSizeOf(node) / HALF_SIZE, entity.ring !== null);
  };

  /** Under a node's ink: its name and type line, and a requirement's criteria. */
  const captionDepth = (node: GraphNode): number => LABEL_OFFSET + CAPTION_HEIGHT + (isRequirementNode(node) ? 4 + CRITERION_BOX : 0);

  /** The selected chain, or the two ends of the selected link, with how far each sits from the selection. */
  const chainRings = focus?.nodeRings ?? (selectedEdge === undefined ? null : new Map([[selectedEdge.source, 1], [selectedEdge.target, 1]]));

  /** The order names claim their room in; see `captionRank` in the utils. */
  const captionRank = (node: GraphNode, hoveredNodeId: string | null, centreIds: ReadonlySet<string>): number => rankCaption({
    pinned: node.id === selectedNodeId || node.id === hoveredNodeId || centreIds.has(node.id),
    ring: chainRings?.get(node.id),
    matched: matchedIds?.has(node.id) === true,
    step: isAssetNode(node) ? stepOf(node) : null,
    levelRank: isAssetNode(node) ? LEVEL_RANK[node.overallLevel ?? 'none'] : 0,
  }, STEP_HALF_SIZES.length - 1);

  /**
   * Every name that fits, at any zoom: the selection's and the hovered node's always, then the
   * biggest nodes', then the selected chain's, nearest first, then the rest by level, each left out
   * where it would cover a name already painted or, off the chain and the biggest nodes, a node.
   */
  const paintCaptions = (ctx: CanvasRenderingContext2D, globalScale: number, view: ColumnGraphView<GraphNode, GraphLink>): void => {
    const squares = view.nodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0, halfWidth: nodeReach(node), halfHeight: nodeReach(node) }));
    const placed: Array<Box> = [];
    const ordered = [...view.nodes].sort((first, second) => captionRank(first, view.hoveredNodeId, view.centreIds) - captionRank(second, view.hoveredNodeId, view.centreIds));
    for (const node of ordered) {
      const x = node.x ?? 0;
      const top = (node.y ?? 0) + nodeReach(node) + 7;
      const selected = node.id === selectedNodeId;
      const unit = captionUnit(globalScale, selected || node.id === view.hoveredNodeId);
      let caption: { name: string, type: string };
      if (isScenarioNode(node)) {
        caption = { name: node.scenario.name, type: t`Risk scenario` };
      } else if (isRequirementNode(node)) {
        caption = { name: node.requirement.name, type: interestedPartiesText(node.requirement.interestedParties) };
      } else {
        caption = { name: node.asset.name, type: assetCaptionType(node, stepOf(node), countOf(node)) };
      }
      const weight = selected ? '600' : '500';
      const textBox = nodeCaptionBox(ctx, x, top, unit, { ...caption, weight });
      const criteriaHeight = isRequirementNode(node) ? (SUBLABEL_TEXT + 4 + CRITERION_BOX) * unit : 0;
      const box: Box = { ...textBox, y: textBox.y + criteriaHeight / 2, halfHeight: textBox.halfHeight + criteriaHeight / 2 };
      const rank = captionRank(node, view.hoveredNodeId, view.centreIds);
      const onChain = isPinnedCaption(rank);
      if ((!onChain && !view.labels.names) || (rank > 0 && fadedIds?.has(node.id) === true)) {
        continue;
      }
      if (rank > 0 && ((!onChain && squares.some((square) => boxesOverlap(square, box))) || placed.some((other) => boxesOverlap(other, box)))) {
        continue;
      }
      placed.push(box);
      view.reportCaption(node.id, box);
      ctx.save();
      ctx.globalAlpha = nodeAlpha(node, view.hoveredNodeId) * (view.isOutsideSelection(node.id) ? fadedAlpha() : 1);
      const typeTop = paintNodeCaption(ctx, x, top, unit, {
        ...caption,
        weight,
        nameInk: selected ? palette.surface : palette.label,
        highlight: selected ? palette.accent : null,
        typeInk: palette.secondary,
      });
      if (isRequirementNode(node)) {
        paintCriteria(ctx, x, (typeTop ?? top) + (SUBLABEL_TEXT + 4) * unit, unit, node);
      }
      ctx.restore();
    }
  };

  const paintLink = (
    edge: GraphLink,
    curve: Curve,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
    route?: LinkRoute,
    direction?: LinkDirection,
    pointed = false,
  ): void => {
    const mutual = isMutual(edge) && direction === undefined;
    const strength = isAssetEdge(edge) ? edgeStrength(edge) : null;
    const selectedLink = selectedEdge?.id === edge.id;
    const touchesLit = [selectedNodeId, hoveredNodeId].some((id) => id !== null && (edge.source === id || edge.target === id));
    const ink = linkInk(
      { width: selectedLink ? SELECTED_LINK_WIDTH : (isScenarioLink(edge) ? SCENARIO_LINK_WIDTH : LINK_WIDTH), alpha: edgeAlpha(edge, hoveredNodeId) * (strength === null ? 1 : STRENGTH_INK_ALPHA[strength]) },
      globalScale,
      { emphasised: selectedLink || touchesLit, pointed },
    );
    const headLength = ink.arrow?.length ?? 0;
    const line = trimCurve(curve, headLength, mutual ? headLength : 0);
    ctx.save();
    ctx.globalAlpha *= ink.alpha;
    if (isScenarioLink(edge)) {
      ctx.strokeStyle = palette.scenario;
    } else if (strength === null) {
      ctx.strokeStyle = palette.requirement;
    } else {
      ctx.strokeStyle = strength === 'unknown' ? palette.unknown : palette.edge;
    }
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = ink.width;
    if (strength === 'unknown') {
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
      traceRoute(ctx, segments, headLength, mutual ? headLength : 0);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (ink.arrow !== null) {
      paintArrowHead(ctx, first.start, startTangent(first), ink.arrow);
      if (mutual) {
        paintArrowHead(ctx, last.end, endTangent(last), ink.arrow);
      }
    }
    ctx.restore();
  };

  const criteriaOfRequirement = (requirementId: string): RequirementGraphNode['criteria'] =>
    packed.requirements.find((node) => node.id === requirementId)?.criteria ?? [];

  const linkText = (edge: GraphLink, direction: LinkDirection | undefined): string | null => {
    if (isScenarioLink(edge)) {
      return edge.kind === 'breaks' ? t`breaks` : t`targets`;
    }
    if (isRequirementLink(edge)) {
      const criteria = criteriaOfRequirement(edge.source);
      return criteria.length === 0 ? null : criteriaText(criteria);
    }
    const ofDirection = direction === undefined ? edge.links : [direction === 'backward' ? edge.links[1] : edge.links[0]];
    return [...new Set(ofDirection.map((link) => link.dependencyResourceTypeName ?? t`depends on`))].join(', ');
  };

  const linkLabel = (edge: GraphLink, direction: LinkDirection | undefined, hoveredNodeId: string | null, pointed = false): ColumnGraphLinkLabel | null => {
    if (!pointed && edgeAlpha(edge, hoveredNodeId) < 1) {
      return null;
    }
    const text = linkText(edge, direction);
    return text === null
      ? null
      : { text, onPath: selectedNodeId !== null && (edge.source === selectedNodeId || edge.target === selectedNodeId), heads: isMutual(edge) && direction === undefined ? 'both' : 'start' };
  };

  const activate = (node: GraphNode | undefined): void => {
    onSelect(node === undefined || selectedNodeId === node.id ? null : { kind: 'node', id: node.id });
  };

  const activateEdge = (edge: GraphLink): void => {
    onSelect(selectedEdge?.id === edge.id ? null : { kind: 'edge', id: edge.id });
  };

  return (
    <ColumnGraph
      nodes={nodes}
      links={links}
      signature={graphSignature(packed, fallCounts)}
      shapeSignature={shapeSignature(model)}
      columnGap={columnGap}
      layout={layout ?? 'free'}
      nodeReach={nodeReach}
      captionDepth={captionDepth}
      denseForces={{
        group: (node) => (isAssetNode(node) ? node.asset.businessFunction ?? undefined : undefined),
      }}
      nodeName={nameOf}
      paintNode={paintNode}
      paintLink={paintLink}
      paintOverlay={(ctx, globalScale, view) => {
        paintCaptions(ctx, globalScale, view);
        return [];
      }}
      linkLabel={linkLabel}
      mirroredLink={isMutual}
      isSelectableLink={(link) => !isScenarioLink(link)}
      fadedIds={fadedIds}
      onNodeClick={activate}
      onLinkClick={activateEdge}
      nodeCard={(node) => nodeCard(live, node, allLinks, isAssetNode(node) ? takesDownOf(node) : '', lookOf(node))}
      nodeHalo={(node) => ({ color: lookOf(node).color, corner: CORNER })}
      nodeMenu={nodeActions === undefined
        ? undefined
        : (node) => ({ name: nameOf(node), actions: nodeActions(node) })}
      framedNodeIds={chainRings === null
        ? (matchedIds === null ? undefined : [...matchedIds])
        : [...chainRings.keys()].sort((first, second) => Number(second === selectedNodeId) - Number(first === selectedNodeId))}
      rightInset={selection === null ? 0 : detailsPanelInset}
      viewKey={viewKey}
      selection={{
        current: selection === null ? null : { kind: selection.kind === 'edge' ? 'link' : 'node', id: selection.id },
        labels: hasLayers ? elementGraphSelectionLabels() : assetGraphSelectionLabels(),
        actions: selectionActions,
        onPick,
        nodeType: (node) => {
          if (isScenarioNode(node)) {
            return { id: 'scenario', label: t`Risk scenario` };
          }
          if (isRequirementNode(node)) {
            return { id: 'requirement', label: t`Requirement` };
          }
          const { businessFunction } = node.asset;
          return businessFunction === null ? { id: '', label: t`No business function` } : { id: `function:${businessFunction}`, label: businessFunction };
        },
      }}
      minZoom={LOWEST_ZOOM}
      fitSignal={fitSignal}
      arrangement={arrangement}
      instanceKey={instanceKey}
      isFullScreen={isFullScreen}
      onToggleFullScreen={onToggleFullScreen}
      height={height}
      accessibleLabel={t`Graph of the dependencies between primary assets`}
      imageCaption={imageCaption}
      toolbar={toolbar}
      onFocusBlastRadius={onFocusBlastRadius}
      focusHops={focusHops}
      focusOn={focusOn}
      keepsStateAs={keepsStateAs}
      status={status}
      showsLoops={false}
      accessibleItems={(
        <>
          {live.requirements.map((node) => (
            <li key={node.id}>
              <button type="button" aria-pressed={selectedNodeId === node.id} onClick={() => activate(node)} {...columnGraphNodeItem(node.id)}>
                {requirementSentence(live, node)}
              </button>
            </li>
          ))}
          {live.scenarios.map((node) => (
            <li key={node.id}>
              <button type="button" aria-pressed={selectedNodeId === node.id} onClick={() => activate(node)} {...columnGraphNodeItem(node.id)}>
                {scenarioSentence(live, node)}
              </button>
            </li>
          ))}
          {live.nodes.map((node) => (
            <li key={node.id}>
              <button type="button" aria-pressed={selectedNodeId === node.id} onClick={() => activate(node)} {...columnGraphNodeItem(node.id)}>
                {nodeSentence(live, node, takesDownOf(node))}
              </button>
            </li>
          ))}
          {live.edges.map((edge) => (
            <li key={edge.id}>
              <button type="button" aria-pressed={selectedEdge?.id === edge.id} onClick={() => activateEdge(edge)} {...columnGraphLinkItem(edge.id)}>
                {edgeSentence(live, edge)}
              </button>
            </li>
          ))}
          {live.requirementLinks.map((link) => (
            <li key={link.id}>
              <button type="button" aria-pressed={selectedEdge?.id === link.id} onClick={() => activateEdge(link)} {...columnGraphLinkItem(link.id)}>
                {requirementLinkSentence(live, link)}
              </button>
            </li>
          ))}
        </>
      )}
    />
  );
};
