import { afterEach, describe, expect, it } from 'vitest';
import type { GraphLinkType } from './graph-link-types';
import { graphLinkType, linkScaleStep, registerGraphLinkType } from './graph-link-types';

interface Dependency {
  strength: string | null,
}

const dependsOn = (overrides: Partial<GraphLinkType<Dependency>> = {}): GraphLinkType<Dependency> => ({
  key: 'test-depends-on',
  label: () => 'depends on',
  colorBy: [{
    id: 'strength',
    label: () => 'Strength',
    valueOf: (data) => data.strength,
    steps: () => [{ value: 'critical', label: 'Critical' }, { value: 'minor', label: 'Minor' }],
  }],
  ...overrides,
});

const cleanups: Array<() => void> = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

describe('registerGraphLinkType', () => {
  it('finds a type by its key until it is removed', () => {
    const remove = registerGraphLinkType(dependsOn({ derived: true }));
    expect(graphLinkType('test-depends-on')?.derived).toBe(true);
    remove();
    expect(graphLinkType('test-depends-on')).toBeUndefined();
  });

  it('replaces a type registered again, and the first removal leaves the replacement in place', () => {
    const removeFirst = registerGraphLinkType(dependsOn());
    cleanups.push(registerGraphLinkType(dependsOn({ label: () => 'relies on' })));
    removeFirst();
    expect(graphLinkType('test-depends-on')?.label()).toBe('relies on');
  });
});

describe('linkScaleStep', () => {
  it('reads the step of a colour scale the type offers', () => {
    cleanups.push(registerGraphLinkType(dependsOn()));
    expect(linkScaleStep({ type: 'test-depends-on', data: { strength: 'critical' } }, 'strength')?.label).toBe('Critical');
  });

  it('reads nothing without a value, a known step, the scale or the type', () => {
    cleanups.push(registerGraphLinkType(dependsOn()));
    expect(linkScaleStep({ type: 'test-depends-on', data: { strength: null } }, 'strength')).toBeNull();
    expect(linkScaleStep({ type: 'test-depends-on', data: { strength: 'unheard-of' } }, 'strength')).toBeNull();
    expect(linkScaleStep({ type: 'test-depends-on', data: { strength: 'critical' } }, 'role')).toBeNull();
    expect(linkScaleStep({ type: 'unknown-type', data: { strength: 'critical' } }, 'strength')).toBeNull();
  });
});
