import type { Box } from './column-graph-geometry';

/** A rectangle over the canvas, in its own pixels from its top left corner. */
export interface ScreenRect {
  left: number,
  top: number,
  right: number,
  bottom: number,
}

/** A box whose centre sits `offsetY` graph units below its point, scaled as the box is, not as the points are. */
export type FitBox = Box & { offsetY?: number };

/** A zoom, and the graph point shown at the centre of the canvas. */
export interface Frame {
  zoom: number,
  x: number,
  y: number,
}

interface Insets {
  left: number,
  top: number,
  right: number,
  bottom: number,
}

export interface FrameOptions {
  /** Screen pixels kept between the boxes and the edge of the room left to them. */
  padding: number,
  minZoom: number,
  maxZoom: number,
  /**
   * Screen pixels one graph unit of a box's half size takes at a zoom: the zoom itself for ink drawn
   * to scale, more past the zoom where a label stops shrinking.
   */
  boxScale: (zoom: number) => number,
}

const NO_INSETS: Insets = { left: 0, top: 0, right: 0, bottom: 0 };
const PANEL_GAP = 8;
const SEARCH_STEPS = 30;
const ZOOM_TIE = 1e-6;

/** A panel is cleared by keeping the drawing beside it, or above or below it. */
const clearancesOf = (panel: ScreenRect, size: { width: number, height: number }): Array<Partial<Insets>> => {
  const nearLeft = (panel.left + panel.right) / 2 < size.width / 2;
  const nearTop = (panel.top + panel.bottom) / 2 < size.height / 2;
  return [
    nearLeft ? { left: panel.right + PANEL_GAP } : { right: size.width - panel.left + PANEL_GAP },
    nearTop ? { top: panel.bottom + PANEL_GAP } : { bottom: size.height - panel.top + PANEL_GAP },
  ];
};

const merge = (insets: Insets, extra: Partial<Insets>): Insets => ({
  left: Math.max(insets.left, extra.left ?? 0),
  top: Math.max(insets.top, extra.top ?? 0),
  right: Math.max(insets.right, extra.right ?? 0),
  bottom: Math.max(insets.bottom, extra.bottom ?? 0),
});

/** The screen extent of the boxes at `zoom`, about the graph origin. */
const extentAt = (boxes: ReadonlyArray<FitBox>, zoom: number, scale: number): ScreenRect => {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const box of boxes) {
    const centreY = box.y * zoom + (box.offsetY ?? 0) * scale;
    left = Math.min(left, box.x * zoom - box.halfWidth * scale);
    right = Math.max(right, box.x * zoom + box.halfWidth * scale);
    top = Math.min(top, centreY - box.halfHeight * scale);
    bottom = Math.max(bottom, centreY + box.halfHeight * scale);
  }
  return { left, top, right, bottom };
};

const frameWithin = (boxes: ReadonlyArray<FitBox>, size: { width: number, height: number }, insets: Insets, options: FrameOptions): Frame => {
  const roomWidth = size.width - insets.left - insets.right - options.padding * 2;
  const roomHeight = size.height - insets.top - insets.bottom - options.padding * 2;
  const fits = (zoom: number): boolean => {
    const extent = extentAt(boxes, zoom, options.boxScale(zoom));
    return extent.right - extent.left <= roomWidth && extent.bottom - extent.top <= roomHeight;
  };
  let zoom = options.minZoom;
  if (fits(options.maxZoom)) {
    zoom = options.maxZoom;
  } else if (fits(options.minZoom)) {
    let low = options.minZoom;
    let high = options.maxZoom;
    for (let step = 0; step < SEARCH_STEPS; step += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) {
        low = middle;
      } else {
        high = middle;
      }
    }
    zoom = low;
  }
  const extent = extentAt(boxes, zoom, options.boxScale(zoom));
  return {
    zoom,
    x: ((extent.left + extent.right) / 2 - (insets.left - insets.right) / 2) / zoom,
    y: ((extent.top + extent.bottom) / 2 - (insets.top - insets.bottom) / 2) / zoom,
  };
};

/** Each way of clearing every panel that shows, a panel no way clears being left out. */
const clearancesCombinations = (size: { width: number, height: number }, panels: ReadonlyArray<ScreenRect>, padding: number): Array<Insets> => {
  const leavesRoom = (insets: Insets): boolean =>
    size.width - insets.left - insets.right - padding * 2 > 0 && size.height - insets.top - insets.bottom - padding * 2 > 0;
  const shown = panels.filter((panel) => panel.right > panel.left && panel.bottom > panel.top
    && panel.right > 0 && panel.bottom > 0 && panel.left < size.width && panel.top < size.height);
  return shown.reduce<Array<Insets>>((all, panel) => {
    const cleared = all.flatMap((insets) => clearancesOf(panel, size).map((clearance) => merge(insets, clearance))).filter(leavesRoom);
    return cleared.length > 0 ? cleared : all;
  }, [NO_INSETS]);
};

