import type { GlyphPrimitive } from './column-graph-paint';
import type { GraphColor, GraphNodeShape } from './graph-entity-types';
import { GLYPH_SIZE, NODE_RADIUS, paintGlyphPrimitives, readCanvasColor } from './column-graph-paint';

export type GraphTheme = 'light' | 'dark';

/** Graph units: a disc, a primary asset's square and a scenario's diamond, as every graph has drawn them. */
export const SHAPE_HALF_SIZE: Record<GraphNodeShape, number> = { disc: NODE_RADIUS, square: 23, diamond: 25 };
const SQUARE_CORNER = 9;
const DIAMOND_CORNER = 6;
const GLYPH_OFFSET: Record<GraphNodeShape, number> = { disc: 0, square: 2, diamond: -2 };
/** Off the outline, so the ring reads as an attribute and never as the type's own border. */
export const RING_GAP = 2.5;
export const RING_WIDTH = 3;
const OUTLINE_WIDTH = 2;
const DASH = [4, 3];

/* In screen pixels, so the badges read at any zoom. */
const BADGE_SIZE_PX = 15;
const BADGE_GAP_PX = 4;
const BADGE_OFFSET_PX = 5;
const BADGE_STROKE = 2.25;
const PILL_HEIGHT_PX = 14;
const PILL_MIN_WIDTH_PX = 16;
const PILL_PADDING_PX = 4;
const PILL_TEXT_PX = 10;
const DOT_RADIUS_PX = 4;

const isThemed = (color: GraphColor): color is { light: GraphColor, dark: GraphColor } => typeof color === 'object' && 'light' in color;

/** The colour a canvas paints, read from the document for a token. */
export const resolveGraphColor = (color: GraphColor, theme: GraphTheme): string => {
  if (typeof color === 'string') {
    return color;
  }
  if (isThemed(color)) {
    return resolveGraphColor(color[theme], theme);
  }
  return readCanvasColor(color.property, color.fallback);
};

/** The colour a style attribute takes, a token staying a variable so it follows the theme. */
export const cssGraphColor = (color: GraphColor, theme: GraphTheme): string => {
  if (typeof color === 'string') {
    return color;
  }
  if (isThemed(color)) {
    return cssGraphColor(color[theme], theme);
  }
  // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy
  return `var(${color.property}, ${color.fallback})`;
};

/** How far a node's ink reaches from its centre: where a line touching it stops, and its halo and caption start. */
export const entityReach = (shape: GraphNodeShape, scale: number, ringed: boolean): number =>
  SHAPE_HALF_SIZE[shape] * scale + (ringed ? RING_GAP + RING_WIDTH : 0);

/** The corner a square halo takes; `null` for a round one. */
export const shapeCorner = (shape: GraphNodeShape, scale = 1): number | null => (shape === 'square' ? SQUARE_CORNER * scale : null);

const traceShape = (ctx: CanvasRenderingContext2D, shape: GraphNodeShape, x: number, y: number, half: number, cornerGrowth = 0): void => {
  ctx.beginPath();
  if (shape === 'disc') {
    ctx.arc(x, y, half, 0, Math.PI * 2);
  } else if (shape === 'square') {
    ctx.roundRect(x - half, y - half, half * 2, half * 2, SQUARE_CORNER + cornerGrowth);
  } else {
    // A path keeps the transform it was traced under, so the diamond outlives the rotation.
    const side = half / Math.SQRT2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.roundRect(-side, -side, side * 2, side * 2, DIAMOND_CORNER + cornerGrowth / Math.SQRT2);
    ctx.restore();
  }
};

export interface EntityInk {
  shape: GraphNodeShape,
  glyph: ReadonlyArray<GlyphPrimitive>,
  color: string,
  surface: string,
  tint: number,
  /** Times the shape's own size. */
  scale: number,
  /** The ring's resolved colour, `null` for none. */
  ring: string | null,
  /** Outlines a node standing for more than the reader sees of it. */
  dashed?: boolean,
}

