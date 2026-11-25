/** A canvas narrower than this, in pixels, opens with its legend hidden, since an open one would cover a share of the drawing. */
export const LEGEND_MIN_CANVAS_PX = 1100;

/** The legend's distance from the canvas's left and bottom edges. */
export const LEGEND_EDGE_OFFSET_PX = 12;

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
