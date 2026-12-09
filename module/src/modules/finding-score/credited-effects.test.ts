import { describe, expect, it } from 'vitest';
import { CONTROL_LINK_EFFECTS, LINK_EFFECT_FUNCTION } from '../controls/capability/constants';
import { effectsReadingFunction, exploitationEffects, IMPACT_EFFECTS, setAsideReason } from './credited-effects';

describe('credited effects', () => {
  it('credits on the exploitation side only what acts on the attack itself, once the exposure is declared', () => {
    expect(exploitationEffects(true)).toEqual(['resists', 'collects', 'watches', 'recognizes']);
  });

  it('keeps the access controls when the exposure is unknown', () => {
    expect(exploitationEffects(false)).toEqual(['blocks_access', 'resists', 'collects', 'watches', 'recognizes']);
  });

  it('credits on the impact side every effect a function reads', () => {
    expect(IMPACT_EFFECTS).toEqual(CONTROL_LINK_EFFECTS.filter((effect) => LINK_EFFECT_FUNCTION[effect] !== null));
    expect(effectsReadingFunction(IMPACT_EFFECTS, 'prevent')).toEqual(['removes_flaw', 'blocks_access', 'resists', 'contains', 'renders_unusable']);
    expect(effectsReadingFunction(IMPACT_EFFECTS, 'detect')).toEqual(['identifies_flaw', 'collects', 'watches', 'recognizes']);
  });

  it('names why a control is set aside, the flaw first', () => {
    expect(setAsideReason(['blocks_access', 'removes_flaw'])).toBe('observed_flaw');
    expect(setAsideReason(['identifies_flaw'])).toBe('observed_flaw');
    expect(setAsideReason(['blocks_access'])).toBe('priced_access');
    expect(setAsideReason(['contains'])).toBe('after_intrusion');
    expect(setAsideReason(['resists', 'recognizes'])).toBeNull();
  });
});
