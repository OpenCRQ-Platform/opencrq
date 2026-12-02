import { t } from '@lingui/core/macro';
import { Shapes } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ColumnGraphNodeAction } from './column-graph';
import type { ColumnGraphLegendSection } from './column-graph-legend';
import type { GraphBadge } from './graph-badges';
import type { GraphColor, GraphEntityNode, GraphFact, ResolvedEntity } from './graph-entity-types';
import type { GraphTheme } from './graph-entity-paint';
import type { GraphActionContext } from './graph-node-actions';
import type { GraphNodeLook } from './graph-node-card';
import { TINT_ALPHA } from './column-graph-paint';
import { badgeColor, badgesOfNode, drawnBadges } from './graph-badges';
import { entityScaleStep, graphEntityType, resolveEntity } from './graph-entity-types';
import { entityReach, paintBadgeRow, paintEntityNode, resolveGraphColor, RING_GAP, RING_WIDTH, SHAPE_HALF_SIZE, shapeCorner } from './graph-entity-paint';
import { graphNodeActionsFor } from './graph-node-actions';
import { GraphEntityTypeSwatch } from './graph-entity-swatch';
import { GraphNodeCard } from './graph-node-card';

export interface EntityPaintOptions {
  /** Times the shape's own size. */
  scale?: number,
  globalScale: number,
  /** Outlines a node standing for more than the reader sees of it. */
  dashed?: boolean,
}

/** What a graph paints an entity with: the registries read once per node and render, the colours once per theme. */
export interface EntityPainter {
  entity: (node: GraphEntityNode) => ResolvedEntity | null,
  badges: (node: GraphEntityNode) => ReadonlyArray<GraphBadge>,
  ink: (color: GraphColor) => string,
  /** Its shape's half size times `scale`, its ring included. */
  reach: (node: GraphEntityNode, scale?: number) => number,
  /** The corner a square halo round the node takes, its ring included; `null` for a round one. */
  corner: (node: GraphEntityNode, scale?: number) => number | null,
  look: (node: GraphEntityNode) => GraphNodeLook,
  /** The step of a size scale the node stands on, as a factor: 1 without one. */
  sizeOf: (node: GraphEntityNode, scaleId: string | null) => number,
  paint: (ctx: CanvasRenderingContext2D, x: number, y: number, node: GraphEntityNode, options: EntityPaintOptions) => void,
}

interface PainterInks {
  surface: string,
  /** The text of a badge's pill. */
  pillText: string,
  /** A "+N" marker and a node of a type no feature registered. */
  neutral: string,
}

const keyOf = (node: GraphEntityNode): string => `${node.type}|${node.id}`;

/**
 * Made once a render: an entity's data only changes with a new model, so its resolution is kept by
 * id, and a token's colour is read from the document once per theme.
 */
