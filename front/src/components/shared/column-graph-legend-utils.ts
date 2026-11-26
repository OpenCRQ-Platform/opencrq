/** A canvas narrower than this, in pixels, opens with its legend hidden, since an open one would cover a share of the drawing. */
export const LEGEND_MIN_CANVAS_PX = 1100;

/** The legend's distance from the canvas's left and bottom edges. */
export const LEGEND_EDGE_OFFSET_PX = 12;

/** The width of the legend, which the framing keeps the drawing clear of. */
export const LEGEND_WIDTH_PX = 248;

/** Below this much canvas between the legend and a side panel, a fit has nothing useful to frame the drawing in. */
export const LEGEND_PANEL_CLEAR_MIN_PX = 400;

/**
 * Whether an open side panel takes the legend's place: the canvas left clear between the legend and
 * the panel, `panelPx` wide with its margin, is too narrow to frame a drawing in. Unmeasured widths
 * fold nothing.
 */
export const isLegendFoldedByPanel = (canvasWidth: number, panelPx: number): boolean =>
  canvasWidth > 0 && panelPx > 0 && canvasWidth - panelPx - LEGEND_WIDTH_PX - LEGEND_EDGE_OFFSET_PX < LEGEND_PANEL_CLEAR_MIN_PX;

/** What the browser stored, or `undefined` when it held nothing usable. */
export const parseStoredLegendVisible = (raw: string | null): boolean | undefined => {
  if (raw === 'true') {
    return true;
  }
  return raw === 'false' ? false : undefined;
};

/**
 * The reader's choice where there is one, else shown unless the canvas is narrow. A canvas not
 * measured yet, as in a hidden tab, says nothing about its width and shows the legend.
 */
export const isLegendVisible = (stored: boolean | undefined, canvasWidth: number): boolean =>
  stored ?? (canvasWidth <= 0 || canvasWidth >= LEGEND_MIN_CANVAS_PX);

/** The ids of the legend sections the reader folded, as stored; nothing usable reads as none. */
export const parseStoredFoldedSections = (raw: string | null): ReadonlyArray<string> => {
  try {
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

/** The folded sections with `id` folded, or unfolded when it was. */
export const toggledFoldedSections = (folded: ReadonlyArray<string>, id: string): ReadonlyArray<string> =>
  (folded.includes(id) ? folded.filter((other) => other !== id) : [...folded, id]);
