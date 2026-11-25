import { describe, expect, it } from 'vitest';
import { isLegendVisible, LEGEND_MIN_CANVAS_PX, parseStoredLegendVisible } from './column-graph-legend-utils';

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
