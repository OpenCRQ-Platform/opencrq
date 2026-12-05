import { newError } from '@app/utils';
import type { DrizzleDB } from './db';

export type SeedFunction = (db: DrizzleDB) => Promise<void>;

interface RegisteredSeed {
  seed: SeedFunction,
  after: () => ReadonlyArray<SeedFunction>,
}

const registered: Array<RegisteredSeed> = [];

/**
 * Registers a boot seed. A seed that writes rows pointing at another seed's rows names that seed in
 * `after`: registration follows module evaluation, which follows the whole import graph, so where
 * the two files sit in it never orders them. `after` is read only when the seeds run, because an
 * import cycle can leave the named seed still unevaluated when this one registers.
 */
export const registerSeed = (seed: SeedFunction, options: { after?: () => ReadonlyArray<SeedFunction> } = {}) => {
  registered.push({ seed, after: options.after ?? (() => []) });
};

/** Every registered seed, each after the seeds it named in `after`, otherwise in registration order. */
export const getSeeds = (): Array<SeedFunction> => {
  const ordered: Array<SeedFunction> = [];
  const placed = new Set<SeedFunction>();
  const inProgress = new Set<SeedFunction>();
  const place = (entry: RegisteredSeed) => {
    if (placed.has(entry.seed)) {
      return;
    }
    if (inProgress.has(entry.seed)) {
      throw newError('Boot seeds depend on each other in a cycle', { seed: entry.seed.name });
    }
    inProgress.add(entry.seed);
    for (const dependency of entry.after()) {
      const dependencyEntry = registered.find((candidate) => candidate.seed === dependency);
      if (!dependencyEntry) {
        throw newError('A boot seed runs after a seed that never registered', { seed: entry.seed.name, dependency: dependency.name });
      }
      place(dependencyEntry);
    }
    inProgress.delete(entry.seed);
    placed.add(entry.seed);
    ordered.push(entry.seed);
  };
  registered.forEach(place);
  return ordered;
};
