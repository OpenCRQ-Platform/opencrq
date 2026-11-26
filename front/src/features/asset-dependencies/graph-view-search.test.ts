import { describe, expect, it } from 'vitest';
import { DEPENDENCY_GRAPH_VIEWS } from './graph-view-options';
import { GRAPH_VIEW_CHOICES, graphViewAddressSchema } from './graph-view-search';

describe('graphViewAddressSchema', () => {
  it('reads an empty address as no view of its own, no focus, no selection, no failing asset', () => {
    const parsed = graphViewAddressSchema.parse({});
    expect(parsed.view).toBeUndefined();
    expect(parsed).toEqual({
      centres: [],
      unfocused: false,
      selected: '',
      failing: [],
      reach: 'all',
      hops: 2,
    });
  });

  it('offers the views of the toolbar', () => {
    expect([...GRAPH_VIEW_CHOICES]).toEqual([...DEPENDENCY_GRAPH_VIEWS]);
  });

  it('falls back to the default for what it cannot read, without throwing', () => {
    expect(graphViewAddressSchema.parse({ view: 'sideways', centres: 5, unfocused: 'yes', selected: { a: 1 }, failing: ['x'], reach: 9 })).toMatchObject({
      centres: [],
      unfocused: false,
      failing: [],
      reach: 'all',
    });
  });

  it('reads what a written address holds', () => {
    expect(graphViewAddressSchema.parse({ view: 'layered', centres: ['a', 'b'], unfocused: true, selected: 'node:a', hops: 1 })).toMatchObject({
      view: 'layered',
      centres: ['a', 'b'],
      unfocused: true,
      selected: 'node:a',
      hops: 1,
    });
  });

  it('reads a selection that looks like a number as the text that was written', () => {
    expect(graphViewAddressSchema.parse({ selected: 123 }).selected).toBe('123');
  });
});
