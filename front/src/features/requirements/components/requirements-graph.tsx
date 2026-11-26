import type { ColumnGraphStatus } from '../../../components/shared/column-graph-notice';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { DependencyGraphView } from '../../asset-dependencies/graph-view-options';
import type { SecurityNeedLevel } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Building2, Layers, ScrollText, TriangleAlert, Users } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { GraphNodeLook } from '../../../components/shared/graph-node-card';
import type { Curve } from '../../../components/shared/column-graph-geometry';
import type { GlyphPrimitive } from '../../../components/shared/column-graph-paint';
import type { ColumnGraphArrangement, ColumnGraphFocusHopsProps, ColumnGraphLinkLabel, ColumnGraphNodeAction, PlacedNode } from '../../../components/shared/column-graph';
import type { GraphImageCaption } from '../../../components/shared/graph-image-export';
import type { RequirementsGraphEdge, RequirementsGraphModel, RequirementsGraphNode } from '../requirements-graph-utils';
import type { RequirementCriterion } from '../requirements-utils';
import { ColumnGraph, columnGraphNodeItem } from '../../../components/shared/column-graph';
import { isLitBeside, neighbourIndex } from '../../../components/shared/column-graph-utils';
import { GraphNodeCard } from '../../../components/shared/graph-node-card';
import { startTangent, trimCurve } from '../../../components/shared/column-graph-geometry';
import {
  CAPTION_HEIGHT,
  captionUnit,
  GLYPH_SIZE,
  HALO_ALPHA,
  LABEL_OFFSET,
  LINK_INK_ALPHA,
  LINK_WIDTH,
  linkInk,
  paintArrowHead,
  paintGlyphPrimitives,
  paintHalo,
  paintNodeCaption,
  paintTintedDisc,
  readCanvasColor,
  SUBLABEL_TEXT,
  TINT_ALPHA,
} from '../../../components/shared/column-graph-paint';
import { useTheme } from '../../../providers/theme-provider';
import { scenarioCardFacts } from '../../risk-scenarios/graph/scenario-graph-labels';
import { paintScenarioNode, SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH, SCENARIO_REACH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { overallLevelColorProperty, overallLevelLabel } from '../../asset-dependencies/components/primary-asset-graph';
import { GLYPHS, paintGlyph, PRIMARY_ASSET_GLYPH } from '../../asset-dependencies/dependency-graph-painter';
import { ringAlpha } from '../../asset-dependencies/dependency-graph-utils';
import { criteriaText, requirementCardFacts } from '../../asset-dependencies/requirement-layer-labels';
import { elementGraphSelectionLabels } from '../../asset-dependencies/graph-selection-labels';
import { businessResourceName } from '../../business-value-categories';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { isBroken, isPassThroughNodeId, isRequirementNodeId, requirementsGraphFocus } from '../requirements-graph-utils';
import { requirementHopOptions } from '../requirement-hop-options';
import { defaultFocusHopsOptions } from '../../../components/shared/column-graph-focus-hops';
import { protectedCriteria, REQUIREMENT_CRITERIA } from '../requirements-utils';

/** Graph units, the square the dependency graphs draw a primary asset as. */
/** A name is painted only where it overlaps nothing, so the fit may go under the shared `MIN_ZOOM` to show a long list whole. */
const LOWEST_ZOOM = 0.1;
const HALF_SIZE = 23;
const CORNER = 9;
const RESOURCE_RADIUS = 20;
/** Sized for a requirement, the tallest node: its name, its party, its criteria and the broken line. */
const COLUMN_GAP = 150;
/** Below this zoom captions run into each other: names are then left to the tooltip and the selection. */
const NAME_MIN_SCALE = 0.5;
const BROKEN_RING_GAP = 4;
const BROKEN_RING_WIDTH = 2.5;
const CRITERION_BOX = 13;
const CRITERION_GAP = 3;
const CAPTION_LINE_GAP = 4;
/** A criterion the requirement does not protect stays readable, greyed out, so the three always line up. */
const UNPROTECTED_ALPHA = 0.5;
const FOCUSED_LINK_WIDTH = 2.2;

/* eslint-disable lingui/no-unlocalized-strings -- SVG path data and CSS property names, not copy */
/** Lucide's `scroll-text`, on its own 24x24 box (`lucide-react`, ISC). */
const REQUIREMENT_GLYPH: Array<GlyphPrimitive> = [
  { shape: 'path', d: 'M15 12h-5' },
  { shape: 'path', d: 'M15 8h-5' },
  { shape: 'path', d: 'M19 17V5a2 2 0 0 0-2-2H4' },
  { shape: 'path', d: 'M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3' },
];
/** Lucide's `users`, on its own 24x24 box (`lucide-react`, ISC). */
const PARTY_GLYPH: Array<GlyphPrimitive> = [
  { shape: 'path', d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' },
  { shape: 'circle', cx: 9, cy: 7, r: 4 },
  { shape: 'path', d: 'M22 21v-2a4 4 0 0 0-3-3.87' },
  { shape: 'path', d: 'M16 3.13a4 4 0 0 1 0 7.75' },
];
export const REQUIREMENT_INK_PROPERTY = '--fds-color-entities-victimology';
export const PARTY_INK_PROPERTY = '--fds-color-entities-cases';
export const BROKEN_INK_PROPERTY = '--fds-color-feedback-error-primary';
/* eslint-enable lingui/no-unlocalized-strings */

/** The initial a requirement node writes for each criterion, in the reader's language. */
export const criterionInitial = (criterion: RequirementCriterion): string => {
  switch (criterion) {
    case 'confidentiality':
      return t({ message: 'C', context: 'initial of confidentiality' });
    case 'integrity':
      return t({ message: 'I', context: 'initial of integrity' });
    case 'availability':
      return t({ message: 'A', context: 'initial of availability' });
  }
};

export const nodeName = (node: RequirementsGraphNode): string => {
  switch (node.kind) {
    case 'requirement':
      return node.requirement.name;
    case 'resource':
      return businessResourceName(node.category);
    case 'asset':
      return node.asset.name;
    case 'scenario':
      return node.scenario.name;
    case 'party':
      return node.party.name;
  }
};

const graphSignature = (model: RequirementsGraphModel): string => [
  ...model.nodes.map((node) => {
    switch (node.kind) {
      case 'requirement':
        return [node.id, node.level, node.requirement.name, interestedPartiesText(node.requirement.interestedParties), protectedCriteria(node.requirement).join(), node.breakingScenarios.length].join(':');
      case 'resource':
        return [node.id, node.level, node.category.name].join(':');
      case 'asset':
        return [node.id, node.level, node.asset.name, node.overallLevel ?? ''].join(':');
      case 'scenario':
        return [node.id, node.level, node.scenario.name].join(':');
      case 'party':
        return [node.id, node.level, node.party.name].join(':');
    }
  }),
  ...model.edges.map((edge) => edge.id),
].sort().join('|');

/** A canvas has no nodes to focus, so the same selection is offered from a list only a keyboard or a reader reaches. */
const nodeSentence = (model: RequirementsGraphModel, node: RequirementsGraphNode): string => {
  const names = (ids: ReadonlyArray<string>): string => model.nodes.filter((other) => ids.includes(other.id)).map(nodeName).join(', ');
  const name = nodeName(node);
  if (node.kind === 'requirement') {
    const party = interestedPartiesText(node.requirement.interestedParties);
    const criteria = protectedCriteria(node.requirement).map(securityCriterionLabel).join(', ');
    const targets = names(model.edges.filter((edge) => edge.source === node.id && edge.scenarioKind === undefined).map((edge) => edge.target));
    const said = [t`Requirement ${name}, owed to ${party}`, t`Protects ${criteria}`, t`Targets ${targets}`];
    if (isBroken(node)) {
      const scenarios = node.breakingScenarios.map((scenario) => scenario.name).join(', ');
      said.push(t`Broken by ${scenarios}`);
    }
    return `${said.join('. ')}.`;
  }
  if (node.kind === 'scenario') {
    const hits = names(model.edges.filter((edge) => edge.target === node.id && edge.scenarioKind === 'hits').map((edge) => edge.source));
    const breaks = names(model.edges.filter((edge) => edge.target === node.id && edge.scenarioKind === 'breaks').map((edge) => edge.source));
    const said = [t`Risk scenario ${name}`, t`Targets ${hits}`];
    if (breaks !== '') {
      said.push(t`Breaks ${breaks}`);
    }
    return `${said.join('. ')}.`;
  }
  if (node.kind === 'party') {
    const owed = names(model.edges.filter((edge) => edge.source === node.id).map((edge) => edge.target));
    return t`Interested party ${name}, owed ${owed}.`;
  }
  if (node.kind === 'resource') {
    const carriers = names(model.edges.filter((edge) => edge.source === node.id).map((edge) => edge.target));
    return carriers === '' ? t`Business resource ${name}, carried by no primary asset.` : t`Business resource ${name}, carried by ${carriers}.`;
  }
  const level = overallLevelLabel(node.overallLevel);
  const owed = names([...requirementsGraphFocus(model, node.id).nodeIds].filter((id) => id !== node.id && (isRequirementNodeId(id) || isPassThroughNodeId(id))));
  return t`${name}, overall level ${level}. Targeted by ${owed}.`;
};

const nodeCard = (model: RequirementsGraphModel, node: RequirementsGraphNode, look: GraphNodeLook): ReactNode => {
  const name = nodeName(node);
  switch (node.kind) {
    case 'requirement': {
      const targetCount = model.edges.filter((edge) => edge.source === node.id && edge.scenarioKind === undefined).length;
      const facts = requirementCardFacts(interestedPartiesText(node.requirement.interestedParties), protectedCriteria(node.requirement), isBroken(node), targetCount);
      return <GraphNodeCard title={name} subtitle={t`Requirement`} look={look} facts={facts} />;
    }
    case 'resource':
      return <GraphNodeCard title={name} subtitle={t`Business resource`} look={look} facts={[]} />;
    case 'asset':
      return <GraphNodeCard title={name} subtitle={t`Primary asset`} look={look} facts={[{ label: t`Overall level`, value: overallLevelLabel(node.overallLevel) }]} />;
    case 'scenario':
      return <GraphNodeCard title={name} subtitle={t`Risk scenario`} look={look} facts={scenarioCardFacts(node.scenario)} />;
    case 'party':
      return <GraphNodeCard title={name} subtitle={t`Interested party`} look={look} facts={[]} />;
  }
};

interface RequirementsGraphProps {
  model: RequirementsGraphModel,
  selectedId: string | null,
  onSelect: (nodeId: string | null) => void,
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
  /** What a node's context menu offers past copying its name and pinning it. */
  nodeActions?: (node: RequirementsGraphNode) => Array<ColumnGraphNodeAction>,
  fadedIds?: ReadonlySet<string>,
  hops?: FocusHops,
  onHopsChange?: (hops: FocusHops) => void,
  /** The nodes the address says the graph is centred on, and where its own focus is reported. */
  addressedFocus?: Pick<ColumnGraphFocusHopsProps, 'centres' | 'onFocusChange'>,
  imageCaption?: () => GraphImageCaption,
  toolbar?: ColumnGraphToolbarSlots<DependencyGraphView>,
  status?: ColumnGraphStatus,
}

export const RequirementsGraph: FunctionComponent<RequirementsGraphProps> = ({
  model,
  selectedId,
  onSelect,
  onPick,
  fitSignal,
  arrangement,
  instanceKey,
  isFullScreen,
  onToggleFullScreen,
  height,
  nodeActions,
  fadedIds,
  hops,
  onHopsChange,
  addressedFocus,
  imageCaption,
  toolbar,
  status,
}) => {
  const { effectiveTheme } = useTheme();
  const palette = {
    surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
    label: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
    secondary: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    border: readCanvasColor('--fds-border-elevation-subtle-soft', '#cfcdc5'),
    accent: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8'),
    requirement: readCanvasColor(REQUIREMENT_INK_PROPERTY, '#6600f5'),
    broken: readCanvasColor(BROKEN_INK_PROPERTY, '#e51e10'),
    scenario: readCanvasColor(SCENARIO_INK_PROPERTY, '#e51e10'),
    party: readCanvasColor(PARTY_INK_PROPERTY, '#d1460b'),
    level: {
      very_high: readCanvasColor(overallLevelColorProperty('very_high'), '#e51e10'),
      high: readCanvasColor(overallLevelColorProperty('high'), '#e6700f'),
      medium: readCanvasColor(overallLevelColorProperty('medium'), '#b8870a'),
      low: readCanvasColor(overallLevelColorProperty('low'), '#17ab1f'),
      none: readCanvasColor(overallLevelColorProperty(null), '#7a7c85'),
    },
  };
  const levelInk = (level: SecurityNeedLevel | null): string =>
    (level === null || level === 'not_applicable' ? palette.level.none : palette.level[level]);
  const tint = TINT_ALPHA[effectiveTheme];
  const lookOf = (node: RequirementsGraphNode): GraphNodeLook => {
    switch (node.kind) {
      case 'requirement':
        return { icon: ScrollText, color: palette.requirement };
      case 'resource':
        return { icon: Layers, color: palette.accent };
      case 'asset':
        return { icon: Building2, color: levelInk(node.overallLevel) };
      case 'scenario':
        return { icon: TriangleAlert, color: palette.scenario };
      case 'party':
        return { icon: Users, color: palette.party };
    }
  };

  const focus = selectedId !== null && model.nodes.some((node) => node.id === selectedId) ? requirementsGraphFocus(model, selectedId) : null;
  const neighbours = neighbourIndex(model.edges);
  /** With nothing selected, a node whose card is open keeps its neighbours and its own links lit and fades the rest. */
  const nodeAlpha = (node: RequirementsGraphNode, hoveredNodeId: string | null): number => (focus === null
    ? ringAlpha(isLitBeside(neighbours, hoveredNodeId, node.id) ? 1 : undefined)
    : ringAlpha(focus.nodeIds.has(node.id) ? 1 : undefined));
  const edgeAlpha = (edge: RequirementsGraphEdge, hoveredNodeId: string | null): number => (focus === null
    ? ringAlpha(hoveredNodeId === null || edge.source === hoveredNodeId || edge.target === hoveredNodeId ? 1 : undefined)
    : ringAlpha(focus.edgeIds.has(edge.id) ? 1 : undefined));

  const paintSquare = (ctx: CanvasRenderingContext2D, x: number, y: number, ink: string): void => {
    const opacity = ctx.globalAlpha;
    ctx.beginPath();
    ctx.roundRect(x - HALF_SIZE, y - HALF_SIZE, HALF_SIZE * 2, HALF_SIZE * 2, CORNER);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.globalAlpha = opacity * tint;
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink;
    ctx.stroke();
  };

  const paintCriteria = (ctx: CanvasRenderingContext2D, node: RequirementsGraphNode & { kind: 'requirement' }, x: number, top: number, unit: number): void => {
    const box = CRITERION_BOX * unit;
    const gap = CRITERION_GAP * unit;
    const protectedOnes = new Set(protectedCriteria(node.requirement));
    const left = x - (REQUIREMENT_CRITERIA.length * box + (REQUIREMENT_CRITERIA.length - 1) * gap) / 2;
    const opacity = ctx.globalAlpha;
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `600 ${SUBLABEL_TEXT * unit}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    REQUIREMENT_CRITERIA.forEach((criterion, index) => {
      const boxX = left + index * (box + gap);
      const isOn = protectedOnes.has(criterion);
      ctx.beginPath();
      ctx.roundRect(boxX, top, box, box, 3 * unit);
      if (isOn) {
        ctx.fillStyle = palette.requirement;
        ctx.globalAlpha = opacity * Math.min(1, tint * 2);
        ctx.fill();
        ctx.globalAlpha = opacity;
      } else {
        ctx.globalAlpha = opacity * UNPROTECTED_ALPHA;
        ctx.lineWidth = unit;
        ctx.strokeStyle = palette.secondary;
        ctx.stroke();
      }
      ctx.fillStyle = isOn ? palette.label : palette.secondary;
      ctx.fillText(criterionInitial(criterion), boxX + box / 2, top + box / 2 + 0.5 * unit);
      ctx.globalAlpha = opacity;
    });
  };

  const paintNode = (node: PlacedNode<RequirementsGraphNode>, ctx: CanvasRenderingContext2D, globalScale: number, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const selected = selectedId === node.id;
    const reach = node.kind === 'resource' || node.kind === 'party' ? RESOURCE_RADIUS : (node.kind === 'scenario' ? SCENARIO_REACH : HALF_SIZE);
    ctx.save();
    ctx.globalAlpha *= nodeAlpha(node, hoveredNodeId);
    if (node.kind === 'scenario') {
      if (selected) {
        paintHalo(ctx, x, y, SCENARIO_REACH, null, { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
      }
      paintScenarioNode(ctx, x, y, { ink: palette.scenario, surface: palette.surface, tint });
    } else if (selected) {
      const gap = isBroken(node) ? BROKEN_RING_GAP + BROKEN_RING_WIDTH : 0;
      paintHalo(ctx, x, y, reach + gap, node.kind === 'resource' || node.kind === 'party' ? null : CORNER + gap, { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
    }
    let caption = '';
    if (node.kind === 'requirement') {
      if (isBroken(node)) {
        const ring = HALF_SIZE + BROKEN_RING_GAP;
        ctx.beginPath();
        ctx.roundRect(x - ring, y - ring, ring * 2, ring * 2, CORNER + BROKEN_RING_GAP);
        ctx.lineWidth = BROKEN_RING_WIDTH;
        ctx.strokeStyle = palette.broken;
        ctx.stroke();
      }
      paintSquare(ctx, x, y, palette.requirement);
      paintGlyphPrimitives(ctx, REQUIREMENT_GLYPH, x, y, GLYPH_SIZE, palette.requirement);
      caption = interestedPartiesText(node.requirement.interestedParties);
    } else if (node.kind === 'resource') {
      paintTintedDisc(ctx, x, y, RESOURCE_RADIUS, palette.accent, palette.surface, tint);
      paintGlyphPrimitives(ctx, GLYPHS.layers, x, y, GLYPH_SIZE - 2, palette.accent);
      caption = t`Business resource`;
    } else if (node.kind === 'party') {
      paintTintedDisc(ctx, x, y, RESOURCE_RADIUS, palette.party, palette.surface, tint);
      paintGlyphPrimitives(ctx, PARTY_GLYPH, x, y, GLYPH_SIZE - 2, palette.party);
      caption = t`Interested party`;
    } else if (node.kind === 'asset') {
      const ink = levelInk(node.overallLevel);
      paintSquare(ctx, x, y, ink);
      paintGlyph(ctx, PRIMARY_ASSET_GLYPH, x, y, GLYPH_SIZE + 2, ink);
      caption = overallLevelLabel(node.overallLevel);
    } else {
      caption = t`Risk scenario`;
    }

    if (selected || hoveredNodeId === node.id || globalScale >= NAME_MIN_SCALE) {
      const unit = captionUnit(globalScale, selected || hoveredNodeId === node.id);
      const typeTop = paintNodeCaption(ctx, x, y + reach + (isBroken(node) ? BROKEN_RING_GAP + 7 : 7), unit, {
        name: nodeName(node),
        weight: selected ? '600' : '500',
        nameInk: selected ? palette.surface : palette.label,
        highlight: selected ? palette.accent : null,
        type: caption,
        typeInk: palette.secondary,
      });
      if (node.kind === 'requirement' && typeTop !== null) {
        const criteriaTop = typeTop + (SUBLABEL_TEXT + CAPTION_LINE_GAP) * unit;
        paintCriteria(ctx, node, x, criteriaTop, unit);
        if (isBroken(node)) {
          // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
          ctx.font = `600 ${SUBLABEL_TEXT * unit}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = palette.broken;
          ctx.fillText(t({ message: 'Broken', context: 'a requirement' }), x, criteriaTop + (CRITERION_BOX + CAPTION_LINE_GAP) * unit);
        }
      }
    }
    ctx.restore();
  };

  const paintLink = (
    edge: RequirementsGraphEdge,
    curve: Curve,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
    _route?: unknown,
    _direction?: unknown,
    pointed = false,
  ): void => {
    const focused = focus?.edgeIds.has(edge.id) === true;
    const touchesHovered = hoveredNodeId !== null && (edge.source === hoveredNodeId || edge.target === hoveredNodeId);
    const ink = linkInk(
      { width: focused ? FOCUSED_LINK_WIDTH : (edge.scenarioKind === undefined ? LINK_WIDTH : SCENARIO_LINK_WIDTH), alpha: edgeAlpha(edge, hoveredNodeId) * LINK_INK_ALPHA },
      globalScale,
      { emphasised: focused || touchesHovered, pointed },
    );
    const line = trimCurve(curve, ink.arrow?.length ?? 0, 0);
    ctx.save();
    ctx.globalAlpha *= ink.alpha;
    const chainInk = edge.chain === 'owed-to' ? palette.party : palette.secondary;
    const requirementInk = edge.chain === undefined ? palette.requirement : chainInk;
    const lineInk = edge.scenarioKind === undefined ? requirementInk : palette.scenario;
    ctx.strokeStyle = lineInk;
    ctx.fillStyle = lineInk;
    ctx.lineWidth = ink.width;
    ctx.beginPath();
    ctx.moveTo(line.start.x, line.start.y);
    ctx.bezierCurveTo(line.c1.x, line.c1.y, line.c2.x, line.c2.y, line.end.x, line.end.y);
    ctx.stroke();
    if (ink.arrow !== null) {
      paintArrowHead(ctx, curve.start, startTangent(curve), ink.arrow);
    }
    ctx.restore();
  };

  const linkLabel = (edge: RequirementsGraphEdge, _direction: unknown, hoveredNodeId: string | null, pointed = false): ColumnGraphLinkLabel | null => {
    if (!pointed && edgeAlpha(edge, hoveredNodeId) < 1) {
      return null;
    }
    if (edge.scenarioKind !== undefined) {
      return { text: edge.scenarioKind === 'breaks' ? t`breaks` : t`targets`, onPath: edge.source === selectedId || edge.target === selectedId };
    }
    if (edge.chain !== undefined) {
      return { text: edge.chain === 'owed-to' ? t`owed to` : t`depends on`, onPath: edge.source === selectedId || edge.target === selectedId };
    }
    const source = model.nodes.find((node) => node.id === edge.source);
    if (source?.kind === 'requirement') {
      const criteria = protectedCriteria(source.requirement);
      return criteria.length === 0 ? null : { text: criteriaText(criteria), onPath: edge.source === selectedId || edge.target === selectedId };
    }
    return { text: t`carried by`, onPath: edge.source === selectedId || edge.target === selectedId };
  };

  const nodeReach = (node: RequirementsGraphNode): number => {
    if (node.kind === 'resource' || node.kind === 'party') {
      return RESOURCE_RADIUS;
    }
    if (node.kind === 'scenario') {
      return SCENARIO_REACH;
    }
    return isBroken(node) ? HALF_SIZE + BROKEN_RING_GAP + BROKEN_RING_WIDTH : HALF_SIZE;
  };

  /** Under a requirement's ink: its name, party and criteria, and the broken line when it is. */
  const captionDepth = (node: RequirementsGraphNode): number => {
    if (node.kind !== 'requirement') {
      return LABEL_OFFSET + CAPTION_HEIGHT;
    }
    const criteria = CAPTION_LINE_GAP + CRITERION_BOX;
    return LABEL_OFFSET + CAPTION_HEIGHT + criteria + (isBroken(node) ? CAPTION_LINE_GAP + SUBLABEL_TEXT : 0);
  };

  const activate = (node: RequirementsGraphNode | undefined): void => {
    onSelect(node === undefined || selectedId === node.id ? null : node.id);
  };

  const focusHops: ColumnGraphFocusHopsProps = {
    value: hops,
    onChange: onHopsChange,
    options: (centreIds) => (centreIds.length > 0 && centreIds.every(isRequirementNodeId) ? requirementHopOptions() : defaultFocusHopsOptions()),
    passesThrough: isPassThroughNodeId,
    ...addressedFocus,
  };

  return (
    <ColumnGraph
      nodes={model.nodes}
      links={model.edges}
      signature={graphSignature(model)}
      columnGap={COLUMN_GAP}
      layout="free"
      focusHops={focusHops}
      nodeReach={nodeReach}
      captionDepth={captionDepth}
      minZoom={LOWEST_ZOOM}
      paintNode={paintNode}
      paintLink={paintLink}
      linkLabel={linkLabel}
      onNodeClick={activate}
      nodeCard={(node) => nodeCard(model, node, lookOf(node))}
      nodeHalo={(node) => ({ color: lookOf(node).color, corner: node.kind === 'resource' || node.kind === 'scenario' || node.kind === 'party' ? null : CORNER })}
      nodeName={nodeName}
      nodeMenu={nodeActions === undefined ? undefined : (node) => ({ name: nodeName(node), actions: nodeActions(node) })}
      followedNodeId={selectedId}
      selection={{
        current: selectedId === null ? null : { kind: 'node', id: selectedId },
        labels: elementGraphSelectionLabels(),
        onPick,
        nodeType: (node) => {
          if (node.kind === 'requirement') {
            return { id: 'requirement', label: t`Requirement` };
          }
          if (node.kind === 'scenario') {
            return { id: 'scenario', label: t`Risk scenario` };
          }
          if (node.kind === 'party') {
            return { id: 'party', label: t`Interested party` };
          }
          return node.kind === 'resource' ? { id: 'resource', label: t`Business resource` } : { id: 'asset', label: t`Primary asset` };
        },
      }}
      fitSignal={fitSignal}
      arrangement={arrangement}
      instanceKey={instanceKey}
      isFullScreen={isFullScreen}
      onToggleFullScreen={onToggleFullScreen}
      height={height}
      fadedIds={fadedIds}
      imageCaption={imageCaption}
      toolbar={toolbar}
      status={status}
      accessibleLabel={t`Graph of the requirements and the primary assets they target`}
      accessibleItems={model.nodes.map((node) => (
        <li key={node.id}>
          <button type="button" aria-pressed={selectedId === node.id} onClick={() => activate(node)} {...columnGraphNodeItem(node.id)}>
            {nodeSentence(model, node)}
          </button>
        </li>
      ))}
    />
  );
};