const areaLeftBy = (size: { width: number, height: number }, insets: Insets): number =>
  (size.width - insets.left - insets.right) * (size.height - insets.top - insets.bottom);

/**
 * The largest zoom, and its centre, that shows every box whole clear of the panels laid over the
 * canvas. Each panel is cleared either beside it or above or below it, and the combination giving the
 * largest zoom wins, the one leaving the most room on a tie, so a wide drawing passes above a low
 * toolbar and a tall one beside it. A combination leaving no room is never chosen, and a panel no
 * combination clears is left out. `null` with no box.
 */
export const frameBoxes = (
  boxes: ReadonlyArray<FitBox>,
  size: { width: number, height: number },
  panels: ReadonlyArray<ScreenRect>,
  options: FrameOptions,
): Frame | null => {
  if (boxes.length === 0) {
    return null;
  }
  return clearancesCombinations(size, panels, options.padding)
    .map((insets) => ({ frame: frameWithin(boxes, size, insets, options), area: areaLeftBy(size, insets) }))
    .reduce((best, candidate) => {
      const better = candidate.frame.zoom > best.frame.zoom + ZOOM_TIE || (candidate.frame.zoom >= best.frame.zoom - ZOOM_TIE && candidate.area > best.area);
      return better ? candidate : best;
    }).frame;
};

/**
 * Whether the boxes, seen at `view`, all stand in the room one way of clearing the panels leaves,
 * `options.padding` from its edges.
 */
export const boxesClearAt = (
  boxes: ReadonlyArray<FitBox>,
  view: Frame,
  size: { width: number, height: number },
  panels: ReadonlyArray<ScreenRect>,
  options: Pick<FrameOptions, 'padding' | 'boxScale'>,
): boolean => {
  const extent = extentAt(boxes, view.zoom, options.boxScale(view.zoom));
  const shiftX = size.width / 2 - view.x * view.zoom;
  const shiftY = size.height / 2 - view.y * view.zoom;
  return clearancesCombinations(size, panels, options.padding).some((insets) =>
    extent.left + shiftX >= insets.left + options.padding
    && extent.right + shiftX <= size.width - insets.right - options.padding
    && extent.top + shiftY >= insets.top + options.padding
    && extent.bottom + shiftY <= size.height - insets.bottom - options.padding);
};

/**
 * Whether any of the points, in canvas pixels, lies outside the canvas kept `margin` from its edges
 * or under a panel laid over it, which is to say out of the reader's sight.
 */
export const anyPointOutOfSight = (
  points: ReadonlyArray<{ x: number, y: number }>,
  size: { width: number, height: number },
  panels: ReadonlyArray<ScreenRect>,
  margin: number,
): boolean => points.some((point) => {
  const outside = point.x < margin || point.x > size.width - margin || point.y < margin || point.y > size.height - margin;
  return outside || panels.some((panel) => point.x >= panel.left && point.x <= panel.right && point.y >= panel.top && point.y <= panel.bottom);
});

/**
 * Identifies the set of nodes a drawing holds, whatever their order, so a view kept for one drawing
 * is not restored on another: a zoom made for a part of a graph crops the whole of it.
 */
export const nodeSetDigest = (ids: ReadonlyArray<string>): string => {
  let hash = 0x811c9dc5;
  for (const char of [...ids].sort().join('\n')) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  }
  return `${ids.length}:${hash.toString(16)}`;
};

/** A view kept without the digest of its drawing, as before the digest existed, never applies. */
export const keptViewApplies = (keptDigest: string | undefined, digest: string): boolean => keptDigest === digest;

/**
 * The box a node takes in the fit: its caller's own, else its ink with the widest name drawn under it.
 * `captionAllowance` is the room under the ink, in graph units, kept for that name.
 */
export const fitBoxOf = (
  point: { x: number, y: number },
  reach: number,
  box: { halfWidth: number, halfHeight: number } | undefined,
  nameWidth: number,
  captionAllowance: number,
): FitBox => (box === undefined
  ? { x: point.x, y: point.y, offsetY: captionAllowance / 2, halfWidth: Math.max(reach, nameWidth / 2), halfHeight: reach + captionAllowance / 2 }
  : { x: point.x, y: point.y, ...box });

/** How far the furthest of the points moved, for two readings of the same points in the same order. */
export const largestMove = (before: ReadonlyArray<{ x: number, y: number }>, after: ReadonlyArray<{ x: number, y: number }>): number =>
  before.reduce((largest, point, index) => {
    const next = after[index];
    return next === undefined ? largest : Math.max(largest, Math.hypot(next.x - point.x, next.y - point.y));
  }, 0);
