import { describe, expect, it } from 'vitest';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesForType, findingListStatesParam, formatFindingListStates, listsBeyondApplicable, parseFindingListStates, toggleFindingListState } from './finding-list-state-utils';

describe('parseFindingListStates', () => {
  it('should read the states in the order the menu lists them, once each', () => {
    expect(parseFindingListStates('set_aside,applicable,passed,applicable')).toEqual(['applicable', 'passed', 'set_aside']);
  });

  it('should read an address from before the split, every state and the dismissed ones', () => {
    expect(parseFindingListStates('all')).toEqual(['applicable', 'undetermined', 'passed', 'resolved', 'set_aside']);
    expect(parseFindingListStates('dismissed')).toEqual(['undetermined', 'passed', 'resolved', 'set_aside']);
  });

  it('should fall back to the applicable and undetermined findings when it names no state', () => {
    expect(parseFindingListStates('bogus')).toEqual(['applicable', 'undetermined']);
    expect(parseFindingListStates('')).toEqual(['applicable', 'undetermined']);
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
    expect(findingListStatesParam.parse({ bogus: true })).toBe('applicable,undetermined');
    expect(findingListStatesParam.parse(undefined)).toBe('applicable,undetermined');
  });
});

describe('findingListStatesForType', () => {
  it('should keep Passed for the expectations and every type', () => {
    expect(findingListStatesForType(['applicable', 'passed'], 'attack_simulation')).toEqual(['applicable', 'passed']);
    expect(findingListStatesForType(['passed'], 'all')).toEqual(['passed']);
  });

  it('should drop Undetermined for a type that cannot pass', () => {
    expect(findingListStatesForType(['applicable', 'undetermined'], 'vulnerability')).toEqual(['applicable']);
    expect(findingListStatesForType(['undetermined'], 'attack_simulation')).toEqual(['undetermined']);
  });

  it('should drop Passed for a type that cannot pass, falling back to Applicable when nothing is left', () => {
    expect(findingListStatesForType(['applicable', 'passed', 'resolved'], 'vulnerability')).toEqual(['applicable', 'resolved']);
    expect(findingListStatesForType(['passed'], 'misconfiguration')).toEqual(['applicable']);
    expect(findingListStatesForType(['undetermined'], 'vulnerability')).toEqual(['applicable']);
  });
});

describe('listsBeyondApplicable', () => {
  it('should tell a selection holding another state than Applicable, the default one included', () => {
    expect(listsBeyondApplicable('applicable')).toBe(false);
    expect(listsBeyondApplicable(DEFAULT_FINDING_LIST_STATES)).toBe(true);
    expect(listsBeyondApplicable('passed')).toBe(true);
  });
});
