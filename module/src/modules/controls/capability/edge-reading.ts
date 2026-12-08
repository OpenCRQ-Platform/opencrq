import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { CapabilityFunction, CatalogueEdgeFunction, UnusableDuration } from './constants';
import { sql } from 'drizzle-orm';

/**
 * The function every reader takes a catalogue edge as, or null for one no reader takes. A classical
 * renders-unusable edge stands for the block the catalogue recorded before it had that effect, so it
 * reads as `prevent` and no figure moves. One lasting beyond the quantum horizon is read only by the
 * decrypt-later step of a harvest, which weighs the duration against the data's lifetime.
 */
export const readEdgeFunction = (
  fn: CatalogueEdgeFunction,
  unusableDuration: UnusableDuration | null | undefined,
): CapabilityFunction | null => {
  if (fn !== 'renders_unusable') {
    return fn;
  }
  return unusableDuration === 'classical' ? 'prevent' : null;
};

interface EdgeColumns {
  readonly function: SQLWrapper,
  readonly unusableDuration: SQLWrapper,
}

/** `readEdgeFunction` in SQL, for a row `isReadEdge` keeps. */
export const readEdgeFunctionSql = (edges: EdgeColumns): SQL<CapabilityFunction> =>
  sql<CapabilityFunction>`CASE WHEN ${edges.function} = 'renders_unusable' THEN 'prevent' ELSE ${edges.function} END`;

/** The rows `readEdgeFunction` does not answer null for. */
export const isReadEdge = (edges: EdgeColumns): SQL =>
  sql`(${edges.function} <> 'renders_unusable' OR ${edges.unusableDuration} = 'classical')`;

/**
 * The rows an outcome reads when encryption does not stop its attack, which takes the data whether it
 * can read it or not: every edge but a renders-unusable one.
 */
export const isBlockOrDetectEdge = (edges: EdgeColumns): SQL =>
  sql`${edges.function} <> 'renders_unusable'`;