/** The surface, the type's colour laid over it as a tint, its outline and glyph, then the ring. */
export const paintEntityNode = (ctx: CanvasRenderingContext2D, x: number, y: number, ink: EntityInk): void => {
  const half = SHAPE_HALF_SIZE[ink.shape] * ink.scale;
  const opacity = ctx.globalAlpha;
  traceShape(ctx, ink.shape, x, y, half);
  ctx.fillStyle = ink.surface;
  ctx.fill();
  ctx.fillStyle = ink.color;
  ctx.globalAlpha = opacity * ink.tint;
  ctx.fill();
  ctx.globalAlpha = opacity;
  ctx.setLineDash(ink.dashed === true ? DASH : []);
  ctx.lineWidth = OUTLINE_WIDTH;
  ctx.strokeStyle = ink.color;
  ctx.stroke();
  ctx.setLineDash([]);
  paintGlyphPrimitives(ctx, ink.glyph, x, y, (GLYPH_SIZE + GLYPH_OFFSET[ink.shape]) * ink.scale, ink.color);
  if (ink.ring !== null) {
    const offset = RING_GAP + RING_WIDTH / 2;
    traceShape(ctx, ink.shape, x, y, half + offset, offset);
    ctx.lineWidth = RING_WIDTH;
    ctx.strokeStyle = ink.ring;
    ctx.stroke();
  }
};

/** A node the engine draws for no entity: the surface and a dashed outline round a glyph. */
export const paintTechnicalNode = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  glyph: ReadonlyArray<GlyphPrimitive>,
  ink: { outline: string, glyph: string, surface: string, glyphSize: number },
): void => {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = ink.surface;
  ctx.fill();
  ctx.setLineDash(DASH);
  ctx.lineWidth = OUTLINE_WIDTH;
  ctx.strokeStyle = ink.outline;
  ctx.stroke();
  ctx.setLineDash([]);
  paintGlyphPrimitives(ctx, glyph, x, y, ink.glyphSize, ink.glyph);
};

export interface BadgeInk {
  glyph?: ReadonlyArray<GlyphPrimitive>,
  value?: string | number,
  color: string,
}

/** Left to right in a row over the node, centred, then the "+N" of those left out. */
export const paintBadgeRow = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  reach: number,
  badges: ReadonlyArray<BadgeInk>,
  more: number,
  globalScale: number,
  inks: { pillText: string, surface: string, neutral: string },
): void => {
  if (badges.length === 0 && more === 0) {
    return;
  }
  const screenPx = 1 / globalScale;
  // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
  ctx.font = `700 ${PILL_TEXT_PX * screenPx}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const pillWidth = (text: string): number => Math.max(PILL_MIN_WIDTH_PX * screenPx, ctx.measureText(text).width + PILL_PADDING_PX * 2 * screenPx);
  const moreText = `+${more}`;
  const widths = [
    ...badges.map((badge) => (badge.value === undefined ? BADGE_SIZE_PX * screenPx : pillWidth(String(badge.value)))),
    ...(more > 0 ? [pillWidth(moreText)] : []),
  ];
  const gap = BADGE_GAP_PX * screenPx;
  const rowWidth = widths.reduce((total, width) => total + width, 0) + gap * (widths.length - 1);
  const centreY = y - reach - BADGE_OFFSET_PX * screenPx - (BADGE_SIZE_PX * screenPx) / 2;
  const pillHeight = PILL_HEIGHT_PX * screenPx;
  let left = x - rowWidth / 2;
  badges.forEach((badge, index) => {
    const width = widths[index] ?? 0;
    const centreX = left + width / 2;
    if (badge.value !== undefined) {
      ctx.beginPath();
      ctx.roundRect(left, centreY - pillHeight / 2, width, pillHeight, pillHeight / 2);
      ctx.fillStyle = badge.color;
      ctx.fill();
      ctx.fillStyle = inks.pillText;
      ctx.fillText(String(badge.value), centreX, centreY);
    } else if (badge.glyph === undefined) {
      ctx.beginPath();
      ctx.arc(centreX, centreY, DOT_RADIUS_PX * screenPx, 0, Math.PI * 2);
      ctx.fillStyle = badge.color;
      ctx.fill();
    } else {
      paintGlyphPrimitives(ctx, badge.glyph, centreX, centreY, BADGE_SIZE_PX * screenPx, badge.color, BADGE_STROKE);
    }
    left += width + gap;
  });
  if (more > 0) {
    const width = widths[widths.length - 1] ?? 0;
    ctx.beginPath();
    ctx.roundRect(left, centreY - pillHeight / 2, width, pillHeight, pillHeight / 2);
    ctx.fillStyle = inks.surface;
    ctx.fill();
    ctx.lineWidth = screenPx;
    ctx.strokeStyle = inks.neutral;
    ctx.stroke();
    ctx.fillStyle = inks.neutral;
    ctx.fillText(moreText, left + width / 2, centreY);
  }
};
