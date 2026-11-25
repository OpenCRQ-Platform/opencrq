import type { Box, Point } from './column-graph-geometry';
import { readCanvasColor, TINT_ALPHA } from './column-graph-paint';

export type GraphLegendSwatch =
  | { kind: 'disc', color: string }
  | { kind: 'square', color: string }
  | { kind: 'dot', color: string }
  | { kind: 'line', color: string, dashed?: boolean, width?: number, alpha?: number };

export interface GraphImageLegendEntry {
  label: string,
  swatch: GraphLegendSwatch,
  count?: number,
}

export interface GraphImageLegendSection {
  title: string,
  entries: Array<GraphImageLegendEntry>,
}

/** What an exported image says around the drawing, so it reads on its own in a report. */
export interface GraphImageCaption {
  title: string,
  /** Under the title, one per line: the totals and, for a blast radius, its summary. */
  lines: Array<string>,
  legend: Array<GraphImageLegendSection>,
}

export interface GraphImagePalette {
  background: string,
  surface: string,
  text: string,
  textSecondary: string,
  /** The opacity a node's colour is laid over the surface at, as the graph paints it. */
  tintAlpha: number,
}

export interface GraphImageDrawing {
  /** Graph units: every box something is painted in, names and rings included. */
  boxes: ReadonlyArray<Box>,
  /**
   * Paints the whole drawing in graph units into a context already scaled. `globalScale` is the zoom
   * the painters size their screen-pixel marks and their text floor by; `screenToGraph` maps an image
   * pixel back to graph units, for a painter that anchors something to the frame.
   */
  paint: (ctx: CanvasRenderingContext2D, globalScale: number, screenToGraph: (x: number, y: number) => Point) => void,
}

const MAX_SIDE = 8000;
/**
 * Image pixels per graph unit at most: the painters see the zoom of one, drawn at twice the
 * resolution, so the image reads as the graph does on screen and stays sharp when printed.
 */
const PIXELS_PER_UNIT = 2;
const DRAWING_MARGIN = 24;
const PADDING = 48;
const TITLE_PX = 40;
const LINE_PX = 26;
const HEADER_GAP = 32;
const LEGEND_WIDTH = 520;
const LEGEND_GAP = 48;
const LEGEND_TITLE_PX = 26;
const LEGEND_TEXT_PX = 24;
const LEGEND_ROW = 44;
const LEGEND_SECTION_GAP = 24;
const SWATCH = 22;
// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font family, not copy
const FONT = '"IBM Plex Sans", sans-serif';
const font = (weight: number, px: number): string => `${weight} ${px}px ${FONT}`;

export interface GraphImageBounds {
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
}

export const drawingBounds = (boxes: ReadonlyArray<Box>): GraphImageBounds | null => {
  const finite = boxes.filter((box) => Number.isFinite(box.x) && Number.isFinite(box.y));
  if (finite.length === 0) {
    return null;
  }
  return {
    minX: Math.min(...finite.map((box) => box.x - box.halfWidth)) - DRAWING_MARGIN,
    minY: Math.min(...finite.map((box) => box.y - box.halfHeight)) - DRAWING_MARGIN,
    maxX: Math.max(...finite.map((box) => box.x + box.halfWidth)) + DRAWING_MARGIN,
    maxY: Math.max(...finite.map((box) => box.y + box.halfHeight)) + DRAWING_MARGIN,
  };
};

const legendHeight = (legend: ReadonlyArray<GraphImageLegendSection>): number =>
  legend.reduce((height, section) => height + LEGEND_ROW + section.entries.length * LEGEND_ROW + LEGEND_SECTION_GAP, 0);

/**
 * The pixels per graph unit the drawing is painted at: `PIXELS_PER_UNIT`, lowered until the image,
 * legend and header included, fits `MAX_SIDE` on each side.
 */
export const imageScale = (bounds: GraphImageBounds, headerHeight: number, legendColumnHeight: number): number => {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const roomX = MAX_SIDE - PADDING * 2 - LEGEND_GAP - LEGEND_WIDTH - 1;
  const roomY = MAX_SIDE - PADDING * 2 - headerHeight - 1;
  const scale = Math.min(PIXELS_PER_UNIT, roomX / spanX, roomY / spanY);
  return legendColumnHeight > roomY ? Math.min(scale, roomY / spanY) : scale;
};

