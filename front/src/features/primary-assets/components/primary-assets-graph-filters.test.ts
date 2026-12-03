import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { activeFilterCount } from '../../../components/shared/column-graph-filters-utils';
import { NO_BUSINESS_FUNCTION } from '../primary-asset-fields-utils';
import { businessFunctionFilter, overallLevelFilter } from './primary-assets-graph-filters';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('businessFunctionFilter', () => {
  it('should offer every function checked, with its count, and count none as active', () => {
    const section = businessFunctionFilter(['Finance', 'Legal'], [], new Map([['finance', 2]]), vi.fn());

    expect(section.options.map((option) => [option.id, option.count])).toEqual([['Finance', 2], ['Legal', 0]]);
    expect(section.checked).toEqual(['Finance', 'Legal']);
    expect(activeFilterCount([section])).toBe(0);
  });

  it('should count each hidden function as active and name the option with no function', () => {
    const section = businessFunctionFilter(['Finance', NO_BUSINESS_FUNCTION], ['Finance'], new Map(), vi.fn());

    expect(section.checked).toEqual([NO_BUSINESS_FUNCTION]);
    expect(section.options[1]?.label).toBe('No business function');
    expect(activeFilterCount([section])).toBe(1);
  });
});

describe('overallLevelFilter', () => {
  it('should list the levels from the highest, with the unset ones last, all checked', () => {
    const section = overallLevelFilter([], new Map(), vi.fn());

    expect(section.options.map((option) => option.id)).toEqual(['very_high', 'high', 'medium', 'low', 'not_applicable', 'not_set']);
    expect(section.checked).toHaveLength(6);
    expect(activeFilterCount([section])).toBe(0);
  });

  it('should ignore an option it does not know and hand back a known level', () => {
    const onToggle = vi.fn();
    const section = overallLevelFilter(['high', 'low'], new Map([['high', 3]]), onToggle);

    section.onToggle('high');
    section.onToggle('bogus');

    expect(activeFilterCount([section])).toBe(2);
    expect(section.options[1]?.count).toBe(3);
    expect(onToggle.mock.calls).toEqual([['high']]);
  });
});
