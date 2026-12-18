import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { missedTestsLine } from './function-test-text';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('missedTestsLine', () => {
  it('should say what got through and when the last test ran', () => {
    expect(missedTestsLine('prevent', 4, '2026-12-16T10:00:00Z')).toBe('4 tests not prevented, last test Dec 16, 2026');
    expect(missedTestsLine('detect', 1, '2026-12-16T10:00:00Z')).toBe('1 test not detected, last test Dec 16, 2026');
  });

  it('should keep the date alone when every test held, and the misses alone with no date', () => {
    expect(missedTestsLine('prevent', 0, '2026-12-16T10:00:00Z')).toBe('Last test Dec 16, 2026');
    expect(missedTestsLine('prevent', 2, null)).toBe('2 tests not prevented');
    expect(missedTestsLine('prevent', 0, null)).toBeNull();
  });
});
