import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { CapabilityFunction, ControlLinkEffect, UnusableDuration } from './constants';
import { sql } from 'drizzle-orm';
import { CONTROL_LINK_EFFECTS, LINK_EFFECT_FUNCTION } from './constants';

export const effectsReading = (fn: CapabilityFunction): Array<ControlLinkEffect> =>
  CONTROL_LINK_EFFECTS.filter((effect) => LINK_EFFECT_FUNCTION[effect] === fn);

const effectList = (effects: ReadonlyArray<ControlLinkEffect>): SQL =>
  sql.join(effects.map((effect) => sql`${effect}`), sql`, `);

/** The function a tenant's override of that effect adds or removes, or null for one no reader takes. */
export const effectFunction = (effect: ControlLinkEffect): CapabilityFunction | null => LINK_EFFECT_FUNCTION[effect];

/**
 * The function every reader takes a catalogue edge as, or null for one no reader takes. A classical
 * renders-unusable edge stands for the block the catalogue recorded before it had that effect, so it
 * reads as `prevent` and no figure moves. One lasting beyond the quantum horizon is read only by the
 * decrypt-later step of a harvest, which weighs the duration against the data's lifetime.
 */
export const readEdgeFunction = (
  effect: ControlLinkEffect,
  unusableDuration: UnusableDuration | null | undefined,
): CapabilityFunction | null => {
  if (effect === 'renders_unusable' && unusableDuration !== 'classical') {
    return null;
  }
  return LINK_EFFECT_FUNCTION[effect];
};

const functionCase = (effect: SQLWrapper): SQL => sql`CASE
    WHEN ${effect} IN (${effectList(effectsReading('prevent'))}) THEN 'prevent'
    WHEN ${effect} IN (${effectList(effectsReading('detect'))}) THEN 'detect'
  END`;

/**
 * `effectFunction` in SQL, null for an effect no function reads. Two effects of one control on one
 * technique can read the same function, so a reader keeping one row per function dedupes on it.
 */
export const readEffectFunctionSql = (effect: SQLWrapper): SQL<CapabilityFunction | null> =>
  sql<CapabilityFunction | null>`${functionCase(effect)}`;

interface EdgeColumns {
  readonly effect: SQLWrapper,
  readonly unusableDuration: SQLWrapper,
}

/** `readEdgeFunction` in SQL, for a row `isReadEdge` keeps. */
export const readEdgeFunctionSql = (edges: EdgeColumns): SQL<CapabilityFunction> =>
  sql<CapabilityFunction>`${functionCase(edges.effect)}`;

/** The rows `readEdgeFunction` does not answer null for. */
export const isReadEdge = (edges: EdgeColumns): SQL =>
  sql`(${isBlockOrDetectEdge(edges)} OR (${edges.effect} = 'renders_unusable' AND ${edges.unusableDuration} = 'classical'))`;

/**
 * The rows an outcome reads when encryption does not stop its attack, which takes the data whether it
 * can read it or not: every edge a function reads but a renders-unusable one.
 */
export const isBlockOrDetectEdge = (edges: Pick<EdgeColumns, 'effect'>): SQL =>
  sql`${edges.effect} IN (${effectList([...effectsReading('prevent'), ...effectsReading('detect')].filter((effect) => effect !== 'renders_unusable'))})`;
