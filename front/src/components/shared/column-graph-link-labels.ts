import type { Box } from './column-graph-geometry';
import type { LinkLabelRequest, PlacedLinkLabel } from './column-graph-link-labels-utils';
import { placeLinkLabels } from './column-graph-link-labels-utils';

export interface LinkLabelInk {
  /** The canvas's own colour, which haloes the text so the line under it never cuts it. */
  background: string,
  emphasised: string,
  plain: string,
}

const LABEL_WEIGHT = 500;
const HALO_SCALE = 0.5;

/** The labels of the links, over everything the frame drew, each placed by `placeLinkLabels`. */
export const paintLinkLabels = (
  ctx: CanvasRenderingContext2D,
  requests: ReadonlyArray<LinkLabelRequest>,
  size: number,
  obstacles: ReadonlyArray<Box>,
  ink: LinkLabelInk,
): Array<PlacedLinkLabel> => {
  if (requests.length === 0) {
    return [];
  }
  ctx.save();
  // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
  ctx.font = `${LABEL_WEIGHT} ${size}px sans-serif`;
  const placed = placeLinkLabels(requests, (text) => ctx.measureText(text).width, size, obstacles);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * HALO_SCALE;
  for (const { text, priority, spot } of placed) {
    ctx.save();
    ctx.translate(spot.x, spot.y);
    ctx.rotate(spot.angle);
    ctx.strokeStyle = ink.background;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = priority > 0 ? ink.emphasised : ink.plain;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
  return placed;
};
