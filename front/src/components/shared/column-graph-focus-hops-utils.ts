import { z } from 'zod';

/** How far from its centres a focus draws: that many links, or every node. */
export type FocusHops = 1 | 2 | 3 | 'all';

export const FOCUS_HOPS: ReadonlyArray<FocusHops> = [1, 2, 3, 'all'];

export const DEFAULT_FOCUS_HOPS: FocusHops = 2;

/** A focus on screen: the nodes it is centred on and how far it draws from them. */
export interface FocusScope {
  centreIds: ReadonlyArray<string>,
  hops: FocusHops,
}

/** The order a focus was picked in is not part of what it is centred on. */
export const sameCentreIds = (first: ReadonlyArray<string>, second: ReadonlyArray<string>): boolean =>
  first.length === second.length && first.every((id) => second.includes(id));

/** A choice of the control: `label` names it in the menu, `short` is all the button shows of the current one. */
export interface FocusHopsOption {
  value: FocusHops,
  label: string,
  short: string,
}

const HOPS_SCHEMA = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal('all')]);

/** The `hops` of an address: a value outside the choices falls back to `fallback`. */
export const focusHopsSchema = (fallback: FocusHops = DEFAULT_FOCUS_HOPS): z.ZodDefault<z.ZodCatch<typeof HOPS_SCHEMA>> =>
  HOPS_SCHEMA.catch(fallback).default(fallback);

/** The links from a centre the choice reaches, unbounded for all. */
export const hopsReach = (hops: FocusHops): number => (hops === 'all' ? Number.POSITIVE_INFINITY : hops);

/** The depth a walk is fetched at for the choice: `maxDepth` for all. */
export const hopsDepth = (hops: FocusHops, maxDepth: number): number => (hops === 'all' ? maxDepth : Math.min(hops, maxDepth));

/** The choice that reaches `depth` links, the nearest above three being all. */
export const hopsFromDepth = (depth: number): FocusHops => {
  if (depth <= 1) {
    return 1;
  }
  return depth === 2 ? 2 : (depth === 3 ? 3 : 'all');
};

export interface FocusReach {
  /** The nodes within reach of a centre, the centres included. */
  within: ReadonlySet<string>,
  /** How many nodes lie further, or out of reach of every centre. */
  beyond: number,
}

/**
 * The nodes within `hops` links of one of `centreIds`, the links read both ways. All keeps every
 * node, those no link reaches too. A node `passesThrough` is a stop on the way, not a link: reaching
 * it costs nothing, so what hangs from it is as near as it is.
 */
export const focusReach = (
  nodeIds: ReadonlyArray<string>,
  links: ReadonlyArray<{ source: string, target: string }>,
  centreIds: ReadonlyArray<string>,
  hops: FocusHops,
  passesThrough: (nodeId: string) => boolean = () => false,
): FocusReach => {
  if (hops === 'all') {
    return { within: new Set(nodeIds), beyond: 0 };
  }
  const present = new Set(nodeIds);
  const neighboursOf = new Map<string, Array<string>>();
  for (const { source, target } of links) {
    if (source !== target && present.has(source) && present.has(target)) {
      neighboursOf.set(source, [...(neighboursOf.get(source) ?? []), target]);
      neighboursOf.set(target, [...(neighboursOf.get(target) ?? []), source]);
    }
  }
  const distance = new Map<string, number>(centreIds.filter((id) => present.has(id)).map((id) => [id, 0]));
  const queue = [...distance.keys()];
  // The queue grows as it is read, and a node is queued again when a shorter way to it turns up.
  for (const id of queue) {
    const here = distance.get(id) ?? 0;
    for (const next of neighboursOf.get(id) ?? []) {
      const reached = here + (passesThrough(next) ? 0 : 1);
      if (reached <= hops && reached < (distance.get(next) ?? Number.POSITIVE_INFINITY)) {
        distance.set(next, reached);
        queue.push(next);
      }
    }
  }
  const within = new Set(distance.keys());
  return { within, beyond: present.size - within.size };
};

/**
 * The nodes one link from `nodeId` that `shown` leaves out, the links read both ways: what expanding
 * that node alone adds to a focus. A node `passesThrough` is a stop on the way, so what hangs from it
 * is added with it.
 */
export const hiddenNeighbours = (
  links: ReadonlyArray<{ source: string, target: string }>,
  nodeId: string,
  shown: ReadonlySet<string>,
  passesThrough: (nodeId: string) => boolean = () => false,
): Array<string> => {
  const neighboursOf = new Map<string, Array<string>>();
  for (const { source, target } of links) {
    if (source !== target) {
      neighboursOf.set(source, [...(neighboursOf.get(source) ?? []), target]);
      neighboursOf.set(target, [...(neighboursOf.get(target) ?? []), source]);
    }
  }
  const reached = new Set<string>();
  const queue = [nodeId];
  for (const id of queue) {
    for (const next of neighboursOf.get(id) ?? []) {
      if (next !== nodeId && !reached.has(next)) {
        reached.add(next);
        if (passesThrough(next)) {
          queue.push(next);
        }
      }
    }
  }
  return [...reached].filter((id) => !shown.has(id));
};
