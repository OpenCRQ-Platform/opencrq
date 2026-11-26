import type { ColumnGraphStatus } from '../../../components/shared/column-graph-notice';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { DependencyGraphView } from '../graph-view-options';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { Building2, ScrollText } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { GraphNodeLook } from '../../../components/shared/graph-node-card';
import { useRef } from 'react';
import type { Box, Curve } from '../../../components/shared/column-graph-geometry';
import type { ColumnGraphArrangement, ColumnGraphLinkLabel, ColumnGraphLinkTarget, ColumnGraphNodeAction, ColumnGraphView, PlacedNode } from '../../../components/shared/column-graph';
import type { BlastRadiusHit } from '../blast-radius-utils';
import type { GraphImageCaption } from '../../../components/shared/graph-image-export';
import type { RadialLayout, SourceBox } from '../../../components/shared/radial-layout-utils';
import { ColumnGraph, columnGraphLinkItem, columnGraphNodeItem } from '../../../components/shared/column-graph';
import { isLitBeside, neighbourIndex } from '../../../components/shared/column-graph-utils';
import { GraphNodeCard } from '../../../components/shared/graph-node-card';
import { boundsOf, freestAngle } from '../../../components/shared/radial-layout-utils';
import { boxesOverlap, roomAround, roomBeside } from '../../../components/shared/column-graph-geometry';
import {
  ARROW_LENGTH,
  arrowFor,
  canvasFont,
  captionUnit,
  fadedAlpha,
  fitLabel,
  GLYPH_SIZE,
  HALO_ALPHA,
  LABEL_TEXT,
  linkInk,
  MIN_TEXT_SCALE,
  paintArrowHead,
  paintHalo,
  readCanvasColor,
  TINT_ALPHA,
} from '../../../components/shared/column-graph-paint';
import { useTheme } from '../../../providers/theme-provider';
import { paintGlyph, PRIMARY_ASSET_GLYPH, REQUIREMENT_GLYPH } from '../dependency-graph-painter';
import { PRIMARY_LINK_COLOR_PROPERTY, UNKNOWN_STRENGTH_COLOR_PROPERTY } from '../dependency-graph-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { assetGraphSelectionLabels } from '../graph-selection-labels';
import { levelRank, loopNeeded, loopReturn, outageChain } from '../blast-radius-utils';
import { overallLevelColorProperty, overallLevelLabel, REQUIREMENT_INK_PROPERTY } from './primary-asset-graph';

const HALF_SIZE = 17;
const CENTRE_HALF_SIZE = 26;
const CORNER = 7;
const LABEL_GAP = 7;
/** Screen pixels: a name longer is cut, its whole shown on hover and in the list, except a lone failing asset's. */
const LABEL_MAX_PX = 200;
/** Screen pixels of a name the whole fit keeps in sight: past them the painter cuts a name to the room the canvas leaves, or leaves it out. */
const OVERVIEW_NAME_PX = 90;
const SHORTEST_NAME_PX = 48;
const LOWEST_ZOOM = 0.04;
/** What the zoom controls cover on the left of the canvas, which the fit keeps the drawing clear of. */
/** Screen pixels a node's half never shrinks under, so a large blast radius fitted whole keeps its nodes visible. */
const MIN_HALF_PX = 9;
const MIN_CENTRE_HALF_PX = 14;
const CONTEXT_ALPHA = 0.4;
const LOOP_LINK_WIDTH = 2;
const LOOP_MARK_WIDTH = 1.6;
/** The layout runs before any canvas can measure a name, so a source's is estimated from an average glyph. */
const AVERAGE_GLYPH_PX = 7;
const RING_LABEL_CANDIDATES = 24;
/** Between a node's outline and the loop's return link touching it. */
const LINK_END_GAP = 4;
/** Graph units between a ring's label and the nearest node: half the label and a node with its name's start. */
const RING_LABEL_CLEARANCE = 60;

/**
 * Several failing assets share the canvas, so each name is cut at this width on screen, which is also
 * all the room the layout and the fit give it.
 */
const SEVERAL_FAILING_LABEL_MAX_PX = 160;
/** A lone failing asset's name reserves this much in the fit: a longer name would leave no room beside the panels and shrink the whole drawing to a strip. */
const LONE_FAILING_FIT_PX = 360;
/** The layout is blind to the zoom, and below the zoom where names stop shrinking they take more of it than they do of the screen. */
const NAME_ROOM_FACTOR = 1.6;

/** What a failing asset's node and its name under it cover, for the fit; `several` failing assets share the canvas. The fit scales half widths by the text scale, so a name is given in units of it. */
export const sourceBox = (name: string, several = false): SourceBox => {
  const nameWidth = name.length * AVERAGE_GLYPH_PX;
  return {
    halfWidth: Math.max(CENTRE_HALF_SIZE, (several ? Math.min(nameWidth, SEVERAL_FAILING_LABEL_MAX_PX) : nameWidth) / 2 / MIN_TEXT_SCALE),
    above: CENTRE_HALF_SIZE,
    below: CENTRE_HALF_SIZE + LABEL_GAP + LABEL_TEXT,
  };
};

/** `sourceBox` as the layout keeps sources apart by. */
export const sourceRoom = (name: string, several: boolean): SourceBox => {
  const box = sourceBox(name, several);
  return { ...box, halfWidth: box.halfWidth * NAME_ROOM_FACTOR };
};