export const createEntityPainter = (theme: GraphTheme, inks: PainterInks): EntityPainter => {
  const entities = new Map<string, ResolvedEntity | null>();
  const nodeBadges = new Map<string, ReadonlyArray<GraphBadge>>();
  const colors = new Map<string, string>();
  const ink = (color: GraphColor): string => {
    const key = typeof color === 'string' ? color : JSON.stringify(color);
    const known = colors.get(key);
    if (known !== undefined) {
      return known;
    }
    const resolved = resolveGraphColor(color, theme);
    colors.set(key, resolved);
    return resolved;
  };
  const entity = (node: GraphEntityNode): ResolvedEntity | null => {
    const key = keyOf(node);
    if (!entities.has(key)) {
      entities.set(key, resolveEntity(node));
    }
    return entities.get(key) ?? null;
  };
  const badges = (node: GraphEntityNode): ReadonlyArray<GraphBadge> => {
    const key = keyOf(node);
    const known = nodeBadges.get(key);
    if (known !== undefined) {
      return known;
    }
    const found = badgesOfNode(node);
    nodeBadges.set(key, found);
    return found;
  };
  const reach = (node: GraphEntityNode, scale = 1): number => {
    const resolved = entity(node);
    return resolved === null ? SHAPE_HALF_SIZE.disc * scale : entityReach(resolved.look.shape, scale, resolved.ring !== null);
  };
  const corner = (node: GraphEntityNode, scale = 1): number | null => {
    const resolved = entity(node);
    const own = resolved === null ? null : shapeCorner(resolved.look.shape, scale);
    return own === null || resolved?.ring === null ? own : own + RING_GAP + RING_WIDTH;
  };
  const look = (node: GraphEntityNode): GraphNodeLook => {
    const resolved = entity(node);
    return resolved === null ? { icon: Shapes, color: inks.neutral } : { icon: resolved.look.icon, color: ink(resolved.look.color) };
  };
  return {
    entity,
    badges,
    ink,
    reach,
    corner,
    look,
    sizeOf: (node, scaleId) => (scaleId === null ? 1 : entityScaleStep(node, scaleId)?.size ?? 1),
    paint: (ctx, x, y, node, { scale = 1, globalScale, dashed }) => {
      const resolved = entity(node);
      if (resolved === null) {
        return;
      }
      paintEntityNode(ctx, x, y, {
        shape: resolved.look.shape,
        glyph: resolved.look.glyph,
        color: ink(resolved.look.color),
        surface: inks.surface,
        tint: TINT_ALPHA[theme],
        scale,
        ring: resolved.ring?.color === undefined ? null : ink(resolved.ring.color),
        dashed,
      });
      const { drawn, more } = drawnBadges(badges(node));
      paintBadgeRow(ctx, x, y, reach(node, scale), drawn.map((badge) => ({ glyph: badge.glyph, value: badge.value, color: ink(badgeColor(badge)) })), more, globalScale, {
        pillText: inks.pillText,
        surface: inks.surface,
        neutral: inks.neutral,
      });
    },
  };
};

interface EntityCardOptions {
  /** What the graph adds about the node on its own drawing, after the type's facts. */
  facts?: ReadonlyArray<GraphFact>,
  children?: ReactNode,
}

/** The hover card of an entity: its type's name and facts, the labels of its badges, then what the graph adds. */
export const entityCard = (painter: EntityPainter, node: GraphEntityNode, { facts = [], children }: EntityCardOptions = {}): ReactNode => {
  const resolved = painter.entity(node);
  if (resolved === null) {
    return null;
  }
  const badges = painter.badges(node);
  return (
    <GraphNodeCard title={resolved.name} subtitle={resolved.type.label()} look={painter.look(node)} facts={[...resolved.type.facts(node.data), ...facts]}>
      {badges.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {badges.map((badge) => <li key={badge.key}>{badge.label}</li>)}
        </ul>
      )}
      {children}
    </GraphNodeCard>
  );
};

/** The registered actions of the node's type, as the engine's menu takes them. */
export const registeredNodeActions = (node: GraphEntityNode, context: GraphActionContext | undefined): Array<ColumnGraphNodeAction> => (context === undefined
  ? []
  : graphNodeActionsFor(node, context).map((action) => ({
    id: action.id,
    label: action.label(),
    icon: <action.icon className="size-4" />,
    onSelect: () => action.onSelect(node, context),
    disabledReason: action.disabledReason?.(node, context),
  })));

/** The legend's Types section: one row per registered type drawn, in its look, counted. */
export const entityTypesLegendSection = (nodes: Iterable<Pick<GraphEntityNode, 'type'>>): ColumnGraphLegendSection => {
  const counts = new Map<string, number>();
  for (const { type } of nodes) {
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return {
    id: 'types',
    title: t`Types`,
    rows: [...counts].flatMap(([type, count]) => {
      const registered = graphEntityType(type);
      return registered === undefined ? [] : [{ id: type, label: registered.label(), swatch: <GraphEntityTypeSwatch type={type} />, count }];
    }),
  };
};
