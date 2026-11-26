import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { activeFilterCount } from '../../../components/shared/column-graph-filters-utils';
import { ALL_BUSINESS_FUNCTIONS, businessFunctionFilter, overallLevelFilter } from './primary-assets-graph-filters';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('businessFunctionFilter', () => {
  it('should offer every function after the neutral choice and count none as active while all are shown', () => {
    const section = businessFunctionFilter(['Finance', 'Legal'], '', vi.fn());

    expect(section.options.map((option) => option.id)).toEqual([ALL_BUSINESS_FUNCTIONS, 'Finance', 'Legal']);
    expect(activeFilterCount([section])).toBe(0);
  });

  it('should count a chosen function as active and hand back the empty string for the neutral choice', () => {
    const onChange = vi.fn<(businessFunction: string) => void>();
    const section = businessFunctionFilter(['Finance'], 'Finance', onChange);

    expect(activeFilterCount([section])).toBe(1);
    section.onChange(ALL_BUSINESS_FUNCTIONS);
    section.onChange('Finance');
    expect(onChange.mock.calls).toEqual([[''], ['Finance']]);
  });
});

describe('overallLevelFilter', () => {
  it('should list the levels from the highest, with the unset ones last', () => {
    const section = overallLevelFilter('all', vi.fn());

    expect(section.options.map((option) => option.id)).toEqual(['all', 'very_high', 'high', 'medium', 'low', 'not_applicable', 'not_set']);
    expect(activeFilterCount([section])).toBe(0);
  });

  it('should fall back to every level for an option it does not know', () => {
    const onChange = vi.fn();
    const section = overallLevelFilter('high', onChange);

    section.onChange('high');
    section.onChange('bogus');

    expect(activeFilterCount([section])).toBe(1);
    expect(onChange.mock.calls).toEqual([['high'], ['all']]);
  });
});
