import { describe, expect, it } from 'vitest';
import { isOpenableCount, percentFigure } from './hero-stat-utils';

describe('isOpenableCount', () => {
  it('should open the list of a figure that counts at least one row', () => {
    expect(isOpenableCount(1)).toBe(true);
    expect(isOpenableCount(240)).toBe(true);
  });

  it('should leave a figure that counts nothing with no list to open', () => {
    expect(isOpenableCount(0)).toBe(false);
  });
});

describe('percentFigure', () => {
  it('should word a fraction as a whole percent in the locale given', () => {
    expect(percentFigure(0.97, 'en')).toBe('97%');
    expect(percentFigure(0.151, 'en')).toBe('15%');
  });

  it('should have no figure to show when the fraction is unknown, rather than a placeholder', () => {
    expect(percentFigure(null, 'en')).toBeNull();
  });
});
