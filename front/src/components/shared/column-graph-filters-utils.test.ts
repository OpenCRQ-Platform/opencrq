import { describe, expect, it } from 'vitest';
import type { ColumnGraphMultiFilter, ColumnGraphSingleFilter } from './column-graph-filters-utils';
import { activeFilterCount, activeInSection } from './column-graph-filters-utils';

const noop = (): void => undefined;

const multi = (checked: Array<string>, defaults?: Array<string>): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'strength',
  title: 'Strength',
  options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }],
  checked,
  defaults,
  onToggle: noop,
});

const single = (value: string): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'role',
  title: 'Role',
  options: [{ id: 'any', label: 'Any' }, { id: 'x', label: 'X' }],
  value,
  neutral: 'any',
  onChange: noop,
});

describe('activeInSection', () => {
  it('counts the options of a multiple filter that are off while every one is on by default', () => {
    expect(activeInSection(multi(['a', 'b', 'c']))).toBe(0);
    expect(activeInSection(multi(['a']))).toBe(2);
  });

  it('counts the options that differ from the given defaults, in either direction', () => {
    expect(activeInSection(multi([], []))).toBe(0);
    expect(activeInSection(multi(['b'], []))).toBe(1);
    expect(activeInSection(multi(['a', 'b'], ['b', 'c']))).toBe(2);
  });

  it('counts one for a single filter off its neutral value', () => {
    expect(activeInSection(single('any'))).toBe(0);
    expect(activeInSection(single('x'))).toBe(1);
  });
});

describe('activeFilterCount', () => {
  it('adds the sections up', () => {
    expect(activeFilterCount([multi(['a']), single('x')])).toBe(3);
    expect(activeFilterCount([])).toBe(0);
  });

  it('adds the narrowings that no section holds', () => {
    expect(activeFilterCount([single('x')], 3)).toBe(4);
  });
});
