import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as SeedRegistry from './seed-registry';
import type { SeedFunction } from './seed-registry';

type Registry = typeof SeedRegistry;

const freshRegistry = async (): Promise<Registry> => {
  vi.resetModules();
  return import('./seed-registry');
};

const namedSeed = (name: string): SeedFunction => {
  const seed: SeedFunction = async () => {};
  Object.defineProperty(seed, 'name', { value: name });
  return seed;
};

describe('seed registry', () => {
  let registry: Registry;

  beforeEach(async () => {
    registry = await freshRegistry();
  });

  it('keeps the registration order when no seed names another', () => {
    const first = namedSeed('first');
    const second = namedSeed('second');
    registry.registerSeed(first);
    registry.registerSeed(second);

    expect(registry.getSeeds()).toEqual([first, second]);
  });

  it('runs a seed after the seeds it names, even when it registered first', () => {
    const outcomes = namedSeed('outcomes');
    const categories = namedSeed('categories');
    const activations = namedSeed('activations');
    const unrelated = namedSeed('unrelated');
    registry.registerSeed(activations, { after: () => [outcomes, categories] });
    registry.registerSeed(unrelated);
    registry.registerSeed(categories);
    registry.registerSeed(outcomes);

    expect(registry.getSeeds()).toEqual([outcomes, categories, activations, unrelated]);
  });

  it('refuses a dependency that never registered', () => {
    registry.registerSeed(namedSeed('activations'), { after: () => [namedSeed('outcomes')] });

    expect(() => registry.getSeeds()).toThrow('A boot seed runs after a seed that never registered');
  });

  it('refuses a cycle', () => {
    const first = namedSeed('first');
    const second = namedSeed('second');
    registry.registerSeed(first, { after: () => [second] });
    registry.registerSeed(second, { after: () => [first] });

    expect(() => registry.getSeeds()).toThrow('Boot seeds depend on each other in a cycle');
  });
});