/** Ink and width by the strength of the link a hit is reached by; a direct support link has none. */
export const LINK_STYLE: Record<PrimaryToPrimaryLinkStrength | 'direct', { width: number, alpha: number }> = {
  critical: { width: 3.2, alpha: 1 },
  important: { width: 2, alpha: 0.75 },
  minor: { width: 1.2, alpha: 0.4 },
  unknown: { width: 1.4, alpha: 0.7 },
  direct: { width: 2, alpha: 0.85 },
};

/** A node reached through a weaker chain is drawn paler, so the eye lands on what certainly falls. */
const WEAKEST_ALPHA: Record<PrimaryToPrimaryLinkStrength | 'direct', number> = {
  critical: 1,
  important: 0.9,
  minor: 0.55,
  unknown: 0.6,
  direct: 1,
};

export interface BlastRadiusNode {
  id: string,
  level: number,
  pinnedX: number,
  pinnedY: number,
  ringRadius: number,
  isFixed?: boolean,
  name: string,
  overallLevel: SecurityNeedLevel | null,
  /** `null` for the centre. */
  hit: BlastRadiusHit | null,
  /** A requirement the outage puts at stake, drawn past the asset it covers. */
  requirement?: { broken: boolean },
}

interface BlastRadiusLink {
  id: string,
  /** The parent, where the outage comes from. */
  source: string,
  target: string,
  strength: PrimaryToPrimaryLinkStrength | null,
  toRequirement?: boolean,
}

/** A failing asset as drawn: its own ink, which the dots of the assets it reaches repeat. */
export interface DrawnSource {
  id: string,
  name: string,
  color: string,
  /** A requirement read in reverse: what can break it sits around it. */
  isRequirement?: boolean,
}

/** A requirement at stake, hung past the asset whose outage reaches it. */
export interface RequirementEnd {
  id: string,
  name: string,
  broken: boolean,
  parentId: string,
}

interface BlastRadiusGraphProps {
  /** The layout's root: the failing asset itself, or a point no node stands on when several fail. */
  rootId: string,
  sources: ReadonlyArray<DrawnSource>,
  hits: ReadonlyArray<BlastRadiusHit>,
  layout: RadialLayout,
  names: ReadonlyMap<string, string>,
  levels: ReadonlyMap<string, SecurityNeedLevel | null>,
  selectedId: string | null,
  /** A link of the drawing the reader selected: its card is open. */
  selectedLinkId?: string | null,
  /** Lit as if hovered, from the list beside the canvas. */
  pointedId: string | null,
  onSelect: (id: string | null) => void,
  /** Makes the links clickable: told the id of the link clicked, or `null` to let go of it. */
  onSelectLink?: (id: string | null) => void,
  fitSignal: number,
  /** Where the reader's team pinned the nodes, kept between visits. */
  arrangement?: ColumnGraphArrangement,
  /** Names this graph among the others of its page, see `ColumnGraph`. */
  instanceKey?: string,
  isFullScreen: boolean,
  onToggleFullScreen: () => void,
  height?: number,
  requirementEnds?: ReadonlyArray<RequirementEnd>,
  /** The outage travels towards the centre, as on a requirement read in reverse: arrows point inwards. */
  inward?: boolean,
  /** What a node's context menu offers past copying its name and pinning it. */
  nodeActions?: (node: BlastRadiusNode) => Array<ColumnGraphNodeAction>,
  /** What the selected nodes, in the order they were picked, can be given to: offered in the selection bar and the menus. */
  selectionActions?: (nodeIds: ReadonlyArray<string>) => ReadonlyArray<ColumnGraphNodeAction>,
  imageCaption?: () => GraphImageCaption,
  toolbar?: ColumnGraphToolbarSlots<DependencyGraphView>,
  onFocusBlastRadius?: (nodeIds: ReadonlyArray<string>) => void,
  status?: ColumnGraphStatus,
}

const strengthKey = (strength: PrimaryToPrimaryLinkStrength | null): PrimaryToPrimaryLinkStrength | 'direct' => strength ?? 'direct';

/** The ids on the path from the centre to `id` and every id hanging below it, which a focus keeps lit. */
const focusedIds = (hits: ReadonlyArray<BlastRadiusHit>, id: string | null): Set<string> | null => {
  if (id === null) {
    return null;
  }
  const hit = hits.find((candidate) => candidate.assetId === id);
  const lit = new Set<string>(hit === undefined ? [id] : hit.path);
  let grown = true;
  while (grown) {
    grown = false;
    for (const candidate of hits) {
      if (!lit.has(candidate.assetId) && lit.has(candidate.parentId) && candidate.path.includes(id)) {
        lit.add(candidate.assetId);
        grown = true;
      }
    }
  }
  return lit;
};

