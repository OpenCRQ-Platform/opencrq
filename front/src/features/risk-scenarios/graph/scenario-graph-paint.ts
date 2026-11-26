import type { GlyphPrimitive } from '../../../components/shared/column-graph-paint';
import { GLYPH_SIZE, paintGlyphPrimitives } from '../../../components/shared/column-graph-paint';

/* eslint-disable lingui/no-unlocalized-strings -- SVG path data and a CSS property name, not copy */
/** Lucide's `triangle-alert`, on its own 24x24 box (`lucide-react`, ISC). */
export const SCENARIO_GLYPH: Array<GlyphPrimitive> = [
  { shape: 'path', d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' },
  { shape: 'path', d: 'M12 9v4' },
  { shape: 'path', d: 'M12 17h.01' },
];
/** The alert colour: the scenario node and the lines that break a requirement are drawn in it. */
export const SCENARIO_INK_PROPERTY = '--fds-color-feedback-error-primary';
/* eslint-enable lingui/no-unlocalized-strings */

/** Half the diagonal of the diamond a scenario is drawn as, in graph units: the reach a halo and a caption keep clear of. */
export const SCENARIO_REACH = 25;
const SCENARIO_HALF_SIDE = SCENARIO_REACH / Math.SQRT2;
const SCENARIO_CORNER = 6;
export const SCENARIO_LINK_WIDTH = 1.4;

interface ScenarioNodeInk {
  ink: string,
  surface: string,
  tint: number,
}

/** A tinted diamond with the alert glyph, where a primary asset is a square and a business resource a disc. */
export const paintScenarioNode = (ctx: CanvasRenderingContext2D, x: number, y: number, { ink, surface, tint }: ScenarioNodeInk): void => {
  const opacity = ctx.globalAlpha;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.beginPath();
  ctx.roundRect(-SCENARIO_HALF_SIDE, -SCENARIO_HALF_SIDE, SCENARIO_HALF_SIDE * 2, SCENARIO_HALF_SIDE * 2, SCENARIO_CORNER);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.globalAlpha = opacity * tint;
  ctx.fill();
  ctx.globalAlpha = opacity;
  ctx.lineWidth = 2;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.restore();
  paintGlyphPrimitives(ctx, SCENARIO_GLYPH, x, y, GLYPH_SIZE - 2, ink);
};
