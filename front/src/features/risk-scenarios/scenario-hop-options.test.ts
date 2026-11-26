import { i18n } from '@lingui/core';
import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { SCENARIO_DEFAULT_HOPS, scenarioGraphDepth, scenarioHopOptions, scenarioHopsFromDepth } from './scenario-hop-options';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('scenarioHopOptions', () => {
  it('should name the first hop after the targets and keep the other choices of the control', () => {
    expect(scenarioHopOptions()).toEqual([
      { value: 1, label: 'Targets only', short: 'Targets' },
      { value: 2, label: '+1', short: '+1' },
      { value: 3, label: '+2', short: '+2' },
      { value: 'all', label: 'All', short: 'All' },
    ]);
  });

  it('should open on the targets alone', () => {
    expect(SCENARIO_DEFAULT_HOPS).toBe(1);
  });
});

describe('scenarioGraphDepth', () => {
  it('should fetch one level for the first two hops, since the scenario is one link before the walk starts', () => {
    expect(scenarioGraphDepth(1)).toBe(1);
    expect(scenarioGraphDepth(2)).toBe(1);
  });

  it('should fetch one level less than the hops past that', () => {
    expect(scenarioGraphDepth(3)).toBe(2);
  });

  it('should fetch the deepest walk for all, never past the server limit', () => {
    expect(scenarioGraphDepth('all')).toBe(DEPENDENCY_GRAPH_MAX_DEPTH);
    expect(scenarioGraphDepth(3)).toBeLessThanOrEqual(DEPENDENCY_GRAPH_MAX_DEPTH);
  });
});

describe('scenarioHopsFromDepth', () => {
  it('should read a deeper walk the card asked for as the next hops', () => {
    expect(scenarioHopsFromDepth(1)).toBe(2);
    expect(scenarioHopsFromDepth(2)).toBe(3);
    expect(scenarioHopsFromDepth(3)).toBe('all');
    expect(scenarioHopsFromDepth(DEPENDENCY_GRAPH_MAX_DEPTH)).toBe('all');
  });
});
