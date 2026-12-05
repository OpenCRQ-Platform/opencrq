import { describe, expect, it } from 'vitest';
import { coveragePercent, rungTitle } from './measured-controls-utils';

describe('rungTitle', () => {
  it('keeps the name of the rung before its description', () => {
    expect(rungTitle('Hybrid offered: servers propose a hybrid exchange')).toBe('Hybrid offered');
    expect(rungTitle('Absent')).toBe('Absent');
  });
});

describe('coveragePercent', () => {
  it('reads a share as a whole percent', () => {
    expect(coveragePercent(0.58)).toBe(58);
    expect(coveragePercent(1 / 3)).toBe(33);
    expect(coveragePercent(0)).toBe(0);
  });
});
