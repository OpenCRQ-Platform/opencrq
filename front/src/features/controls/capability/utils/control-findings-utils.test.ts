import { describe, expect, it } from 'vitest';
import { controlFindingsQueryInput, listedTotal } from './control-findings-utils';

const CONTROL = { id: 'dit', layers: [{ id: 'dit-pqc' }] };
const FILTERS = { search: '', state: 'applicable', type: 'all' as const };

describe('controlFindingsQueryInput', () => {
  it('reads the bare address as the applicable findings of the control and every layer', () => {
    expect(controlFindingsQueryInput(CONTROL, FILTERS, undefined)).toEqual({
      capabilityId: 'dit', countsAgainst: null, states: ['applicable'], type: null, search: null, organizationId: null,
    });
  });

  it('narrows to one layer, the states checked, the type and the trimmed search', () => {
    expect(controlFindingsQueryInput(CONTROL, { search: ' tls ', state: 'applicable,passed', type: 'misconfiguration', countsAgainst: 'dit-pqc' }, 'scope'))
      .toEqual({ capabilityId: 'dit', countsAgainst: 'dit-pqc', states: ['applicable', 'passed'], type: 'misconfiguration', search: 'tls', organizationId: 'scope' });
  });

  it('lists every member for a counts-against naming neither the control nor one of its layers', () => {
    expect(controlFindingsQueryInput(CONTROL, { ...FILTERS, countsAgainst: 'pki' }, undefined).countsAgainst).toBeNull();
  });
});

describe('listedTotal', () => {
  it('adds up the findings of the checked states', () => {
    expect(listedTotal({ applicable: 3, passed: 5, resolved: 1, set_aside: 2 }, ['applicable', 'passed'])).toBe(8);
  });
});