const paintSwatch = (ctx: CanvasRenderingContext2D, swatch: GraphLegendSwatch, x: number, y: number, palette: GraphImagePalette): void => {
  ctx.save();
  if (swatch.kind === 'line') {
    ctx.globalAlpha = swatch.alpha ?? 1;
    ctx.strokeStyle = swatch.color;
    ctx.lineWidth = (swatch.width ?? 1.6) * 2;
    if (swatch.dashed === true) {
      ctx.setLineDash([8, 6]);
    }
    ctx.beginPath();
    ctx.moveTo(x - SWATCH, y);
    ctx.lineTo(x + SWATCH, y);
    ctx.stroke();
  } else if (swatch.kind === 'dot') {
    ctx.fillStyle = swatch.color;
    ctx.beginPath();
    ctx.arc(x, y, SWATCH / 3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const half = SWATCH / 2;
    ctx.beginPath();
    if (swatch.kind === 'disc') {
      ctx.arc(x, y, half, 0, Math.PI * 2);
    } else {
      ctx.roundRect(x - half, y - half, SWATCH, SWATCH, 5);
    }
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.globalAlpha = palette.tintAlpha;
    ctx.fillStyle = swatch.color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = swatch.color;
    ctx.stroke();
  }
  ctx.restore();
};

/**
 * The whole drawing, not the part on screen, on a canvas sized for a report: the title, the date and
 * the totals above it, the legend beside it. `null` when nothing is placed yet or no canvas is to be had.
 */
export const renderGraphImage = (
  drawing: GraphImageDrawing,
  caption: GraphImageCaption,
  date: string,
  palette: GraphImagePalette,
  createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
): HTMLCanvasElement | null => {
  const bounds = drawingBounds(drawing.boxes);
  if (bounds === null) {
    return null;
  }
  const lines = [date, ...caption.lines];
  const headerHeight = TITLE_PX + lines.length * LINE_PX * 1.4 + HEADER_GAP;
  const legendColumn = legendHeight(caption.legend);
  const scale = imageScale(bounds, headerHeight, legendColumn);
  const drawingWidth = Math.ceil((bounds.maxX - bounds.minX) * scale);
  const drawingHeight = Math.ceil((bounds.maxY - bounds.minY) * scale);
  const hasLegend = caption.legend.length > 0;
  const width = PADDING * 2 + drawingWidth + (hasLegend ? LEGEND_GAP + LEGEND_WIDTH : 0);
  const height = Math.min(MAX_SIDE, PADDING * 2 + headerHeight + Math.max(drawingHeight, hasLegend ? legendColumn : 0));
  const canvas = createCanvas();
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }

  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.text;
  ctx.font = font(600, TITLE_PX);
  ctx.fillText(caption.title, PADDING, PADDING);
  ctx.font = font(400, LINE_PX);
  ctx.fillStyle = palette.textSecondary;
  lines.forEach((line, index) => ctx.fillText(line, PADDING, PADDING + TITLE_PX * 1.3 + index * LINE_PX * 1.4));

  const originX = PADDING - bounds.minX * scale;
  const originY = PADDING + headerHeight - bounds.minY * scale;
  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(scale, scale);
  drawing.paint(ctx, Math.min(1, scale), (x, y) => ({ x: (x - originX) / scale, y: (y - originY) / scale }));
  ctx.restore();

  if (hasLegend) {
    const left = PADDING + drawingWidth + LEGEND_GAP;
    let top = PADDING + headerHeight;
    ctx.textBaseline = 'middle';
    for (const section of caption.legend) {
      ctx.textAlign = 'left';
      ctx.fillStyle = palette.text;
      ctx.font = font(600, LEGEND_TITLE_PX);
      ctx.fillText(section.title, left, top + LEGEND_ROW / 2);
      top += LEGEND_ROW;
      for (const entry of section.entries) {
        const middle = top + LEGEND_ROW / 2;
        paintSwatch(ctx, entry.swatch, left + SWATCH, middle, palette);
        ctx.textAlign = 'left';
        ctx.fillStyle = palette.text;
        ctx.font = font(400, LEGEND_TEXT_PX);
        ctx.fillText(entry.label, left + SWATCH * 3, middle, LEGEND_WIDTH - SWATCH * 3 - 80);
        if (entry.count !== undefined) {
          ctx.textAlign = 'right';
          ctx.fillStyle = palette.textSecondary;
          ctx.fillText(String(entry.count), left + LEGEND_WIDTH, middle);
        }
        top += LEGEND_ROW;
      }
      top += LEGEND_SECTION_GAP;
    }
  }
  return canvas;
};

/** Read at the moment of the export, in the theme on screen: the design system reads no class as dark. */
export const readImagePalette = (): GraphImagePalette => ({
  background: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
  surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
  text: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
  textSecondary: readCanvasColor('--fds-text-default-secondary', '#52514e'),
  tintAlpha: TINT_ALPHA[document.documentElement.classList.contains('light') ? 'light' : 'dark'],
});

/** The local calendar day, which is the one the reader dates the image by. */
export const isoDay = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

/** Characters no file system takes in a name, and the spaces a download would encode. */
const UNSAFE_IN_FILE_NAME = /[\\/:*?"<>|\s]+/g;

export const graphImageFileName = (title: string, day: string): string => {
  const name = title.replaceAll(UNSAFE_IN_FILE_NAME, '-').replaceAll(/-+/g, '-').replaceAll(/^-|-$/g, '');
  return `${name === '' ? 'graph' : name}-${day}.png`;
};

/** `onDone` runs once, with whether a file was handed to the browser. */
export const downloadCanvasAsPng = (canvas: HTMLCanvasElement, fileName: string, onDone: (saved: boolean) => void): void => {
  canvas.toBlob((blob) => {
    if (blob === null) {
      onDone(false);
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    onDone(true);
  }, 'image/png');
};
