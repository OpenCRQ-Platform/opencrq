import { compareText } from '@app/utils/text-fold';
import type { RowData } from '@tanstack/react-table';
import { sortFns } from '@tanstack/react-table';
import type { LegacyColumnDef as ColumnDef, LegacyRow as Row } from '@tanstack/react-table/legacy';
import { describe, expect, it } from 'vitest';
import { textAwareSortingFn, withTextAwareSorting } from './table-sorting-utils';

// A minimal row: the sorting functions only ever call `getValue(columnId)`.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the sorting functions only call `getValue`
const rowOf = (value: unknown): Row<RowData> => ({ getValue: () => value }) as unknown as Row<RowData>;
const compare = (first: unknown, second: unknown): number => textAwareSortingFn(rowOf(first), rowOf(second), 'col');
const sortValues = <V>(values: Array<V>): Array<V> => values.toSorted((first, second) => compare(first, second));

describe('textAwareSortingFn', () => {
  it('should order strings with accents next to their plain letter', () => {
    expect(sortValues(['Zèbre', 'eden', 'école', 'Ecole', 'abc'])).toEqual(['abc', 'Ecole', 'école', 'eden', 'Zèbre']);
  });

  it('should order numbers inside strings by value', () => {
    expect(sortValues(['Scenario 10', 'Scenario 2'])).toEqual(['Scenario 2', 'Scenario 10']);
  });

  it('should group case variants together', () => {
    expect(sortValues(['b', 'A', 'a', 'B'])).toEqual(['a', 'A', 'b', 'B']);
  });

  it('should delegate numbers to the basic sorting function', () => {
    expect(sortValues([10, 2, 33])).toEqual([2, 10, 33]);
    expect(compare(1, 2)).toBe(sortFns.basic(rowOf(1), rowOf(2), 'col'));
  });

  it('should delegate booleans to the basic sorting function', () => {
    expect(compare(true, false)).toBe(sortFns.basic(rowOf(true), rowOf(false), 'col'));
  });

  it('should delegate dates to the datetime sorting function', () => {
    const early = new Date('2026-01-01T00:00:00Z');
    const late = new Date('2026-06-01T00:00:00Z');
    expect(sortValues([late, early])).toEqual([early, late]);
    expect(compare(new Date(early), new Date(early))).toBe(0);
  });

  it('should read a null facing a string as an empty string, in both directions', () => {
    expect(compare(null, 'abc')).toBe(compareText('', 'abc'));
    expect(compare('abc', null)).toBe(compareText('abc', ''));
    expect(compare(null, 'abc')).toBe(-1);
    expect(compare('abc', null)).toBe(1);
    expect(compare(null, '')).toBe(0);
  });

  it('should group the nulls and order the strings of a mixed column', () => {
    expect(sortValues(['Mallory', null, 'alice', 'Bob', null])).toEqual([null, null, 'alice', 'Bob', 'Mallory']);
  });

  it('should treat two nulls as equal', () => {
    expect(compare(null, null)).toBe(0);
  });
});

describe('withTextAwareSorting', () => {
  const explicit = (): number => 0;
  const columns: Array<ColumnDef<{ id: string }, unknown>> = [
    { id: 'explicit', accessorFn: () => '', sortFn: explicit },
    { id: 'named', accessorFn: () => '', sortFn: 'basic' },
    { id: 'auto', accessorFn: () => '', sortFn: 'auto' },
    { id: 'unset', accessorFn: () => '' },
    {
      id: 'group',
      header: 'Group',
      columns: [
        { id: 'leafAuto', accessorFn: () => '', sortFn: 'auto' },
        { id: 'leafExplicit', accessorFn: () => '', sortFn: 'alphanumeric' },
        { id: 'leafUnset', accessorFn: () => '' },
      ],
    },
  ];

  const byId = (list: ReadonlyArray<ColumnDef<{ id: string }, unknown>>, id: string): ColumnDef<{ id: string }, unknown> => {
    const found = list.find((column) => column.id === id);
    if (found === undefined) {
      throw new Error(`no column ${id}`);
    }
    return found;
  };

  it('should set the text-aware function on unset and auto columns', () => {
    const result = withTextAwareSorting(columns);
    expect(byId(result, 'auto').sortFn).toBe(textAwareSortingFn);
    expect(byId(result, 'unset').sortFn).toBe(textAwareSortingFn);
  });

  it('should keep a column with any other explicit sortFn unchanged', () => {
    const result = withTextAwareSorting(columns);
    expect(byId(result, 'explicit')).toBe(columns[0]);
    expect(byId(result, 'named')).toBe(columns[1]);
  });

  it('should give a sortFn to the leaves of a group, not to the group', () => {
    const group = byId(withTextAwareSorting(columns), 'group');
    expect('sortFn' in group).toBe(false);
    const leaves = 'columns' in group ? group.columns ?? [] : [];
    expect(byId(leaves, 'leafAuto').sortFn).toBe(textAwareSortingFn);
    expect(byId(leaves, 'leafUnset').sortFn).toBe(textAwareSortingFn);
    expect(byId(leaves, 'leafExplicit').sortFn).toBe('alphanumeric');
  });

  it('should not mutate its input', () => {
    withTextAwareSorting(columns);
    expect('sortFn' in columns[3]).toBe(false);
    expect(columns[2].sortFn).toBe('auto');
  });
});