export const BlastRadiusGraph: FunctionComponent<BlastRadiusGraphProps> = ({
  rootId,
  sources,
  hits,
  layout,
  names,
  levels,
  selectedId,
  selectedLinkId: givenSelectedLinkId,
  pointedId,
  onSelect,
  onSelectLink,
  fitSignal,
  arrangement,
  instanceKey,
  isFullScreen,
  onToggleFullScreen,
  height,
  requirementEnds: givenRequirementEnds,
  inward: givenInward,
  nodeActions,
  selectionActions,
  imageCaption,
  toolbar,
  onFocusBlastRadius,
  status,
}) => {
  const requirementEnds = givenRequirementEnds ?? [];
  const selectedLinkId = givenSelectedLinkId ?? null;
  const inward = givenInward === true;
  const { effectiveTheme } = useTheme();
  const palette = {
    surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
    label: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
    muted: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    ring: readCanvasColor('--fds-border-elevation-subtle-soft', '#cfcdc5'),
    accent: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8'),
    link: readCanvasColor(PRIMARY_LINK_COLOR_PROPERTY, '#1fa9a9'),
    unknown: readCanvasColor(UNKNOWN_STRENGTH_COLOR_PROPERTY, '#7a7c85'),
    failing: readCanvasColor('--fds-color-feedback-error-primary', '#e51e10'),
    loop: readCanvasColor('--fds-color-feedback-warning-primary', '#e6700f'),
    requirement: readCanvasColor(REQUIREMENT_INK_PROPERTY[effectiveTheme], '#a47af0'),
  };
  const levelInk = (level: SecurityNeedLevel | null): string => readCanvasColor(overallLevelColorProperty(level), '#7a7c85');

  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const sourceNames = sources.map((source) => source.name).join(', ');
  const isMulti = sources.length > 1;
  const isRequirementCentre = sources[0]?.isRequirement === true;
  const nodes: Array<BlastRadiusNode> = [
    ...sources.map((source): BlastRadiusNode => {
      const placement = layout.placements.get(source.id);
      return {
        id: source.id,
        level: 0,
        pinnedX: placement?.x ?? 0,
        pinnedY: placement?.y ?? 0,
        ringRadius: layout.radii[placement?.ring ?? 0] ?? 0,
        isFixed: true,
        name: source.name,
        overallLevel: levels.get(source.id) ?? null,
        hit: null,
      };
    }),
    ...hits.map((hit): BlastRadiusNode => {
      const placement = layout.placements.get(hit.assetId);
      return {
        id: hit.assetId,
        level: 0,
        pinnedX: placement?.x ?? 0,
        pinnedY: placement?.y ?? 0,
        ringRadius: layout.radii[placement?.ring ?? 0] ?? 0,
        isFixed: true,
        name: names.get(hit.assetId) ?? '',
        overallLevel: levels.get(hit.assetId) ?? null,
        hit,
      };
    }),
  ];
  for (const end of requirementEnds) {
    const placement = layout.placements.get(end.id);
    nodes.push({
      id: end.id, level: 0, pinnedX: placement?.x ?? 0, pinnedY: placement?.y ?? 0, ringRadius: layout.radii[placement?.ring ?? 0] ?? 0, isFixed: true, name: end.name, overallLevel: null,
      hit: null, requirement: { broken: end.broken },
    });
  }
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const links: Array<BlastRadiusLink> = [
    ...hits.map((hit) => ({ id: `${hit.parentId}>${hit.assetId}`, source: hit.parentId, target: hit.assetId, strength: hit.linkStrength })),
    ...requirementEnds.map((end) => ({ id: `${end.parentId}>${end.id}`, source: end.parentId, target: end.id, strength: null, toRequirement: true })),
  ];

  const signature = [
    rootId,
    ...nodes.map((node) => `${node.id}:${Math.round(node.pinnedX)}:${Math.round(node.pinnedY)}:${node.name}:${node.overallLevel ?? ''}:${node.hit?.isContext === true}:${node.hit?.loopPath != null}:${node.hit?.reachedBy.join('+') ?? ''}`),
  ].join('|');
  const ringLabels = layout.radii.map((_, ring) => plural(ring, { one: '# link', other: '# links' }));
  const placedPoints = [...layout.placements.values()];
  const ringLabelAngles = layout.radii.map((radius) => freestAngle(radius, placedPoints, RING_LABEL_CANDIDATES, RING_LABEL_CLEARANCE, boundsOf(placedPoints)));

  /** The zoom the last frame was painted at, which the hit test reads for nodes drawn larger than their graph size. */
  const scaleRef = useRef(1);
  const reachOf = (node: Pick<BlastRadiusNode, 'id'>): number => (sourceById.has(node.id)
    ? Math.max(CENTRE_HALF_SIZE, MIN_CENTRE_HALF_PX / scaleRef.current)
    : Math.max(HALF_SIZE, MIN_HALF_PX / scaleRef.current));

  const paintUnderlay = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    scaleRef.current = globalScale;
    ctx.save();
    ctx.strokeStyle = palette.ring;
    ctx.lineWidth = 1 / globalScale;
    ctx.setLineDash([6 / globalScale, 6 / globalScale]);
    layout.radii.forEach((radius, ring) => {
      if (ring === 0) {
        return;
      }
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `500 ${11 / globalScale}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    layout.radii.forEach((radius, ring) => {
      if (ring === 0) {
        return;
      }
      const text = ringLabels[ring];
      const width = ctx.measureText(text).width + 10 / globalScale;
      const pillHeight = 16 / globalScale;
      const x = Math.cos(ringLabelAngles[ring]) * radius;
      const y = Math.sin(ringLabelAngles[ring]) * radius;
      ctx.beginPath();
      ctx.roundRect(x - width / 2, y - pillHeight / 2, width, pillHeight, pillHeight / 2);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.ring;
      ctx.stroke();
      ctx.fillStyle = palette.muted;
      ctx.fillText(text, x, y);
    });
    ctx.restore();
  };

  const pathFocus = focusedIds(hits, selectedId ?? pointedId);
  const neighbours = neighbourIndex(links);
  /** A selection lights its path and what hangs below it; a node whose card is open, its neighbours. */
  const litOf = (hoveredNodeId: string | null): ((id: string) => boolean) | null => {
    if (pathFocus !== null) {
      return (id) => pathFocus.has(id);
    }
    return hoveredNodeId === null ? null : (id) => isLitBeside(neighbours, hoveredNodeId, id);
  };

  const paintLink = (
    link: BlastRadiusLink,
    curve: Curve,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
    _route?: unknown,
    _direction?: unknown,
    pointed = false,
  ): void => {
    const [start, tip] = inward ? [curve.end, curve.start] : [curve.start, curve.end];
    const dx = tip.x - start.x;
    const dy = tip.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length <= ARROW_LENGTH) {
      return;
    }
    const ux = dx / length;
    const uy = dy / length;
    const style = LINK_STYLE[strengthKey(link.strength)];
    const lit = litOf(hoveredNodeId);
    const target = nodesById.get(link.target)?.hit;
    const dimmed = lit !== null && !(lit(link.source) && lit(link.target));
    const widthScale = Math.max(1, 0.7 / globalScale);
    const ink = linkInk(
      { width: link.toRequirement === true ? 1.4 : style.width, alpha: style.alpha * (dimmed ? fadedAlpha() : 1) * (target?.isContext === true ? CONTEXT_ALPHA : 1) },
      globalScale * widthScale,
      { emphasised: (lit !== null && !dimmed) || link.id === selectedLinkId, pointed },
    );
    const headLength = (ink.arrow?.length ?? 0) * widthScale;
    ctx.save();
    ctx.globalAlpha = ink.alpha;
    ctx.strokeStyle = link.toRequirement === true ? palette.requirement
      : link.strength === 'unknown' ? palette.unknown : link.strength === null ? palette.accent : palette.link;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = ink.width * widthScale;
    if (link.strength === 'unknown' || link.toRequirement === true) {
      ctx.setLineDash([6 * widthScale, 4 * widthScale]);
    }
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(tip.x - ux * headLength, tip.y - uy * headLength);
    ctx.stroke();
    ctx.setLineDash([]);
    if (ink.arrow !== null) {
      ctx.translate(tip.x, tip.y);
      ctx.scale(widthScale, widthScale);
      paintArrowHead(ctx, { x: 0, y: 0 }, { x: ux, y: uy }, ink.arrow);
    }
    ctx.restore();
  };

  const paintLoopMark = (ctx: CanvasRenderingContext2D, x: number, y: number, half: number, sizeScale: number): void => {
    const radius = 4 * sizeScale;
    const cx = x + half;
    const cy = y - half;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2 * sizeScale, 0, Math.PI * 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI * 0.2, Math.PI * 1.75);
    ctx.lineWidth = 1.5 * sizeScale;
    ctx.strokeStyle = palette.loop;
    ctx.stroke();
    ctx.save();
    ctx.translate(cx + radius * Math.cos(Math.PI * 1.75), cy + radius * Math.sin(Math.PI * 1.75));
    ctx.scale(sizeScale * 0.6, sizeScale * 0.6);
    ctx.fillStyle = palette.loop;
    paintArrowHead(ctx, { x: 4, y: 4 }, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, arrowFor(LOOP_MARK_WIDTH));
    ctx.restore();
  };

  const paintRequirement = (node: PlacedNode<BlastRadiusNode>, ctx: CanvasRenderingContext2D, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const half = reachOf(node);
    const sizeScale = half / HALF_SIZE;
    const lit = litOf(hoveredNodeId);
    const diamond = (reach: number): void => {
      ctx.beginPath();
      ctx.moveTo(x, y - reach);
      ctx.lineTo(x + reach, y);
      ctx.lineTo(x, y + reach);
      ctx.lineTo(x - reach, y);
      ctx.closePath();
    };
    ctx.save();
    ctx.globalAlpha = lit !== null && !lit(node.id) ? fadedAlpha() : 1;
    diamond(half * 1.25);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.lineWidth = 2 * sizeScale;
    ctx.strokeStyle = palette.requirement;
    ctx.stroke();
    if (node.requirement?.broken === true) {
      diamond(half * 1.25 + 5 * sizeScale);
      ctx.strokeStyle = palette.failing;
      ctx.stroke();
    }
    paintGlyph(ctx, REQUIREMENT_GLYPH, x, y, (GLYPH_SIZE - 4) * sizeScale, palette.requirement);
    ctx.restore();
  };

  const inkOf = (node: PlacedNode<BlastRadiusNode>): string => {
    const centreSource = sourceById.get(node.id);
    if (centreSource === undefined) {
      return levelInk(node.overallLevel);
    }
    if (centreSource.isRequirement) {
      return palette.requirement;
    }
    return isMulti ? centreSource.color ?? palette.failing : palette.failing;
  };

  const lookOf = (node: PlacedNode<BlastRadiusNode>): GraphNodeLook => {
    if (node.requirement !== undefined || sourceById.get(node.id)?.isRequirement === true) {
      return { icon: ScrollText, color: palette.requirement };
    }
    return { icon: Building2, color: inkOf(node) };
  };

  const paintNode = (node: PlacedNode<BlastRadiusNode>, ctx: CanvasRenderingContext2D, _globalScale: number, hoveredNodeId: string | null): void => {
    if (node.requirement !== undefined) {
      paintRequirement(node, ctx, hoveredNodeId);
      return;
    }
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const isCentre = sourceById.has(node.id);
    const half = reachOf(node);
    const sizeScale = half / (isCentre ? CENTRE_HALF_SIZE : HALF_SIZE);
    const lit = litOf(hoveredNodeId);
    const centreSource = sourceById.get(node.id);
    const ink = inkOf(node);
    const hit = node.hit;
    ctx.save();
    ctx.globalAlpha = (lit !== null && !lit(node.id) ? fadedAlpha() : 1)
      * (hit === null ? 1 : WEAKEST_ALPHA[strengthKey(hit.weakest)] * (hit.isContext ? CONTEXT_ALPHA : 1));
    if (isCentre) {
      paintHalo(ctx, x, y, half, CORNER + 3, { color: ink, alpha: HALO_ALPHA[effectiveTheme] });
    } else if (node.id === selectedId) {
      paintHalo(ctx, x, y, half, CORNER, { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
    }
    ctx.beginPath();
    ctx.roundRect(x - half, y - half, half * 2, half * 2, isCentre ? CORNER + 3 : CORNER);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    const opacity = ctx.globalAlpha;
    ctx.fillStyle = ink;
    ctx.globalAlpha = opacity * TINT_ALPHA[effectiveTheme];
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.lineWidth = (isCentre ? 3 : 2) * sizeScale;
    ctx.strokeStyle = ink;
    if (hit?.isContext === true) {
      ctx.setLineDash([4 * sizeScale, 3 * sizeScale]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    paintGlyph(ctx, centreSource?.isRequirement === true ? REQUIREMENT_GLYPH : PRIMARY_ASSET_GLYPH, x, y, (isCentre ? GLYPH_SIZE + 6 : GLYPH_SIZE - 2) * sizeScale, ink);
    if (hit !== null && hit.loopPath !== null) {
      paintLoopMark(ctx, x, y, half, sizeScale);
    }
    if (isMulti && hit !== null && hit.reachedBy.length > 0) {
      if (hit.reachedBy.length === sources.length) {
        ctx.beginPath();
        ctx.roundRect(x - half - 4 * sizeScale, y - half - 4 * sizeScale, (half + 4 * sizeScale) * 2, (half + 4 * sizeScale) * 2, CORNER + 4 * sizeScale);
        ctx.lineWidth = 2 * sizeScale;
        ctx.strokeStyle = palette.label;
        ctx.stroke();
      }
      const dot = 3.5 * sizeScale;
      const step = dot * 2.6;
      hit.reachedBy.forEach((sourceId, index) => {
        ctx.beginPath();
        ctx.arc(x - ((hit.reachedBy.length - 1) * step) / 2 + index * step, y + half + dot * 2, dot, 0, Math.PI * 2);
        ctx.fillStyle = sourceById.get(sourceId)?.color ?? palette.failing;
        ctx.fill();
      });
    }
    ctx.restore();
  };

  /**
   * The link closing the loop of the focused node, drawn only then, bowed off the outage's own line:
   * from it to the asset needing it back, or the nearest one drawn on the way to the failing asset.
   * Read in reverse, from the asset the node also needs, or the nearest one drawn on the way to it, to the node.
   */
  const paintLoopReturn = (ctx: CanvasRenderingContext2D, globalScale: number, view: ColumnGraphView<BlastRadiusNode, BlastRadiusLink>): void => {
    const focus = view.nodes.find((node) => node.id === (selectedId ?? pointedId ?? view.hoveredNodeId));
    const loopPath = focus?.hit?.loopPath;
    if (focus === undefined || loopPath === null || loopPath === undefined) {
      return;
    }
    const placed = new Map(view.nodes.map((node) => [node.id, node]));
    const drawn = new Set(placed.keys());
    const drawnId = isRequirementCentre ? loopNeeded(loopPath, drawn).drawnId : loopReturn(loopPath, drawn).drawnId;
    const end = drawnId === null ? undefined : placed.get(drawnId);
    if (end === undefined) {
      return;
    }
    const [origin, destination] = isRequirementCentre ? [end, focus] : [focus, end];
    const from = { x: origin.x ?? 0, y: origin.y ?? 0 };
    const to = { x: destination.x ?? 0, y: destination.y ?? 0 };
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length <= reachOf(origin) + reachOf(destination)) {
      return;
    }
    const control = { x: (from.x + to.x) / 2 - ((to.y - from.y) / length) * length * 0.25, y: (from.y + to.y) / 2 + ((to.x - from.x) / length) * length * 0.25 };
    const towards = (point: { x: number, y: number }, target: { x: number, y: number }, by: number): { x: number, y: number } => {
      const distance = Math.max(1e-6, Math.hypot(target.x - point.x, target.y - point.y));
      return { x: point.x + ((target.x - point.x) / distance) * by, y: point.y + ((target.y - point.y) / distance) * by };
    };
    const widthScale = Math.max(1, 0.7 / globalScale);
    const start = towards(from, control, reachOf(origin) + LINK_END_GAP * widthScale);
    const tip = towards(to, control, reachOf(destination) + LINK_END_GAP * widthScale);
    const tipLength = Math.max(1e-6, Math.hypot(tip.x - control.x, tip.y - control.y));
    const direction = { x: (tip.x - control.x) / tipLength, y: (tip.y - control.y) / tipLength };
    ctx.save();
    ctx.strokeStyle = palette.loop;
    ctx.fillStyle = palette.loop;
    ctx.lineWidth = LOOP_LINK_WIDTH * widthScale;
    ctx.setLineDash([6 * widthScale, 4 * widthScale]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.quadraticCurveTo(control.x, control.y, tip.x - direction.x * arrowFor(LOOP_LINK_WIDTH).length * widthScale, tip.y - direction.y * arrowFor(LOOP_LINK_WIDTH).length * widthScale);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(tip.x, tip.y);
    ctx.scale(widthScale, widthScale);
    paintArrowHead(ctx, { x: 0, y: 0 }, direction, arrowFor(LOOP_LINK_WIDTH));
    ctx.restore();
  };

  /**
   * Names beside their node, on the side facing away from the centre, a failing asset's under it and written in full unless several fail, claimed in order and each left
   * out where it would cover a name already painted or a node: the focus first, then ring by ring,
   * the strongest first. A name left out comes back on hover, on zoom, and stands in the list.
   */
  const paintNames = (ctx: CanvasRenderingContext2D, globalScale: number, view: ColumnGraphView<BlastRadiusNode, BlastRadiusLink>): Array<ColumnGraphLinkTarget> => {
    const lit = litOf(view.hoveredNodeId);
    const strongFirst = (node: BlastRadiusNode): number => (node.hit === null ? 5 : node.hit.weakest === null ? 4 : { critical: 3, important: 2, minor: 1, unknown: 0 }[node.hit.weakest]);
    const priority = (node: BlastRadiusNode): number => {
      if (sourceById.has(node.id)) {
        return -3;
      }
      if (node.id === selectedId || node.id === pointedId || node.id === view.hoveredNodeId || view.centreIds.has(node.id)) {
        return -2;
      }
      if (lit?.(node.id) === true) {
        return -1 + (node.hit?.distance ?? 0) / 100;
      }
      return (node.hit?.distance ?? 0) * 100 - strongFirst(node) * 10 - levelRank(node.overallLevel);
    };
    paintLoopReturn(ctx, globalScale, view);
    const ordered = [...view.nodes].sort((first, second) => priority(first) - priority(second));
    const obstacles: Array<Box> = view.nodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0, halfWidth: reachOf(node), halfHeight: reachOf(node) }));
    const painted: Array<Box> = [];
    const covered = view.covered?.() ?? [];
    for (const node of ordered) {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const isCentre = sourceById.has(node.id);
      const lifted = node.id === selectedId || node.id === pointedId || node.id === view.hoveredNodeId || view.centreIds.has(node.id);
      const emphasised = isCentre || lifted;
      const unit = captionUnit(globalScale, emphasised);
      ctx.font = canvasFont(emphasised ? '600' : '500', LABEL_TEXT * unit);
      const textHeight = LABEL_TEXT * unit;
      const cutCentre = isCentre && isMulti && !lifted;
      const rightward = (node.x ?? 0) >= 0;
      const edgeRoom = isCentre || view.bounds === null
        ? Number.POSITIVE_INFINITY
        : roomBeside(x, y, textHeight / 2, rightward ? 'right' : 'left', rightward ? view.bounds.right : view.bounds.left, covered) - reachOf(node) - LABEL_GAP;
      if (edgeRoom < SHORTEST_NAME_PX / globalScale && !lifted) {
        continue;
      }
      const roomLeft = Math.max(edgeRoom, SHORTEST_NAME_PX / globalScale);
      const centreRoom = isCentre && view.bounds !== null
        ? roomAround(x, y + reachOf(node) + LABEL_GAP + textHeight / 2, textHeight / 2, view.bounds.left, view.bounds.right, covered)
        : Number.POSITIVE_INFINITY;
      const name = emphasised && !cutCentre
        ? (lifted && !isCentre ? fitLabel(ctx, node.name, roomLeft) : (isCentre && !lifted ? fitLabel(ctx, node.name, Math.max(centreRoom, SHORTEST_NAME_PX / globalScale)) : node.name))
        : fitLabel(ctx, node.name, Math.min(roomLeft, (cutCentre ? SEVERAL_FAILING_LABEL_MAX_PX : LABEL_MAX_PX) / globalScale));
      const width = ctx.measureText(name).width;
      const box: Box = isCentre
        ? { x, y: y + reachOf(node) + LABEL_GAP + textHeight / 2, halfWidth: width / 2, halfHeight: textHeight / 2 }
        : {
          x: rightward ? x + reachOf(node) + LABEL_GAP + width / 2 : x - reachOf(node) - LABEL_GAP - width / 2,
          y,
          halfWidth: width / 2,
          halfHeight: textHeight / 2,
        };
      const clear = lifted || (isCentre && !isMulti)
        || (!painted.some((other) => boxesOverlap(other, box)) && (isCentre || !obstacles.some((other) => boxesOverlap(other, box))));
      if (!clear) {
        continue;
      }
      painted.push(box);
      view.reportName(box);
      ctx.save();
      ctx.globalAlpha = (lit !== null && !lit(node.id) ? fadedAlpha() : (node.hit?.isContext === true ? CONTEXT_ALPHA : 1)) * (view.isOutsideSelection(node.id) ? fadedAlpha() : 1);
      if (emphasised) {
        ctx.beginPath();
        ctx.roundRect(box.x - box.halfWidth - 4 * unit, box.y - box.halfHeight - 2 * unit, (box.halfWidth + 4 * unit) * 2, (box.halfHeight + 2 * unit) * 2, 4 * unit);
        ctx.fillStyle = palette.surface;
        ctx.fill();
      }
      ctx.fillStyle = isCentre ? (sourceById.get(node.id)?.color ?? palette.failing) : palette.label;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, box.x, box.y);
      ctx.restore();
    }
    return [];
  };

  const linkLabel = (link: BlastRadiusLink, _direction: unknown, hoveredNodeId: string | null, pointed = false): ColumnGraphLinkLabel | null => {
    const lit = litOf(hoveredNodeId);
    if (!pointed && lit !== null && !(lit(link.source) && lit(link.target))) {
      return null;
    }
    const focusId = selectedId ?? pointedId ?? hoveredNodeId;
    const text = link.toRequirement === true ? t`protects` : link.strength === null ? t`supports` : getLinkStrengthLabel(link.strength);
    return { text, onPath: focusId !== null && (link.source === focusId || link.target === focusId) };
  };

  /** In graph units at the text scale, so never from `reachOf`, which grows as the zoom falls and would shrink the fit again. */
  const fitBox = (node: PlacedNode<BlastRadiusNode>): { halfWidth: number, halfHeight: number } => {
    if (sourceById.has(node.id)) {
      const nameHalf = Math.min(sourceBox(node.name, isMulti).halfWidth, LONE_FAILING_FIT_PX / 2 / MIN_TEXT_SCALE);
      return { halfWidth: Math.max(CENTRE_HALF_SIZE, nameHalf), halfHeight: CENTRE_HALF_SIZE + LABEL_GAP + LABEL_TEXT };
    }
    return { halfWidth: HALF_SIZE + LABEL_GAP + LABEL_MAX_PX / MIN_TEXT_SCALE, halfHeight: HALF_SIZE };
  };

  const overviewBox = (node: PlacedNode<BlastRadiusNode>): { halfWidth: number, halfHeight: number } => (sourceById.has(node.id)
    ? fitBox(node)
    : { halfWidth: HALF_SIZE + LABEL_GAP + OVERVIEW_NAME_PX / MIN_TEXT_SCALE, halfHeight: HALF_SIZE });

  const tooltipOf = (node: PlacedNode<BlastRadiusNode>): string => {
    const { hit, name } = node;
    if (node.requirement !== undefined) {
      return node.requirement.broken ? [name, t`At stake, and broken by a scenario of the scope`].join('\n') : [name, t`At stake`].join('\n');
    }
    if (hit === null) {
      return sourceById.get(node.id)?.isRequirement === true ? name : t`${name} stops`;
    }
    const level = overallLevelLabel(node.overallLevel);
    const distance = plural(hit.distance, { one: '# link away', other: '# links away' });
    const strength = hit.weakest === null ? null : getLinkStrengthLabel(hit.weakest);
    const direct = isRequirementCentre ? t`Covered by the requirement` : t`Direct support`;
    const weakest = strength === null ? direct : t`Weakest link: ${strength}`;
    const lines = [name, [distance, weakest, level].join(' · ')];
    if (hit.loopPath !== null) {
      lines.push(loopSentence(hit.loopPath));
    }
    if (isMulti && hit.reachedBy.length > 0) {
      const who = hit.reachedBy.map((id) => sourceById.get(id)?.name ?? '').join(', ');
      lines.push(t`Falls if any of these fails: ${who}`);
    }
    if (hit.isContext) {
      lines.push(t`Under the threshold, drawn for what hangs from it`);
    }
    return lines.join('\n');
  };

  const nameOf = (id: string): string => nodesById.get(id)?.name ?? names.get(id) ?? '';
  const linkSentence = (link: BlastRadiusLink): string => {
    const provider = nameOf(link.source);
    const dependent = nameOf(link.target);
    if (link.toRequirement === true) {
      return t`${provider} puts ${dependent} at stake`;
    }
    const strength = link.strength === null ? t`direct support` : getLinkStrengthLabel(link.strength);
    return t`${provider} supports ${dependent} (${strength})`;
  };
  const loopSentence = (loopPath: ReadonlyArray<string>): string => {
    if (isRequirementCentre) {
      const needed = nameOf(loopNeeded(loopPath, new Set()).neededId);
      return t`A loop: it also needs ${needed}, which its outage takes down`;
    }
    const partner = nameOf(loopReturn(loopPath, new Set()).partnerId);
    return t`A loop: ${partner} also needs it`;
  };
  const loopExplanation = isRequirementCentre
    ? t`These assets and the assets their outage takes down need each other: restoring one needs the other, so their restart has to be planned together.`
    : t`These assets and a failing asset need each other: restoring one needs the other, so their restart has to be planned together.`;
  const directLabel = isRequirementCentre ? t`Covered by the requirement` : t`Direct support`;

  /** From the failing asset outwards, or towards the centre when the outage travels inwards. */
  const outagePath = (hit: BlastRadiusHit): ReactNode => {
    const steps = outageChain(hit, hits);
    const forward = steps.slice(1).map((step, index) => ({ from: steps[index].id, to: step.id, strength: step.strength }));
    const ordered = inward ? forward.reverse().map((link) => ({ from: link.to, to: link.from, strength: link.strength })) : forward;
    const first = ordered[0]?.from ?? hit.assetId;
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-default-secondary">{t`Outage path`}</span>
        <ol className="flex flex-col gap-0.5">
          <li className="[overflow-wrap:anywhere]">{nameOf(first)}</li>
          {ordered.map((link) => {
            const name = nameOf(link.to);
            const strength = link.strength === null ? directLabel : getLinkStrengthLabel(link.strength);
            return (
              <li key={`${link.from}>${link.to}`} className="flex gap-1.5">
                <span aria-hidden className="text-default-secondary">→</span>
                <span className="[overflow-wrap:anywhere]">{t`${name} (${strength})`}</span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  };

  const nodeCard = (node: PlacedNode<BlastRadiusNode>): ReactNode => {
    const { hit, name } = node;
    if (node.requirement !== undefined) {
      const state = node.requirement.broken ? t`At stake, and broken by a scenario of the scope` : t`At stake`;
      return (
        <GraphNodeCard title={name} subtitle={t`Requirement`} look={lookOf(node)} facts={[{ label: t`State`, value: state }]}>
          <span className="text-default-secondary">
            {node.requirement.broken
              ? t`Broken: a risk scenario of the scope breaks it today, outage or not. At stake: this outage would also put it at risk.`
              : t`At stake: this outage would put it at risk. It is not broken: no risk scenario of the scope breaks it today.`}
          </span>
        </GraphNodeCard>
      );
    }
    const level = overallLevelLabel(node.overallLevel);
    if (hit === null) {
      const isRequirement = sourceById.get(node.id)?.isRequirement === true;
      return (
        <GraphNodeCard
          title={name}
          subtitle={isRequirement ? t`Requirement` : t`Failing asset`}
          look={lookOf(node)}
          facts={isRequirement ? [] : [{ label: t`Overall level`, value: level }]}
        />
      );
    }
    const facts = [
      { label: t`Distance`, value: plural(hit.distance, { one: '# link away', other: '# links away' }) },
      { label: t`Weakest link`, value: hit.weakest === null ? directLabel : getLinkStrengthLabel(hit.weakest) },
      { label: t`Overall level`, value: level },
    ];
    if (isMulti && hit.reachedBy.length > 0) {
      facts.push({ label: t`Reached by`, value: hit.reachedBy.map((id) => sourceById.get(id)?.name ?? '').join(', ') });
    }
    return (
      <GraphNodeCard title={name} subtitle={t`Primary asset`} look={lookOf(node)} facts={facts}>
        {hit.loopPath !== null && (
          <>
            <span>{loopSentence(hit.loopPath)}</span>
            <span className="text-default-secondary">{loopExplanation}</span>
          </>
        )}
        {hit.isContext && <span className="text-default-secondary">{t`Under the threshold, drawn for what hangs from it`}</span>}
        {outagePath(hit)}
      </GraphNodeCard>
    );
  };

  return (
    <ColumnGraph
      nodes={nodes}
      links={links}
      signature={signature}
      columnGap={1}
      layout="free"
      nodeReach={reachOf}
      nodeFootprint={(node) => (sourceById.has(node.id) ? CENTRE_HALF_SIZE : HALF_SIZE)}
      fitBox={fitBox}
      overviewBox={overviewBox}
      holdsFrame
      paintNode={paintNode}
      paintLink={paintLink}
      paintUnderlay={paintUnderlay}
      paintOverlay={paintNames}
      linkLabel={linkLabel}
      onNodeClick={(node) => onSelect(node === undefined || node.id === selectedId ? null : node.id)}
      isSelectableLink={onSelectLink === undefined ? undefined : () => true}
      onLinkClick={onSelectLink === undefined ? undefined : (link) => onSelectLink(link.id === selectedLinkId ? null : link.id)}
      nodeCard={nodeCard}
      nodeHalo={(node) => ({ color: lookOf(node).color, corner: node.requirement === undefined ? CORNER : null })}
      nodeName={(node) => node.name}
      nodeMenu={nodeActions === undefined ? undefined : (node) => ({ name: node.name, actions: nodeActions(node) })}
      followedNodeId={selectedId}
      selection={{
        current: selectedLinkId !== null ? { kind: 'link', id: selectedLinkId } : (selectedId === null ? null : { kind: 'node', id: selectedId }),
        labels: assetGraphSelectionLabels(),
        actions: selectionActions,
        nodeType: ({ hit, requirement }) => {
          if (requirement !== undefined) {
            return { id: 'requirement', label: t`At stake` };
          }
          return hit === null
            ? { id: 'source', label: isRequirementCentre ? t`Requirement` : t`Failing asset` }
            : { id: `ring:${hit.distance}`, label: plural(hit.distance, { one: '# link away', other: '# links away' }) };
        },
      }}
      fitSignal={fitSignal}
      arrangement={arrangement}
      instanceKey={instanceKey}
      isFullScreen={isFullScreen}
      onToggleFullScreen={onToggleFullScreen}
      height={height}
      markedNodeId={sources[0]?.id}
      centreOnMarkedLabel={isRequirementCentre ? t`Centre on the requirement` : t`Centre on the failing asset`}
      minZoom={LOWEST_ZOOM}
      accessibleLabel={t`Blast radius of ${sourceNames}`}
      imageCaption={imageCaption}
      toolbar={toolbar}
      status={status}
      onFocusBlastRadius={onFocusBlastRadius}
      accessibleItems={(
        <>
          {hits.map((hit) => (
            <li key={hit.assetId}>
              <button type="button" aria-pressed={selectedId === hit.assetId} onClick={() => onSelect(hit.assetId)} {...columnGraphNodeItem(hit.assetId)}>
                {tooltipOf({ ...(nodesById.get(hit.assetId) ?? nodes[0]) })}
              </button>
            </li>
          ))}
          {onSelectLink !== undefined && links.map((link) => (
            <li key={link.id}>
              <button type="button" aria-pressed={selectedLinkId === link.id} onClick={() => onSelectLink(link.id === selectedLinkId ? null : link.id)} {...columnGraphLinkItem(link.id)}>
                {linkSentence(link)}
              </button>
            </li>
          ))}
        </>
      )}
    />
  );
};
