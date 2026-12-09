import { describe, expect, it } from 'vitest';
import { CONTROL_LINK_EFFECTS } from './constants';
import { effectFunction, effectsReading, readEdgeFunction } from './edge-reading';
import { controlCapabilityEdgesData } from './data/capabilities.generated';

describe('the projection of a link effect onto the function the engines read', () => {
  it('reads the four blocking effects and a classical renders-unusable link as prevent', () => {
    for (const effect of ['removes_flaw', 'blocks_access', 'resists', 'contains'] as const) {
      expect(readEdgeFunction(effect, null)).toBe('prevent');
    }
    expect(readEdgeFunction('renders_unusable', 'classical')).toBe('prevent');
  });

  it('reads the four detecting effects as detect', () => {
    for (const effect of ['identifies_flaw', 'collects', 'watches', 'recognizes'] as const) {
      expect(readEdgeFunction(effect, undefined)).toBe('detect');
    }
  });

  it('reads no eviction, no recovery and no renders-unusable link lasting beyond the quantum horizon', () => {
    expect(readEdgeFunction('evicts', null)).toBeNull();
    expect(readEdgeFunction('recovers', null)).toBeNull();
    expect(readEdgeFunction('renders_unusable', 'beyond_quantum_horizon')).toBeNull();
  });

  it('gives each function exactly the effects that read it', () => {
    expect(effectsReading('prevent')).toEqual(['removes_flaw', 'blocks_access', 'resists', 'contains', 'renders_unusable']);
    expect(effectsReading('detect')).toEqual(['identifies_flaw', 'collects', 'watches', 'recognizes']);
    expect(CONTROL_LINK_EFFECTS.filter((effect) => effectFunction(effect) === null)).toEqual(['evicts', 'recovers']);
  });
});

describe('the effects of the catalogue links', () => {
  it('gives every link one of the eleven effects, one link per control, technique and effect', () => {
    const keys = new Set<string>();
    for (const edge of controlCapabilityEdgesData) {
      expect(CONTROL_LINK_EFFECTS).toContain(edge.effect);
      keys.add(`${edge.capabilityId}|${edge.mitreTechniqueId}|${edge.effect}`);
    }
    expect(keys.size).toBe(controlCapabilityEdgesData.length);
  });

  it('reads 9,600 control, technique and function triples, as many as the catalogue carried before it had effects', () => {
    const read = new Set(controlCapabilityEdgesData.flatMap((edge) => {
      const fn = edge.effect === 'renders_unusable' ? 'renders_unusable' : effectFunction(edge.effect);
      return fn === null ? [] : [`${edge.capabilityId}|${edge.mitreTechniqueId}|${fn}`];
    }));
    expect(read.size).toBe(9600);
  });
});
