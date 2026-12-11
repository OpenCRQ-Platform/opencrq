import { describe, expect, it } from 'vitest';
import { findingListStatesParam, formatFindingListStates, parseFindingListStates, toggleFindingListState } from './finding-list-state-utils';

describe('parseFindingListStates', () => {
  it('should read the states in the order the menu lists them, once each', () => {
    expect(parseFindingListStates('set_aside,applicable,passed,applicable')).toEqual(['applicable', 'passed', 'set_aside']);
  });

  it('should read an address from before the split, every state and the dismissed ones', () => {
    expect(parseFindingListStates('all')).toEqual(['applicable', 'passed', 'resolved', 'set_aside']);
    expect(parseFindingListStates('dismissed')).toEqual(['passed', 'resolved', 'set_aside']);
  });

  it('should fall back to the applicable findings when it names no state', () => {
    expect(parseFindingListStates('bogus')).toEqual(['applicable']);
    expect(parseFindingListStates('')).toEqual(['applicable']);
  });
});

describe('toggleFindingListState', () => {
  it('should check a state, keeping the menu order', () => {
    expect(toggleFindingListState(['applicable', 'resolved'], 'passed')).toEqual(['applicable', 'passed', 'resolved']);
  });

  it('should uncheck a checked state', () => {
    expect(toggleFindingListState(['applicable', 'passed'], 'applicable')).toEqual(['passed']);
  });

  it('should keep the last checked state checked', () => {
    expect(toggleFindingListState(['resolved'], 'resolved')).toEqual(['resolved']);
  });
});

describe('findingListStatesParam', () => {
  it('should write equal selections as equal strings', () => {
    expect(findingListStatesParam.parse('passed,applicable')).toBe(formatFindingListStates(['applicable', 'passed']));
  });

  it('should read a value the address parsed as JSON as the default', () => {
    expect(findingListStatesParam.parse({ bogus: true })).toBe('applicable');
    expect(findingListStatesParam.parse(undefined)).toBe('applicable');
  });
});
