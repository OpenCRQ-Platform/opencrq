import { describe, expect, it } from 'vitest';
import { categoricalChartColor, chartForecastZone, chartSeriesColors } from './chart-utils';

describe('chartSeriesColors', () => {
  it('should give the brand primary first in each mode', () => {
    expect(chartSeriesColors('light')[0]).toBe('#0015A8');
    expect(chartSeriesColors('dark')[0]).toBe('#42CAFF');
  });
});

describe('chartForecastZone', () => {
  it('should wash the forecast region in the neutral feedback colour', () => {
    expect(chartForecastZone('light')).toEqual({ fill: '#62636A', opacity: 0.09 });
    expect(chartForecastZone('dark').fill).toBe('#95969D');
  });
});

describe('categoricalChartColor', () => {
  it('should alternate between the two series hues before ramping either', () => {
    expect(categoricalChartColor('light', 0, 4)).toContain('#0015A8');
    expect(categoricalChartColor('light', 1, 4)).toContain('#7C3AED');
    expect(categoricalChartColor('light', 2, 4)).toContain('#0015A8');
    expect(categoricalChartColor('light', 3, 4)).toContain('#7C3AED');
  });

  it('should never produce the same colour for two adjacent same-hue slices', () => {
    const first = categoricalChartColor('dark', 0, 4);
    const third = categoricalChartColor('dark', 2, 4);
    expect(first).not.toBe(third);
  });

  it('should not divide by zero when there is a single slice', () => {
    expect(() => categoricalChartColor('light', 0, 1)).not.toThrow();
  });
});
