import { describe, expect, it } from 'vitest';
import { isLegendFoldedByPanel, isLegendVisible, LEGEND_EDGE_OFFSET_PX, LEGEND_MIN_CANVAS_PX, LEGEND_PANEL_CLEAR_MIN_PX, LEGEND_WIDTH_PX, parseStoredFoldedSections, parseStoredLegendVisible, toggledFoldedSections } from './column-graph-legend-utils';

describe('parseStoredLegendVisible', () => {
  it('reads the two spellings it writes', () => {
    expect(parseStoredLegendVisible('true')).toBe(true);
    expect(parseStoredLegendVisible('false')).toBe(false);
  });

  it.each([null, '', 'null', '1', 'hidden'])('should read %s as nothing stored', (raw) => {
    expect(parseStoredLegendVisible(raw)).toBeUndefined();
  });
});

describe('isLegendVisible', () => {
  it('follows the reader whatever the width', () => {
    expect(isLegendVisible(true, 400)).toBe(true);
    expect(isLegendVisible(false, 2000)).toBe(false);
  });

  it('is hidden by default under the narrow width, and shown from it', () => {
    expect(isLegendVisible(undefined, LEGEND_MIN_CANVAS_PX - 1)).toBe(false);
    expect(isLegendVisible(undefined, LEGEND_MIN_CANVAS_PX)).toBe(true);
  });

  it('is shown on a canvas not measured yet', () => {
    expect(isLegendVisible(undefined, 0)).toBe(true);
  });
});

describe('parseStoredFoldedSections', () => {
  it('reads the ids it writes', () => {
    expect(parseStoredFoldedSections('["levels","links"]')).toEqual(['levels', 'links']);
  });

  it.each([null, '', 'levels', '{}', '[1,null]'])('should read %s as no section folded', (raw) => {
    expect(parseStoredFoldedSections(raw)).toEqual([]);
  });

  it('keeps the ids among other values', () => {
    expect(parseStoredFoldedSections('["levels",3]')).toEqual(['levels']);
  });
});

describe('toggledFoldedSections', () => {
  it('folds a section that was open, and opens one that was folded', () => {
    expect(toggledFoldedSections(['links'], 'levels')).toEqual(['links', 'levels']);
    expect(toggledFoldedSections(['links', 'levels'], 'links')).toEqual(['levels']);
  });
});

describe('isLegendFoldedByPanel', () => {
  const legend = LEGEND_WIDTH_PX + LEGEND_EDGE_OFFSET_PX;

  it('folds when the room left between the legend and the panel is under the minimum', () => {
    expect(isLegendFoldedByPanel(legend + 336 + LEGEND_PANEL_CLEAR_MIN_PX - 1, 336)).toBe(true);
  });

  it('keeps the legend when that room reaches the minimum', () => {
    expect(isLegendFoldedByPanel(legend + 336 + LEGEND_PANEL_CLEAR_MIN_PX, 336)).toBe(false);
  });

  it('folds nothing without a panel or before the canvas is measured', () => {
    expect(isLegendFoldedByPanel(600, 0)).toBe(false);
    expect(isLegendFoldedByPanel(0, 336)).toBe(false);
  });
});
